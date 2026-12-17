import datetime as dt
import pathlib
import tempfile
import unittest
from unittest.mock import patch

import alertas_met as bot

AGORA = dt.datetime(2026, 12, 17, 22, tzinfo=dt.timezone.utc)
CODIGO = 'urn:oid:2.49.0.0.76.0.2026.2.1'
AVISO = {'codigo': CODIGO, 'id': 123, 'geocodes': '3136702', 'id_severidade': 7}


def cap(*, codigo=CODIGO, municipios='Juiz de Fora - MG (3136702)', severidade='Severe',
        status='Actual', tipo='Alert', fim='2026-12-17T23:59:00-03:00'):
    return f'''<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
      <identifier>{codigo}</identifier><sent>2026-12-17T15:00:00-03:00</sent>
      <status>{status}</status><msgType>{tipo}</msgType><scope>Public</scope>
      <info><language>pt-BR</language><event>Tempestade</event>
        <severity>{severidade}</severity><onset>2026-12-17T15:01:00-03:00</onset>
        <expires>{fim}</expires><parameter><valueName>Municipios</valueName>
          <value>{municipios}</value></parameter>
      </info></alert>'''.encode()


def estado_vazio():
    with tempfile.TemporaryDirectory() as tmp:
        return bot.carregar(pathlib.Path(tmp) / 'nao-existe.json')


class TestAlertasMet(unittest.TestCase):
    def test_cap_oficial_para_jf_com_validade(self):
        evento = bot.parse_cap(cap(), AVISO, AGORA)
        self.assertEqual(evento['cobertura'], 'juiz_de_fora')
        self.assertEqual(evento['nivel'], 'laranja')
        self.assertEqual(evento['expira_em'], '2026-12-18T02:59:00+00:00')
        self.assertEqual(evento['municipios_regiao'], [{'ibge': '3136702', 'nome': 'Juiz de Fora'}])

    def test_regiao_e_mg_so_com_municipios_confirmados(self):
        for area, esperado in [('Matias Barbosa - MG (3140803)', 'regiao_imediata'),
                                ('Uberlândia - MG (3170206)', 'mg_fora_da_regiao'),
                                ('São Paulo - SP (3550308)', None)]:
            evento = bot.parse_cap(cap(municipios=area), AVISO, AGORA)
            self.assertEqual(evento and evento['cobertura'], esperado)
        amarelo = bot.parse_cap(cap(municipios='Uberlândia - MG (3170206)', severidade='Moderate'), AVISO, AGORA)
        self.assertIsNone(amarelo)

    def test_nao_processa_cancelamento_teste_ou_vencido(self):
        for opcoes in [{'status': 'Test'}, {'tipo': 'Cancel'}, {'fim': '2026-12-17T17:30:00-03:00'}]:
            self.assertIsNone(bot.parse_cap(cap(**opcoes), AVISO, AGORA))

    def test_identificador_divergente_e_validade_sem_fuso(self):
        for opcoes in [{'codigo': CODIGO + '0'}, {'fim': '2026-12-17T23:59:00'}]:
            with self.assertRaises(ValueError):
                bot.parse_cap(cap(**opcoes), AVISO, AGORA)

    def test_mesmo_id_em_revisao_e_indice_deduplicado(self):
        codigo2 = CODIGO[:-1] + '2'
        aviso2 = {**AVISO, 'codigo': codigo2, 'id': 124}
        itens = bot.localizar_indice({'hoje': [AVISO, aviso2], 'futuro': [AVISO]})
        self.assertEqual(len(itens), 1)
        chave, item2 = next(iter(itens.items()))
        with patch.object(bot, 'fetch', return_value=cap()):
            _, primeira = bot.aviso_atual((chave, (1, AVISO)), {}, AGORA)
        with patch.object(bot, 'fetch', return_value=cap(codigo=codigo2, severidade='Extreme')):
            _, segunda = bot.aviso_atual((chave, item2), {chave: primeira}, AGORA + dt.timedelta(minutes=10))
        self.assertEqual(primeira['id'], segunda['id'])
        self.assertEqual(primeira['detectado_em'], segunda['detectado_em'])
        self.assertEqual(segunda['nivel'], 'vermelho')
        with patch.object(bot, 'fetch', side_effect=AssertionError('não deve repetir solicitação')):
            self.assertEqual(bot.aviso_atual((chave, item2), {chave: segunda}, AGORA)[1], segunda)

    def test_falha_indice_preserva_evento_e_remocao_pelo_indice_desativa(self):
        estado = estado_vazio()
        registro = {'id': 'inmet:1', 'tipo': 'inmet', 'expira_em': '2026-12-18T05:00:00+00:00', 'ativo': True}
        bot.processar_inmet(estado, AGORA, lambda *_: ({registro['id']: registro}, 'ok'))
        def falha(*_):
            raise OSError('fonte fora')
        bot.processar_inmet(estado, AGORA, falha)
        self.assertEqual(estado['fontes']['inmet']['estado'], 'indisponivel')
        self.assertEqual(estado['eventos'], [registro])
        bot.processar_inmet(estado, AGORA, lambda *_: ({}, 'ok'))
        self.assertFalse(estado['eventos'][0]['ativo'])

    def test_previsao_indisponivel_nao_abre_episodio(self):
        estado = estado_vazio()
        for mm in [None, 0.19, float('nan'), float('inf'), True]:
            bot.atualizar_chuva(estado, mm, AGORA)
            self.assertEqual(estado['eventos'], [])

    def test_uma_previsao_por_episodio_com_rearme_de_30_minutos(self):
        estado = estado_vazio()
        def rodar(minutos, mm):
            bot.atualizar_chuva(estado, mm, AGORA + dt.timedelta(minutes=minutos))
        rodar(0, 0.20)
        primeiro = estado['eventos'][0]['id']
        rodar(10, 0.45)
        rodar(20, 0)
        self.assertFalse(estado['eventos'][0]['ativo'])
        rodar(50, None)  # não conta como leitura seca
        rodar(60, 0)
        rodar(70, 0.3)
        self.assertEqual(estado['eventos'][0]['id'], primeiro)
        rodar(80, 0)
        rodar(110, 0)
        self.assertEqual(estado['eventos'], [])
        rodar(120, 1)
        self.assertNotEqual(estado['eventos'][0]['id'], primeiro)


if __name__ == '__main__':
    unittest.main()
