#!/usr/bin/env python3
"""Espelha as vias interditadas ao vivo de Juiz de Fora (PJF em Alerta, fonte Waze).

O site tenta ler a API da PJF direto do navegador; este arquivo é o plano B
para quando o site deles falha (certificado TLS vencido em 10/12/2026) ou o CORS muda.
Saída: public/vias-ao-vivo.json, publicado na branch "dados" pelo workflow
"Vias interditadas ao vivo (JF)". Atualiza a data só após uma coleta válida.
"""
import json, os, subprocess, time
from datetime import datetime, timezone

FONTE = "https://alerta.pjf.mg.gov.br/api/waze-feed.php?tipo=interditadas"
SAIDA = os.path.join(os.path.dirname(__file__), "..", "public", "vias-ao-vivo.json")


# Tolerância a falhas transitórias da fonte: o robô roda a cada 3 min e o site
# só recusa o espelho depois de 2h parado. Uma falha que se cura em poucos
# minutos não precisa derrubar a execução nem disparar e-mail de "Run failed".
TOLERANCIA_ESPELHO_MIN = 30


def espelho_recente():
    """True se o espelho anterior ainda é fresco (coleta válida há pouco)."""
    try:
        with open(SAIDA, encoding="utf-8") as f:
            d = json.load(f)
        consultado = datetime.fromisoformat(d["consultado_em"])
    except (OSError, ValueError, KeyError, TypeError):
        return False
    idade = datetime.now(timezone.utc) - consultado
    return idade.total_seconds() < TOLERANCIA_ESPELHO_MIN * 60


def baixar():
    for tentativa in range(1, 4):
        cmd = ["curl", "-fsS", "--connect-timeout", "8", "--max-time", "20"]
        r = subprocess.run([*cmd, FONTE], capture_output=True)
        # Mantém o contorno existente, só para o certificado expirado da PJF.
        if r.returncode == 60 and b"certificate has expired" in r.stderr:
            r = subprocess.run([*cmd, "-k", FONTE], capture_output=True)
        if r.returncode:
            motivo = f"curl saiu com código {r.returncode}"
        else:
            try:
                d = json.loads(r.stdout)
            except (json.JSONDecodeError, UnicodeError):
                motivo = "resposta não era JSON válido"
            else:
                if isinstance(d, dict) and isinstance(d.get("alerts"), list):
                    if all(isinstance(a, dict) for a in d["alerts"]):
                        return d
                motivo = "resposta não continha uma lista válida de alertas"
        print(f"Coleta PJF, tentativa {tentativa}/3: {motivo}", flush=True)
        if tentativa < 3:
            time.sleep(5 * tentativa)
    if espelho_recente():
        # Blip transitório: conserva o espelho (ainda fresco) e encerra sem
        # falhar a execução, para não virar notificação de falso alarme.
        print(f"::warning::Coleta da PJF falhou após três tentativas; espelho de menos de {TOLERANCIA_ESPELHO_MIN} min preservado.")
        raise SystemExit(0)
    raise SystemExit("Coleta da PJF falhou após três tentativas e o espelho já passou de "
                     f"{TOLERANCIA_ESPELHO_MIN} min; falhando a execução para avisar.")


def principal():
    d = baixar()
    vias, vistos = [], set()
    for a in d.get("alerts", []):
        if a.get("type") != "ROAD_CLOSED":
            continue
        if a.get("city") and a.get("city") != "Juiz de Fora":
            continue
        loc = a.get("location")
        if not isinstance(loc, dict):
            continue
        lat, lon = loc.get("y"), loc.get("x")
        if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
            continue
        rua = a.get("street")
        rua = (rua.strip() if isinstance(rua, str) else "") or "Via não identificada"
        vid = a.get("uuid")
        if not isinstance(vid, str) or not vid:
            vid = f"{rua}-{lat},{lon}"
        if vid in vistos:
            continue
        vistos.add(vid)
        pub = a.get("pubMillis")
        vias.append({"id": vid, "rua": rua, "lat": lat, "lon": lon, "desde": pub if isinstance(pub, int) else None})
    # Sempre grava com consultado_em fresco: o site recusa espelho parado há mais de 2h,
    # então a data precisa avançar mesmo quando a lista de vias não muda.
    saida = {"vias": vias, "fonte": "PJF em Alerta / Waze", "consultado_em": datetime.now(timezone.utc).isoformat()}
    with open(SAIDA, "w", encoding="utf-8") as f:
        f.write(json.dumps(saida, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    principal()
