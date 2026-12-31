"""Leitor de stories LOGADO (conta @robochuvajf, só leitura) via instagrapi.
- Conta dedicada criada pelo Marcus em 31/12/2026 pra isso ("bota essa conta pros robôs de chuvajf começar a ler
  os storys"). Antes dela a leitora era a @mv1thebest (aposentada em 27/11 por verificação) e, por poucas horas
  nesta madrugada, a @theoriavendo (abandonada porque o Instagram barrava o login de servidor nela).
- Usuário, senha, semente TOTP e sessão ficam na tabela privada public.ajf_segredos (RLS ligada, só a service role lê).
  Nada disso vai pro repositório nem pro log.
- A sessão persiste entre varreduras: só refaz o login quando o Instagram a derruba. Sem 2FA (caso desta conta)
  o login é feito pela web (accounts/login/ajax) e a leitura segue pelo sessionid; com 2FA, pela API com TOTP.
- Só lê: uma chamada em lote (GraphQL web) pros perfis. Não segue, não curte, não vê/marca story, não posta.
- Sessão derrubada: reloga sozinho; se o login também falhar, pausa 1h e tenta de novo. Challenge/checkpoint: pausa 2h e tenta de novo. 429: pausa 6h. Nunca fica parado 24h (regra do Marcus, 25/11). Em pausa, quem chama cai pro Apify."""
import json, os, sys, time, hmac, hashlib, struct, base64, random, urllib.parse
import common as c

CHAVE_SEG = "ig_robochuvajf"
CHAVE_EST = "ig_robochuvajf"


class Cedo(Exception):
    """Ainda não é hora de ler de novo (ou em pausa): quem chama não deve gastar o Apify também."""


class Falha(Exception):
    """Não deu pra ler logado: quem chama pode cair pro Apify."""


class Limite(Exception):
    """O Instagram respondeu 429 (limite de tentativas): pausa longa antes de tentar de novo."""


def _totp(seed):
    k = base64.b32decode(seed.replace(" ", "").upper() + "=" * (-len(seed.replace(" ", "")) % 8))
    h = hmac.new(k, struct.pack(">Q", int(time.time() // 30)), hashlib.sha1).digest()
    o = h[-1] & 15
    return "%06d" % ((struct.unpack(">I", h[o:o + 4])[0] & 0x7FFFFFFF) % 1000000)


def _seg():
    r = c._sb("GET", "ajf_segredos?select=valor&chave=eq." + CHAVE_SEG)
    if not r:
        raise Falha("sem credenciais em ajf_segredos")
    return r[0]["valor"]


def _gravar_seg(v):
    c._sb("POST", "ajf_segredos?on_conflict=chave", {"chave": CHAVE_SEG, "valor": v, "atualizado_em": c.agora().isoformat()},
          {"Prefer": "resolution=merge-duplicates,return=minimal"})


def _pausar(est, horas, motivo):
    """Pausa o leitor logado. O tempo dobra a cada falha seguida (recuo crescente), com teto de 12h:
    uma tentativa a cada varredura em cima de 429/checkpoint só piora o bloqueio do Instagram."""
    n = int(est.get("falhas_seguidas") or 0) + 1
    est["falhas_seguidas"] = n
    horas = min(12, horas * (2 ** (n - 1)))
    est["pausa_ate"] = time.time() + horas * 3600
    est["motivo"] = motivo
    c.estado_gravar(CHAVE_EST, est)
    c.log_robo("robo1_instagram", False, "Stories logado: pausa de %dh (%s, falha %d seguida)" % (horas, motivo, n))


def _instalar():
    try:
        import instagrapi  # noqa
    except ImportError:
        import subprocess
        subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "instagrapi"], check=True)


def _cliente(seg):
    from instagrapi import Client
    cl = Client()
    cl.delay_range = [2, 4]
    cl.request_timeout = 30
    if seg.get("sessao"):
        cl.set_settings(seg["sessao"])
    return cl


def _web_login(user, senha):
    """Login pela web (accounts/login/ajax) -> sessionid.
    O login por senha da API privada (bloks + chave de criptografia) quebra com frequência e falha antes de chegar
    no Instagram; a web responde de verdade e devolve o sessionid, que a leitura usa. Checkpoint vira
    ChallengeRequired: o robô pausa e o Marcus aprova no app em vez de o robô insistir."""
    import http.cookiejar, urllib.parse, urllib.request
    from instagrapi.exceptions import ChallengeRequired
    ua = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
          "Chrome/131.0.0.0 Safari/537.36")
    cj = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
    op.addheaders = [("User-Agent", ua), ("Accept-Language", "pt-BR,pt;q=0.9,en;q=0.8")]
    try:
        op.open("https://www.instagram.com/accounts/login/", timeout=30).read()
    except urllib.error.HTTPError as e:
        if e.code != 429:
            raise Falha("login web: HTTP %s na página de login" % e.code)
        time.sleep(45)  # 429 na página costuma ser passageiro: uma espera e uma nova tentativa
        try:
            op.open("https://www.instagram.com/accounts/login/", timeout=30).read()
        except urllib.error.HTTPError as e2:
            raise Limite("429 na página de login (HTTP %s)" % e2.code)
    csrf = next((c.value for c in cj if c.name == "csrftoken"), None)
    if not csrf:
        raise Falha("login web sem csrftoken")
    corpo = urllib.parse.urlencode({"username": user,
                                    "enc_password": "#PWD_INSTAGRAM_BROWSER:0:%d:%s" % (int(time.time()), senha),
                                    "queryParams": "{}", "optIntoOneTap": "false"}).encode()
    req = urllib.request.Request("https://www.instagram.com/api/v1/web/accounts/login/ajax/", data=corpo, method="POST",
                                 headers={"User-Agent": ua, "Content-Type": "application/x-www-form-urlencoded",
                                          "X-CSRFToken": csrf, "X-Instagram-AJAX": "1", "X-Requested-With": "XMLHttpRequest",
                                          "Referer": "https://www.instagram.com/accounts/login/",
                                          "Origin": "https://www.instagram.com", "Accept": "*/*"})
    try:
        bruto = op.open(req, timeout=40).read()
    except urllib.error.HTTPError as e:
        if e.code == 429:
            raise Limite("429 no login web")
        bruto = e.read()
    try:
        d = json.loads(bruto)
    except Exception:
        raise Falha("resposta de login fora do formato")
    # O Instagram sinaliza o desafio de formas diferentes: chave booleana, "message"/"checkpoint_url" ou lock.
    if (d.get("checkpoint_required") or d.get("checkpoint_url") or d.get("challenge") or d.get("lock")
            or d.get("two_factor_required") or "checkpoint" in str(d.get("message", "")).lower()
            or "challenge" in str(d.get("message", "")).lower()):
        raise ChallengeRequired("login pediu verificação (checkpoint)")
    if not d.get("authenticated"):
        raise Falha("login web recusado: %s" % str(d.get("message"))[:80])
    sid = next((c.value for c in cj if c.name == "sessionid"), None)
    if not sid:
        raise Falha("login web sem sessionid")
    return sid


def _login(cl, seg):
    if seg.get("totp"):  # conta com 2FA: login da API com código TOTP gerado aqui
        cl.login(seg["user"], seg["senha"], verification_code=_totp(seg["totp"]))
    else:  # sem 2FA (conta do robô): login pela web e leitura pelo sessionid
        sid = seg.get("sessionid") or _web_login(seg["user"], seg["senha"])
        seg["sessionid"] = sid
        cl.login_by_sessionid(sid)
    seg["sessao"] = cl.get_settings()
    _gravar_seg(seg)
    print("stories logado: login novo feito")


def _lote(cl, ids):
    body = cl.graphql_request(data={
        "variables": json.dumps({"reel_ids_arr": [str(i) for i in ids],
                                 "__relay_internal__pv__PolarisCommunityNoteStoriesLabelEnabledrelayprovider": True}),
        "doc_id": "29184890191114309", "fb_dtsg": cl.fb_dtsg, "fb_api_caller_class": "RelayModern",
        "fb_api_req_friendly_name": "PolarisStoriesV3ReelPageStandaloneQuery", "server_timestamps": "true"})
    try:
        return body["data"]["xdt_api__v1__feed__reels_media"]["reels_media"]
    except (KeyError, TypeError):
        raise Falha("resposta de stories fora do formato")


def _ids(cl, nomes, est):
    pks = est.setdefault("pks", {})
    novos = [n for n in nomes if n not in pks]
    for n in novos[:6]:  # no máximo 6 buscas por varredura (cada uma é uma chamada)
        try:
            pks[n] = int(cl.user_id_from_username(n))
        except Exception as e:
            pks[n] = 0  # não existe/mudou de nome: não tenta de novo
            print("stories logado: sem id de", n, type(e).__name__)
        time.sleep(random.uniform(2, 4))
    return [(n, pks[n]) for n in nomes if pks.get(n)]


def _linha(r, nome_por_id):
    """Item de story da API -> mesmo formato das linhas do Apify, pra reaproveitar o resto do robô."""
    u = r.get("user") or {}
    nome = u.get("username") or nome_por_id.get(str(u.get("pk") or u.get("id")), "")
    cap = r.get("caption")
    cap = cap.get("text") if isinstance(cap, dict) else (cap or "")
    locs = []
    for sl in (r.get("story_locations") or []):
        loc = (sl or {}).get("location") or {}
        if loc.get("name"):
            locs.append({"name": loc["name"]})
    tags = []
    for sh in (r.get("story_hashtags") or []):
        h = ((sh or {}).get("hashtag") or {}).get("name")
        if h:
            tags.append(h)
    video = r.get("media_type") == 2 and bool(r.get("video_versions"))
    cands = ((r.get("image_versions2") or {}).get("candidates")) or []
    img = cands[0].get("url") if cands else None
    import datetime as dt
    return {"status": "success", "storyId": str(r.get("pk") or r.get("id")).split("_")[0], "username": nome,
            "postedAt": dt.datetime.fromtimestamp(int(r["taken_at"]), dt.timezone.utc).isoformat(),
            "caption": cap, "locations": locs, "hashtags": tags,
            "mediaType": "video" if video else "image",
            "videoUrl": r["video_versions"][0].get("url") if video else None, "imageUrl": img, "mediaUrl": img}


def ler_stories(perfis, cfg):
    est = c.estado_ler(CHAVE_EST) or {}
    if est.get("desistir"):
        raise Falha("conta aposentada (regra do Marcus)")  # Marcus mandou desistir da @mv1thebest: Apify cobre ate a conta nova
    if time.time() < est.get("pausa_ate", 0):
        raise Falha("em pausa (%s)" % est.get("motivo", ""))  # pausado: deixa o Apify cobrir
    if time.time() - est.get("ultimo", 0) < cfg.get("intervalo_min", 30) * 60 - 60:
        raise Cedo()
    try:
        seg = _seg()
        _instalar()
        import instagrapi.exceptions as ex
    except Exception as e:
        raise Falha("preparo: %s %s" % (type(e).__name__, str(e)[:100]))
    est["ultimo"] = time.time()
    c.estado_gravar(CHAVE_EST, est)
    try:
        cl = _cliente(seg)
        if not seg.get("sessao"):
            _login(cl, seg)
        alvo = _ids(cl, perfis, est)
        nome_por_id = {str(i): n for n, i in alvo}
        from requests.exceptions import TooManyRedirects
        try:
            reels = _lote(cl, [i for _, i in alvo])
        except (ex.LoginRequired, TooManyRedirects):  # sessão caiu ou presa em loop de redirect: um único login novo
            _login(cl, seg)
            reels = _lote(cl, [i for _, i in alvo])
        seg["sessao"] = cl.get_settings()
        _gravar_seg(seg)  # guarda a sessão renovada
        linhas = []
        for reel in reels:
            for it in (reel.get("items") or []):
                try:
                    linhas.append(_linha(dict(it, user=it.get("user") or reel.get("user") or {}), nome_por_id))
                except Exception as e:
                    print("stories logado: item ignorado", type(e).__name__)
        est["ok"] = time.time()
        est["falhas_seguidas"] = 0  # leu de boa: zera o recuo
        c.estado_gravar(CHAVE_EST, est)
        return linhas
    except ex.LoginRequired as e:
        _pausar(est, 1, type(e).__name__)  # sessão derrubada e o relogin falhou: respira 1h e tenta de novo
        raise Falha(type(e).__name__)
    except (ex.ChallengeRequired, ex.ChallengeError, ex.FeedbackRequired, ex.TwoFactorRequired) as e:
        _pausar(est, 2, ("%s %s" % (type(e).__name__, str(e)[:60])).strip())  # challenge/checkpoint: com calma, espaçado, sem martelar (regra do Marcus, 25/11)
        raise Falha(type(e).__name__)
    except Limite as e:
        _pausar(est, 6, str(e)[:60])  # 429: respira 6h, igual à regra dos serviços (não martelar o Instagram)
        raise Falha(str(e)[:80])
    except ex.ClientError as e:
        msg = str(e)[:120]
        if "429" in msg or "Too Many" in msg or "wait a few minutes" in msg.lower():
            _pausar(est, 6, "429")
        raise Falha("%s %s" % (type(e).__name__, msg))
    except Falha:
        raise
    except Exception as e:
        if type(e).__name__ == "TooManyRedirects":
            _pausar(est, 1, type(e).__name__)  # loop de redirect mesmo após login novo: respira 1h, Apify cobre
        raise Falha("%s %s" % (type(e).__name__, str(e)[:100]))
