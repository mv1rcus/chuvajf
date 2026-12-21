"""Sinais de aproximação e verificação posterior por pluviômetros públicos."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from http.client import HTTPException
import json
import math
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

UTC = timezone.utc
CENTRO = (-21.7601, -43.3463)
RUMOS = ('N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW')
CEMADEN = 'https://resources.cemaden.gov.br/graficos/interativo/getJson2.php?uf=MG'
INPE = 'https://granizo1.cptec.inpe.br/nowcasting/RAIOS'
VENTO = ('https://api.open-meteo.com/v1/forecast?latitude=-21.7642&longitude=-43.3503'
         '&current=wind_speed_10m,wind_direction_10m&timezone=UTC')
POSICOES = json.loads(Path(__file__).with_name('cemaden_jf_estacoes.json').read_text(encoding='utf-8'))
TIPO = 'chuva_aproximando'
JANELA = timedelta(hours=1)
INTERVALO_EPISODIO = timedelta(minutes=45)
ATRASO_MEDICAO = timedelta(minutes=45)
RETENCAO_PLACAR = timedelta(days=90)
ERROS_FONTE = (ValueError, TypeError, AttributeError, KeyError, OSError, HTTPException)


def stamp(t):
    return t.astimezone(UTC).isoformat(timespec='seconds')


def data(s):
    t = datetime.fromisoformat(s)
    if t.tzinfo is None:
        raise ValueError('data sem fuso')
    return t


def numerico(v):
    try:
        n = float(str(v).replace(',', '.'))
    except ValueError:
        return None
    return n if math.isfinite(n) else None


def mm(v):
    n = numerico(v)
    return n if n is not None and 0 <= n < 1000 else None


def baixar_json(url, limite=5 * 1024 * 1024):
    req = Request(url, headers={'User-Agent': 'ChuvaJF-sinais/1.0 (+https://github.com/mv1rcus/chuvajf)'})
    with urlopen(req, timeout=8) as resposta:
        if resposta.url != url:
            raise ValueError('redirecionamento inesperado')
        bruto = resposta.read(limite + 1)
    if len(bruto) > limite:
        raise ValueError('fonte excede limite')
    return json.loads(bruto)


def plano(lat, lon):
    """(Leste, norte) em km, projeção local ao redor do centro urbano."""
    return ((lon - CENTRO[1]) * 111.2 * math.cos(math.radians(CENTRO[0])),
            (lat - CENTRO[0]) * 111.2)


def azimute(x, y):
    return math.degrees(math.atan2(x, y)) % 360


def setor(graus):
    return RUMOS[int((graus + 22.5) % 360 // 45)]


def desvio(a, b):
    return abs((a - b + 180) % 360 - 180)


@dataclass(frozen=True)
class Estacao:
    id: str
    nome: str
    lido_em: datetime
    ultimo_mm: float
    distancia: float
    rumo: float

    @property
    def central(self):
        return self.distancia <= 3


def parse_cemaden(payload, agora):
    if not isinstance(payload, list):
        raise ValueError('pluviômetros em formato desconhecido')
    estacoes = {}
    for item in payload:
        if not isinstance(item, dict) or str(item.get('codibge')) != '3136702' or str(item.get('tipoestacao')) != '1':
            continue
        cod = str(item.get('idestacao'))
        if cod not in POSICOES or str(item.get('status')) != '0':
            continue
        nome = item.get('nomeestacao')
        ultimo = mm(item.get('ultimovalor'))
        if not isinstance(nome, str) or not nome.strip() or ultimo is None:
            continue
        try:
            t = datetime.strptime(item.get('datahoraUltimovalor', ''), '%d/%m/%y %H:%M').replace(tzinfo=UTC)
        except (ValueError, TypeError):
            continue
        if not timedelta(0) <= agora - t <= ATRASO_MEDICAO:
            continue
        x, y = plano(*POSICOES[cod])
        est = Estacao(cod, nome.strip(), t, ultimo, math.hypot(x, y), azimute(x, y))
        if cod not in estacoes or t > estacoes[cod].lido_em:
            estacoes[cod] = est
    if not estacoes:
        raise ValueError('sem leituras recentes do Cemaden para Juiz de Fora')
    return list(estacoes.values())


def coletar_cemaden(agora):
    return parse_cemaden(baixar_json(CEMADEN), agora)


def parse_vento(payload, agora):
    atual = payload['current']
    t = data(atual['time'] + '+00:00')
    graus, vel = numerico(atual.get('wind_direction_10m')), numerico(atual.get('wind_speed_10m'))
    if (graus is None or not 0 <= graus <= 360 or vel is None or vel < 5
            or not timedelta(0) <= agora - t <= timedelta(minutes=30)):
        return None
    return graus % 360


def coletar_vento(agora):
    return parse_vento(baixar_json(VENTO), agora)


@dataclass(frozen=True)
class Celula:
    x: float
    y: float
    descargas: int


def parse_raios(payload, t):
    if payload['type'] != 'FeatureCollection' or not isinstance(payload['features'], list):
        raise ValueError('GeoJSON do INPE inválido')
    celulas = []
    validados = 0
    for f in payload['features']:
        geometria, props = f.get('geometry', {}), f.get('properties', {})
        if geometria.get('type') != 'Polygon':
            continue
        if props.get('timestamp') != t.strftime('%Y-%m-%d %H:%M:%S'):
            continue
        n = numerico(props.get('count'))
        coords = geometria.get('coordinates')
        if n is None or not coords or not isinstance(coords[0], list) or len(coords[0]) < 4:
            continue
        pontos = [(numerico(p[0]), numerico(p[1])) for p in coords[0]
                  if isinstance(p, list) and len(p) >= 2]
        if len(pontos) != len(coords[0]) or pontos[0] != pontos[-1] or any(
                x is None or y is None or abs(x) > 180 or abs(y) > 90 for x, y in pontos):
            continue
        validados += 1
        if n < 2:
            continue
        pts = pontos[:-1]  # o ponto que fecha o anel não entra duas vezes
        x, y = plano(sum(p[1] for p in pts) / len(pts), sum(p[0] for p in pts) / len(pts))
        if math.hypot(x, y) <= 55:
            celulas.append(Celula(x, y, int(n)))
    if payload['features'] and not validados:
        raise ValueError('GeoJSON do INPE sem quadros coerentes')
    return celulas


def url_raios(t):
    return t.strftime(INPE + '/%Y/%m/RAIOS_%Y%m%d%H%M.json')


def movimento_raios(anteriores, atuais):
    """Compara centróides próximos em quadros consecutivos, não soma raios afastados."""
    def dist(a, b):
        return math.hypot(a.x - b.x, a.y - b.y)

    if not anteriores or not atuais:
        return None
    candidatos = []
    for novo in atuais:
        velho = min(anteriores, key=lambda a: dist(a, novo))
        if min(atuais, key=lambda b: dist(velho, b)) is not novo:
            continue
        r0, r1, passo = math.hypot(velho.x, velho.y), math.hypot(novo.x, novo.y), dist(velho, novo)
        if not (5 < r1 <= 40 and r0 - r1 >= 1.25 and 1.25 <= passo <= 12):
            continue
        dx, dy = novo.x - velho.x, novo.y - velho.y
        distancia_lateral = abs(novo.x * dy - novo.y * dx) / passo
        if novo.x * dx + novo.y * dy < 0 and distancia_lateral <= 7:
            candidatos.append((r1, novo.descargas, azimute(novo.x, novo.y), azimute(dx, dy)))
    return min(candidatos, default=None)


def coletar_raios(agora):
    # O portal INPE usa janelas UTC de 5 min; deixa oito minutos para disponibilização.
    base = agora - timedelta(minutes=8)
    base = base.replace(minute=(base.minute // 5) * 5, second=0, microsecond=0)
    anterior, hora_anterior = None, None
    for i in range(4):
        hora = base - timedelta(minutes=5 * i)
        if agora - hora > timedelta(minutes=24):
            break
        url = url_raios(hora)
        try:
            celulas = parse_raios(baixar_json(url), hora)
        except HTTPError as exc:
            if exc.code != 404:
                raise
            continue
        if hora_anterior is not None and hora_anterior - hora == timedelta(minutes=5):
            return movimento_raios(celulas, anterior), hora_anterior, url_raios(hora_anterior)
        anterior, hora_anterior = celulas, hora
    raise ValueError('sem dois quadros INPE consecutivos recentes')


def fonte(estado, chave, situacao, agora):
    antigo = estado['fontes'].get(chave, {})
    if (antigo.get('estado') != situacao or not antigo.get('verificado_em')
            or agora - data(antigo['verificado_em']) >= timedelta(minutes=15)):
        estado['fontes'][chave] = {'estado': situacao, 'verificado_em': stamp(agora)}


def candidato(origem, slug, titulo, observado, agora, url, **campos):
    return dict(id=f'chuva-{slug}:{stamp(observado)}', tipo=TIPO, origem=origem, cobertura='juiz_de_fora',
                titulo=titulo, detectado_em=stamp(agora), inicio_em=stamp(agora),
                expira_em=stamp(observado + timedelta(minutes=35)), observado_em=stamp(observado),
                fonte_url=url, ativo=True, **campos)


def placar(estado):
    return estado.setdefault('placar_chuva', {'janela_min': 60, 'retencao_dias': 90, 'por_evento': {}})


def publicar_aproximacao(estado, evento, agora):
    """Registra o primeiro sinal do episódio; outra fonte não gera outro aviso."""
    controle = estado.setdefault('controle_aproximacao', {})
    evento = dict(evento)
    observado = data(evento.get('observado_em') or evento.get('frame_at') or evento['detectado_em'])
    if evento['origem'] == 'RainViewer':
        evento.setdefault('inicio_em', evento['detectado_em'])
        evento.setdefault('expira_em', stamp(observado + timedelta(minutes=35)))
        evento.setdefault('fonte_url', 'https://www.rainviewer.com/')
        evento.setdefault('fonte', 'radar')
        evento.setdefault('observado_em', stamp(observado))
    if not evento.get('ativo') or observado > agora or data(evento['expira_em']) <= agora:
        return None
    if evento['origem'] == 'RainViewer' and evento.get('direcao_origem') in RUMOS:
        radar = controle.get('direcao_radar')
        if not radar or observado > data(radar['observado_em']):
            controle['direcao_radar'] = {'rumo': evento['direcao_origem'], 'observado_em': stamp(observado)}
    episodio = controle.get('episodio')
    if episodio and observado - data(episodio['ultima_evidencia_em']) <= INTERVALO_EPISODIO:
        if observado > data(episodio['ultima_evidencia_em']):
            episodio['ultima_evidencia_em'] = stamp(observado)
        fontes = episodio['fontes']
        if evento['origem'] not in fontes:
            fontes.append(evento['origem'])
        # Renew the original radar notice when two new radar frames support it.
        # Keep the first notice's identity, timestamps and scorecard entry.
        if evento['origem'] == 'RainViewer':
            anterior = next((e for e in estado['eventos'] if e['id'] == episodio['id']
                             and e['origem'] == 'RainViewer'), None)
            if anterior and observado > data(anterior.get('observado_em') or anterior['frame_at']):
                identidade = {'id', 'criado_em', 'detectado_em', 'inicio_em'}
                anterior.update({k: v for k, v in evento.items() if k not in identidade})
                anterior.pop('encerrado_em', None)
                anterior.pop('motivo_encerramento', None)
        return episodio['id']
    historico = placar(estado)['por_evento']
    if evento['id'] in historico or any(e['id'] == evento['id'] for e in estado['eventos']):
        return evento['id']
    controle['episodio'] = {'id': evento['id'], 'ultima_evidencia_em': stamp(observado), 'fontes': [evento['origem']]}
    estado['eventos'].append(evento)
    historico[evento['id']] = {'origem': evento['origem'], 'emitido_em': stamp(agora),
                               'ate': stamp(agora + JANELA), 'resultado': 'pendente'}
    atualizar_totais(placar(estado))
    return evento['id']


def cobertura_seca(estacao, inicio, fim):
    # Usa leituras explicitamente zero. O '-' do acumulado horário não é evidência.
    # A estação precisa cobrir a janela com leituras sem intervalo maior que 10 minutos.
    t = sorted(data(z) for z in estacao['zero_em'])
    dez = timedelta(minutes=10)
    return (not estacao.get('teve_chuva') and len(t) >= 6
            and t[0] - inicio <= dez and t[-1] >= fim
            and all(b - a <= dez for a, b in zip(t, t[1:])))


def atualizar_placar(estado, estacoes, agora):
    """Confirma só chuva posterior ao aviso. Sem medidas suficientes não é erro do aviso."""
    plac = placar(estado)
    registros = plac['por_evento']
    for chave, registro in list(registros.items()):
        inicio, fim = data(registro['emitido_em']), data(registro['ate'])
        if agora - inicio > RETENCAO_PLACAR:
            del registros[chave]
            continue
        if registro['resultado'] != 'pendente':
            continue
        cobertura = registro.setdefault('cobertura', {})
        for est in estacoes or []:
            t = est.lido_em
            if not inicio <= t <= fim + timedelta(minutes=10):
                continue
            intervalo = cobertura.setdefault(est.id, {
                'central': est.central, 'setor': setor(est.rumo), 'zero_em': []})
            # Exclui o próprio gatilho e intervalos que podem cruzar a emissão.
            if t <= fim and est.ultimo_mm >= 0.2 and (
                    t >= inicio + timedelta(minutes=10) or any(data(z) < t for z in intervalo['zero_em'])):
                registro.update(resultado='chuva_medida', lido_em=stamp(t),
                                estacao_id=est.id, bairro=est.nome, mm=est.ultimo_mm,
                                central=est.central)
                break
            if est.ultimo_mm == 0 and stamp(t) not in intervalo['zero_em']:
                intervalo['zero_em'].append(stamp(t))
            elif est.ultimo_mm > 0:
                intervalo['teve_chuva'] = True
        if registro['resultado'] == 'pendente' and agora >= fim + ATRASO_MEDICAO:
            secos = [v for v in cobertura.values() if cobertura_seca(v, inicio, fim)]
            setores = {v['setor'] for v in secos if not v['central']}
            suficiente = len(secos) >= 6 and len(setores) >= 3 and any(v['central'] for v in secos)
            registro.update(resultado='sem_chuva_medida' if suficiente else 'inconclusivo',
                            estacoes_com_cobertura=len(secos))
        if registro['resultado'] != 'pendente':
            registro['avaliado_em'] = stamp(agora)
            registro.pop('cobertura', None)
    atualizar_totais(plac)


def atualizar_totais(plac):
    totais = dict.fromkeys(('pendente', 'chuva_medida', 'sem_chuva_medida', 'inconclusivo'), 0)
    for registro in plac['por_evento'].values():
        totais[registro['resultado']] += 1
    plac['totais'] = totais


def direcao(estado, quadro_raios_em, raios, vento, agora):
    radar = estado.get('controle_aproximacao', {}).get('direcao_radar')
    if radar and timedelta(0) <= agora - data(radar['observado_em']) <= timedelta(minutes=30):
        return RUMOS.index(radar['rumo']) * 45, 'RainViewer'
    if raios is not None and quadro_raios_em is not None and agora - quadro_raios_em <= timedelta(minutes=24):
        return raios[2], 'INPE/CPTEC'
    return (vento, 'vento estimado (Open-Meteo)') if vento is not None else (None, None)


def sentinela(estacoes, graus, agora):
    if graus is None:
        return None
    recentes = [e for e in estacoes if agora - e.lido_em <= timedelta(minutes=25)]
    centro = [e for e in recentes if e.central]
    if not centro or any(e.ultimo_mm >= 0.2 for e in centro):
        return None
    candidatos = [e for e in recentes if 3 < e.distancia <= 25 and desvio(e.rumo, graus) <= 60
                  and e.ultimo_mm >= 0.4 and any(c.lido_em >= e.lido_em for c in centro)]
    return max(candidatos, key=lambda e: (e.lido_em, e.ultimo_mm, e.distancia), default=None)


def integrar(estado, agora, estacoes, inpe, vento):
    fonte(estado, 'cemaden', 'ok' if estacoes else 'indisponivel', agora)
    fonte(estado, 'inpe_raios', 'ok' if inpe is not None else 'indisponivel', agora)
    raios, quadro_em, url = inpe or (None, None, None)
    # A disponibilidade de pluviômetro não é requerida para sinal do INPE. Só descartamos
    # aproximação quando uma leitura recente já confirma chuva na região central.
    centro_molhado = any(e.central and e.ultimo_mm >= 0.2
                         and agora - e.lido_em <= timedelta(minutes=25) for e in estacoes or [])
    if raios is not None and not centro_molhado:
        distancia, total, rumo, movimento = raios
        publicar_aproximacao(estado, candidato(
            'INPE/CPTEC', 'raios', 'Célula com raios em aproximação da região central de Juiz de Fora',
            quadro_em, agora, url, distancia_km=round(distancia, 1), descargas=total,
            direcao_origem=setor(rumo), direcao_movimento=setor(movimento), fonte='inpe_raios'), agora)
    graus, fonte_rumo = direcao(estado, quadro_em, raios, vento, agora)
    est = sentinela(estacoes or [], graus, agora)
    if est:
        publicar_aproximacao(estado, candidato(
            'Cemaden', 'sentinela', 'Chuva medida em bairro sentinela; há possibilidade de chuva no centro de Juiz de Fora',
            est.lido_em, agora, CEMADEN, bairro=est.nome, estacao_id=est.id, mm_medido=est.ultimo_mm,
            direcao_origem=setor(graus), fonte_direcao=fonte_rumo, fonte='cemaden'), agora)
    estado['eventos'] = [e for e in estado['eventos'] if e['tipo'] != TIPO or
                         data(e['expira_em']) > agora - timedelta(days=7)]
    for e in estado['eventos']:
        if e['tipo'] == TIPO and data(e['expira_em']) <= agora:
            e['ativo'] = False
    atualizar_placar(estado, estacoes, agora)


def coletar(agora):
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = {nome: pool.submit(fn, agora) for nome, fn in (
            ('Cemaden', coletar_cemaden), ('INPE/CPTEC', coletar_raios), ('vento', coletar_vento))}
        leituras = []
        for nome, future in futures.items():
            try:
                leituras.append(future.result())
            except ERROS_FONTE as exc:
                print(f'{nome}: coleta indisponível ({type(exc).__name__}).')
                leituras.append(None)
    return leituras
