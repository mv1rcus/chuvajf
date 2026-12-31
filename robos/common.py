"""Código compartilhado dos 4 robôs do AlertaJF. Só biblioteca padrão do Python."""
import json, os, re, sys, time, urllib.request, urllib.error, urllib.parse, uuid, datetime as dt
from functools import lru_cache

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://fnpssjnsljhwdoikfwcu.supabase.co")
PUBLISHABLE_KEY = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_wGdx39fLd5BbXzet5qSOsQ_thFUqn-m")
SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE", "")
GEMINI_KEY = os.environ.get("GEMINI_API_KEY", "")
JANELA_HORAS = 3  # janela de ingestão: ocorrências das últimas 3h (era 2h; relatos válidos em temporal longo eram descartados — Marcus, 09/dez). O ajf_submit_robo no banco aceita até 3h; a expiração no mapa (5h) é de lá
JF_BBOX = (-22.00, -21.52, -43.69, -43.14)  # lat_min, lat_max, lon_min, lon_max: caixa em volta do polígono do município (robos/jf_poligono.json)
UA = "AlertaJF-robos/1.0 (+https://github.com/mv1rcus/alertajf)"
try:
    sys.stdout.reconfigure(line_buffering=True)  # log aparece na hora, mesmo se o job for cortado
except Exception:
    pass
_INICIO = time.time()
ORCAMENTO_S = 360  # a IA para de analisar depois de 6 min: robo3/4 só rodam depois do robo1, então rodada longa atrasa o pin; o resto fica pra próxima rodada
_GEMINI_ESGOTADO = [False]
AQUI = os.path.dirname(os.path.abspath(__file__))


def agora():
    return dt.datetime.now(dt.timezone.utc)


def http(method, url, headers=None, body=None, timeout=40, raw=False, tentativas=3):
    h = {"User-Agent": UA}
    h.update(headers or {})
    data = body if isinstance(body, (bytes, type(None))) else json.dumps(body).encode()
    if isinstance(body, (dict, list)):
        h.setdefault("Content-Type", "application/json")
    for tentativa in range(tentativas):
        req = urllib.request.Request(url, data=data, headers=h, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                out = r.read()
                return out if raw else (json.loads(out) if out else None)
        except urllib.error.HTTPError as e:
            corpo = e.read().decode("utf-8", "replace")[:500]
            erro = RuntimeError(f"HTTP {e.code} em {method} {url.split('?')[0]}: {corpo}")
            if e.code < 500 or tentativa == tentativas - 1:
                raise erro
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            erro = RuntimeError(f"Falha de rede em {method} {url.split('?')[0]}: {e}")
            if tentativa == tentativas - 1:
                raise erro
        espera = 4 * (tentativa + 1)
        print(f"[http] tentativa {tentativa + 1} falhou, tentando de novo em {espera}s: {erro}")
        time.sleep(espera)


# ---------- fila (Supabase, service role) ----------
def _sb(method, caminho, body=None, extra=None):
    if not SERVICE_KEY:
        raise RuntimeError("Falta o secret SUPABASE_SERVICE_ROLE")
    h = {"apikey": SERVICE_KEY, "Authorization": f"Bearer {SERVICE_KEY}", "Prefer": "return=representation"}
    h.update(extra or {})
    return http(method, f"{SUPABASE_URL}/rest/v1/{caminho}", h, body)


def fila_inserir(item):
    """Insere candidato novo; ignora se (origem, post_id) já existe. Devolve True se inseriu."""
    r = _sb("POST", "ajf_fila?on_conflict=origem,post_id", item, {"Prefer": "resolution=ignore-duplicates,return=representation"})
    return bool(r)


def ja_na_fila(item):
    """True se (origem, post_id) já está na fila: não gasta IA reanalisando o que já foi visto."""
    try:
        r = _sb("GET", "ajf_fila?select=id&origem=eq.%s&post_id=eq.%s&limit=1" % (urllib.parse.quote(item["origem"]), urllib.parse.quote(str(item["post_id"]))))
        return bool(r)
    except Exception as e:
        print("checagem da fila falhou, seguindo:", e)
        return False


def estado_ler(chave):
    """Estado dos robôs guardado no banco (tabela ajf_estado). None se não existir ou der erro."""
    try:
        r = _sb("GET", "ajf_estado?select=valor&chave=eq." + urllib.parse.quote(chave))
        return r[0]["valor"] if r else None
    except Exception as e:
        print("estado_ler falhou:", e)
        return None


def estado_gravar(chave, valor):
    try:
        _sb("POST", "ajf_estado?on_conflict=chave", {"chave": chave, "valor": valor, "atualizado_em": agora().isoformat()},
            {"Prefer": "resolution=merge-duplicates,return=minimal"})
        return True
    except Exception as e:
        print("estado_gravar falhou:", e)
        return False


def fila_listar(estado, limite=20, ordem="asc"):
    q = urllib.parse.quote(estado)
    return _sb("GET", f"ajf_fila?estado=eq.{q}&order=criado_em.{ordem}&limit={limite}") or []


def fila_atualizar(id_, **campos):
    campos["atualizado_em"] = agora().isoformat()
    return _sb("PATCH", f"ajf_fila?id=eq.{id_}", campos)


def fila_erro(item, msg, max_tentativas=3):
    n = int(item.get("tentativas") or 0) + 1
    estado = "erro" if n >= max_tentativas else item["estado"]
    fila_atualizar(item["id"], tentativas=n, motivo=str(msg)[:400], estado=estado)


def log_robo(robo, ok, resumo):
    print(f"[{robo}] {'OK' if ok else 'FALHA'}: {resumo}")
    try:
        _sb("POST", "ajf_robos_log", {"robo": robo, "ok": ok, "resumo": resumo[:500]})
    except Exception as e:  # log nunca derruba o robô
        print("log falhou:", e)


# ---------- portão de chuva ----------
def _cemaden_acc1h_jf():
    """Maior acc1hr (mm) medido na última hora pelas estações do Cemaden em JF (codibge 3136702).
    Leitura real de estação, nunca estimativa de modelo. None se o serviço falhar."""
    try:
        ests = http("GET", "http://resources.cemaden.gov.br/graficos/interativo/getJson2.php?uf=MG", timeout=20)
    except Exception as e:
        print("cemaden falhou, seguindo só com Open-Meteo:", type(e).__name__, str(e)[:100])
        return None
    vals = []
    limite = agora() - dt.timedelta(hours=2)
    for e in ests or []:
        if str(e.get("codibge")) != "3136702":
            continue
        v, quando = e.get("acc1hr"), e.get("datahoraUltimovalor")
        if v in (None, "-", "") or not quando:
            continue
        try:
            t = dt.datetime.strptime(quando, "%d/%m/%y %H:%M").replace(tzinfo=dt.timezone.utc)
        except ValueError:
            continue
        if t < limite:  # estação parada: leitura velha não confirma chuva de agora
            continue
        try:
            vals.append(float(v))
        except (TypeError, ValueError):
            continue
    return max(vals) if vals else 0.0


def chuva_confirmada():
    """True só com chuva medida na última hora (sem contar previsão). Usado para economizar cota de serviços pagos no plano grátis."""
    if os.environ.get("FORCAR_VARREDURA") == "1":
        return True
    ts = estado_ler("modo_tempestade")  # {"ate": ISO-8601 UTC}: mantém os robôs acordados até essa hora (dia de temporal previsto)
    try:
        if isinstance(ts, dict) and ts.get("ate") and agora() < dt.datetime.fromisoformat(ts["ate"]):
            print("modo tempestade ligado até", ts["ate"])
            return True
    except Exception as e:
        print("modo_tempestade ilegível:", e)
    mm_cem = _cemaden_acc1h_jf()
    if mm_cem is not None and mm_cem >= 0.2:
        print(f"chuva confirmada por estação Cemaden: {mm_cem:.2f} mm na última hora")
        return True
    u = ("https://api.open-meteo.com/v1/forecast?latitude=-21.7642&longitude=-43.3503"
         "&minutely_15=precipitation&past_minutely_15=4&forecast_minutely_15=0&timezone=UTC")
    try:
        mm = [x or 0 for x in http("GET", u)["minutely_15"]["precipitation"]]
        return sum(mm[:4]) >= 0.3
    except Exception:
        return False


def modo_tempestade_ativo():
    """True quando o modo tempestade está ligado ({"ate": ISO} em ajf_estado): dia de temporal previsto/em curso.
    Usado pra cadência máxima dos stories (1 min); fora de tempestade e sem chuva os robôs não leem stories."""
    if os.environ.get("FORCAR_VARREDURA") == "1":
        return True
    ts = estado_ler("modo_tempestade")
    try:
        return bool(isinstance(ts, dict) and ts.get("ate") and agora() < dt.datetime.fromisoformat(ts["ate"]))
    except Exception as e:
        print("modo_tempestade ilegível:", e)
        return False


LIMIAR_PREVISAO_MM = 0.2


def sinal_portao(*, consultar_previsao=False):
    """Retorna (varredura_aberta, mm_previstos_na_proxima_hora_ou_None)."""
    if os.environ.get("FORCAR_VARREDURA") == "1":
        return True, None  # teste não é sinal meteorológico
    mm_cem = _cemaden_acc1h_jf()
    cemaden_abre = mm_cem is not None and mm_cem >= 0.2
    if cemaden_abre:
        print(f"chuva confirmada por estação Cemaden: {mm_cem:.2f} mm na última hora")
        if not consultar_previsao:
            return True, None
    u = ("https://api.open-meteo.com/v1/forecast?latitude=-21.7642&longitude=-43.3503"
         "&minutely_15=precipitation,precipitation_probability&past_minutely_15=4&forecast_minutely_15=4&timezone=UTC")
    try:
        # Só a consulta extra (quando Cemaden já abriu o portão) tem prazo menor.
        opcoes = {"timeout": 7, "tentativas": 2} if cemaden_abre else {}
        d = http("GET", u, **opcoes)["minutely_15"]
        bruto = d["precipitation"]
        mm = [x or 0 for x in bruto]
        passado, futuro = sum(mm[:4]), sum(mm[4:])
        print(f"chuva na última hora: {passado:.1f} mm | previsão próxima 1h: {futuro:.1f} mm")
        # Uma previsão faltante pode abrir a varredura, mas nunca quer dizer 'vai chover' ou 'está seco'.
        janela = bruto[4:]
        horarios = d.get("time")
        horarios = horarios[4:] if isinstance(horarios, list) else []
        inicio_valido = False
        try:
            if len(horarios) == 4:
                inicio = dt.datetime.fromisoformat(horarios[0]).replace(tzinfo=dt.timezone.utc)
                inicio_valido = (
                    dt.timedelta(minutes=-15) < inicio - agora() <= dt.timedelta(minutes=15)
                    and all(dt.datetime.fromisoformat(horario).replace(tzinfo=dt.timezone.utc)
                            == inicio + dt.timedelta(minutes=15 * i)
                            for i, horario in enumerate(horarios))
                )
        except (ValueError, TypeError):
            pass  # rótulos inválidos não mudam a decisão da varredura
        previsao = (futuro if inicio_valido and len(janela) == 4
                    and all(type(x) in (int, float) and 0 <= x < float("inf") for x in janela)
                    else None)
        return cemaden_abre or passado >= 0.3 or futuro >= LIMIAR_PREVISAO_MM, previsao
    except Exception as e:
        print("portão de chuva falhou, seguindo por segurança:", e)
        return True, None


def esta_chovendo():
    """Acorda a varredura se choveu em JF na última hora ou há previsão para a próxima."""
    return sinal_portao()[0]


def portao_aberto():
    """No Actions o job só roda se o portão disse chove=true (condição do workflow): confia nele e NÃO consulta de novo,
    senão a regra "só previsão" (1 ciclo por quarto de hora) fazia robôs discordarem do portão. Fora do Actions, consulta."""
    if os.environ.get("GITHUB_ACTIONS") == "true":
        return True
    return esta_chovendo()


# ---------- IA (Gemini, camada gratuita) ----------
PROMPT_ANALISE = """Você filtra posts para o AlertaJF, um mapa de ocorrências de chuva em Juiz de Fora (MG).
Agora (UTC): {agora}. Post de {autor} publicado em {publicado}.
Texto do post: ---
{legenda}
---
Responda SÓ com JSON no formato:
{{"valido": bool, "motivo": "curto", "tipo": "alagamento|deslizamento|enxurrada|interdicao|sem_luz|nenhum", "rua": "", "bairro": "", "referencia": "", "ocorrido_em": "ISO-8601 UTC ou vazio", "descricao": "1-2 frases em português, só fatos do texto", "confianca": 0.0}}

REGRAS (todas obrigatórias, na dúvida valido=false):
1. Só vale OCORRÊNCIA REAL da chuva ATUAL, em Juiz de Fora (MG): alagamento, deslizamento/queda de barranco, enxurrada, via interditada, queda de energia por chuva.
2. Precisa ter local identificável: rua OU bairro de Juiz de Fora citado no texto. Não invente local. Em "referencia" ponha o ponto de referência citado junto (ponte, cruzamento, número, prédio, praça) ou vazio; se o texto citar bairro, preencha "bairro". Rua sem bairro nem referência é aceita, mas o pin sai marcado como trecho aproximado.
2c. Escreva em "rua" um único logradouro como consta na fonte (ex.: "Avenida JK"), sem expandir siglas por conta própria. Num cruzamento, escreva a outra via em "referencia", sem juntar ruas com barras. Se for um balanço que cita uma via mas não liga a ocorrência a um bairro, mantenha só a via e não invente o trecho.
2a. Só o BAIRRO já basta como local (sem rua): não descarte por falta de rua nem por "ser apenas o nome do bairro" quando a ocorrência está visível ou descrita.
2b. Post/story de perfil de notícia de JF cuja imagem MOSTRA água (rua alagada, enxurrada, córrego transbordando, carros na água) com o nome do bairro ou da rua escrito na imagem ou na legenda é ocorrência com local: valido=true, mesmo que o texto seja só o nome do lugar. Sem água visível ou sem lugar escrito, continua valido=false.
3. Descarte (valido=false): foto/vídeo genérico de céu ou chuva caindo; imagem de alerta, aviso da Defesa Civil, previsão ou gráfico; notícia de outra cidade; balanço geral sem local específico; post de dias anteriores (temporal passado), mesmo que o perfil tenha postado agora.
4. ocorrido_em: horário do fato segundo o texto (ex.: "hoje às 18h", "agora há pouco"), em UTC. Use o horário de publicação se o texto indicar que é agora. Para POST ou STORY DO INSTAGRAM (não notícia) publicado há menos de 2h mostrando a ocorrência com local identificável, sem data ou hora no texto ou na imagem, use o horário de publicação como ocorrido_em (postagem recente em temporal ativo é "agora"). Se ainda assim não der para saber, deixe vazio e valido=false.
5. Timezone do texto: Brasília (UTC-3).
6. NOTÍCIA (origem notícias): a data do feed NÃO é o horário do fato (o Google Notícias reindexa matéria velha). Hoje é {hoje_br}. Só vale se o próprio texto mostrar que o fato é de AGORA: "agora", "neste momento", "há pouco", "nesta tarde/hoje" com data de hoje. Se falar em "ontem", "noite de segunda", "segunda-feira (23)", data anterior, balanço do temporal passado, ou se não der para saber o dia do fato, valido=false. Quando a linha "Data real da matéria" existir, ela manda: ocorrido_em nunca pode ser depois dela."""


_RUINS = set()


def _modelo():
    """Escolhe o modelo Gemini disponível pra esta chave (pula os que deram 404 / saíram do plano grátis)."""
    global _MODELO
    if "_MODELO" in globals() and _MODELO not in _RUINS:
        return _MODELO
    pref = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash", "gemini-3.6-flash", "gemini-flash-latest", "gemini-3.8-flash"]
    try:
        d = http("GET", f"https://generativelanguage.googleapis.com/v1beta/models?key={GEMINI_KEY}&pageSize=200")
        nomes = [m["name"].split("/")[-1] for m in d.get("models", []) if "generateContent" in m.get("supportedGenerationMethods", [])]
        cand = [p for p in pref if p in nomes and p not in _RUINS]
        cand += [n for n in sorted(nomes, reverse=True) if "flash" in n and not any(x in n for x in ("image", "tts", "live", "audio", "preview", "exp")) and n not in cand and n not in _RUINS]
        _MODELO = cand[0] if cand else next(p for p in pref if p not in _RUINS)
    except Exception:
        _MODELO = next((p for p in pref if p not in _RUINS), pref[0])
    return _MODELO


_ULTIMA = [0.0]


def _ritmo():
    """Free tier do Gemini tem poucos pedidos por minuto: espaça as chamadas: 5 s por processo (era 10, tempestade: velocidade), robo1+robo2 em paralelo somam ~12/min."""
    falta = 4 - (time.time() - _ULTIMA[0])
    if falta > 0:
        time.sleep(falta)
    _ULTIMA[0] = time.time()


def _contar(modelo, tipo):
    """Contador de chamadas ao Gemini por modelo, por dia do Pacífico (a cota diária zera à meia-noite de lá).
    Fica em ajf_estado.gemini_uso: {dia, modelos: {modelo: {texto, imagem, 429, 503}}}. Tentativas contam, mesmo as que falham."""
    try:
        dia = agora().astimezone(dt.timezone(dt.timedelta(hours=-8))).strftime("%Y-%m-%d")
        u = estado_ler("gemini_uso") or {}
        if u.get("dia") != dia:
            u = {"dia": dia, "modelos": {}}
        m = u["modelos"].setdefault(modelo, {})
        m[tipo] = m.get(tipo, 0) + 1
        estado_gravar("gemini_uso", u)
    except Exception as e:
        print("contador gemini falhou:", str(e)[:80])


def analisar(item, imagem=None):
    """Roda a IA sobre um candidato. Devolve dict de análise (com campo 'valido').
    imagem = (bytes, mime) opcional: o Gemini lê também o texto que aparece dentro da imagem (OCR, mesma cota)."""
    if not GEMINI_KEY:
        raise RuntimeError("Falta o secret GEMINI_API_KEY")
    dias = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"]
    br = agora().astimezone(dt.timezone(dt.timedelta(hours=-3)))
    prompt = PROMPT_ANALISE.format(hoje_br=f"{dias[br.weekday()]}, {br.strftime('%d/%m/%Y %H:%M')} (Brasília)", agora=agora().isoformat(timespec="minutes"), autor=item.get("autor", ""),
                                   publicado=item.get("publicado_em") or "desconhecido", legenda=(item.get("legenda") or "")[:3000])
    partes = [{"text": prompt}]
    if imagem:
        partes.append({"inline_data": {"mime_type": imagem[1], "data": __import__("base64").b64encode(imagem[0]).decode()}})
        partes[0]["text"] += ("\n\nIMAGEM ANEXA: leia o texto que aparece dentro dela (manchete, legenda sobreposta, placa) e use como texto do post. "
                             "Só vale se esse texto descrever ocorrência real de AGORA em Juiz de Fora com local identificável; "
                             "foto sem texto útil, print de previsão/alerta ou arte genérica => valido=false.")
        if imagem[1].startswith("video/"):
            partes[0]["text"] += ("\n\nVÍDEO ANEXO: assista e ouça. Procure o local em placa, letreiro, legenda sobreposta ou fala do narrador (nome de rua, bairro, ponto conhecido). "
                                  "Só vale se mostrar ocorrência real e o local for identificável em Juiz de Fora.")
    corpo = {"contents": [{"parts": partes}],
             "generationConfig": {"temperature": 0.1, "responseMimeType": "application/json"}}
    if _GEMINI_ESGOTADO[0]:
        raise RuntimeError("Gemini esgotado nesta execução (429/503), análise pulada")
    if time.time() - _INICIO > ORCAMENTO_S:
        raise RuntimeError("orçamento de tempo da execução acabou, análise pulada")
    for tentativa in range(5):
        try:
            _ritmo()
            _m = _modelo()
            _contar(_m, "imagem" if imagem else "texto")
            d = http("POST", f"https://generativelanguage.googleapis.com/v1beta/models/{_m}:generateContent?key={GEMINI_KEY}", body=corpo, timeout=60)
            txt = d["candidates"][0]["content"]["parts"][0]["text"]
            return json.loads(txt)
        except RuntimeError as e:
            if "HTTP 404" in str(e) and _modelo() not in _RUINS:
                _RUINS.add(_modelo())
                print(f"modelo {_modelo()} indisponível; tentando outro")
                continue
            if "HTTP 429" in str(e) or "HTTP 503" in str(e):
                _contar(_modelo(), "429" if "HTTP 429" in str(e) else "503")
            if "HTTP 429" in str(e):
                # cada modelo tem a própria cota grátis: marca este como esgotado nesta execução e tenta o próximo da lista
                print("Gemini 429 no modelo", _modelo(), "|", str(e)[-260:].replace("\n", " "))
                _RUINS.add(_modelo())
                time.sleep(3)
                continue
            if "HTTP 503" in str(e):
                time.sleep(10 * (tentativa + 1))
                continue
            raise
    _GEMINI_ESGOTADO[0] = True  # não gasta o resto do tempo tentando item por item
    raise RuntimeError("Gemini indisponível/limite (429) em todos os modelos tentados")


_OCR_RODADA = [0]


def ocr_imagem(cfg, url):
    """Baixa a imagem pra IA ler o texto dela. Devolve (bytes, mime) ou None se desligado, sem cota ou sem imagem.
    Limites (fontes.json -> ocr): max_por_rodada e max_dia, pra não comer a cota grátis do Gemini."""
    o = (cfg or {}).get("ocr") or {}
    if not o.get("ativo") or not url or not GEMINI_KEY or _GEMINI_ESGOTADO[0]:
        return None
    if _OCR_RODADA[0] >= o.get("max_por_rodada", 12):
        return None
    dia = agora().astimezone(dt.timezone(dt.timedelta(hours=-3))).strftime("%Y-%m-%d")
    uso = estado_ler("ocr_uso") or {}
    if uso.get("dia") != dia:
        uso = {"dia": dia, "n": 0}
    if uso["n"] >= o.get("max_dia", 150):
        return None
    try:
        b = http("GET", url, {"Referer": "https://www.instagram.com/"}, timeout=30, raw=True)
    except Exception as e:
        print("ocr: imagem não baixou:", str(e)[:100])
        return None
    if not b or len(b) > 4_000_000:
        return None
    mime = "image/jpeg" if b[:3] == b"\xff\xd8\xff" else "image/png" if b[:8] == b"\x89PNG\r\n\x1a\n" else "image/webp" if b[:4] == b"RIFF" and b[8:12] == b"WEBP" else None
    if not mime:
        return None
    _OCR_RODADA[0] += 1
    uso["n"] += 1  # conta antes da chamada: se cair no meio, o gasto já está contado
    estado_gravar("ocr_uso", uso)
    return (b, mime)


_VID_RODADA = [0]


def baixar_video(cfg, url, max_rodada=15, max_bytes=14_000_000):
    """Baixa o vídeo (mp4) pro Gemini assistir e ouvir (local falado/escrito no vídeo). (bytes, mime) ou None."""
    if not url or not GEMINI_KEY or _GEMINI_ESGOTADO[0] or _VID_RODADA[0] >= max_rodada:
        return None
    try:
        b = http("GET", url, {"Referer": "https://www.instagram.com/"}, timeout=40, raw=True)
    except Exception as e:
        print("video não baixou:", str(e)[:100])
        return None
    if not b or len(b) > max_bytes or b[4:8] != b"ftyp":
        return None
    _VID_RODADA[0] += 1
    return (b, "video/mp4")


def precisa_ver_video(a, it):
    """IA descartou por falta de local, mas é vídeo: vale assistir o vídeo inteiro."""
    if a.get("valido") or not it.get("eh_video") or not it.get("midia_url"):
        return False
    d = ((a.get("motivo") or "") + " " + (a.get("descricao") or "")).lower()
    if a.get("tipo") in ("nenhum", "", None) and len((it.get("legenda") or "").strip()) < 80 and not any(w in d for w in ("defesa civil", "previs", "aviso", "alerta", "outra cidade")):
        return True  # legenda curta (só nome de rua/bairro ou vazia): o fato está no vídeo
    return a.get("tipo") in ("nenhum", "", None) and any(w in d for w in ("local", "bairro", "rua", "especific")) and any(w in d for w in ("água", "agua", "alag", "chuva", "enxurrada", "córrego", "corrego", "inund", "boiando"))


def validar_analise(a):
    """Regras duras aplicadas em código, além do que a IA respondeu. Devolve (ok, motivo)."""
    if not a.get("valido"):
        return False, a.get("motivo") or "IA marcou como inválido"
    if a.get("tipo") not in ("alagamento", "deslizamento", "enxurrada", "interdicao", "sem_luz"):
        return False, "tipo inválido"
    if not (a.get("rua") or a.get("bairro")):
        return False, "sem local"
    try:
        conf = float(a.get("confianca") or 0)
    except (TypeError, ValueError):  # a IA às vezes devolve "alta" ou "0,8"
        return False, "confiança inválida"
    if conf < 0.6:
        return False, "confiança baixa"
    try:
        t = dt.datetime.fromisoformat(a["ocorrido_em"].replace("Z", "+00:00"))
        if t.tzinfo is None:
            t = t.replace(tzinfo=dt.timezone.utc)
    except Exception:
        return False, "sem horário do ocorrido"
    idade = agora() - t
    if idade > dt.timedelta(hours=JANELA_HORAS - 0.25) or idade < dt.timedelta(minutes=-5):
        return False, "fora da janela de 2h (chuva atual)"
    return True, ""


# ---------- geocodificação ----------
@lru_cache(maxsize=1)
def _bairros():
    with open(os.path.join(AQUI, "bairros.json"), encoding="utf-8") as f:
        return json.load(f)


def _norm(s):
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn").strip()


@lru_cache(maxsize=1)
def _poligono():
    with open(os.path.join(AQUI, "jf_poligono.json"), encoding="utf-8") as f:
        return json.load(f)["pontos"]


def ponto_em_jf(lat, lon):
    """True se o ponto está dentro do polígono do município (mesmo de src/lib/raios.ts)."""
    pts = _poligono()
    dentro, j = False, len(pts) - 1
    for i in range(len(pts)):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            dentro = not dentro
        j = i
    return dentro


def _chave_local(texto):
    palavras = re.findall(r"[a-z0-9]+", _norm(texto or ""))
    return " ".join(p for p in palavras if p not in {"de", "do", "da", "dos", "das", "e"})


def _chave_rua(texto):
    chave = _chave_local(texto)
    chave = re.sub(r"^(?:r|rua|av|avenida|estr|estrada|rod|rodovia|praca|pca|alameda|travessa) ", "", chave)
    chave = re.sub(r"^(?:dr|doutor|presidente|barao) ", "", chave)
    return {"jk": "juscelino kubitschek"}.get(chave, chave)


BAIRROS_ALIAS = {
    "joquei": "joquei clube i", "joquei clube": "joquei clube i",
    "jockey club": "joquei clube i", "jockey club i": "joquei clube i",
    "jockey clube i": "joquei clube i", "jockei club": "joquei clube i",
}


def _chave_bairro(texto):
    chave = _chave_local(texto)
    return BAIRROS_ALIAS.get(chave, chave)


def _nomes(resultado):
    return [resultado.get("name", ""), *(
        n for k, v in (resultado.get("namedetails") or {}).items()
        if k in {"name", "official_name", "short_name", "alt_name", "loc_name", "ref"} and isinstance(v, str)
        for n in v.split(";")
    )]


def _nominatim(partes, rua="", bairro="", local=""):
    q = ", ".join(x for x in [*partes, "Juiz de Fora", "MG", "Brasil"] if x)
    params = {
        "format": "jsonv2", "limit": 8, "countrycodes": "br", "addressdetails": 1, "namedetails": 1,
        "viewbox": f"{JF_BBOX[2]},{JF_BBOX[1]},{JF_BBOX[3]},{JF_BBOX[0]}", "bounded": 1, "q": q,
    }
    time.sleep(1.1)  # política de uso: até uma requisição por segundo
    resultados = http("GET", "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(params),
                      timeout=8, tentativas=1) or []
    for x in resultados:
        tipo = x.get("addresstype") or x.get("type")
        categoria = x.get("category") or x.get("class")
        endereco = x.get("address") or {}
        if rua:
            # "JK" é também um bairro e devolvia vias como a Av. Brasil. Nem a cidade,
            # nem um logradouro diferente dentro dela provam que achamos o endereço.
            if categoria != "highway" or _chave_rua(rua) not in {_chave_rua(n) for n in _nomes(x)}:
                continue
        elif local and (tipo in {"city", "town", "municipality", "state", "county", "administrative"}
                        or _chave_bairro(local) not in {_chave_bairro(n) for n in _nomes(x)}):
            continue
        if bairro:
            bairros = {_chave_bairro(endereco[k]) for k in ("suburb", "neighbourhood", "quarter", "city_district", "hamlet", "village", "locality") if endereco.get(k)}
            if _chave_bairro(bairro) not in bairros:
                continue
        try:
            lat, lon = float(x["lat"]), float(x["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        if ponto_em_jf(lat, lon):
            return lat, lon
    return None


RODOVIA_RE = re.compile(r"^(rod\.?\s*)?(mg|br|amg|lmg)\s*-?\s*(\d{2,3})\b", re.I)


def _rodovias():
    """Ponto real na geometria de cada rodovia dentro de JF (robos/rodovias.json, gerado do OSM)."""
    try:
        with open(os.path.join(AQUI, "rodovias.json"), encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def _ref_rodovia(rua):
    """'MG 353'/'Rod. MG-353' -> 'MG-353'; None se não for rodovia."""
    m = RODOVIA_RE.match((rua or "").strip())
    return (m.group(2).upper() + "-" + m.group(3)) if m else None


# Pontos conferidos no cadastro de logradouros da PJF. Aqui só entram combinações
# específicas: uma referência a "Caeté" ou "Centro" por si só não prova um cruzamento.
# Fonte: SISURB_cadastro/Cadastro_Logradouros_atualizados (MapServer, camada 0).
_TRECHOS_JK = {
    "cidade sol": (-21.7184828, -43.4016116, "Cidade do Sol"),
    "industrial": (-21.7329434, -43.3951732, "Industrial"),
    "joquei clube i": (-21.7259440, -43.3964206, "Jóquei Clube I"),
}
_TREVO_CAETE = (-21.7724885, -43.2914995)  # eixo BR-267 (OSM way 1589940378), acesso do trevo
_RIO_BRANCO_ANDRADAS = (-21.7559554, -43.3511543)
_REGINA_GABRIELA = (-21.7719679, -43.2922466)
_VIAS_SEM_TRECHO = {
    "juscelino kubitschek": (-21.71895047911583, -43.399975503536375),  # eixo municipal
    "uniao industria": (-21.7906420, -43.3245487),  # OSM way 23723835
}


def _pin(ponto, bairro, detalhe):
    return {"lat": ponto[0], "lon": ponto[1], "bairro": bairro, "aproximado": True,
            "rotulo": f" Local aproximado ({detalhe})."}


def _buscar(*args, **kwargs):
    try:
        return _nominatim(*args, **kwargs)
    except (RuntimeError, ValueError, TypeError) as e:
        print("nominatim falhou:", e)
        return None


_LOGRADOUROS_PJF = ("https://sisurb.pjf.mg.gov.br/server/rest/services/SISURB_cadastro/"
                    "Cadastro_Logradouros_atualizados/MapServer/0/query")
_VIA_PREFIXO = re.compile(r"^(?:r(?:ua)?|av(?:enida)?|estr(?:ada)?|rod(?:ovia)?|travessa|alameda)\.?(?=[ \t])", re.I)


@lru_cache(maxsize=64)
def _linhas_pjf(via):
    # Consulta de leitura por igualdade. Só caracteres próprios de nomes de via; não
    # interpolar aspas, curingas ou operadores que vierem dos textos de redes sociais.
    nome = _VIA_PREFIXO.sub("", via).strip()
    nome = re.sub(r"^(?:dr\.?|doutor|presidente|barão)\s+", "", nome, flags=re.I)
    if not re.fullmatch(r"[A-Za-zÀ-ÖØ-öø-ÿ0-9 -]{3,100}", nome):
        return []
    if _chave_rua(via) == "juscelino kubitschek":
        nome = "Juscelino Kubitschek"
    nomes = {nome.upper(), _norm(nome).upper()}
    where = "UPPER(nome_do_lo) IN (" + ",".join("'%s'" % n for n in sorted(nomes)) + ")"
    q = urllib.parse.urlencode({"where": where, "outFields": "rotulo", "outSR": 4326, "f": "json"})
    try:
        resp = http("GET", _LOGRADOUROS_PJF + "?" + q, timeout=5, tentativas=1) or {}
    except (RuntimeError, ValueError) as e:
        print("cadastro de vias da PJF indisponível:", e)
        return []
    if resp.get("exceededTransferLimit"):
        return []
    return [linha for f in resp.get("features", [])
            if _chave_rua((f.get("attributes") or {}).get("rotulo")) == _chave_rua(via)
            for linha in (f.get("geometry") or {}).get("paths", [])]


def _cruzamento(rua, referencia):
    # Só tente uma segunda via nominal. Para um estabelecimento ou referência livre,
    # a busca comum ainda pode devolver a rua, mas não fingimos que confirmou o cruzamento.
    via = re.sub(r"^(?:esquina com|cruzamento com|com)\s+", "", referencia, flags=re.I)
    if not _VIA_PREFIXO.match(via) or _chave_rua(rua) == _chave_rua(via):
        return None
    linhas = _linhas_pjf(rua)
    if not linhas:
        return None
    alvos = _linhas_pjf(via)
    # Interseção única de eixos. Vários cruzamentos separados não dão um ponto único.
    pontos = []
    for l in linhas:
        for m in alvos:
            for (ax, ay), (bx, by) in zip(l, l[1:]):
                for (cx, cy), (dx, dy) in zip(m, m[1:]):
                    if (max(ax, bx) < min(cx, dx) or max(cx, dx) < min(ax, bx)
                            or max(ay, by) < min(cy, dy) or max(cy, dy) < min(ay, by)):
                        continue
                    x, y, u, v = bx - ax, by - ay, dx - cx, dy - cy
                    det = x * v - y * u
                    if not det:
                        continue
                    t = ((cx - ax) * v - (cy - ay) * u) / det
                    h = ((cx - ax) * y - (cy - ay) * x) / det
                    if 0 <= t <= 1 and 0 <= h <= 1:
                        pt = ay + t * y, ax + t * x
                        if ponto_em_jf(*pt):
                            pontos.append(pt)
    if pontos and all(_perto(pontos[0], pt, 70) for pt in pontos):
        return pontos[0]
    return None


def _perto(a, b, metros):
    import math
    return math.hypot((a[0] - b[0]) * 111200, (a[1] - b[1]) * 103300) <= metros


def geocodificar_info(rua, bairro, referencia=""):
    """Só devolve um ponto coerente com o local citado, sempre indicado como aproximado."""
    rua, bairro, referencia = (str(x or "").strip() for x in (rua, bairro, referencia))
    b_norm = _chave_bairro(bairro)
    if b_norm in {"juiz fora", "jf"}:
        bairro, b_norm = "", ""
    ref_txt = _chave_local(referencia)
    chave = _chave_rua(rua)
    nome_b = bairro or "Juiz de Fora"
    ref_rod = _ref_rodovia(rua)
    caete = re.search(r"\b(?:trevo (?:de )?caete|estrada (?:de )?caete|joao pires almeida)\b", ref_txt)
    if (ref_rod == "BR-267" and caete and b_norm in {"", "jardim esperanca"}
            or not rua and re.search(r"\btrevo caete\b", ref_txt) and b_norm in {"", "caete", "jardim esperanca"}):
        return _pin(_TREVO_CAETE, "Jardim Esperança", "trevo de Caeté, BR-267")
    andradas = re.search(r"\bandradas\b", ref_txt)
    if (chave in {"rio branco", "brasil avenida rio branco"} and andradas and b_norm in {"", "centro"}):
        return _pin(_RIO_BRANCO_ANDRADAS, nome_b, "Av. Rio Branco com Av. dos Andradas")
    if chave == "regina gabriela silva" and b_norm == "jardim esperanca":
        # OSM cadastra esta rua como Vila Santa Maria / Barão do Retiro, mas a
        # referência municipal e as notícias locais a situam em Jardim Esperança.
        return _pin(_REGINA_GABRIELA, "Jardim Esperança", "trecho de Rua Regina Gabriela da Silva")
    if ref_rod:
        p = _rodovias().get(ref_rod)
        return _pin((p["lat"], p["lon"]), "Juiz de Fora", f"eixo da {ref_rod}; trecho não confirmado") if p else None
    if re.search(r"[/;]|\b(?:com|esquina)\b", rua, re.I):
        return None  # rua primária ambígua; não aceite a primeira que o buscador devolver
    if chave == "juscelino kubitschek":
        trecho = _TRECHOS_JK.get(b_norm or _chave_bairro(re.sub(r"^(perto|proximo|altura)\s+", "", ref_txt)))
        if trecho:
            return _pin(trecho[:2], trecho[2], f"Av. JK, altura de {trecho[2]}")
        rua = "Avenida Presidente Juscelino Kubitschek"
    if chave in _VIAS_SEM_TRECHO and not (bairro or referencia):
        return _pin(_VIAS_SEM_TRECHO[chave], "Juiz de Fora", "eixo da via; trecho não confirmado")
    if rua:
        cruzamento = _cruzamento(rua, referencia) if referencia else None
        if cruzamento and not bairro:
            return _pin(cruzamento, nome_b, "cruzamento das vias citadas")
        # Aceita rua com bairro apenas quando o endereço do resultado confirma o bairro.
        # Quando não há bairro citado, continua aceitando a rua, marcada como trecho incerto.
        ponto = _buscar([rua, bairro], rua=rua, bairro=bairro)
        if ponto is None and bairro:
            ponto = _buscar([rua], rua=rua, bairro=bairro)
        if ponto:
            if cruzamento and _perto(cruzamento, ponto, 400):
                return _pin(cruzamento, nome_b, "cruzamento das vias citadas")
            return _pin(ponto, nome_b, "trecho da rua no bairro" if bairro else "eixo da via; trecho não confirmado")
        # Melhor uma posição real nessa via do que uma rua/bairro diferente. Se
        # não confirmamos o bairro junto, não atribua bairro ao ponto alternativo.
        fallback = _VIAS_SEM_TRECHO.get(chave)
        if not fallback and bairro:
            fallback = _buscar([rua], rua=rua)
        if not fallback:
            linhas = _linhas_pjf(rua)
            linha = max(linhas, key=len, default=[])
            if linha:
                lon, lat = linha[len(linha) // 2]
                if ponto_em_jf(lat, lon):
                    fallback = lat, lon
        if fallback:
            return _pin(fallback, "Juiz de Fora", "eixo da via; trecho não confirmado")
        return None
    if referencia:
        ponto = _buscar([referencia, bairro], bairro=bairro, local=referencia)
        if ponto:
            return _pin(ponto, nome_b, "referência citada")
    if bairro:
        centro = next((b for b in _bairros() if _chave_bairro(b["nome"]) == b_norm), None)
        if centro:
            return _pin((centro["lat"], centro["lon"]), centro["nome"], f"bairro {centro['nome']}")
        ponto = _buscar([bairro], local=bairro)
        if ponto:
            return _pin(ponto, nome_b, f"bairro {nome_b}")
    return None


def local_do_relato(analise):
    rua = analise.get("rua") or ""
    bairro = analise.get("bairro") or ""
    referencia = analise.get("referencia") or ""
    desc = _chave_local(analise.get("descricao", ""))
    # Caso observado: a descrição preserva Av. JK da fonte, mas o campo de rua
    # expande a sigla para outro endereço. Não aproveite o bairro da expansão errada.
    if re.search(r"\b(?:avenida|av) (?:jk|(?:presidente )?juscelino kubitschek)\b", desc):
        if rua and _chave_rua(rua) != "juscelino kubitschek" and (k := _chave_rua(rua)) and k not in desc:
            return "Avenida JK", "", ""
    if (_chave_rua(rua) == "juscelino kubitschek" and re.search(r"\b(?:bairros como|varios bairros|diferentes (?:bairros|regioes))\b", desc)):
        bairro, referencia = "", ""
    if (_chave_rua(rua) == "juscelino kubitschek" and _chave_bairro(bairro) in {"", "juiz fora", "jf"}
            and not referencia and re.search(r"\b(?:proximo ao|perto|altura) joquei\b", desc)):
        referencia = "Jóquei"
    if re.search(r"\btrevo caete\b", desc) and not rua and _chave_bairro(bairro) in {"", "caete", "jardim esperanca"}:
        referencia = "trevo de Caeté"
    if _ref_rodovia(rua) == "BR-267" and re.search(r"\b(?:estrada caete|joao pires almeida)\b", desc):
        referencia = "Estrada de Caeté / Rua João Pires de Almeida"
    if re.search(r"\b(?:avenida|av) rio branco com (?:a )?(?:rua|avenida|av) andradas\b", desc):
        if _chave_rua(rua) in {"rio branco", "brasil avenida rio branco"}:
            rua, referencia = "Avenida Rio Branco", "Av. dos Andradas"
    return rua, bairro, referencia

def geocodificar(rua, bairro, referencia=""):
    """(lat, lon, bairro_final) ou None (compatível com os chamadores antigos)."""
    g = geocodificar_info(rua, bairro, referencia)
    return (g["lat"], g["lon"], g["bairro"]) if g else None
