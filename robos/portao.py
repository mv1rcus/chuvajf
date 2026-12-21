import argparse
import json
import os
from pathlib import Path
import sys

import common as c
import radar_approach as radar


def main(argv=None):
    parser = argparse.ArgumentParser(description="Portão da varredura e sinal de previsão/radar.")
    parser.add_argument("--aggregate-path", type=Path, help="alertas-v1.json na branch de dados")
    args = parser.parse_args(argv if argv is not None else [])
    forcada = os.environ.get("FORCAR_VARREDURA") == "1"
    aberta, mm_previstos = c.sinal_portao(consultar_previsao=True)
    radar_changed, radar_open = False, False
    radar_event = None
    if args.aggregate_path and not forcada:
        try:
            radar_changed, radar_open = radar.atualizar_aggregate(str(args.aggregate_path))
            with args.aggregate_path.open(encoding="utf-8") as f:
                estado = json.load(f)
            evento_id = estado.get("controle_radar", {}).get("evento_ativo")
            radar_event = next((e for e in estado.get("eventos", []) if e.get("id") == evento_id), None)
        except Exception as erro:
            print("RainViewer: leitura/persistência indisponível:", type(erro).__name__)
    chove = aberta or radar_open
    resultado = "chove=" + str(chove).lower()
    print(resultado)
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as saida:
            saida.write(resultado + "\n")
            saida.write("radar_changed=" + str(radar_changed).lower() + "\n")
    if radar_event and radar_event.get("ativo"):
        print("::notice file=robos/radar_approach.py,line=1,title=ChuvaJF-radar-v1::" +
              json.dumps({k: radar_event.get(k) for k in ("id", "frame_at", "direcao_origem", "direcao_movimento", "eta_min", "intensidade")}, ensure_ascii=False))
    if os.environ.get("GITHUB_ACTIONS") == "true":
        sinal = {
            "verificado_em": c.agora().isoformat(timespec="seconds"),
            "estado": ("indisponivel" if mm_previstos is None else
                       "chuva_prevista" if mm_previstos >= c.LIMIAR_PREVISAO_MM else "abaixo_do_limiar"),
            "mm_proxima_hora": None if mm_previstos is None else round(mm_previstos, 3),
        }
        print("::notice file=robos/portao.py,line=1,title=ChuvaJF-previsao-v1::" + json.dumps(sinal))


if __name__ == "__main__":
    main(sys.argv[1:])
