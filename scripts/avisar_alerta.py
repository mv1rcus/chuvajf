#!/usr/bin/env python3
"""Avisa o Instinct por e-mail quando sai alerta oficial SEVERO/EXTREMO confirmado para Juiz de Fora.

Roda no workflow defesa-civil.yml, depois da coleta. Lê o feed CAP oficial,
confirma JF somente pelo geocode IBGE 3136702 no registro oficial (sem heurística
de polígono, que já gerou falso positivo por contato marginal), deduplica por ID
em dados/avisos-enviados.json e manda um e-mail por alerta novo.

Na primeira execução (sem arquivo de estado) só grava os IDs ativos, sem enviar,
para não repetir alerta já tratado. Alerta cujo e-mail falha não é marcado:
o próximo ciclo tenta de novo.
"""
import json, os, smtplib, ssl, subprocess, sys, tempfile
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from zoneinfo import ZoneInfo

FEED = "https://idapfile.mdr.gov.br/idap/api/rss/cap"
GEOCODE_JF = "3136702"
CAP = "{urn:oasis:names:tc:emergency:cap:1.2}"
SEVERIDADES = {"Severe", "Extreme"}
GUARDAR_DIAS = 30
JF_TZ = ZoneInfo("America/Sao_Paulo")


def t(el, tag):
    return (el.findtext(CAP + tag) or "").strip()


def _data(v):
    try:
        d = datetime.fromisoformat(str(v).strip().replace("Z", "+00:00"))
        return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)
    except (ValueError, TypeError):
        return None


def baixar():
    tmp = tempfile.NamedTemporaryFile(suffix=".xml", delete=False).name
    subprocess.run(["curl", "-sS", "--fail", "--compressed", "--retry", "2", "--retry-all-errors", "--retry-delay", "5", "-m", "110", "-A", "alertajf/1.0 (+https://chuvajf.vercel.app)", "-o", tmp, FEED], check=True)
    return tmp


def confirmado_para_jf(info):
    """JF confirmado só quando o registro oficial traz o geocode IBGE do município."""
    for area in info.findall(CAP + "area"):
        for g in area.findall(CAP + "geocode"):
            if (g.findtext(CAP + "value") or "").strip() == GEOCODE_JF:
                return True
    return False


def alertas_severos_jf(caminho):
    cancelados = set()
    achados = {}
    for _, el in ET.iterparse(caminho, events=("end",)):
        if el.tag != CAP + "alert":
            continue
        if t(el, "status") != "Actual":
            el.clear()
            continue
        if t(el, "msgType") == "Cancel":
            # "Cancel" derruba o alerta original: <references> = "remetente,identificador,enviado"
            for ref in t(el, "references").split():
                partes = ref.split(",")
                if len(partes) >= 2:
                    cancelados.add(partes[1])
            el.clear()
            continue
        for info in el.findall(CAP + "info"):
            if t(info, "severity") in SEVERIDADES and confirmado_para_jf(info):
                achados[t(el, "identifier")] = {
                    "id": t(el, "identifier"),
                    "evento": t(info, "event"),
                    "severidade": t(info, "severity"),
                    "texto": (t(info, "description") or t(info, "headline")).replace("Defesa Civil:", "").strip(),
                    "emitido": t(el, "sent"),
                    "expira": t(info, "expires"),
                    "origem": t(info, "senderName") or "Defesa Civil",
                }
                break
        el.clear()
    for cid in cancelados:
        achados.pop(cid, None)
    return achados


def enviar(alerta):
    user = os.environ.get("AVISO_SMTP_USER")
    senha = os.environ.get("AVISO_SMTP_PASS")
    para = os.environ.get("AVISO_PARA")
    if not (user and senha and para):
        print("::warning::AVISO_SMTP_USER/AVISO_SMTP_PASS/AVISO_PARA não configurados; aviso por e-mail desligado.")
        return False
    expira = _data(alerta.get("expira"))
    expira_txt = expira.astimezone(JF_TZ).strftime("%d/%m %H:%M") if expira else "sem validade informada"
    emitido = _data(alerta.get("emitido"))
    emitido_txt = emitido.astimezone(JF_TZ).strftime("%d/%m %H:%M") if emitido else str(alerta.get("emitido"))
    msg = EmailMessage()
    msg["From"] = user
    msg["To"] = para
    msg["Subject"] = "[ChuvaJF] Alerta %s confirmado p/ JF: %s (%s)" % (alerta["severidade"], alerta["evento"], alerta["id"])
    msg.set_content(
        "Novo alerta oficial da Defesa Civil confirmado para Juiz de Fora "
        "(geocode IBGE 3136702 no registro CAP oficial).\n\n"
        "ID: %s\n"
        "Evento: %s\n"
        "Severidade: %s\n"
        "Origem: %s\n"
        "Emitido: %s (horário de Brasília)\n"
        "Válido até: %s (horário de Brasília)\n\n"
        "Texto oficial:\n%s\n\n"
        "Fonte: feed CAP oficial %s\n"
        "Enviado automaticamente pelo robô de avisos do ChuvaJF (GitHub Actions, mv1rcus/chuvajf)."
        % (alerta["id"], alerta["evento"], alerta["severidade"], alerta["origem"],
           emitido_txt, expira_txt, alerta["texto"], FEED)
    )
    with smtplib.SMTP("smtp-mail.outlook.com", 587, timeout=60) as s:
        s.starttls(context=ssl.create_default_context())
        s.login(user, senha)
        s.send_message(msg)
    return True


def main():
    estado_arq = sys.argv[1] if len(sys.argv) > 1 else "avisos-enviados.json"
    saida_arq = sys.argv[2] if len(sys.argv) > 2 else estado_arq
    try:
        caminho = baixar()
    except subprocess.CalledProcessError as e:
        print("::warning::Defesa Civil: download falhou (curl %s); avisos tentam de novo no próximo ciclo" % e.returncode)
        return
    agora = datetime.now(timezone.utc)
    ativos = {}
    for aid, a in alertas_severos_jf(caminho).items():
        exp = _data(a.get("expira"))
        if exp is not None and exp < agora:  # vencido não avisa
            continue
        ativos[aid] = a
    tinha_estado = os.path.exists(estado_arq)
    avisados = {}
    if tinha_estado:
        try:
            avisados = json.load(open(estado_arq, encoding="utf-8")).get("avisados", {})
        except Exception:
            avisados = {}
    corte = (agora - timedelta(days=GUARDAR_DIAS)).isoformat()
    avisados = {k: v for k, v in avisados.items() if isinstance(v, str) and v > corte}
    if not tinha_estado:
        # primeira execução: grava o que já está ativo sem avisar, para não repetir alerta já tratado
        for aid in ativos:
            avisados[aid] = agora.isoformat()
        print("estado inicial gravado com %d alerta(s) ativo(s), sem envio" % len(ativos))
    else:
        for aid, a in sorted(ativos.items(), key=lambda kv: kv[1]["emitido"]):
            if aid in avisados:
                continue
            try:
                if enviar(a):
                    avisados[aid] = agora.isoformat()
                    print("aviso enviado: %s (%s)" % (aid, a["severidade"]))
                else:
                    break
            except Exception as e:
                print("::warning::falha ao avisar %s: %s; tento de novo no próximo ciclo" % (aid, e))
                break
    with open(saida_arq, "w", encoding="utf-8") as f:
        json.dump({"avisados": avisados}, f, ensure_ascii=False, indent=2)
        f.write("\n")


if __name__ == "__main__":
    main()
