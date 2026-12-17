"""Sinal público e versionado de chuva prevista e avisos do INMET."""
import argparse
import datetime as dt
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
import re
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET

import common

INMET = 'https://apiprevmet3.inmet.gov.br/avisos'
UA = 'ChuvaJF-alertas/1.0 (+https://github.com/mv1rcus/chuvajf)'
NS = '{urn:oasis:names:tc:emergency:cap:1.2}'
JF = '3136702'
# Região Geográfica Imediata de Juiz de Fora (IBGE 310027).
REGIAO = set('3102803 3103306 3103603 3106101 3106804 3107208 3107505 3115904 '
             '3116209 3119609 3125002 3127388 3136702 3138500 3138609 3140803 '
             '3145406 3145703 3146602 3147808 3149408 3150109 3155405 3155900 '
             '3157278 3158607 3159308 3160702 3167509'.split())
NIVEIS = {'Minor': 'baixo', 'Moderate': 'amarelo', 'Severe': 'laranja', 'Extreme': 'vermelho'}
SEVEROS = {'laranja', 'vermelho'}
INMET_CORES = {'7', '8'}
RETENCAO = dt.timedelta(days=7)
FRESCOR = dt.timedelta(minutes=25)
PAUSA = dt.timedelta(minutes=30)
UTC = dt.timezone.utc


def stamp(t):
    return t.astimezone(UTC).isoformat(timespec='seconds')


def data(valor):
    t = dt.datetime.fromisoformat(valor)
    if t.tzinfo is None:
        raise ValueError('data sem fuso')
    return t


def fetch(url, limite=8 * 1024 * 1024):
    with urlopen(Request(url, headers={'User-Agent': UA}), timeout=12) as resposta:
        if resposta.url != url:
            raise ValueError('redirecionamento inesperado')
        bruto = resposta.read(limite + 1)
    if len(bruto) > limite:
        raise ValueError('resposta acima do limite')
    return bruto


def cobertura(codigos):
    if JF in codigos:
        return 'juiz_de_fora'
    if codigos & REGIAO:
        return 'regiao_imediata'
    if any(c.startswith('31') for c in codigos):
        return 'mg_fora_da_regiao'
    return None


def localizar_indice(indice):
    """Seleciona a maior revisão de cada aviso, antes dos filtros de área/validade."""
    atuais = {}
    for chave in ('hoje', 'futuro'):
        if not isinstance(indice.get(chave), list):
            raise ValueError('listas do INMET ausentes')
        for aviso in indice[chave]:
            codigo = str(aviso['codigo'])
            m = re.fullmatch(r'(urn:oid:2\.49\.0\.0\.76\.0\.\d{4}\.\d+)\.(\d+)', codigo)
            if not m or not re.fullmatch(r'\d+', str(aviso['id'])):
                raise ValueError('identificador INMET fora do formato')
            id_, rev = 'inmet:' + m[1], int(m[2])
            if id_ not in atuais or rev > atuais[id_][0]:
                atuais[id_] = (rev, aviso)
    return atuais


def parse_cap(bruto, aviso, agora):
    if b'<!DOCTYPE' in bruto.upper():
        raise ValueError('CAP tem DTD')
    raiz = ET.fromstring(bruto)
    if raiz.tag != NS + 'alert' or raiz.findtext(NS + 'identifier') != aviso['codigo']:
        raise ValueError('CAP não corresponde ao índice')
    if (raiz.findtext(NS + 'status') != 'Actual' or raiz.findtext(NS + 'scope') != 'Public'
            or raiz.findtext(NS + 'msgType') not in ('Alert', 'Update')):
        return None
    infos = raiz.findall(NS + 'info')
    info = next((i for i in infos if i.findtext(NS + 'language') == 'pt-BR'), None)
    if info is None:
        raise ValueError('CAP sem bloco pt-BR')
    inicio = data(info.findtext(NS + 'onset') or info.findtext(NS + 'effective'))
    fim = data(info.findtext(NS + 'expires'))
    publicado = data(raiz.findtext(NS + 'sent'))
    if fim <= inicio:
        raise ValueError('validade invertida')
    if fim <= agora:
        return None
    municipio_texto = next((p.findtext(NS + 'value', '') for p in info.findall(NS + 'parameter')
                            if p.findtext(NS + 'valueName') == 'Municipios'), '')
    mg = {cod: nome.strip() for nome, cod in re.findall(r'(?:^|,)\s*([^,]+?)\s+-\s+MG\s*\((31\d{5})\)', municipio_texto)}
    area = cobertura(mg.keys())
    severidade = info.findtext(NS + 'severity')
    nivel = NIVEIS.get(severidade, 'desconhecido')
    if not municipio_texto:
        raise ValueError('CAP sem lista de municípios')
    if not area or (area == 'mg_fora_da_regiao' and nivel not in SEVEROS):
        return None
    locais = sorted((cod, nome) for cod, nome in mg.items() if cod in REGIAO)
    titulo = info.findtext(NS + 'event', '').strip()
    if not titulo:
        raise ValueError('CAP sem título')
    return {
        'tipo': 'inmet', 'origem': 'INMET', 'cobertura': area, 'titulo': titulo[:120],
        'nivel': nivel, 'severidade_cap': severidade, 'publicado_em': stamp(publicado),
        'inicio_em': stamp(inicio), 'expira_em': stamp(fim),
        'fonte_url': 'https://avisos.inmet.gov.br/' + str(aviso['id']),
        'cap_url': INMET + '/rss/' + str(aviso['id']),
        'codigo_cap': aviso['codigo'],
        'municipios_regiao': [{'ibge': c, 'nome': n} for c, n in locais],
        'quantidade_municipios_mg': len(mg), 'ativo': True,
    }


def aviso_atual(item, antes, agora):
    id_, (revisao, aviso) = item
    if str(aviso.get('encerrado', '')).lower() in ('true', '1', 'sim'):
        return id_, None
    codigos = set(re.findall(r'\b\d{7}\b', str(aviso['geocodes'])))
    area = cobertura(codigos)
    if not area or (area == 'mg_fora_da_regiao' and str(aviso['id_severidade']) not in INMET_CORES):
        return id_, None
    anterior = antes.get(id_)
    if anterior and anterior['codigo_cap'] == aviso['codigo']:
        # CAP imutável para a mesma revisão. O índice ainda pode retirá-lo.
        if data(anterior['expira_em']) <= agora:
            return id_, None
        return id_, {**anterior, 'ativo': True}
    print(f'INMET: validando CAP da revisão {revisao} do registro {aviso["id"]}')
    evento = parse_cap(fetch(INMET + '/rss/' + str(aviso['id']), 2 * 1024 * 1024), aviso, agora)
    if evento:
        evento.update(id=id_, detectado_em=anterior['detectado_em'] if anterior else stamp(agora))
    return id_, evento


def consultar_inmet(antes, agora):
    itens = localizar_indice(json.loads(fetch(INMET + '/ativos')))
    ativos = {}
    falhas = 0
    # O índice nacional evita baixar CAPs que não cobrem a área. Lote pequeno, com teto de concorrência.
    with ThreadPoolExecutor(max_workers=3) as pool:
        for futuro in [pool.submit(aviso_atual, item, antes, agora) for item in itens.items()]:
            try:
                id_, evento = futuro.result()
                if evento:
                    ativos[id_] = evento
            except (ValueError, TypeError, AttributeError, KeyError, OSError, ET.ParseError) as erro:
                print('INMET: registro não confirmado:', type(erro).__name__)
                falhas += 1
    return ativos, 'parcial' if falhas else 'ok'


def processar_inmet(estado, agora, consulta=consultar_inmet):
    anteriores = {e['id']: e for e in estado['eventos'] if e['tipo'] == 'inmet'}
    try:
        novos, situacao = consulta(anteriores, agora)
    except (ValueError, TypeError, AttributeError, KeyError, OSError) as erro:
        print('INMET: índice indisponível:', type(erro).__name__)
        marcar_fonte(estado, 'inmet', 'indisponivel', agora)
        return
    marcar_fonte(estado, 'inmet', situacao, agora)
    retidos = [{**e, 'ativo': False} for k, e in anteriores.items()
               if k not in novos and data(e['expira_em']) > agora - RETENCAO]
    estado['eventos'] = [e for e in estado['eventos'] if e['tipo'] != 'inmet'] + retidos + list(novos.values())


def marcar_fonte(estado, chave, situacao, agora):
    fonte = estado['fontes'][chave]
    ultima = fonte.get('verificado_em')
    if situacao != fonte.get('estado') or not ultima or agora - data(ultima) >= FRESCOR:
        fonte.update(estado=situacao, verificado_em=stamp(agora))


def atualizar_chuva(estado, mm, agora):
    estado_chuva = estado['controle_chuva']
    if type(mm) not in (int, float) or not math.isfinite(mm) or mm < 0:
        marcar_fonte(estado, 'chuva', 'indisponivel', agora)
        estado_chuva['seco_desde'] = None
        return
    marcar_fonte(estado, 'chuva', 'ok', agora)
    anterior = next((e for e in estado['eventos'] if e['tipo'] == 'chuva_prevista'), None)
    manter = [e for e in estado['eventos'] if e['tipo'] != 'chuva_prevista']
    if mm < common.LIMIAR_PREVISAO_MM:
        if anterior:
            seco = estado_chuva['seco_desde']
            if not seco:
                estado_chuva['seco_desde'] = stamp(agora)
            if not seco or agora - data(seco) < PAUSA:
                manter.append({**anterior, 'ativo': False})
        estado['eventos'] = manter
        return
    estado_chuva['seco_desde'] = None
    if anterior and anterior['ativo'] and agora - data(anterior['inicio_em']) < FRESCOR:
        return
    inicio = stamp(agora)
    manter.append({
        'id': anterior['id'] if anterior else 'chuva-jf:' + inicio,
        'tipo': 'chuva_prevista', 'origem': 'Open-Meteo', 'cobertura': 'juiz_de_fora',
        'titulo': 'Chuva prevista na próxima hora em Juiz de Fora',
        'inicio_em': inicio, 'expira_em': stamp(agora + dt.timedelta(hours=1)),
        'detectado_em': anterior['detectado_em'] if anterior else inicio,
        'mm_proxima_hora': round(mm, 3), 'fonte_url': 'https://open-meteo.com/', 'ativo': True,
    })
    estado['eventos'] = manter


def carregar(path):
    if not path.exists():
        return {'versao': 1, 'fontes': {'chuva': {}, 'inmet': {}},
                'controle_chuva': {'seco_desde': None}, 'eventos': []}
    d = json.loads(path.read_text(encoding='utf-8'))
    if d['versao'] != 1 or not isinstance(d['eventos'], list):
        raise ValueError('sinal persistido inválido')
    return d


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('arquivo', type=Path)
    args = parser.parse_args()
    estado = carregar(args.arquivo)
    with ThreadPoolExecutor(max_workers=2) as pool:
        inmet = pool.submit(processar_inmet, estado, common.agora())
        try:
            _, mm = common.sinal_portao(consultar_previsao=True)
        except (ValueError, TypeError, AttributeError, KeyError, OSError) as erro:
            print('Chuva: fonte indisponível:', type(erro).__name__)
            mm = None
        inmet.result()
    atualizar_chuva(estado, mm, common.agora())
    estado['eventos'].sort(key=lambda e: e['id'])
    for fonte, dados in estado['fontes'].items():
        print(f'{fonte}: {dados["estado"]}')
    print(f'Sinal atualizado: {sum(e["ativo"] for e in estado["eventos"])} eventos presentes.')
    args.arquivo.write_text(json.dumps(estado, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
