import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Ponto } from "@/lib/pontos";
import type { RainViewerData } from "@/lib/rainviewer";
import { temaNatalAtivo } from "@/lib/tema";
import { estadoNoel, noelNoMapa, POLO_NORTE } from "@/lib/papaiNoel";
import type { ViaAoVivo } from "@/lib/viasAoVivo";
import { countCommunityMediaView, reportMediaUrl, type ReportMedia } from "@/lib/reports";

const icons = { alagamento: "🌊", interdicao: "🚧", deslizamento: "⛰", sem_luz: "💡", relato: "📍" };
const colors = { alagamento: "#137eac", interdicao: "#bc5234", deslizamento: "#a0742a", sem_luz: "#6b5bb5", relato: "#127e86" };
const NOEL_SVG = (n: number) => `<svg viewBox="0 0 48 48" width="SZ" height="SZ"><path d="M8 26c1 14 7 20 16 20s15-6 16-20z" fill="#e9eef5" stroke="#8b97a6" stroke-width="1.2" stroke-linejoin="round"/><ellipse cx="24" cy="27" rx="10.5" ry="8" fill="#f6d3b3"/><path d="M8 25c0-12 8-19 18-19 4 0 7 2 9 4-3 0-4 2-3 4 3 2 5 6 5 11z" fill="#d62d2d"/><rect x="7" y="21" width="34" height="6" rx="3" fill="#fff" stroke="#8b97a6" stroke-width="1.2"/><circle cx="38" cy="9" r="4" fill="#fff" stroke="#8b97a6" stroke-width="1.2"/><circle cx="19.5" cy="28" r="1.7" fill="#222"/><circle cx="28.5" cy="28" r="1.7" fill="#222"/><circle cx="24" cy="31" r="2.4" fill="#e57373"/><path d="M13 35c3-4 8-3 11-1 3-2 8-3 11 1-3 3-8 3-11 1-3 2-8 2-11-1z" fill="#fff" stroke="#8b97a6" stroke-width="1.2" stroke-linejoin="round"/></svg>`.replace(/SZ/g, String(n));
const SITE = "https://chuvajf.vercel.app";
const RADAR_LEGEND: [string, string, string?][] = [["#6cd1eb", "fraca"], ["#0091ca", "fraca a média"], ["#ffd200", "moderada"], ["#f07a00", "forte"], ["#d8212a", "muito forte"], ["#d94fc0", "extrema", "granizo possível"]];


type MapRadarFrame = { key: string; url: string; time: number; forecast: boolean; bbox?: number[] };
type MapRadarLayer = { layer: L.GridLayer; frame: MapRadarFrame; ready: boolean; failed: boolean };


export default function RainMap({ pontos, showRadar, showVias = true, foco, onPick, selected, radarFrames, rv, viasAoVivo, modoAlerta = false }: {
  radarFrames?: { time: string; url: string; bbox: number[] }[] | undefined; radarStatus?: string | undefined;
  modoAlerta?: boolean;
  rv?: RainViewerData | null | undefined;
  viasAoVivo?: ViaAoVivo[] | undefined;
  pontos: Ponto[]; showRadar: boolean; showVias?: boolean | undefined; foco: Ponto | null;
  onPick?: ((lat: number, lng: number) => void) | undefined;
  selected?: { lat: number; lng: number } | null;
}) {

  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef<L.LayerGroup | null>(null);
  const markerLayers = useRef(new Map<string, L.Marker>());
  const markerSigs = useRef(new Map<string, string>());
  const selectedLayer = useRef<L.CircleMarker | null>(null);
  const openPonto = useRef<string | null>(null);
  const layers = useRef(new Map<string, MapRadarLayer>());
  const displayed = useRef<string | null>(null);
  const [layerRevision, setLayerRevision] = useState(0);
  const [cursor, setCursor] = useState<MapRadarFrame | null>(null);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [basemapError, setBasemapError] = useState(false);
  const noel = useRef<L.LayerGroup | null>(null);
  const [noelTexto, setNoelTexto] = useState<string | null>(null);
  const [mostrarFaixaNoel, setMostrarFaixaNoel] = useState(false);
  const faixaNoelJaMostrada = useRef(false);
  const natal = !modoAlerta && temaNatalAtivo() && noelNoMapa();
  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { scrollWheelZoom: false }).setView([-21.7642, -43.3503], 10);
    // Mapa base escuro de verdade (Esri World Dark Gray): ruas e cidades
    // legíveis no celular, sem depender de filtro invertendo mapa claro
    // (era o que deixava o mapa branco/lavado no aparelho do Marcus).
    const base = L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18, className: "dark-base", attribution: 'Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
    // Nomes de cidades/bairros numa camada acima do radar, pra chuva não
    // apagar os nomes. Os rótulos vêm escuros; o CSS inverte pra claro.
    if (!m.getPane("rotulos")) {
      const pane = m.createPane("rotulos");
      pane.style.zIndex = "450";
      pane.style.pointerEvents = "none";
    }
    L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18, pane: "rotulos", className: "dark-labels" }).addTo(m);
    // Reserva: se a Esri falhar, volta pro OpenStreetMap invertido.
    let errosBase = 0;
    let reserva: L.TileLayer | null = null;
    base.on("tileerror", () => {
      errosBase += 1;
      if (errosBase >= 3 && !reserva) {
        reserva = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, className: "dark-base-reserva", attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
        setBasemapError(true);
      }
    });
    L.circleMarker([-21.7642, -43.3503], { color: "#e0fafa", fillColor: "#22aaa8", fillOpacity: 1, radius: 6, weight: 2 }).bindTooltip("Juiz de Fora", { permanent: true, direction: "right" }).addTo(m);
    markers.current = L.layerGroup().addTo(m); map.current = m;
    const resize = new ResizeObserver(() => m.invalidateSize()); resize.observe(el.current);
    return () => { resize.disconnect(); m.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    if (modoAlerta) { map.current?.setView([-21.7642, -43.3503], 13, { animate: false }); setPlaying(false); }
  }, [modoAlerta]);
  useEffect(() => {
    const target = el.current;
    if (!target || !natal) { setMostrarFaixaNoel(false); return; }
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting || faixaNoelJaMostrada.current) return;
      faixaNoelJaMostrada.current = true;
      setMostrarFaixaNoel(true);
      timeout = setTimeout(() => setMostrarFaixaNoel(false), 30_000);
      observer.disconnect();
    }, { threshold: 0.1 });
    observer.observe(target);
    return () => { observer.disconnect(); if (timeout) clearTimeout(timeout); };
  }, [natal]);
  // Papai Noel (tema de Natal): parado no Polo Norte até 24/12, em JF entregando bairros no dia 25.
  useEffect(() => {
    const m = map.current; if (!m || !natal) return;
    const g = L.layerGroup().addTo(m); noel.current = g;
    const desenhar = () => {
      g.clearLayers();
      const e = estadoNoel(); setNoelTexto(e.texto);
      if (e.fase === "jf") {
        e.entregues.forEach(b => L.marker([b.lat, b.lon], { icon: L.divIcon({ className: "", html: '<div class="noel-entrega"></div>', iconSize: [12, 12] }), keyboard: false }).bindTooltip(`${b.nome}: presente entregue`).addTo(g));
        if (e.entregues.length) L.polyline([...e.entregues, e.atual].map(b => [b.lat, b.lon] as [number, number]), { color: "#ff6a6a", weight: 2, dashArray: "6 8" }).addTo(g);
      }
      if (e.fase === "polo") {
        // Vila do Polo Norte: Mamãe Noel, presentes, árvore, boneco de neve e rena ao lado do Papai Noel.
        const vila: [string, number, number, string, number][] = [["🤶", 80.9, 8, "Mamãe Noel · Polo Norte", 34], ["🎁", 80.6, -8, "Presentes do Papai Noel", 28], ["🎄", 81.3, -14, "Árvore de Natal", 30], ["⛄", 80.6, 15, "Boneco de neve", 28], ["🦌", 81.3, 14, "Rena do trenó", 28], ["🎁", 81.4, 4, "Mais presentes", 22]];
        vila.forEach(([emoji, lat, lon, nome, sz]) => L.marker([lat, lon], { icon: L.divIcon({ className: "", html: `<div class="noel-pino noel-vila" style="font-size:${sz}px;line-height:1">${emoji}</div>`, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] }), keyboard: false }).bindTooltip(nome).addTo(g));
      }
      santa = L.marker(e.pos, { icon: L.divIcon({ className: "noel-icone", html: `<div class="noel-pino${e.fase === "polo" ? " noel-parado" : ""}">${NOEL_SVG(44)}</div>`, iconSize: [44, 44], iconAnchor: [22, 22] }), zIndexOffset: 1000 }).bindTooltip(e.fase === "polo" ? "Papai Noel · Polo Norte" : `Papai Noel · ${e.atual.nome}`).addTo(g);
    };
    let santa: L.Marker | null = null;
    desenhar(); const t = setInterval(desenhar, 60000);
    // No Polo Norte ele anda um pouquinho de vez em quando (como quem prepara o trenó). Sem animação se o aparelho pede menos movimento.
    const quieto = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const passeio = setInterval(() => {
      if (quieto || !santa || estadoNoel().fase !== "polo" || Math.random() < 0.5) return;
      santa.setLatLng([POLO_NORTE[0] + (Math.random() * 3 - 1.5), POLO_NORTE[1] + (Math.random() * 8 - 4)]);
    }, 6000);
    return () => { clearInterval(t); clearInterval(passeio); g.remove(); noel.current = null; };
  }, [natal]);
  const irAoNoel = () => { const e = estadoNoel(); map.current?.flyTo(e.fase === "polo" ? POLO_NORTE : e.pos, e.fase === "polo" ? 4 : 15); };
  // Mantém os marcadores entre atualizações dos dados: só recria o pino quando
  // o conteúdo do ponto muda, para não derrubar um popup aberto (ex.: vídeo tocando).
  useEffect(() => {
    const group = markers.current; if (!group) return;
    const buildPopup = (p: Ponto) => {
      const popup = document.createElement("div");
      // Contador de visualizações da mídia do pino: 1 por sessão por relato.
      // Vídeo conta no play; foto conta ao abrir o pino (ela já aparece no popup).
      // Nunca bloqueia a mídia: em caso de falha o contador só não aparece.
      let viewCounted = false;
      const views = document.createElement("small");
      views.className = "popup-views";
      views.style.display = "none";
      const showViews = (n: number) => {
        views.textContent = `👁 ${n} ${n === 1 ? "visualização" : "visualizações"}`;
        views.style.display = "";
      };
      if (typeof p.views === "number" && p.views > 0) showViews(p.views);
      const registerView = () => {
        if (viewCounted) return;
        viewCounted = true;
        countCommunityMediaView(p.id).then((n) => { if (n !== null) showViews(n); });
      };
      // Cliques dentro do popup (controles do player de vídeo) chegam até
      // o contêiner do mapa: o Leaflet os trata como clique no mapa e fecha o popup,
      // cortando o vídeo. Bloqueamos a propagação na raiz do conteúdo do popup.
      L.DomEvent.disableClickPropagation(popup);
      popup.addEventListener("click", (e) => e.stopPropagation());
      popup.addEventListener("dblclick", (e) => e.stopPropagation());
      const name = document.createElement("strong"); name.textContent = p.nome;
      const text = document.createElement("p"); text.textContent = p.descricao;
      popup.append(name, text);
      if (p.media?.length) {
        const box = document.createElement("div"); box.className = "popup-media";
        const makeItem = (m: ReportMedia) => {
          const url = reportMediaUrl(m.path);
          if (m.kind === "video") {
            // O src precisa estar no elemento desde já: sem ele o play nativo dos
            // controles fica carregando para sempre. Com preload="none" o navegador
            // não baixa nada até a pessoa tocar no play do próprio player.
            const v = document.createElement("video"); v.controls = true; v.playsInline = true; v.preload = "none"; v.src = url;
            v.addEventListener("play", registerView);
            return v;
          }
          const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
          const img = document.createElement("img"); img.src = url; img.alt = `Foto do relato em ${p.nome}`; img.loading = "lazy";
          a.append(img); return a;
        };
        if (p.media.length === 1) {
          const m = p.media[0]!;
          box.append(makeItem(m));
          if (m.credit) { const c = document.createElement("small"); c.textContent = `Mídia: ${m.credit}`; box.append(c); }
        } else {
          // Várias mídias empilhadas estouram a altura do popup no celular e o
          // conteúdo não rola. Carrossel: uma mídia por vez, setas e indicadores.
          const car = document.createElement("div"); car.className = "popup-media-carousel";
          const vp = document.createElement("div"); vp.className = "popup-media-viewport";
          const track = document.createElement("div"); track.className = "popup-media-track";
          p.media.forEach(m => { const slide = document.createElement("div"); slide.className = "popup-media-slide"; slide.append(makeItem(m)); track.append(slide); });
          vp.append(track); car.append(vp);
          const dots = document.createElement("div"); dots.className = "popup-media-dots";
          const credit = document.createElement("small"); credit.className = "popup-media-credit";
          let i = 0;
          const go = (k: number) => {
            i = (k + p.media!.length) % p.media!.length;
            track.style.transform = `translateX(-${i * 100}%)`;
            [...dots.children].forEach((d, k2) => d.classList.toggle("on", k2 === i));
            track.querySelectorAll("video").forEach((v, k2) => { if (k2 !== i) v.pause(); });
            const cr = p.media![i]!.credit;
            credit.textContent = cr ? `Mídia: ${cr}` : ""; credit.style.display = cr ? "" : "none";
          };
          p.media.forEach((_, k) => { const d = document.createElement("button"); d.type = "button"; d.setAttribute("aria-label", `Mídia ${k + 1} de ${p.media!.length}`); d.addEventListener("click", () => go(k)); dots.append(d); });
          const nav = (label: string, cls: string, step: number, aria: string) => {
            const b = document.createElement("button"); b.type = "button"; b.className = `popup-media-nav ${cls}`; b.textContent = label; b.setAttribute("aria-label", aria);
            b.addEventListener("click", () => go(i + step)); return b;
          };
          car.append(nav("\u2039", "prev", -1, "Mídia anterior"), nav("\u203a", "next", 1, "Próxima mídia"));
          box.append(car, dots, credit); go(0);
        }
        box.append(views);
        popup.append(box);
      }
      const shareText = `${p.nome}: ${p.descricao}. Compartilhado pelo ChuvaJF, projeto independente: ${SITE}/#ocorrencias`;
      const share = document.createElement("a");
      share.className = "popup-share";
      share.textContent = "Compartilhar no WhatsApp";
      share.href = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
      share.target = "_blank"; share.rel = "noopener noreferrer";
      share.addEventListener("click", (e) => { if (typeof navigator.share === "function") { e.preventDefault(); navigator.share({ text: shareText }).catch(() => {}); } });
      popup.append(share);
      const onOpen = p.media?.length && !p.media.some((m) => m.kind === "video") ? registerView : undefined;
      return { el: popup, onOpen };
    };
    const seen = new Set<string>();
    pontos.forEach(p => {
      seen.add(p.id);
      // views muda a cada visualização e não pode derrubar um popup aberto (vídeo tocando)
      const sig = JSON.stringify({ ...p, views: undefined });
      if (markerSigs.current.get(p.id) === sig) return;
      const old = markerLayers.current.get(p.id);
      if (old) group.removeLayer(old);
      const icon = L.divIcon({ className: "", html: `<div class="pin" style="background:${colors[p.tipo]}">${icons[p.tipo]}</div>`, iconSize: [32, 32], iconAnchor: [16, 16] });
      const built = buildPopup(p);
      const marker = L.marker([p.lat, p.lng], { icon }).bindPopup(built.el, { maxWidth: Math.min(250, window.innerWidth - 56), keepInView: true, autoPanPadding: L.point(28, 90) });
      marker.on("popupopen", () => { openPonto.current = p.id; built.onOpen?.(); });
      marker.on("popupclose", () => { if (openPonto.current === p.id) openPonto.current = null; });
      marker.addTo(group);
      markerLayers.current.set(p.id, marker);
      markerSigs.current.set(p.id, sig);
      if (openPonto.current === p.id) marker.openPopup();
    });
    markerLayers.current.forEach((layer, id) => {
      if (!seen.has(id)) { group.removeLayer(layer); markerLayers.current.delete(id); markerSigs.current.delete(id); }
    });
    if (selectedLayer.current) { group.removeLayer(selectedLayer.current); selectedLayer.current = null; }
    if (selected) selectedLayer.current = L.circleMarker([selected.lat, selected.lng], { color: "#127e86", fillColor: "#127e86", fillOpacity: .3, radius: 13 }).bindTooltip("Local selecionado").addTo(group);
  }, [pontos, selected]);
  // Ruas interditadas AO VIVO (PJF em Alerta / Waze): marcadas no mapa por
  // padrão (pedido do Marcus, 23/12/2026), só o que está interditado agora.
  const vias = useRef<L.LayerGroup | null>(null);
  useEffect(() => {
    const m = map.current; if (!m || !showVias) return;
    const g = L.layerGroup().addTo(m); vias.current = g;
    (viasAoVivo ?? []).forEach(v => {
      const icon = L.divIcon({ className: "", html: `<div class="via-pin" style="background:#b91c1c">🚧</div>`, iconSize: [30, 30], iconAnchor: [15, 15] });
      // Halo vermelho sob o pino, pra interdição saltar sobre o mapa escuro e o radar.
      L.circleMarker([v.lat, v.lon], { color: "#ef4444", weight: 2, fillColor: "#ef4444", fillOpacity: .25, radius: 16, interactive: false }).addTo(g);
      const popup = document.createElement("div"); popup.className = "via-popup";
      const tag = document.createElement("small"); tag.className = "via-tag"; tag.textContent = "🚧 Interditada agora";
      const rua = document.createElement("strong"); rua.textContent = v.rua;
      const cidade = document.createElement("p"); cidade.textContent = "Juiz de Fora";
      popup.append(tag, rua, cidade);
      if (v.desde) {
        const desde = document.createElement("p");
        desde.textContent = `No Waze desde ${new Date(v.desde).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}.`;
        popup.append(desde);
      }
      const fonte = document.createElement("p"); fonte.className = "via-fonte";
      fonte.textContent = "Fonte: PJF em Alerta / Waze · atualiza a cada 5 min";
      const aprox = document.createElement("small"); aprox.className = "via-aprox";
      aprox.textContent = "Posição aproximada.";
      popup.append(fonte, aprox);
      L.marker([v.lat, v.lon], { icon, zIndexOffset: 500, title: v.rua, alt: `Via interditada agora: ${v.rua}` }).bindPopup(popup, { maxWidth: Math.min(250, window.innerWidth - 56), keepInView: true, autoPanPadding: L.point(28, 90) }).addTo(g);
    });
    return () => { g.remove(); vias.current = null; };
  }, [showVias, viasAoVivo]);
  useEffect(() => {
    const m = map.current; if (!m || !onPick) return;
    const click = (e: L.LeafletMouseEvent) => onPick(e.latlng.lat, e.latlng.lng);
    m.on("click", click); m.getContainer().style.cursor = "crosshair";
    return () => { m.off("click", click); m.getContainer().style.cursor = ""; };
  }, [onPick]);
  useEffect(() => { if (foco) map.current?.flyTo([foco.lat, foco.lng], 15); }, [foco]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const framesFromRainViewer = useMemo<MapRadarFrame[]>(() => (rv?.frames ?? []).map(f => ({
    key: `rainviewer:${f.time}:${rv!.host}${f.path}`,
    url: `${rv!.host}${f.path}/256/{z}/{x}/{y}/4/1_1.png`,
    time: f.time * 1000,
    forecast: !!f.forecast,
  })), [rv]);
  const framesFromInpe = useMemo<MapRadarFrame[]>(() => (radarFrames ?? []).map(f => ({
    key: `inpe:${f.time}:${f.url}`,
    url: f.url, time: Date.parse(f.time), forecast: false, bbox: f.bbox,
  })), [radarFrames]);
  const latestRv = framesFromRainViewer.filter(f => !f.forecast).at(-1);
  const latestInpe = framesFromInpe.at(-1);
  const source = latestRv && now - latestRv.time <= 30 * 60000 ? "rainviewer"
    : latestInpe && now - latestInpe.time <= 90 * 60000 ? "inpe" : null;
  const frames = source === "rainviewer" ? framesFromRainViewer : source === "inpe" ? framesFromInpe : null;
  const latest = source === "rainviewer" ? latestRv : source === "inpe" ? latestInpe : undefined;

  useEffect(() => {
    const m = map.current; if (!m) return;
    const requested = new Set(showRadar ? frames?.map(f => f.key) : []);
    // Keep the displayed layer until a replacement is ready, even if the index dropped it.
    for (const [key, entry] of layers.current) {
      if (!requested.has(key) && !(showRadar && source && key === displayed.current && key.startsWith(`${source}:`))) {
        entry.layer.remove(); layers.current.delete(key);
      }
    }
    if (!showRadar || !frames) { displayed.current = null; return; }
    const invalidate = () => setLayerRevision(n => n + 1);
    for (const f of frames) {
      if (layers.current.has(f.key)) continue;
      let layer: L.GridLayer;
      if (!f.bbox) {
        layer = L.tileLayer(f.url, { maxNativeZoom: 7, opacity: 0, zIndex: 400, attribution: 'Radar: <a href="https://www.rainviewer.com/" target="_blank" rel="noreferrer">RainViewer</a>' });
      } else {
        const [west, south, east, north] = f.bbox as [number, number, number, number];
        const image = new Image(); image.src = f.url;
        const makeTile = (coords: L.Coords, done: L.DoneCallback) => {
          const canvas = document.createElement("canvas"); canvas.width = 256; canvas.height = 256;
          const paint = () => {
            const ctx = canvas.getContext("2d"); if (!ctx) { done(undefined, canvas); return; }
            const left = m.unproject(L.point(coords.x * 256, coords.y * 256), coords.z).lng;
            const right = m.unproject(L.point((coords.x + 1) * 256, coords.y * 256), coords.z).lng;
            const sx = (left - west) / (east - west) * image.width;
            const sw = (right - left) / (east - west) * image.width;
            for (let y = 0; y < 256; y++) {
              const latTop = m.unproject(L.point(coords.x * 256, coords.y * 256 + y), coords.z).lat;
              const latBottom = m.unproject(L.point(coords.x * 256, coords.y * 256 + y + 1), coords.z).lat;
              const sy = (north - latTop) / (north - south) * image.height;
              const sh = (latTop - latBottom) / (north - south) * image.height;
              if (sy >= 0 && sy < image.height) ctx.drawImage(image, sx, sy, sw, Math.max(sh, .01), 0, y, 256, 1);
            }
            done(undefined, canvas);
          };
          if (image.complete && image.naturalWidth) paint();
          else { image.addEventListener("load", paint, { once: true }); image.addEventListener("error", () => { done(new Error("Radar indisponível"), canvas); }, { once: true }); }
          return canvas;
        };
        class RadarLayer extends L.GridLayer { public override createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement { return makeTile(coords, done); } }
        layer = new RadarLayer({ opacity: 0, zIndex: 400, attribution: '<a href="https://data.inpe.br/dados/radares-meteorologicos/">Radar: INPE / DECEA</a>' });
      }
      const entry = { layer, frame: f, ready: false, failed: false };
      layers.current.set(f.key, entry);
      layer.on("loading", () => { entry.failed = false; });
      layer.on("tileerror", () => { entry.failed = true; });
      layer.on("load", () => {
        entry.ready = !entry.failed;
        invalidate();
      });
      layer.addTo(m);
    }
  }, [source, frames, showRadar]);

  // Use stable frame keys, not array positions, across repeated or sliding indexes.
  const playable = useMemo(() => showRadar ? (frames ?? []).filter(f => layers.current.get(f.key)?.ready) : [], [frames, layerRevision, showRadar]);
  const retained = displayed.current ? layers.current.get(displayed.current) : undefined;
  const freshAfter = now - (source === "rainviewer" ? 30 : 90) * 60000;
  const loadedLive = playable.filter(f => !f.forecast && f.time >= freshAfter).at(-1);
  const retainedLive = retained && retained.frame.key.startsWith(`${source}:`) && !retained.frame.forecast && retained.frame.time >= freshAfter
    ? retained.frame : undefined;
  const live = retainedLive && (!loadedLive || retainedLive.time > loadedLive.time) ? retainedLive : loadedLive;
  const current = !showRadar ? undefined : playing && cursor
    ? playable.find(f => f.key === cursor.key) ?? playable.find(f => f.time >= cursor.time) ?? live
    : live;
  const currentKey = current?.key;
  useEffect(() => {
    displayed.current = currentKey ?? null;
    const allowed = new Set(showRadar ? frames?.map(f => f.key) : []);
    for (const [key, entry] of layers.current) {
      if (key === currentKey) entry.layer.setOpacity(.55);
      else if (allowed.has(key)) entry.layer.setOpacity(0);
      else { entry.layer.remove(); layers.current.delete(key); }
    }
  }, [currentKey, frames, showRadar, layerRevision]);
  const playFrames = useRef(playable);
  useEffect(() => { playFrames.current = playable; }, [playable]);
  useEffect(() => {
    if (!showRadar || !source || !playing) return;
    const timer = setInterval(() => setCursor(previous => {
      const options = playFrames.current;
      return options.find(f => f.time > (previous?.time ?? Infinity)) ?? options[0] ?? null;
    }), source === "rainviewer" ? 900 : 1600);
    return () => clearInterval(timer);
  }, [showRadar, source, playing]);
  const index = frames?.findIndex(f => f.key === currentKey) ?? -1;
  const frameCount = frames?.length ?? 0;
  const currentTime = current?.time;
  const ageMin = currentTime ? Math.max(0, Math.round((now - currentTime) / 60000)) : null;
  const currentForecast = !!current?.forecast;
  const hasForecast = playable.some(f => f.forecast);
  const radarError = !!latest && !current && !!layers.current.get(latest.key)?.failed;
  const showingPrevious = !playing && current && latest && current.key !== latest.key;
  return <div className="rain-map-layout"><div className="rain-map-canvas"><div ref={el} style={{ height: "100%" }}/>{natal && mostrarFaixaNoel && noelTexto && <div className="noel-faixa" role="status">{noelTexto}</div>}{natal && <button className="noel-botao" onClick={irAoNoel} aria-label="Ver onde está o Papai Noel" title="Onde está o Papai Noel?" dangerouslySetInnerHTML={{ __html: NOEL_SVG(34) }}/>}<div className="map-views"><button onClick={() => map.current?.setView([-21.7642, -43.3503], 9)}>Região / chuva</button><button onClick={() => map.current?.setView([-21.7642, -43.3503], 13)}>Ruas de JF</button></div>{basemapError && <div className="radar-status" role="status">Mapa de fundo indisponível. Consulte a lista de relatos ao lado.</div>}</div>{showRadar && source === "rainviewer" && <div className="radar-legend" role="group" aria-label="Legenda de intensidade do radar"><div className="radar-legend-head"><b>Intensidade da chuva</b><span>do mais fraco ao mais forte</span></div><div className="radar-legend-bar" aria-hidden="true">{RADAR_LEGEND.map(([c]) => <i key={c} style={{ background: c }}/>)}</div><ul className="radar-legend-items">{RADAR_LEGEND.map(([c, t, d]) => <li key={t}><i style={{ background: c }} aria-hidden="true"/><span><b>{t}</b>{d && <small>{d}</small>}</span></li>)}</ul><p className="radar-legend-note">Cores aproximadas, escala do RainViewer. O mapa mostra eco de chuva, não milímetros.</p></div>}{showRadar && <div className="radar-caption-outside" role="status">{radarError || !source ? <p className="rc-note">Radar recente indisponível. Mapa vazio não indica ausência de chuva.</p> : currentTime !== undefined ? <><div className="rc-top"><span className={playing ? "rc-badge rc-anim" : "rc-badge rc-live"}><i/>{playing ? "ANIMAÇÃO" : ageMin !== null && ageMin >= 1 ? `HÁ ${ageMin} MIN` : "AGORA"}</span><span className="rc-src">{source === "rainviewer" ? "RainViewer · mosaico de radares" : "INPE / Pico do Couto"}</span></div><div className="rc-time"><b>{new Date(currentTime).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}</b>{playing ? <small>quadro {index + 1}/{frameCount} · {currentForecast ? `previsão daqui a ${Math.max(0, Math.round((currentTime - now) / 60000))} min` : `há ${ageMin} min`}</small> : <small>há {ageMin} min · {showingPrevious ? "último quadro carregado" : "atualiza a cada ~10 min"}</small>}</div><button className="rc-play" onClick={() => { setCursor(playing ? null : current ?? null); setPlaying(!playing); }} aria-label={playing ? "Voltar ao quadro mais recente" : hasForecast ? "Animar histórico e previsão do radar" : "Animar histórico de chuva observada"}>{playing ? "■ Voltar ao quadro mais recente" : hasForecast ? "▶ Animar últimas 2h e previsão (~30 min)" : "▶ Animar últimas 2h"}</button>{!playing && <p className="rc-note">O radar mede a chuva do alto e a imagem chega com alguns minutos de atraso.</p>}</> : <p className="rc-note">Consultando radar passado…</p>}</div>}</div>;
}
