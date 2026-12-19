import datetime as dt
from email.utils import format_datetime
import pathlib
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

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


def rss(*ids, agora=AGORA):
    links = [f'{bot.INMET}/rss/{i}' if isinstance(i, int) else i for i in ids]
    itens = ''.join(f'<item><link>{link}</link></item>' for link in links)
    return f'<rss><channel><pubDate>{format_datetime(agora)}</pubDate>{itens}</channel></rss>'.encode()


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

    def test_indice_tenta_outra_vez_antes_do_rss(self):
        bruto = b'{"hoje":[],"futuro":[]}'
        with patch.object(bot, 'sleep'), patch.object(bot, 'fetch', side_effect=[URLError('rede'), bruto]) as fetch:
            self.assertEqual(bot.consultar_inmet({}, AGORA), ({}, 'ok'))
        self.assertEqual([chamada.args[0] for chamada in fetch.call_args_list], [bot.INMET + '/ativos'] * 2)

    def test_nao_tenta_contornar_limite_do_inmet(self):
        erro = HTTPError(bot.INMET + '/ativos', 429, None, None, None)
        with patch.object(bot, 'fetch', side_effect=erro) as fetch:
            with self.assertRaises(HTTPError):
                bot.consultar_inmet({}, AGORA)
        self.assertEqual(fetch.call_count, 1)

    def test_fallback_reconhece_so_cap_confirmado_e_nao_marca_como_ok(self):
        futuro = cap(codigo=CODIGO.replace('2026.2.', '2026.3.'), fim='2026-12-19T23:59:00-03:00')
        futuro = futuro.replace(b'2026-12-17T15:01:00-03:00', b'2026-12-18T15:01:00-03:00')
        conteudo = {bot.INMET + '/rss': rss(123, 124, 125, 'https://example.com/outro-cap'),
                    bot.INMET + '/rss/123': cap(), bot.INMET + '/rss/124': futuro,
                    bot.INMET + '/rss/125': cap(codigo=CODIGO.replace('2026.2.', '2026.4.'),
                                                municipios='São Paulo - SP (3550308)')}
        def pedido(url, *_, **__):
            if url.endswith('/ativos'):
                raise URLError('rede')
            return conteudo[url]
        estado = estado_vazio()
        with patch.object(bot, 'sleep'), patch.object(bot, 'fetch', side_effect=pedido):
            bot.processar_inmet(estado, AGORA)
        self.assertEqual(estado['fontes']['inmet']['estado'], 'parcial')
        self.assertEqual({evento['fonte_url'].rsplit('/', 1)[-1] for evento in estado['eventos']}, {'123', '124'})
        self.assertTrue(any(bot.data(e['inicio_em']) > AGORA for e in estado['eventos']))

    def test_rss_antigo_nao_valida_nem_substitui_registro(self):
        with patch.object(bot, 'fetch', return_value=rss(123, agora=AGORA - dt.timedelta(hours=2))) as fetch:
            with self.assertRaises(ValueError):
                bot.consultar_rss({}, AGORA)
        self.assertEqual(fetch.call_count, 1)

    def test_revisao_expirada_ou_cancelada_nao_reativa_alerta_antigo(self):
        for nova in (cap(codigo=CODIGO[:-1]+'2', tipo='Cancel'),
                     cap(codigo=CODIGO[:-1]+'2', fim='2026-12-17T17:30:00-03:00'),
                     URLError('rede')):
            conteudo = {bot.INMET + '/rss': rss(123, 124), bot.INMET + '/rss/123': cap(),
                        bot.INMET + '/rss/124': nova}
            def pedido(url, *_, **__):
                resultado = conteudo[url]
                if isinstance(resultado, Exception):
                    raise resultado
                return resultado
            with patch.object(bot, 'fetch', side_effect=pedido):
                self.assertEqual(bot.consultar_rss({}, AGORA), ({}, 'parcial'))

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
