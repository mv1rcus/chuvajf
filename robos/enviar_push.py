"""Aviso de chuva no celular (Web Push) do ChuvaJF.

Lê os eventos de `alertas-v1.json` (branch dados-alertas) e manda uma
notificação para as inscrições de `public.push_inscricoes` quando há chuva se
aproximando de Juiz de Fora ou aviso do INMET cobrindo a cidade.

Não é alerta oficial: a notificação leva o nome do ChuvaJF e o site diz, no
mesmo bloco, que o canal oficial é a Defesa Civil.

Uso: python3 robos/enviar_push.py alertas-v1.json push-enviados.json
"""
from __future__ import annotations

import datetime as dt
import json
import os
import sys
import urllib.parse
import urllib.request

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://fnpssjnsljhwdoikfwcu.supabase.co")
SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE", "")

FUSO_JF = dt.timezone(dt.timedelta(hours=-3))
FONTE_MAX_MIN = 40        # fonte verificada há no máximo 40 min (contrato do alertas-v1.json)
EVENTO_MAX_MIN = 90       # não avisar de evento antigo que ainda está ativo
INICIO_MAX_H = 2          # aviso que só entra em vigor daqui a muitas horas espera
COOLDOWN_CHUVA_MIN = 30   # no máximo um aviso de chuva a cada 30 min
ESTADO_DIAS = 7
MAX_INSCRICOES = 2000

FONTE_POR_ORIGEM = {
    "rainviewer": "radar",
    "cemaden": "cemaden",
    "inpe/cptec": "inpe_raios",
    "inpe": "inpe_raios",
    "cptec": "inpe_raios",
}


def agora_utc() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def ler_iso(valor) -> dt.datetime | None:
    if not isinstance(valor, str) or not valor.strip():
        return None
    texto = valor.strip().replace("Z", "+00:00")
    try:
        data = dt.datetime.fromisoformat(texto)
    except ValueError:
        return None
    if data.tzinfo is None:
        data = data.replace(tzinfo=dt.timezone.utc)
    return data


def fonte_do_evento(evento: dict) -> str:
    if evento.get("tipo") == "inmet":
        return "inmet"
    origem = str(evento.get("origem") or "").strip().lower()
    return FONTE_POR_ORIGEM.get(origem, "radar")


def fonte_fresca(dados: dict, evento: dict, agora: dt.datetime, limite_min: int = FONTE_MAX_MIN) -> bool:
    fontes = dados.get("fontes") or {}
    fonte = fontes.get(fonte_do_evento(evento)) or {}
    if str(fonte.get("estado") or "").strip().lower() != "ok":
        return False
    visto = ler_iso(fonte.get("verificado_em"))
    if visto is None:
        return False
    return (agora - visto) <= dt.timedelta(minutes=limite_min)


def elegivel(evento: dict, agora: dt.datetime) -> bool:
    if evento.get("ativo") is not True:
        return False
    expira = ler_iso(evento.get("expira_em"))
    if expira is None or expira <= agora:
        return False
    detectado = ler_iso(evento.get("detectado_em")) or ler_iso(evento.get("inicio_em"))
    if detectado is None or (agora - detectado) > dt.timedelta(minutes=EVENTO_MAX_MIN):
        return False
    inicio = ler_iso(evento.get("inicio_em"))
    if inicio is not None and inicio > agora + dt.timedelta(hours=INICIO_MAX_H):
        return False
    return True


def prioridade(evento: dict) -> int:
    if evento.get("tipo") == "inmet":
        return {"vermelho": 0, "laranja": 1}.get(str(evento.get("nivel") or "").lower(), 2)
    return 3


def escolher_evento(dados: dict, estado: dict, agora: dt.datetime) -> dict | None:
    enviados = estado.get("enviados") or {}
    ultimo = ler_iso(estado.get("ultimo_envio"))
    candidatos = []
    for evento in dados.get("eventos") or []:
        if not isinstance(evento, dict):
            continue
        ident = str(evento.get("id") or "").strip()
        if not ident or ident in enviados:
            continue
        if not elegivel(evento, agora):
            continue
        if not fonte_fresca(dados, evento, agora):
            continue
        candidatos.append(evento)
    candidatos.sort(
        key=lambda e: (
            prioridade(e),
            -((ler_iso(e.get("detectado_em")) or agora).timestamp()),
        )
    )
    for evento in candidatos:
        if evento.get("tipo") != "inmet" and ultimo is not None:
            if (agora - ultimo) < dt.timedelta(minutes=COOLDOWN_CHUVA_MIN):
                continue
        return evento
    return None


def montar_mensagem(evento: dict) -> dict:
    ident = str(evento.get("id") or "chuvajf")
    if evento.get("tipo") == "inmet":
        titulo = str(evento.get("titulo") or "Aviso meteorológico").strip()
        nivel = str(evento.get("nivel") or "").strip()
        expira = ler_iso(evento.get("expira_em"))
        partes = [titulo]
        if nivel:
            partes.append("nível " + nivel)
        if expira is not None:
            partes.append("até " + expira.astimezone(FUSO_JF).strftime("%d/%m %H:%M"))
        return {
            "title": "Aviso do INMET em Juiz de Fora",
            "body": " · ".join(partes) + ".",
            "url": "/",
            "tag": ident,
        }
    corpo = str(evento.get("titulo") or "Chuva se aproximando de Juiz de Fora").strip()
    return {
        "title": "Chuva chegando em Juiz de Fora",
        "body": corpo,
        "url": "/",
        "tag": ident,
    }


def marcar_enviado(estado: dict, evento: dict, agora: dt.datetime) -> dict:
    enviados = dict(estado.get("enviados") or {})
    enviados[str(evento.get("id"))] = agora.isoformat()
    corte = agora - dt.timedelta(days=ESTADO_DIAS)
    limpos = {}
    for chave, valor in enviados.items():
        quando = ler_iso(valor)
        if quando is None or quando >= corte:
            limpos[chave] = valor
    return {"enviados": limpos, "ultimo_envio": agora.isoformat()}


def _rest(caminho: str, metodo: str = "GET", corpo=None, timeout: int = 15):
    url = f"{SUPABASE_URL}/rest/v1/{caminho}"
    dados = json.dumps(corpo).encode("utf-8") if corpo is not None else None
    pedido = urllib.request.Request(url, data=dados, method=metodo)
    pedido.add_header("apikey", SERVICE_KEY)
    pedido.add_header("Authorization", "Bearer " + SERVICE_KEY)
    pedido.add_header("Content-Type", "application/json")
    pedido.add_header("Accept", "application/json")
    with urllib.request.urlopen(pedido, timeout=timeout) as resposta:
        texto = resposta.read().decode("utf-8", "replace")
    return json.loads(texto) if texto.strip() else None


def carregar_inscricoes() -> list[dict]:
    linhas = _rest("push_inscricoes?select=endpoint,p256dh,auth&ativo=is.true&limit=%d" % MAX_INSCRICOES)
    return [l for l in (linhas or []) if isinstance(l, dict) and l.get("endpoint")]


def carregar_vapid() -> dict | None:
    linhas = _rest("push_config?select=vapid_public,vapid_private,vapid_subject&id=eq.1")
    if not linhas:
        return None
    return linhas[0] if isinstance(linhas[0], dict) else None


def apagar_inscricao(endpoint: str) -> None:
    caminho = "push_inscricoes?endpoint=eq." + urllib.parse.quote(endpoint, safe="")
    _rest(caminho, metodo="DELETE")


def chave_vapid(privada: str):
    """Aceita PEM (como está em push_config) ou base64 DER."""
    from py_vapid import Vapid

    texto = (privada or "").strip()
    if not texto:
        raise ValueError("chave VAPID vazia")
    if "BEGIN" in texto:
        return Vapid.from_pem(texto.encode("utf-8"))
    return Vapid.from_string(texto)


def enviar(inscricoes: list[dict], mensagem: dict, vapid: dict) -> tuple[int, int, list[str]]:
    """Envia para todas as inscrições. Devolve (ok, falhas, endpoints mortos)."""
    from pywebpush import WebPushException, webpush

    corpo = json.dumps(mensagem, ensure_ascii=False)
    chave = chave_vapid(vapid.get("vapid_private") or "")
    assunto = vapid.get("vapid_subject") or "mailto:contatochuvajf@hotmail.com"
    enviados = falhas = 0
    mortos: list[str] = []
    for inscricao in inscricoes:
        info = {
            "endpoint": inscricao["endpoint"],
            "keys": {"p256dh": inscricao.get("p256dh") or "", "auth": inscricao.get("auth") or ""},
        }
        try:
            webpush(
                subscription_info=info,
                data=corpo,
                vapid_private_key=chave,
                vapid_claims={"sub": assunto},
                ttl=3600,
                timeout=15,
            )
            enviados += 1
        except WebPushException as erro:
            codigo = getattr(getattr(erro, "response", None), "status_code", None)
            if codigo in (404, 410):
                mortos.append(inscricao["endpoint"])
            else:
                falhas += 1
        except Exception:
            falhas += 1
    return enviados, falhas, mortos


def main(argv: list[str]) -> int:
    if len(argv) < 3:
        print("uso: enviar_push.py <alertas-v1.json> <push-enviados.json>")
        return 2
    caminho_alertas, caminho_estado = argv[1], argv[2]
    try:
        with open(caminho_alertas, encoding="utf-8") as arquivo:
            dados = json.load(arquivo)
    except (OSError, ValueError):
        print("push: alertas-v1.json ilegivel; nada a fazer")
        return 0

    estado: dict = {}
    try:
        with open(caminho_estado, encoding="utf-8") as arquivo:
            estado = json.load(arquivo) or {}
    except (OSError, ValueError):
        estado = {}

    agora = agora_utc()
    evento = escolher_evento(dados, estado, agora)
    if evento is None:
        # Linha de saúde: prova a cada ciclo que a leitura do banco funciona,
        # mesmo quando não há nada para avisar.
        if not SERVICE_KEY:
            print("push: falta o secret SUPABASE_SERVICE_ROLE; nada a avisar")
            return 0
        try:
            total = len(carregar_inscricoes())
            print("push: canal ok, %d inscricoes, nada novo para avisar" % total)
        except Exception as erro:
            print("push: canal com problema (%s); nada a avisar" % type(erro).__name__)
        return 0
    if not SERVICE_KEY:
        print("push: evento elegivel, mas falta o secret SUPABASE_SERVICE_ROLE")
        return 0

    try:
        inscricoes = carregar_inscricoes()
    except Exception as erro:
        print(f"push: falha ao ler inscricoes ({type(erro).__name__})")
        return 0
    if not inscricoes:
        print("push: evento elegivel, nenhuma inscricao ainda")
        return 0

    try:
        vapid = carregar_vapid()
    except Exception as erro:
        print(f"push: falha ao ler a chave VAPID ({type(erro).__name__})")
        return 0
    if not vapid:
        print("push: chave VAPID ausente")
        return 0

    mensagem = montar_mensagem(evento)
    enviados, falhas, mortos = enviar(inscricoes, mensagem, vapid)

    for endpoint in mortos:
        try:
            apagar_inscricao(endpoint)
        except Exception:
            pass

    print(
        "push: %d enviados, %d falhas, %d inscricoes removidas (de %d)"
        % (enviados, falhas, len(mortos), len(inscricoes))
    )

    if enviados:
        with open(caminho_estado, "w", encoding="utf-8") as arquivo:
            json.dump(marcar_enviado(estado, evento, agora), arquivo, ensure_ascii=False, indent=1)
            arquivo.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
