import datetime as dt
import json
from email.utils import format_datetime
import pathlib
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

import alertas_met as bot
import chuva_sentinelas as cs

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

    def test_fallback_rss_retries_once_after_transport_error(self):
        chamadas_rss = 0
        conteudo = {bot.INMET + '/rss': rss(123), bot.INMET + '/rss/123': cap()}

        def pedido(url, *_, **__):
            nonlocal chamadas_rss
            if url.endswith('/ativos'):
                raise URLError('rede')
            if url == bot.INMET + '/rss':
                chamadas_rss += 1
                if chamadas_rss == 1:
                    raise URLError(TimeoutError('timed out'))
            return conteudo[url]

        estado = estado_vazio()
        with patch.object(bot, 'sleep') as pausa, patch.object(bot, 'fetch', side_effect=pedido):
            bot.processar_inmet(estado, AGORA)
        self.assertEqual(estado['fontes']['inmet']['estado'], 'parcial')
        self.assertEqual(chamadas_rss, 2)
        self.assertEqual(pausa.call_count, 2)
        self.assertEqual([e['fonte_url'].rsplit('/', 1)[-1] for e in estado['eventos']], ['123'])

    def test_fallback_rss_nao_tenta_novamente_http_429(self):
        chamadas_rss = 0

        def pedido(url, *_, **__):
            nonlocal chamadas_rss
            if url.endswith('/ativos'):
                raise URLError('rede')
            if url == bot.INMET + '/rss':
                chamadas_rss += 1
                raise HTTPError(url, 429, 'rate limit', None, None)
            raise AssertionError('não deveria buscar CAP depois do HTTP 429')

        with patch.object(bot, 'sleep'), patch.object(bot, 'fetch', side_effect=pedido):
            with self.assertRaises(HTTPError):
                bot.consultar_inmet({}, AGORA)
        self.assertEqual(chamadas_rss, 1)

    def test_resumo_erro_expoe_causa_sem_imprimir_url(self):
        erro = URLError(TimeoutError('timed out'))
        self.assertEqual(bot.resumo_erro(erro), 'URLError (TimeoutError: timed out)')
        detalhe = bot.resumo_erro(URLError('falha em https://example.invalid/path?token=fake'))
        self.assertNotIn('example.invalid', detalhe)
        self.assertNotIn('fake', detalhe)
        http = HTTPError('https://inmet.example/avisos', 429, 'rate limit', None, None)
        self.assertEqual(bot.resumo_erro(http), 'HTTPError HTTP 429')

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


T = dt.datetime(2026, 12, 21, 18, tzinfo=dt.timezone.utc)


def depois(minutos):
    return T + dt.timedelta(minutes=minutos)


def estacao(id='3577', minutos=-10, ultimo=0, **campos):
    return dict(dict(idestacao=int(id), codibge=3136702, tipoestacao=1, status=0,
                     nomeestacao=f'Estação {id}', ultimovalor=ultimo, acc1hr='-',
                     datahoraUltimovalor=depois(minutos).strftime('%d/%m/%y %H:%M')), **campos)


def estado():
    return {'versao': 1, 'fontes': {}, 'eventos': []}


def celula(t, lat=-21.77, lon=-43.56, count=4):
    return {'geometry': {'type': 'Polygon', 'coordinates': [[
        [lon, lat], [lon + 0.01, lat], [lon + 0.01, lat + 0.01], [lon, lat + 0.01], [lon, lat]]]},
        'properties': {'timestamp': t.strftime('%Y-%m-%d %H:%M:%S'), 'count': count}}


def radar(quando=T):
    return dict(id=f'chuva-radar:{cs.stamp(quando)}', tipo='chuva_aproximando', origem='RainViewer',
                cobertura='juiz_de_fora', titulo='Chuva aproximando', detectado_em=cs.stamp(quando),
                inicio_em=cs.stamp(quando), expira_em=cs.stamp(quando + dt.timedelta(minutes=40)),
                fonte_url='https://www.rainviewer.com/', ativo=True, frame_at=cs.stamp(quando),
                direcao_origem='E')


class Sentinelas(unittest.TestCase):
    def test_cemaden_so_estacoes_jf_guiadas_por_coordenadas_validas(self):
        bons = [estacao('3577'), estacao('3572', -20, '0,8')]
        ruins = [estacao('3574', -90), estacao('13599', 2), estacao('3596', 0, 'nan'),
                 estacao('3602', -10, 9, codibge=9999999), estacao('3603', -10, 2, status=1),
                 estacao('3604', -10, 3, tipoestacao=2), estacao('1111', -10, 2), None]
        lidas = cs.parse_cemaden(bons + ruins + [estacao('3572', -21, 1.2)], T)
        self.assertEqual([e.id for e in lidas], ['3577', '3572'])
        self.assertTrue(lidas[0].central)
        self.assertAlmostEqual(lidas[1].ultimo_mm, 0.8)
        self.assertEqual(cs.setor(lidas[1].rumo), 'W')
        with self.assertRaises(ValueError):
            cs.parse_cemaden(ruins, T)

    def test_sentinela_em_lados_distintos_e_somente_centro_seco_verificado(self):
        itens = [estacao('3572', -12, 1), estacao('3574', -12, 1.8), estacao('3577', -10)]
        lidas = cs.parse_cemaden(itens, T)
        self.assertEqual(cs.sentinela(lidas, 270, T).id, '3572')
        self.assertEqual(cs.sentinela(lidas, 90, T).id, '3574')
        self.assertIsNone(cs.sentinela(lidas, 0, T))
        self.assertIsNone(cs.sentinela(lidas, None, T))
        self.assertIsNone(cs.sentinela(lidas[:2], 90, T))
        self.assertIsNone(cs.sentinela(cs.parse_cemaden(itens[:2] + [estacao('3577', -13)], T), 90, T))
        molhado = cs.parse_cemaden(itens[:2] + [estacao('3577', -10, 0.2)], T)
        self.assertIsNone(cs.sentinela(molhado, 90, T))

    def test_direcao_do_radar_precede_vento_e_fonte_fica_explicita(self):
        s = estado()
        cs.publicar_aproximacao(s, radar(depois(-10)), T)
        self.assertEqual(cs.direcao(s, None, None, 270, T), (90, 'RainViewer'))
        self.assertEqual(cs.direcao(s, None, None, 270, depois(22)), (270, 'vento estimado (Open-Meteo)'))
        self.assertEqual(cs.direcao(s, depois(15), (20, 5, 70, 250), 270, depois(22)), (70, 'INPE/CPTEC'))

    def test_inpe_aproximando_recuando_de_lado_e_parado(self):
        c = cs.Celula
        pacote = cs.movimento_raios([c(-25, 1, 4)], [c(-21, 1.5, 7)])
        dist, n, origem, mov = pacote
        self.assertAlmostEqual(dist, 21.1, places=1)
        self.assertEqual((n, cs.setor(origem), cs.setor(mov)), (7, 'W', 'E'))
        for antes, depois_ in [([c(-20, 1, 4)], [c(-25, 1, 7)]),
                                ([c(-25, 1, 4)], [c(-25, 1, 7)]),
                                ([c(-25, 18, 4)], [c(-21, 18, 7)]),
                                ([c(-48, 0, 4)], [c(-45, 0, 7)]),
                                ([c(-21, 0, 4)], [c(-4, 0, 7)])]:
            self.assertIsNone(cs.movimento_raios(antes, depois_))

    def test_inpe_so_dois_quadros_consecutivos_e_modelo_correto(self):
        def frame(url):
            for minutos, lon in [(-10, -43.56), (-15, -43.60)]:
                if url == cs.url_raios(depois(minutos)):
                    return {'type': 'FeatureCollection', 'features': [celula(depois(minutos), lon=lon)]}
            raise HTTPError(url, 404, '', None, None)
        with patch.object(cs, 'baixar_json', side_effect=frame):
            mov, t, url = cs.coletar_raios(T)
        self.assertIsNotNone(mov)
        self.assertEqual(t, depois(-10))
        self.assertEqual(url, cs.url_raios(depois(-10)))
        with self.assertRaises(ValueError):
            cs.parse_raios({'type': 'FeatureCollection', 'features': [celula(T)]}, depois(-5))

        def sem_par(url):
            if url == cs.url_raios(depois(-10)):
                return frame(url)
            raise HTTPError(url, 404, '', None, None)

        with patch.object(cs, 'baixar_json', side_effect=sem_par):
            with self.assertRaises(ValueError):
                cs.coletar_raios(T)

    def test_vento_calmo_vencido_e_validado(self):
        atual = {'current': {'time': '2026-12-21T17:50', 'wind_speed_10m': 8, 'wind_direction_10m': 110}}
        self.assertEqual(cs.parse_vento(atual, T), 110)
        self.assertIsNone(cs.parse_vento(atual, depois(25)))
        atual['current']['wind_speed_10m'] = 2
        self.assertIsNone(cs.parse_vento(atual, T))

    def test_deduplica_transacao_entre_tres_origens(self):
        s = estado()
        lidas = cs.parse_cemaden([estacao('3574', -12, 1), estacao('3577', -10)], T)
        cs.integrar(s, T, lidas, None, 90)
        (primeiro,) = s['eventos']
        self.assertEqual((primeiro['origem'], primeiro['direcao_origem']), ('Cemaden', 'E'))
        self.assertEqual(cs.publicar_aproximacao(s, radar(depois(5)), depois(6)), primeiro['id'])
        cs.integrar(s, depois(10), None, ((12, 3, 80, 270), T, cs.url_raios(T)), None)
        self.assertEqual(s['eventos'], [primeiro])
        controle = s['controle_aproximacao']
        self.assertEqual(controle['episodio']['fontes'], ['Cemaden', 'RainViewer', 'INPE/CPTEC'])
        self.assertEqual(controle['episodio']['ultima_evidencia_em'], cs.stamp(depois(5)))
        self.assertEqual(controle['direcao_radar']['rumo'], 'E')
        self.assertEqual(set(s['placar_chuva']['por_evento']), {primeiro['id']})
        cs.integrar(s, depois(32), None, None, None)
        self.assertFalse(primeiro['ativo'])
        self.assertNotEqual(cs.publicar_aproximacao(s, radar(depois(51)), depois(52)), primeiro['id'])
        self.assertEqual(len(s['placar_chuva']['por_evento']), 2)

    def test_inpe_independente_de_cemaden_e_rejeita_chuva_ja_no_centro(self):
        inpe = ((16, 13, 270, 90), depois(-10), cs.url_raios(depois(-10)))
        s = estado()
        cs.integrar(s, T, None, inpe, None)
        (evento,) = s['eventos']
        self.assertEqual((evento['origem'], evento['fonte'], evento['descargas']), ('INPE/CPTEC', 'inpe_raios', 13))
        self.assertEqual(s['fontes']['cemaden']['estado'], 'indisponivel')
        s = estado()
        cs.integrar(s, T, cs.parse_cemaden([estacao('3577', -10, 1)], T), inpe, None)
        self.assertEqual(s['eventos'], [])

    def test_contrato_radar_minimo_tem_validade_e_placar_imediato(self):
        s = estado()
        candidato = radar(depois(-10))
        for campo in ('inicio_em', 'expira_em', 'fonte_url'):
            del candidato[campo]
        cs.publicar_aproximacao(s, candidato, T)
        (e,) = s['eventos']
        self.assertEqual(e['expira_em'], cs.stamp(depois(25)))
        self.assertEqual(e['fonte'], 'radar')
        self.assertEqual(e['inicio_em'], candidato['detectado_em'])
        self.assertEqual(s['placar_chuva']['totais']['pendente'], 1)
        self.assertNotIn('expira_em', candidato)

    def test_placar_so_conta_chuva_medida_dentro_da_janela_posterior(self):
        s = estado()
        chave = cs.publicar_aproximacao(s, radar(), T)
        for t in (5, 63):
            lidas = cs.parse_cemaden([estacao('3577', t, 1.2)], depois(t))
            cs.atualizar_placar(s, lidas, depois(t))
            self.assertEqual(s['placar_chuva']['por_evento'][chave]['resultado'], 'pendente')
        lidas = cs.parse_cemaden([estacao('3577', 52, 1.4)], depois(68))
        cs.atualizar_placar(s, lidas, depois(68))
        r = s['placar_chuva']['por_evento'][chave]
        self.assertEqual((r['resultado'], r['mm'], r['central']), ('chuva_medida', 1.4, True))
        self.assertEqual(s['placar_chuva']['totais']['chuva_medida'], 1)
        cs.atualizar_placar(s, None, T + dt.timedelta(days=91))
        self.assertEqual(s['placar_chuva']['por_evento'], {})

    def test_placar_seco_exige_janela_ampla_e_cobertura_e_falha_e_inconclusiva(self):
        for minutos, previsto in [(range(8, 70, 10), 'sem_chuva_medida'),
                                   (range(8, 70, 20), 'inconclusivo'),
                                   ((), 'inconclusivo')]:
            s = estado()
            chave = cs.publicar_aproximacao(s, radar(), T)
            for t in minutos:
                lidas = cs.parse_cemaden([estacao(i, t) for i in ('3577', '3572', '3574', '3597', '3603', '3606')], depois(t))
                cs.atualizar_placar(s, lidas, depois(t))
            cs.atualizar_placar(s, None, depois(105))
            self.assertEqual(s['placar_chuva']['por_evento'][chave]['resultado'], previsto)

    def test_falha_uma_fonte_nao_impede_coleta_das_outras(self):
        with (patch.object(cs, 'coletar_cemaden', side_effect=URLError('offline')),
              patch.object(cs, 'coletar_raios', return_value=(None, T, cs.url_raios(T))),
              patch.object(cs, 'coletar_vento', return_value=20)):
            lidas = cs.coletar(T)
        self.assertIsNone(lidas[0])
        self.assertEqual(lidas[1][1], T)
        self.assertEqual(lidas[2], 20)

    def test_gravacao_do_agregado_preserva_formato_e_outros_eventos(self):
        lidas = cs.parse_cemaden([estacao('3572', -10, 0.8), estacao('3577', -8)], T)
        with tempfile.TemporaryDirectory() as tmp:
            arquivo = pathlib.Path(tmp) / 'alertas-v1.json'
            with (patch('sys.argv', ['bot.py', str(arquivo)]),
                  patch.object(bot.common, 'agora', return_value=T),
                  patch.object(bot.common, 'sinal_portao', return_value=(True, 0.5)),
                  patch.object(bot, 'processar_inmet'),
                  patch.object(cs, 'coletar', return_value=[lidas, None, 270])):
                # Simula publicação ao arquivo de estado real, com os coletores externos isolados.
                arquivo.write_text(json.dumps(dict(versao=1, fontes={'chuva': {}, 'inmet': {'estado': 'ok'}},
                                                   eventos=[], controle_chuva={'seco_desde': None})))
                bot.main()
            salvo = bot.carregar(arquivo)
        self.assertEqual(salvo['versao'], 1)
        self.assertEqual({e['tipo'] for e in salvo['eventos']}, {'chuva_prevista', 'chuva_aproximando'})
        self.assertEqual(salvo['placar_chuva']['totais']['pendente'], 1)


if __name__ == '__main__':
    unittest.main()
