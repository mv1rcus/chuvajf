"""Detecção de ecos RainViewer que se aproximam do centro de Juiz de Fora.

Usa apenas quadros observados (nunca nowcast), intensidade da escala pública
RainViewer e deslocamento entre dois quadros sucessivos. O sinal é best-effort:
a fonte de radar pode atrasar, falhar ou não ver chuva ao nível do solo.
"""
from __future__ import annotations

from dataclasses import dataclass
import datetime as dt
import json
import math
import re
import struct
import urllib.request
import zlib

API = "https://api.rainviewer.com/public/weather-maps.json"
USER_AGENT = "ChuvaJF-radar/1.0 (+https://github.com/mv1rcus/chuvajf)"
LAT_JF = -21.7642
LON_JF = -43.3503
ZOOM = 7
TILE = 256
EARTH_KM = 6371.0088
# Um único pixel do ponto central do site é o limite de "já sobre o centro".
MAX_INTERVAL_MIN = 20
MIN_INTERVAL_MIN = 4
SOURCE_FRESHNESS_MIN = 25
# Broad physical sanity filter: reject implausible jumps between storm cells,
# not a distance-from-JF threshold. At this zoom it is far larger than normal
# frame-to-frame motion and prevents matching unrelated cells.
MAX_TRACK_SPEED_KMH = 200
MAX_ETA_MIN = 60
NEAR_JF_KM = 25


@dataclass(frozen=True)
class Frame:
    timestamp: int
    path: str


@dataclass(frozen=True)
class Cell:
    pixels: frozenset[tuple[int, int]]
    x: float
    y: float
    distance_px: float
    front_distance_px: float
    front_level: str


def tile_point(lat: float, lon: float, zoom: int = ZOOM) -> tuple[int, int, int, int]:
    n = 2 ** zoom
    fx = ((lon + 180) / 360) * n
    fy = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    tx, ty = math.floor(fx), math.floor(fy)
    return tx, ty, math.floor((fx - tx) * TILE), math.floor((fy - ty) * TILE)


def _png_rgba8(raw: bytes) -> tuple[int, int, bytes]:
    """Decode PNG RGBA8 with the PNG filters, using only Python's stdlib."""
    if not raw.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("tile RainViewer não é PNG")
    pos, width, height, bit_depth, color_type = 8, 0, 0, 0, 0
    compressed = bytearray()
    while pos + 12 <= len(raw):
        size = struct.unpack_from(">I", raw, pos)[0]
        kind = raw[pos + 4:pos + 8]
        body = raw[pos + 8:pos + 8 + size]
        if pos + 12 + size > len(raw):
            raise ValueError("chunk PNG truncado")
        if kind == b"IHDR":
            width, height, bit_depth, color_type, comp, filt, interlace = struct.unpack(">IIBBBBB", body)
            if bit_depth != 8 or color_type != 6 or comp != 0 or filt != 0 or interlace != 0:
                raise ValueError("formato PNG RainViewer não suportado")
        elif kind == b"IDAT":
            compressed.extend(body)
        elif kind == b"IEND":
            break
        pos += size + 12
    if not width or not height:
        raise ValueError("PNG sem dimensões")
    bpp, stride = 4, width * 4
    decoded = zlib.decompress(bytes(compressed))
    if len(decoded) != height * (stride + 1):
        raise ValueError("tamanho PNG inesperado")
    pixels = bytearray(height * stride)
    prev = bytearray(stride)
    offset = 0
    for y in range(height):
        filt = decoded[offset]
        src = decoded[offset + 1:offset + stride + 1]
        offset += stride + 1
        row = bytearray(stride)
        for i, value in enumerate(src):
            left = row[i - bpp] if i >= bpp else 0
            up = prev[i]
            upper_left = prev[i - bpp] if i >= bpp else 0
            if filt == 0:
                predictor = 0
            elif filt == 1:
                predictor = left
            elif filt == 2:
                predictor = up
            elif filt == 3:
                predictor = (left + up) // 2
            elif filt == 4:
                p = left + up - upper_left
                pa, pb, pc = abs(p - left), abs(p - up), abs(p - upper_left)
                predictor = left if pa <= pb and pa <= pc else up if pb <= pc else upper_left
            else:
                raise ValueError("filtro PNG desconhecido")
            row[i] = (value + predictor) & 255
        pixels[y * stride:(y + 1) * stride] = row
        prev = row
    return width, height, bytes(pixels)


def pixel_level(r: int, g: int, b: int, a: int) -> str | None:
    """RainViewer Universal Blue: ignore transparency and smoothing halos."""
    if a < 40 or max(r, g, b) - min(r, g, b) < 45:
        return None
    if r > 200 and (g < 110 or b > 150):
        return "forte"
    if r > 180:
        return "moderada"
    if b > r + 40 and b >= g - 20:
        return "fraca"
    return None


def _components(width: int, height: int, rgba: bytes, center: tuple[int, int]) -> tuple[list[Cell], bool]:
    levels: dict[tuple[int, int], str] = {}
    center_wet = False
    cx, cy = center
    for y in range(height):
        base = y * width * 4
        for x in range(width):
            i = base + x * 4
            level = pixel_level(*rgba[i:i + 4])
            if level:
                levels[(x, y)] = level
                if abs(x - cx) <= 2 and abs(y - cy) <= 2:
                    center_wet = True
    remaining = set(levels)
    cells: list[Cell] = []
    rank = {"fraca": 1, "moderada": 2, "forte": 3}
    while remaining:
        start = remaining.pop()
        stack = [start]
        points = [start]
        while stack:
            x, y = stack.pop()
            for yy in range(max(0, y - 1), min(height, y + 2)):
                for xx in range(max(0, x - 1), min(width, x + 2)):
                    p = (xx, yy)
                    if p in remaining:
                        remaining.remove(p)
                        stack.append(p)
                        points.append(p)
        xs = [p[0] for p in points]
        ys = [p[1] for p in points]
        xbar, ybar = sum(xs) / len(xs), sum(ys) / len(ys)
        front_distance = min(math.hypot(x - cx, y - cy) for x, y in points)
        front_level = max(
            (levels[p] for p in points if math.hypot(p[0] - cx, p[1] - cy) <= front_distance + 1),
            key=lambda level: rank[level],
        )
        cells.append(Cell(frozenset(points), xbar, ybar,
                          math.hypot(xbar - cx, ybar - cy), front_distance, front_level))
    cells.sort(key=lambda c: c.distance_px)
    return cells, center_wet


def _jaccard_after_translation(a: Cell, b: Cell) -> float:
    dx, dy = round(b.x - a.x), round(b.y - a.y)
    shifted = {(x + dx, y + dy) for x, y in a.pixels}
    union = len(shifted | b.pixels)
    return len(shifted & b.pixels) / union if union else 0.0


def _direction(dx: float, dy: float) -> str:
    # Tile x grows east and y grows south.
    angle = math.degrees(math.atan2(-dy, dx)) % 360
    sectors = ("E", "NE", "N", "NW", "W", "SW", "S", "SE")
    return sectors[int((angle + 22.5) // 45) % 8]


def _km_per_pixel(lat: float, zoom: int = ZOOM) -> float:
    return math.cos(math.radians(lat)) * (2 * math.pi * EARTH_KM) / (TILE * 2 ** zoom)


def approach_from_rgba(previous: tuple[int, bytes, int], current: tuple[int, bytes, int],
                       center: tuple[int, int]) -> dict | None:
    """Return an approach signal only if a tracked echo moves toward the JF center.

    Inputs are (timestamp, rgba_bytes, width); both frames must be observed frames.
    No millimeter or pixel-count floor is applied: a single RainViewer rain pixel can
    qualify, but only when two dated frames support the same cell's inward movement.
    """
    t0, p0, w0 = previous
    t1, p1, w1 = current
    dt_min = (t1 - t0) / 60
    if not MIN_INTERVAL_MIN <= dt_min <= MAX_INTERVAL_MIN or w0 != w1:
        return None
    prev_cells, _ = _components(w0, 256, p0, center)
    curr_cells, center_wet = _components(w1, 256, p1, center)
    if center_wet or not prev_cells or not curr_cells:
        return None
    km_px = _km_per_pixel(LAT_JF)
    candidates = []
    for old in prev_cells:
        for new in curr_cells:
            if new.distance_px >= old.distance_px:
                continue
            dx, dy = new.x - old.x, new.y - old.y
            travel_km = math.hypot(dx, dy) * km_px
            if travel_km / dt_min * 60 > MAX_TRACK_SPEED_KMH:
                continue
            # The tracked echo's displacement must point toward the target center.
            toward = (center[0] - new.x) * dx + (center[1] - new.y) * dy
            if toward <= 0:
                continue
            overlap = _jaccard_after_translation(old, new)
            # A moving echo must retain at least one translated pixel in common;
            # this rejects unrelated cells without imposing an arbitrary radius.
            if overlap <= 0:
                continue
            progress_km = (old.distance_px - new.distance_px) * km_px
            speed_km_min = progress_km / dt_min
            if speed_km_min <= 0:
                continue
            distance_km = new.front_distance_px * km_px
            eta = distance_km / speed_km_min
            if eta > MAX_ETA_MIN and distance_km > NEAR_JF_KM:
                continue
            direction = _direction(dx, dy)
            opposite = {"N": "S", "NE": "SW", "E": "W", "SE": "NW",
                        "S": "N", "SW": "NE", "W": "E", "NW": "SE"}[direction]
            candidates.append({
                "direcao_movimento": direction,
                "direcao_origem": opposite,
                "direction_vector_px": {"dx": round(dx, 2), "dy": round(dy, 2)},
                "distance_km": round(distance_km, 1),
                "eta_min": max(1, round(eta)),
                "intensidade": new.front_level,
                "previous_frame_at": dt.datetime.fromtimestamp(t0, dt.timezone.utc).isoformat(),
                "frame_at": dt.datetime.fromtimestamp(t1, dt.timezone.utc).isoformat(),
                "frame_interval_min": round(dt_min, 1),
                "track_overlap": round(overlap, 3),
                "center_dry": True,
            })
    return max(candidates, key=lambda c: (c["track_overlap"], -c["distance_km"])) if candidates else None


def fetch_frame_index(now: dt.datetime | None = None) -> tuple[str, list[Frame]]:
    req = urllib.request.Request(API, headers={"User-Agent": USER_AGENT, "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=12) as response:
        data = json.loads(response.read())
    host = data.get("host")
    if host != "https://tilecache.rainviewer.com":
        raise ValueError("host RainViewer inesperado")
    past = data.get("radar", {}).get("past", [])
    frames = [Frame(int(f["time"]), f["path"]) for f in past
              if isinstance(f, dict) and isinstance(f.get("time"), int)
              and isinstance(f.get("path"), str)
              and re.fullmatch(r"/v2/radar/[A-Za-z0-9]+", f["path"])]
    frames.sort(key=lambda f: f.timestamp)
    if len(frames) < 2:
        raise ValueError("RainViewer sem dois quadros observados")
    now_ts = int((now or dt.datetime.now(dt.timezone.utc)).timestamp())
    frames = [f for f in frames if f.timestamp <= now_ts + 5 * 60]
    if len(frames) < 2:
        raise ValueError("RainViewer sem dois quadros passados")
    if now_ts - frames[-1].timestamp > MAX_INTERVAL_MIN * 60:
        raise ValueError("RainViewer sem quadro recente")
    return host, frames[-2:]


def fetch_tile(host: str, frame: Frame) -> tuple[int, bytes, int]:
    tx, ty, _, _ = tile_point(LAT_JF, LON_JF)
    url = f"{host}{frame.path}/256/{ZOOM}/{tx}/{ty}/2/1_1.png"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=12) as response:
        width, height, rgba = _png_rgba8(response.read())
    if width != TILE or height != TILE:
        raise ValueError("tile RainViewer fora do tamanho esperado")
    _, _, cx, cy = tile_point(LAT_JF, LON_JF)
    return frame.timestamp, rgba, width


def _aviso_vigente(evento: dict, now: dt.datetime) -> bool:
    if not evento.get("ativo"):
        return False
    expira = evento.get("expira_em")
    if not isinstance(expira, str):
        return False
    try:
        return dt.datetime.fromisoformat(expira.replace("Z", "+00:00")) > now
    except (ValueError, TypeError):
        return False


def _limpar_referencia(estado: dict, now: dt.datetime) -> bool:
    controle = estado.setdefault("controle_radar", {})
    evento_id = controle.get("evento_ativo")
    if not evento_id:
        return False
    eventos = estado.get("eventos", [])
    if any(e.get("id") == evento_id and _aviso_vigente(e, now) for e in eventos):
        return False
    controle["evento_ativo"] = None
    return True


def aplicar_sinal(estado: dict, sinal: dict | None, frame_time: str,
                   agora: dt.datetime | None = None) -> bool:
    """Merge the radar signal into the public alert aggregate; True if changed."""
    now = (agora or dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc)
    events = estado.setdefault("eventos", [])
    radar_control = estado.setdefault("controle_radar", {})
    changed = _limpar_referencia(estado, now)
    changed = radar_control.get("ultimo_quadro") != frame_time or changed
    radar_control["ultimo_quadro"] = frame_time
    current_id = radar_control.get("evento_ativo")
    event = next((e for e in events if e.get("id") == current_id), None) if current_id else None

    if sinal is None:
        if event and event.get("ativo"):
            event.update(ativo=False, encerrado_em=now.isoformat(),
                         motivo_encerramento="sem_aproximacao_confirmada")
            radar_control["evento_ativo"] = None
            changed = True
        return changed

    event_payload = {
        "id": "chuva-radar:" + frame_time.replace("+00:00", "Z"),
        "tipo": "chuva_aproximando", "origem": "RainViewer", "origens": ["RainViewer"],
        "cobertura": "juiz_de_fora", "ativo": True, **sinal,
        "titulo": f"Chuva {sinal['intensidade']} se aproximando de Juiz de Fora",
        "criado_em": now.isoformat(), "detectado_em": now.isoformat(),
        "expira_em": (dt.datetime.fromisoformat(frame_time) + dt.timedelta(minutes=35)).isoformat(),
    }
    try:
        from chuva_sentinelas import publicar_aproximacao
    except ModuleNotFoundError as exc:
        if exc.name != "chuva_sentinelas":
            raise
        publicar_aproximacao = None
    if publicar_aproximacao:
        before_state = json.dumps(estado, sort_keys=True, ensure_ascii=False)
        publicar_aproximacao(estado, event_payload, now)
        after_state = json.dumps(estado, sort_keys=True, ensure_ascii=False)
        active = [e for e in estado.get("eventos", [])
                  if e.get("tipo") == "chuva_aproximando" and _aviso_vigente(e, now)
                  and "RainViewer" in (e.get("origens") or [e.get("origem")])]
        if active:
            radar_control["evento_ativo"] = active[-1]["id"]
        return changed or before_state != after_state

    if event is None or not event.get("ativo"):
        event = event_payload
        events.append(event)
        radar_control["evento_ativo"] = event["id"]
        changed = True
    before = dict(event)
    event.update({k: v for k, v in sinal.items() if k != "center_dry"})
    event.update(ativo=True, tipo="chuva_aproximando", origem="RainViewer",
                 origens=["RainViewer"], cobertura="juiz_de_fora",
                 titulo=f"Chuva {sinal['intensidade']} se aproximando de Juiz de Fora")
    return changed or event != before


def detectar_aproximacao(now: dt.datetime | None = None,
                         ultimo_quadro: str | None = None) -> tuple[str, dict | None, bool]:
    """Return newest observed frame, optional approach signal, and new-frame flag."""
    host, frames = fetch_frame_index(now)
    timestamp = dt.datetime.fromtimestamp(frames[1].timestamp, dt.timezone.utc).isoformat()
    if ultimo_quadro == timestamp:
        return timestamp, None, False
    old, new = fetch_tile(host, frames[0]), fetch_tile(host, frames[1])
    _, _, cx, cy = tile_point(LAT_JF, LON_JF)
    signal = approach_from_rgba(old, new, (cx, cy))
    return timestamp, signal, True


def _marcar_fonte(estado: dict, status: str, now: dt.datetime) -> bool:
    fontes = estado.setdefault("fontes", {})
    radar = fontes.setdefault("radar", {})
    verificado = radar.get("verificado_em")
    vencido = True
    if isinstance(verificado, str):
        try:
            vencido = (now - dt.datetime.fromisoformat(verificado.replace("Z", "+00:00"))).total_seconds() >= SOURCE_FRESHNESS_MIN * 60
        except ValueError:
            pass
    if radar.get("estado") == status and not vencido:
        return False
    radar.update(estado=status, verificado_em=now.isoformat())
    return True


def atualizar_aggregate(path: str, now: dt.datetime | None = None) -> tuple[bool, bool]:
    """Read RainViewer, merge any new-frame signal into aggregate JSON.

    Returns (changed, scan_should_open). A source failure is not dry weather.
    """
    with open(path, encoding="utf-8") as f:
        state = json.load(f)
    old_frame = state.get("controle_radar", {}).get("ultimo_quadro")
    current_time = (now or dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc)
    referencia_limpa = _limpar_referencia(state, current_time)
    try:
        frame_time, signal, new_frame = detectar_aproximacao(current_time, old_frame)
    except Exception as exc:
        print("RainViewer: sinal indisponível:", type(exc).__name__)
        changed = _marcar_fonte(state, "indisponivel", current_time) or referencia_limpa
        if changed:
            with open(path, "w", encoding="utf-8") as f:
                json.dump(state, f, ensure_ascii=False, indent=2, allow_nan=False)
                f.write("\n")
        return changed, bool(state.get("controle_radar", {}).get("evento_ativo"))
    changed = _marcar_fonte(state, "ok", current_time) or referencia_limpa
    if not new_frame:
        if changed:
            with open(path, "w", encoding="utf-8") as f:
                json.dump(state, f, ensure_ascii=False, indent=2, allow_nan=False)
                f.write("\n")
        return changed, bool(state.get("controle_radar", {}).get("evento_ativo"))
    changed = aplicar_sinal(state, signal, frame_time, current_time) or changed
    if changed:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False, indent=2, allow_nan=False)
            f.write("\n")
    active = bool(state.get("controle_radar", {}).get("evento_ativo"))
    return changed, bool(signal or active)

