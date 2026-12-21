import datetime as dt
import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import zlib

import radar_approach as radar


def png_rgba(width, rows):
    """Build a tiny valid RGBA8 PNG for the decoder tests."""
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)
    raw = b"".join(b"\x00" + row for row in rows)
    header = struct.pack(">IIBBBBB", width, len(rows), 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def tile(width=256, height=256, cells=()):
    """Create an RGBA tile with rain rectangles (x0,y0,x1,y1,color)."""
    pixels = bytearray(width * height * 4)
    for x0, y0, x1, y1, color in cells:
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                i = (y * width + x) * 4
                pixels[i:i + 4] = bytes(color)
    return bytes(pixels)


class TestRainViewerApproach(unittest.TestCase):
    def test_tile_projection_centers_juiz_de_fora(self):
        tx, ty, px, py = radar.tile_point(radar.LAT_JF, radar.LON_JF)
        self.assertEqual((tx, ty), (48, 71))
        self.assertTrue(0 <= px < 256 and 0 <= py < 256)

    def test_png_rgba8_decoder(self):
        row = bytes([1, 2, 3, 255, 4, 5, 6, 0])
        width, height, decoded = radar._png_rgba8(png_rgba(2, [row]))
        self.assertEqual((width, height), (2, 1))
        self.assertEqual(decoded, row)

    def test_any_weak_rain_pixel_is_detected(self):
        self.assertEqual(radar.pixel_level(0, 100, 255, 255), "fraca")
        self.assertIsNone(radar.pixel_level(120, 120, 120, 255))
        self.assertIsNone(radar.pixel_level(0, 100, 255, 20))

    def test_two_consecutive_frames_moving_toward_jf_report_eta_direction_and_level(self):
        center = (150, 150)
        old = tile(cells=[(105, 148, 112, 152, (0, 100, 255, 255))])
        new = tile(cells=[(115, 148, 122, 152, (255, 30, 20, 255))])
        signal = radar.approach_from_rgba((1797882600, old, 256), (1797883200, new, 256), center)
        self.assertIsNotNone(signal)
        self.assertEqual(signal["direcao_movimento"], "E")
        self.assertEqual(signal["direcao_origem"], "W")
        self.assertEqual(signal["intensidade"], "forte")
        self.assertGreater(signal["eta_min"], 0)
        self.assertEqual(signal["frame_interval_min"], 10)
        self.assertTrue(signal["center_dry"])

    def test_intensity_uses_approaching_edge_not_stronger_echo_core(self):
        center = (150, 150)
        old = tile(cells=[(128, 148, 133, 152, (0, 100, 255, 255))])
        pixels = bytearray(tile(cells=[(138, 148, 145, 152, (0, 100, 255, 255))]))
        for y in range(149, 152):
            for x in range(138, 142):
                i = (y * 256 + x) * 4
                pixels[i:i + 4] = bytes((255, 30, 20, 255))
        signal = radar.approach_from_rgba((1797882600, old, 256), (1797883200, bytes(pixels), 256), center)
        self.assertIsNotNone(signal)
        self.assertEqual(signal["intensidade"], "fraca")

    def test_no_signal_when_any_pixel_in_central_five_by_five_window_is_wet(self):
        center = (150, 150)
        old = tile(cells=[(138, 148, 143, 152, (0, 100, 255, 255))])
        current = tile(cells=[(146, 148, 151, 152, (0, 100, 255, 255))])
        signal = radar.approach_from_rgba((1797882600, old, 256), (1797883200, current, 256), center)
        self.assertIsNone(signal)

    def test_no_signal_for_still_or_retreating_echo(self):
        center = (150, 150)
        still0 = tile(cells=[(105, 148, 112, 152, (0, 100, 255, 255))])
        still1 = tile(cells=[(105, 148, 112, 152, (0, 100, 255, 255))])
        away = tile(cells=[(95, 148, 102, 152, (0, 100, 255, 255))])
        self.assertIsNone(radar.approach_from_rgba((1797882600, still0, 256), (1797883200, still1, 256), center))
        self.assertIsNone(radar.approach_from_rgba((1797882600, still0, 256), (1797883200, away, 256), center))

    def test_no_signal_when_echo_reaches_central_window_or_frames_are_stale(self):
        center = (150, 150)
        old = tile(cells=[(130, 148, 136, 152, (0, 100, 255, 255))])
        reaches_center = tile(cells=[(146, 148, 153, 152, (0, 100, 255, 255))])
        self.assertIsNone(radar.approach_from_rgba((1797882600, old, 256), (1797883200, reaches_center, 256), center))
        outside_window = tile(cells=[(135, 148, 141, 152, (0, 100, 255, 255))])
        self.assertIsNone(radar.approach_from_rgba((1797882600, old, 256), (1797885000, outside_window, 256), center))

    def test_unrelated_distant_echo_does_not_match_track(self):
        center = (150, 150)
        old = tile(cells=[(60, 60, 65, 65, (0, 100, 255, 255))])
        new = tile(cells=[(130, 130, 135, 135, (0, 100, 255, 255))])
        self.assertIsNone(radar.approach_from_rgba((1797882600, old, 256), (1797883200, new, 256), center))

    def test_slow_far_echo_is_not_a_nearby_signal_but_near_echo_can_trigger(self):
        center = (150, 150)
        old = tile(cells=[(40, 148, 44, 152, (0, 100, 255, 255))])
        slow_far = tile(cells=[(42, 148, 46, 152, (0, 100, 255, 255))])
        self.assertIsNone(radar.approach_from_rgba((1797882600, old, 256), (1797883200, slow_far, 256), center))
        near_old = tile(cells=[(128, 148, 131, 152, (0, 100, 255, 255))])
        near_new = tile(cells=[(130, 148, 133, 152, (0, 100, 255, 255))])
        signal = radar.approach_from_rgba((1797882600, near_old, 256), (1797883200, near_new, 256), center)
        self.assertIsNotNone(signal)
        self.assertGreater(signal["eta_min"], radar.MAX_ETA_MIN)
        self.assertLessEqual(signal["distance_km"], radar.NEAR_JF_KM)

    def test_common_sentinel_interface_deduplicates_radar_episode(self):
        try:
            import chuva_sentinelas
        except ModuleNotFoundError:
            self.skipTest("common sentinel module is on the sibling branch")
        state = {"eventos": [], "fontes": {}}
        first_time = "2026-12-21T20:00:00+00:00"
        signal = {"direcao_movimento": "E", "direcao_origem": "W", "eta_min": 25,
                  "distance_km": 20, "intensidade": "fraca", "previous_frame_at": "2026-12-21T19:50:00+00:00",
                  "frame_at": first_time, "frame_interval_min": 10, "track_overlap": 0.7,
                  "center_dry": True}
        now = dt.datetime(2026, 12, 21, 20, 5, tzinfo=dt.timezone.utc)
        self.assertTrue(radar.aplicar_sinal(state, signal, first_time, now))
        self.assertEqual(len(state["eventos"]), 1)
        event_id = state["eventos"][0]["id"]
        second_time = "2026-12-21T20:10:00+00:00"
        signal["frame_at"] = second_time
        signal["previous_frame_at"] = first_time
        signal["eta_min"] = 15
        now += dt.timedelta(minutes=10)
        self.assertTrue(radar.aplicar_sinal(state, signal, second_time, now))
        self.assertEqual(len(state["eventos"]), 1)
        self.assertEqual(state["eventos"][0]["id"], event_id)
        self.assertEqual(state["controle_radar"]["evento_ativo"], event_id)
        self.assertEqual(state["controle_aproximacao"]["episodio"]["fontes"], ["RainViewer"])

    def test_production_expired_episode_renews_once_with_fresh_evidence(self):
        old_time = "2026-12-21T21:40:00+00:00"
        last_time = "2026-12-21T22:30:00+00:00"
        new_time = "2026-12-21T22:40:00+00:00"
        event_id = "chuva-radar:2026-12-21T21:40:00Z"
        first_detection = "2026-12-21T21:41:08.373977+00:00"
        state = {
            "eventos": [{"id": event_id, "tipo": "chuva_aproximando", "origem": "RainViewer",
                         "ativo": False, "observado_em": old_time, "frame_at": old_time,
                         "expira_em": "2026-12-21T22:15:00+00:00", "detectado_em": first_detection}],
            "controle_radar": {"ultimo_quadro": last_time, "evento_ativo": event_id},
            "controle_aproximacao": {"episodio": {"id": event_id, "ultima_evidencia_em": last_time,
                                                 "fontes": ["RainViewer"]}},
            "placar_chuva": {"por_evento": {event_id: {"resultado": "pendente"}}},
        }
        now = dt.datetime.fromisoformat("2026-12-21T22:40:40+00:00")
        signal = {"frame_at": new_time, "previous_frame_at": last_time, "frame_interval_min": 10,
                  "direcao_movimento": "E", "direcao_origem": "W", "distance_km": 9.7,
                  "eta_min": 30, "intensidade": "moderada", "track_overlap": 0.921}
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "alertas-v1.json"
            p.write_text(json.dumps(state), encoding="utf-8")
            with patch.object(radar, "detectar_aproximacao", return_value=(last_time, None, False)):
                self.assertEqual(radar.atualizar_aggregate(str(p), now), (True, False))
            with patch.object(radar, "detectar_aproximacao", return_value=(new_time, signal, True)):
                self.assertEqual(radar.atualizar_aggregate(str(p), now), (True, True))
            updated = json.loads(p.read_text(encoding="utf-8"))
            self.assertEqual(len(updated["eventos"]), 1)
            event = updated["eventos"][0]
            self.assertEqual(event["id"], event_id)
            self.assertEqual(event["detectado_em"], first_detection)
            self.assertTrue(event["ativo"])
            self.assertEqual(event["frame_at"], new_time)
            self.assertEqual(event["expira_em"], "2026-12-21T23:15:00+00:00")
            self.assertEqual(list(updated["placar_chuva"]["por_evento"]), [event_id])
            with patch.object(radar, "detectar_aproximacao", return_value=(new_time, None, False)):
                self.assertEqual(radar.atualizar_aggregate(str(p), now), (False, True))
            with patch.object(radar, "detectar_aproximacao", side_effect=TimeoutError):
                later = dt.datetime.fromisoformat("2026-12-21T23:16:00+00:00")
                self.assertEqual(radar.atualizar_aggregate(str(p), later), (True, False))
            self.assertIsNone(json.loads(p.read_text(encoding="utf-8"))["controle_radar"]["evento_ativo"])

            # The notification consumer ignores already-covered IDs, regardless of frame changes.
            def eligible_ids(aggregate, current_time):
                return {e["id"] for e in aggregate["eventos"] if e["id"] != event_id
                        and e["ativo"] and dt.datetime.fromisoformat(e["expira_em"]) > current_time}

            self.assertEqual(eligible_ids(updated, now), set())
            distinct = "2026-12-21T23:30:00+00:00"
            later = dt.datetime.fromisoformat("2026-12-21T23:31:00+00:00")
            distinct_signal = dict(signal, frame_at=distinct, previous_frame_at="2026-12-21T23:20:00+00:00")
            with patch.object(radar, "detectar_aproximacao", return_value=(distinct, distinct_signal, True)):
                self.assertEqual(radar.atualizar_aggregate(str(p), later), (True, True))
            final = json.loads(p.read_text(encoding="utf-8"))
            self.assertEqual(eligible_ids(final, later), {"chuva-radar:2026-12-21T23:30:00Z"})
            self.assertEqual(len(final["placar_chuva"]["por_evento"]), 2)

    def test_aggregate_persists_source_health_and_event_lifecycle(self):
        signal = {"direcao_movimento": "E", "direcao_origem": "W", "eta_min": 25,
                  "distance_km": 20, "intensidade": "fraca", "previous_frame_at": "2026-12-21T20:00:00+00:00",
                  "frame_at": "2026-12-21T20:10:00+00:00", "frame_interval_min": 10, "track_overlap": 0.7,
                  "center_dry": True}
        now = dt.datetime(2026, 12, 21, 20, 30, tzinfo=dt.timezone.utc)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "alertas-v1.json"
            path.write_text(json.dumps({"eventos": [], "fontes": {}, "controle_radar": {}}), encoding="utf-8")
            with patch.object(radar, "detectar_aproximacao", return_value=(signal["frame_at"], signal, True)):
                changed, opened = radar.atualizar_aggregate(str(path), now)
            state = json.loads(path.read_text(encoding="utf-8"))
            self.assertTrue(changed and opened)
            self.assertEqual(state["fontes"]["radar"]["estado"], "ok")
            self.assertEqual(state["eventos"][0]["tipo"], "chuva_aproximando")
            self.assertEqual(state["eventos"][0]["origem"], "RainViewer")
            with patch.object(radar, "detectar_aproximacao", return_value=(signal["frame_at"], None, False)):
                changed, opened = radar.atualizar_aggregate(str(path), now)
            self.assertFalse(changed)
            self.assertTrue(opened)
            next_frame = "2026-12-21T20:20:00+00:00"
            with patch.object(radar, "detectar_aproximacao", return_value=(next_frame, None, True)):
                changed, opened = radar.atualizar_aggregate(str(path), now)
            state = json.loads(path.read_text(encoding="utf-8"))
            self.assertTrue(changed)
            self.assertFalse(opened)
            self.assertFalse(state["eventos"][0]["ativo"])
            with patch.object(radar, "detectar_aproximacao", side_effect=TimeoutError):
                changed, opened = radar.atualizar_aggregate(str(path), now + dt.timedelta(minutes=30))
            state = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(state["fontes"]["radar"]["estado"], "indisponivel")

    def test_aggregate_event_is_deduplicated_and_closed_on_nonapproach(self):
        state = {"eventos": [], "controle_radar": {}}
        now = dt.datetime(2026, 12, 21, 20, 30, tzinfo=dt.timezone.utc)
        signal = {"direcao_movimento": "E", "direcao_origem": "W", "eta_min": 25,
                  "distance_km": 32, "intensidade": "fraca", "previous_frame_at": "2026-12-21T20:00:00+00:00",
                  "frame_at": "2026-12-21T20:10:00+00:00", "frame_interval_min": 10, "track_overlap": 0.7}
        self.assertTrue(radar.aplicar_sinal(state, signal, signal["frame_at"], now))
        self.assertEqual(len(state["eventos"]), 1)
        first_id = state["eventos"][0]["id"]
        signal2 = dict(signal, frame_at="2026-12-21T20:20:00+00:00", eta_min=15)
        self.assertTrue(radar.aplicar_sinal(state, signal2, signal2["frame_at"], now))
        self.assertEqual(len(state["eventos"]), 1)
        self.assertEqual(state["eventos"][0]["id"], first_id)
        self.assertTrue(radar.aplicar_sinal(state, None, "2026-12-21T20:30:00+00:00", now))
        self.assertFalse(state["eventos"][0]["ativo"])


if __name__ == "__main__":
    unittest.main()
