import datetime as dt
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import enviar_push as ep  # noqa: E402

AGORA = dt.datetime(2026, 12, 28, 21, 0, tzinfo=dt.timezone.utc)


def fontes(radar_min=2, inmet_min=3, estado="ok"):
    def ts(minutos):
        return (AGORA - dt.timedelta(minutes=minutos)).isoformat()

    return {
        "chuva": {"estado": "ok", "verificado_em": ts(1)},
        "inmet": {"estado": estado, "verificado_em": ts(inmet_min)},
        "cemaden": {"estado": "ok", "verificado_em": ts(1)},
        "inpe_raios": {"estado": "ok", "verificado_em": ts(1)},
        "radar": {"estado": "ok", "verificado_em": ts(radar_min)},
    }


def evento_chuva(ident="chuva-radar:2026-12-28T23:30:00Z", origem="RainViewer", detectado_min=5, expira_min=60):
    return {
        "id": ident,
        "tipo": "chuva_aproximando",
        "origem": origem,
        "cobertura": "juiz_de_fora",
        "titulo": "Chuva moderada se aproximando de Juiz de Fora",
        "detectado_em": (AGORA - dt.timedelta(minutes=detectado_min)).isoformat(),
        "inicio_em": (AGORA - dt.timedelta(minutes=detectado_min)).isoformat(),
        "expira_em": (AGORA + dt.timedelta(minutes=expira_min)).isoformat(),
        "ativo": True,
    }


def evento_inmet(ident="inmet:urn:oid:2.49.0.0.76.0.2026.1", nivel="vermelho", detectado_min=5):
    return {
        "id": ident,
        "tipo": "inmet",
        "origem": "INMET",
        "cobertura": "juiz_de_fora",
        "titulo": "Tempestade",
        "nivel": nivel,
        "detectado_em": (AGORA - dt.timedelta(minutes=detectado_min)).isoformat(),
        "inicio_em": (AGORA - dt.timedelta(minutes=detectado_min)).isoformat(),
        "expira_em": (AGORA + dt.timedelta(hours=6)).isoformat(),
        "ativo": True,
    }


def dados(*eventos, **kwargs):
    return {"versao": 1, "fontes": fontes(**kwargs), "eventos": list(eventos)}


class TestLerIso(unittest.TestCase):
    def test_formatos(self):
        self.assertEqual(ep.ler_iso("2026-12-28T23:30:00Z").tzinfo, dt.timezone.utc)
        self.assertEqual(ep.ler_iso("2026-12-28T20:30:00-03:00").hour, 20)
        self.assertIsNone(ep.ler_iso(None))
        self.assertIsNone(ep.ler_iso("ontem"))
        self.assertIsNone(ep.ler_iso(""))


class TestFonteFresca(unittest.TestCase):
    def test_fonte_recente(self):
        self.assertTrue(ep.fonte_fresca(dados(**{"radar_min": 2}), evento_chuva(), AGORA))

    def test_fonte_atrasada(self):
        self.assertFalse(ep.fonte_fresca(dados(**{"radar_min": 50}), evento_chuva(), AGORA))

    def test_fonte_indisponivel(self):
        self.assertFalse(ep.fonte_fresca(dados(estado="indisponivel"), evento_inmet(), AGORA))

    def test_origem_cemaden_usa_a_propria_fonte(self):
        ev = evento_chuva(origem="Cemaden")
        self.assertEqual(ep.fonte_do_evento(ev), "cemaden")

    def test_origem_desconhecida_cai_no_radar(self):
        self.assertEqual(ep.fonte_do_evento(evento_chuva(origem="Qualquer")), "radar")


class TestElegivel(unittest.TestCase):
    def test_evento_normal(self):
        self.assertTrue(ep.elegivel(evento_chuva(), AGORA))

    def test_inativo(self):
        ev = evento_chuva()
        ev["ativo"] = False
        self.assertFalse(ep.elegivel(ev, AGORA))

    def test_vencido(self):
        self.assertFalse(ep.elegivel(evento_chuva(expira_min=-1), AGORA))

    def test_evento_antigo(self):
        self.assertFalse(ep.elegivel(evento_chuva(detectado_min=200), AGORA))

    def test_aviso_que_comeca_muito_depois(self):
        ev = evento_inmet()
        ev["inicio_em"] = (AGORA + dt.timedelta(hours=5)).isoformat()
        self.assertFalse(ep.elegivel(ev, AGORA))


class TestEscolherEvento(unittest.TestCase):
    def test_sem_eventos(self):
        self.assertIsNone(ep.escolher_evento(dados(), {}, AGORA))

    def test_escolhe_chuva(self):
        ev = evento_chuva()
        escolhido = ep.escolher_evento(dados(ev), {}, AGORA)
        self.assertEqual(escolhido["id"], ev["id"])

    def test_nao_repete_id(self):
        ev = evento_chuva()
        estado = {"enviados": {ev["id"]: AGORA.isoformat()}}
        self.assertIsNone(ep.escolher_evento(dados(ev), estado, AGORA))

    def test_inmet_vem_antes_da_chuva(self):
        ev_chuva = evento_chuva()
        ev_inmet = evento_inmet()
        escolhido = ep.escolher_evento(dados(ev_chuva, ev_inmet), {}, AGORA)
        self.assertEqual(escolhido["id"], ev_inmet["id"])

    def test_vermelho_antes_de_amarelo(self):
        amarelo = evento_inmet(ident="inmet:amarelo", nivel="amarelo")
        vermelho = evento_inmet(ident="inmet:vermelho", nivel="vermelho")
        escolhido = ep.escolher_evento(dados(amarelo, vermelho), {}, AGORA)
        self.assertEqual(escolhido["id"], "inmet:vermelho")

    def test_cooldown_bloqueia_chuva(self):
        estado = {"ultimo_envio": (AGORA - dt.timedelta(minutes=10)).isoformat()}
        self.assertIsNone(ep.escolher_evento(dados(evento_chuva()), estado, AGORA))

    def test_cooldown_liberado_depois_de_30_min(self):
        estado = {"ultimo_envio": (AGORA - dt.timedelta(minutes=31)).isoformat()}
        self.assertIsNotNone(ep.escolher_evento(dados(evento_chuva()), estado, AGORA))

    def test_cooldown_nao_segura_inmet(self):
        estado = {"ultimo_envio": (AGORA - dt.timedelta(minutes=5)).isoformat()}
        escolhido = ep.escolher_evento(dados(evento_inmet()), estado, AGORA)
        self.assertEqual(escolhido["id"], "inmet:urn:oid:2.49.0.0.76.0.2026.1")

    def test_fonte_atrasada_nao_avisa(self):
        self.assertIsNone(ep.escolher_evento(dados(evento_chuva(), radar_min=90), {}, AGORA))


class TestMensagem(unittest.TestCase):
    def test_chuva(self):
        msg = ep.montar_mensagem(evento_chuva())
        self.assertEqual(msg["title"], "Chuva chegando em Juiz de Fora")
        self.assertIn("Chuva moderada", msg["body"])
        self.assertEqual(msg["url"], "/")
        self.assertEqual(msg["tag"], "chuva-radar:2026-12-28T23:30:00Z")

    def test_inmet_tem_nivel_e_horario_local(self):
        msg = ep.montar_mensagem(evento_inmet())
        self.assertEqual(msg["title"], "Aviso do INMET em Juiz de Fora")
        self.assertIn("Tempestade", msg["body"])
        self.assertIn("vermelho", msg["body"])
        self.assertIn("29/12 00:00", msg["body"])

    def test_json_serializavel(self):
        json.dumps(ep.montar_mensagem(evento_inmet()), ensure_ascii=False)


class TestEstado(unittest.TestCase):
    def test_marca_e_poda(self):
        antigo = (AGORA - dt.timedelta(days=10)).isoformat()
        estado = {"enviados": {"velho": antigo}, "ultimo_envio": antigo}
        novo = ep.marcar_enviado(estado, evento_chuva(), AGORA)
        self.assertIn("chuva-radar:2026-12-28T23:30:00Z", novo["enviados"])
        self.assertNotIn("velho", novo["enviados"])
        self.assertEqual(novo["ultimo_envio"], AGORA.isoformat())

    def test_estado_sem_chaves(self):
        novo = ep.marcar_enviado({}, evento_inmet(), AGORA)
        self.assertEqual(len(novo["enviados"]), 1)


if __name__ == "__main__":
    unittest.main()
