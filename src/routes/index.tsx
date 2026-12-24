import { createFileRoute } from "@tanstack/react-router";
import glassControls from "@/components/glass-controls.css?raw";
import { Suspense, useEffect, useState } from "react";
import { Zap, CloudRain, ArrowUpRight, MapPin, ShieldCheck, Clock3, Plus, X, Navigation, RefreshCw, Share2, Instagram, TriangleAlert } from "lucide-react";
import { ehAvisoDeTemperatura, useAvisos } from "@/lib/inmet";
import { emVigor, useModoAlerta } from "@/lib/modoAlerta";
import { URL_SIMGE } from "@/lib/simge";
import { BAIRROS, buscarBairros, sugerirBairro, type Bairro } from "@/lib/bairros";
import { useAlertaDC, horaAlertaDC } from "@/lib/defesacivil";
import { VentoCard } from "@/components/VentoCard";
import { Fresco } from "@/components/Fresco";
import { buscarRaios, type Raios } from "@/lib/raios";
import { getEnvironment, type EnvironmentData } from "@/lib/environment";
import { resumirChuva } from "@/lib/chuva";
import { RadarSelo } from "@/components/RadarSelo";
import { AvisosTemperatura } from "@/components/AvisosTemperatura";
import { buscarViasAoVivo, type RespostaVias } from "@/lib/viasAoVivo";
import { getRainViewer, type RainViewerData } from "@/lib/rainviewer";
import { loadCommunityReports, submitCommunityReport, reactToCommunityReport, withdrawCommunityReport, uploadReportMedia, mediaMaxBytes, videoMaxBytes, type CommunityReport, type ReportMedia } from "@/lib/reports";
import type { Ponto } from "@/lib/pontos";
import { lazyWithRetry } from "@/lib/lazy-retry";
import { riverReadingAge, riverReadingStale } from "@/lib/river-freshness";
import { InstallApp } from "@/components/InstallApp";
import { StormScene } from "@/components/StormScene";
import { MapBoundary } from "@/components/MapBoundary";
import { NatalTema, NatalLuzes, GorroNatal, natalCss, temaNatalAtivo } from "@/components/NatalTema"; // NATAL

const RainMap = lazyWithRetry(() => import("@/components/RainMap"));
export const Route = createFileRoute("/")({ head: () => ({ meta: [
  { title: "ChuvaJF | Chuva e relatos da cidade" },
  { name: "description", content: "Previsão de chuva para Juiz de Fora, avisos do INMET e relatos de ocorrências. Projeto independente, não substitui a Defesa Civil." },
  { property: "og:title", content: "ChuvaJF | Chuva e relatos da cidade" },
  { property: "og:description", content: "Previsão de chuva para Juiz de Fora, avisos do INMET e relatos de ocorrências. Projeto independente, não substitui a Defesa Civil." },
  { property: "og:type", content: "website" },
  { property: "og:url", content: "https://chuvajf.vercel.app/" },
  { property: "og:image", content: "https://chuvajf.vercel.app/og-image.png" },
  { property: "og:image:width", content: "1200" },
  { property: "og:image:height", content: "630" },
  { property: "og:locale", content: "pt_BR" },
  { name: "twitter:card", content: "summary_large_image" },
  { name: "twitter:title", content: "ChuvaJF | Chuva e relatos da cidade" },
  { name: "twitter:description", content: "Previsão de chuva para Juiz de Fora, avisos do INMET e relatos de ocorrências. Projeto independente, não substitui a Defesa Civil." },
  { name: "twitter:image", content: "https://chuvajf.vercel.app/og-image.png" },
] }), component: Index });

type Hour = { time: string; mm: number; probability: number };
type Forecast = { hours: Hour[]; fetchedAt: number };
type Report = CommunityReport;
const API = true;
// Redes sociais do ChuvaJF.
const SOCIAL = {
  instagram: { url: "https://www.instagram.com/chuvajf.com.br/", handle: "@chuvajf.com.br" },
  tiktok: { url: "https://www.tiktok.com/@chuvajf.com.br", handle: "@chuvajf.com.br" },
};
const TikTokIcon = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/></svg>
);
const labels = { alagamento: "Alagamento", interdicao: "Interdição", deslizamento: "Deslizamento", sem_luz: "Sem luz" };
const clock = (date: string | number) => new Date(date).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const dateTime = (date: string) => new Date(date).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
function validLocation(lat: number, lng: number) { return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -22.1 && lat <= -21.3 && lng >= -43.9 && lng <= -42.9; }
function validReport(x: Report) { return x && typeof x.id === "string" && typeof x.street === "string" && typeof x.neighborhood === "string" && typeof x.description === "string" && x.kind in labels && x.status === "community" && x.source === "citizen" && Number.isSafeInteger(x.seen_count) && x.seen_count >= 0 && validLocation(x.lat, x.lng) && Number.isFinite(Date.parse(x.observed_at)) && Date.parse(x.observed_at) <= Date.now() + 60000 && Date.parse(x.expires_at) > Date.now(); }

function Index() {
  const { avisos, status: officialStatus, atualizado } = useAvisos();
  const { alerta: alertaDC, status: statusDC, fonteAtualizada: fonteDC } = useAlertaDC();
  const [mounted, setMounted] = useState(false);
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [weatherError, setWeatherError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reports, setReports] = useState<Report[]>([]);
  const [reportsStatus, setReportsStatus] = useState("loading");
  const [reportsAt, setReportsAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const saidaTxt = now < Date.parse("2026-11-29T23:00:00Z") ? "às 20h de hoje (29/11), por causa do temporal; nos outros dias, 5h após o horário observado" : "5h após o horário observado";
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [showForm, setShowForm] = useState(false);
  const [radar, setRadar] = useState(true);
  // Pins de ruas interditadas aparecem no mapa por padrão (pedido do Marcus, 23/12/2026).
  const [vias, setVias] = useState(true);
  const [viasAoVivo, setViasAoVivo] = useState<RespostaVias | null>(null);
  const [environment, setEnvironment] = useState<EnvironmentData | null>(null);
  const [environmentError, setEnvironmentError] = useState(false);
  const [focus, setFocus] = useState<Ponto | null>(null);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locationNote, setLocationNote] = useState("");
  const [submission, setSubmission] = useState("");
  const [sending, setSending] = useState(false);
  const [actionNote, setActionNote] = useState("");
  const [acting, setActing] = useState(false);
  const [requestId, setRequestId] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [raios, setRaios] = useState<Raios | null>(null);
  const [raiosError, setRaiosError] = useState(false);
  const [rv, setRv] = useState<RainViewerData | null>(null);
  const [rvError, setRvError] = useState(false);
  const [bairro, setBairro] = useState<Bairro | null>(null);
  const [bairroQuery, setBairroQuery] = useState("");
  const [bairroOpen, setBairroOpen] = useState(false);
  const [gpsNote, setGpsNote] = useState("");
  const [gpsSugestao, setGpsSugestao] = useState<Bairro | null>(null);
  useEffect(() => { setMounted(true); const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // Kill the old design on the device: check for a new service worker on
    // open, periodically and whenever the tab/app comes back to the front,
    // and reload once when a new worker takes control (guarded, no loop).
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    const onControllerChange = () => {
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    let registration: ServiceWorkerRegistration | null = null;
    const checkForUpdate = () => { registration?.update().catch(() => {}); };
    const onVisible = () => { if (document.visibilityState === "visible") checkForUpdate(); };
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => { registration = reg; checkForUpdate(); })
      .catch(() => {});
    const timer = setInterval(checkForUpdate, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", checkForUpdate);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", checkForUpdate);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);
  useEffect(() => {
    try { const saved = window.localStorage.getItem("ajf-bairro"); if (saved) { const found = BAIRROS.find((b) => b.nome === saved); if (found) setBairro(found); } } catch { /* sem armazenamento */ }
  }, []);
  function escolherBairro(b: Bairro | null) {
    setGpsSugestao(null); setGpsNote("");
    setBairro(b); setBairroQuery(""); setBairroOpen(false); setGpsNote("");
    try { if (b) window.localStorage.setItem("ajf-bairro", b.nome); else window.localStorage.removeItem("ajf-bairro"); } catch { /* sem armazenamento */ }
  }
  function usarGpsBairro() {
    if (!("geolocation" in navigator)) { setGpsNote("Este aparelho não informa a localização. Escolha o bairro na lista."); return; }
    setGpsSugestao(null); setGpsNote("Consultando sua localização…");
    navigator.geolocation.getCurrentPosition(
      (pos) => { const r = sugerirBairro(pos.coords.latitude, pos.coords.longitude); if (r) { setGpsSugestao(r.bairro); setGpsNote(`Sua localização parece ficar perto de ${r.bairro.nome}. Confirme para usar a previsão desse bairro.`); } else { setGpsSugestao(null); setGpsNote("Sua localização está fora da área coberta pela lista de bairros. Mostrando a previsão da cidade; escolha um bairro na lista se quiser."); } },
      () => setGpsNote("Não foi possível acessar sua localização. Escolha o bairro na lista."),
      { timeout: 10000, maximumAge: 300000 },
    );
  }
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    async function load() {
      try {
        const lat = bairro ? bairro.lat : -21.7642; const lon = bairro ? bairro.lon : -43.3503;
        const response = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=precipitation&hourly=precipitation,precipitation_probability&past_days=1&forecast_days=2&timezone=America%2FSao_Paulo`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) });
        if (!response.ok) throw Error("forecast");
        const data = await response.json();
        if (!Array.isArray(data.hourly?.time)) throw Error("forecast");
        const hours: Hour[] = data.hourly.time.map((t: string, i: number) => ({ time: `${t}-03:00`, mm: data.hourly.precipitation?.[i], probability: data.hourly.precipitation_probability?.[i] })).filter((h: Hour) => Date.parse(h.time) + 3600000 > Date.now()).slice(0, 12);
        if (hours.length < 6 || hours.some(h => !Number.isFinite(h.mm) || h.mm < 0 || !Number.isFinite(h.probability) || h.probability < 0 || h.probability > 100)) throw Error("forecast");
        if (alive) {
          setForecast({ hours, fetchedAt: Date.now() }); setWeatherError(false);
        }
      } catch { if (alive) setWeatherError(true); }
      finally { if (alive) setLoading(false); }
    }
    setLoading(true);
    void load(); const interval = setInterval(load, 15 * 60000);
    return () => { alive = false; controller.abort(); clearInterval(interval); };
  }, [refresh, bairro]);
  useEffect(() => {
    if (!API) { setReportsStatus("unconfigured"); return; }
    let alive = true;
    let lastOk = 0;
    async function load() {
      for (let tentativa = 0; tentativa < 2; tentativa++) {
        try {
          const data = await loadCommunityReports();
          if (alive) { setReports(data.filter(validReport)); setReportsStatus("ready"); setReportsAt(Date.now()); lastOk = Date.now(); }
          return;
        } catch {
          if (tentativa === 0) { await new Promise((r) => setTimeout(r, 1500)); continue; }
          // falha transitória: mantém os relatos já carregados por até 10 min em vez de apagar o mapa
          if (alive) setReportsStatus((s) => (s === "ready" && Date.now() - lastOk < 10 * 60000 ? "ready" : "error"));
        }
      }
    }
    void load(); const interval = setInterval(load, 60000);
    return () => { alive = false; clearInterval(interval); };
  }, [refresh]);
  useEffect(() => {
    let alive = true;
    async function load() { try { const data = await getEnvironment(); if (alive) { setEnvironment(data); setEnvironmentError(false); } } catch { if (alive) setEnvironmentError(true); } }
    void load(); const t = setInterval(load, 10 * 60000); return () => { alive = false; clearInterval(t); };
  }, [refresh]);
  useEffect(() => {
    let alive = true;
    async function load() { try { const data = await getRainViewer(); if (alive) { setRv(data); setRvError(false); } } catch { if (alive) setRvError(true); } }
    void load(); const t = setInterval(load, 5 * 60000); return () => { alive = false; clearInterval(t); };
  }, [refresh]);
  useEffect(() => {
    let alive = true;
    async function load() { try { const data = await buscarRaios(); if (alive) { setRaios(data); setRaiosError(false); } } catch { if (alive) setRaiosError(true); } }
    void load(); const t = setInterval(load, 5 * 60000); return () => { alive = false; clearInterval(t); };
  }, [refresh]);
  useEffect(() => {
    let alive = true;
    async function load() { try { const data = await buscarViasAoVivo(); if (alive) setViasAoVivo(data); } catch { /* mantém o último resultado */ } }
    void load(); const t = setInterval(load, 5 * 60000); return () => { alive = false; clearInterval(t); };
  }, [refresh]);
  const modo = useModoAlerta(rv, avisos, now, rvError);
  // A consulta informa o estado do alerta, mas não bloqueia o painel.
  const aguardandoModo = officialStatus === "carregando" || modo.statusSimge === "carregando" || modo.radarPendente;
  const fonteAlertaIndisponivel = officialStatus === "erro" || modo.statusSimge === "erro" || rvError;
  const river = environment?.river.readings.at(-1);
  const previousRiver = environment?.river.readings.at(-2);
  const riverAge = riverReadingAge(river?.time, now);
  const environmentStale = environmentError || !environment || now - Date.parse(environment.checkedAt) > 20 * 60000;
  const riverStale = riverReadingStale(river?.time, now);
  const rvLast = rv?.frames.at(-1);
  const rvFresh = !rvError && !!rvLast && now - rvLast.time * 1000 <= 30 * 60000;
  const movementAlerts = environment?.alerts.items.filter(a => a.event.startsWith("Movimentos")) || [];
  const weatherStale = !forecast || weatherError || now - forecast.fetchedAt > 30 * 60000;
  const hours = forecast?.hours.filter(h => Date.parse(h.time) + 3600000 > now) || [];
  const maxMmPrev = hours.length ? Math.max(1, ...hours.map(h => h.mm)) : 1;
  const picoPrev = hours.length ? hours.reduce((a, b) => (b.mm > a.mm ? b : a)) : null;
  const wet = hours.find(h => h.mm >= 0.1 && Date.parse(h.time) + 1800000 > now);
  const liveReports = reports.filter(r => Date.parse(r.expires_at) > now);
  const SITE = "https://chuvajf.vercel.app";
  const waShare = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`; const shareTap = (text: string) => (event: { preventDefault: () => void }) => { if (typeof navigator.share === "function") { event.preventDefault(); navigator.share({ text }).catch(() => {}); } };
  const rainVerdict = loading ? "Consultando a previsão" : weatherStale ? "Previsão indisponível" : wet ? `Chuva prevista na faixa das ${clock(wet.time)}` : "Sem chuva prevista nas próximas horas";
  const riverStamp = river ? (new Date(river.time).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) === new Date(now).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) ? `às ${clock(river.time)}` : `em ${dateTime(river.time)}`) : "";
  const riverTrend = river && previousRiver ? (river.cm > previousRiver.cm ? "subindo" : river.cm < previousRiver.cm ? "descendo" : "estável") : "com leitura atualizada";
  const riverVerdict = !environment ? "Consultando o Rio Paraibuna" : river && !environmentStale && !riverStale ? `Rio Paraibuna ${riverTrend}` : river ? `Rio Paraibuna: última leitura ${riverStamp}` : "Rio Paraibuna sem leitura recente";
  const riverShare = river && !environmentStale && !riverStale ? `Rio Paraibuna agora: ${(river.cm / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m na estação ${environment?.river.station.replace(/^PCH /, "") || "Marmelos"}, ${riverTrend}. Dados ANA via ChuvaJF (projeto independente): ${SITE}` : river ? `Rio Paraibuna: última leitura de ${(river.cm / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m na estação ${environment?.river.station.replace(/^PCH /, "") || "Marmelos"} ${riverStamp} (${riverStale ? "leitura atrasada" : "consulta desatualizada"}, sem tendência atual). Dados ANA via ChuvaJF (projeto independente): ${SITE}` : `Nível do Rio Paraibuna e previsão de chuva em Juiz de Fora, via ChuvaJF (projeto independente): ${SITE}`;
  const chuvaEstacao = !environmentStale && environment?.rain.status === "ok" ? resumirChuva(environment.rain.readings, now) : null;
  const sourceLoading = !environment && !environmentError;
  const anaAttention = !sourceLoading && (environmentStale || !chuvaEstacao || !chuvaEstacao.fresca || !river || riverStale);
  const anaStatus = sourceLoading ? "Consultando chuva e rios na ANA…" : environmentStale ? "ANA: consulta indisponível ou desatualizada no site." : !chuvaEstacao && !river ? "ANA: chuva e rios sem resposta válida nesta consulta." : !chuvaEstacao ? "ANA: chuva sem leitura válida nesta consulta." : !chuvaEstacao.fresca ? "ANA: a leitura de chuva está atrasada." : !river ? "ANA: Rio Paraibuna sem leitura válida nesta consulta." : riverStale ? "ANA: a leitura do Rio Paraibuna está atrasada." : "ANA: chuva e Rio Paraibuna com leituras recentes.";
  const estimateStatus = !chuvaEstacao ? (sourceLoading ? "" : " Chuva no card: sem leitura da estação.") : " Chuva no card: medição de estação.";
  const mm = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const raiosShare = raios && !raiosError && raios.descargas > 0 ? `Raios agora em Juiz de Fora: ${raios.descargas} descargas na última leitura do INPE. Acompanhe no ChuvaJF (projeto independente): ${SITE}` : `Raios, chuva e Rio Paraibuna em Juiz de Fora, no ChuvaJF (projeto independente): ${SITE}`;
  const radarShare = rvFresh && rvLast ? `Radar de chuva em Juiz de Fora: quadro mais recente das ${new Date(rvLast.time * 1000).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })} (RainViewer). O radar mostra eco de chuva, não milímetros. Acompanhe no ChuvaJF (projeto independente): ${SITE}` : `Radar de chuva, rios e relatos de Juiz de Fora no ChuvaJF (projeto independente): ${SITE}`;
  const outrosShare = !environmentStale && environment?.outrosRios?.some(r => r.cm != null) ? `Rios de Juiz de Fora (ANA): ${environment.outrosRios.filter(r => r.cm != null).map(r => `${r.rio} ${((r.cm as number) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`).join(", ")}. Acompanhe no ChuvaJF (projeto independente): ${SITE}` : `Nível dos rios e previsão de chuva em Juiz de Fora, no ChuvaJF (projeto independente): ${SITE}`;
  const movShare = !environmentStale && environment?.alerts.status === "ok" && movementAlerts.length ? `Alerta de movimentos de massa em Juiz de Fora (CEMADEN): ${movementAlerts.map(a => a.level).join(" / ")}. Acompanhe no ChuvaJF (projeto independente): ${SITE}` : `Alertas, chuva e rios de Juiz de Fora no ChuvaJF (projeto independente): ${SITE}`;
  const regioesOk = !environmentStale && environment?.chuvaRegioes.status === "ok";
  const regioes = regioesOk ? environment!.chuvaRegioes.estacoes : [];
  const regioesChuva1h = regioes.filter(r => (r.mm1h ?? 0) > 0);
  const regioesChuva24 = regioes.filter(r => (r.mm24h ?? 0) > 0);
  const regioesMax24 = regioes.some(r => (r.mm24h ?? 0) > 0) ? regioes.reduce((a, b) => (b.mm24h ?? 0) > (a.mm24h ?? 0) ? b : a) : null;
  const regioesMax1h = regioes.length ? regioes.reduce((a, b) => (b.mm1h ?? 0) > (a.mm1h ?? 0) ? b : a) : null;
  // Banner de chuva forte: medição real >= 10 mm/h em alguma estação da cidade
  // ou aviso INMET laranja (Perigo) / vermelho (Grande Perigo) ativo para JF.
  const avisosVivos = avisos.filter(a => emVigor(a, now));
  // Só laranja ("Perigo") ou vermelho ("Grande Perigo"); "Perigo Potencial" (amarelo) não abre banner.
  // Aviso só de temperatura (onda de calor/frio, declínio) não é chuva forte:
  // entra na faixa de temperatura junto ao radar, não neste banner.
  const avisosChuvaVivos = avisosVivos.filter(a => !ehAvisoDeTemperatura(a));
  const avisoForte = avisosChuvaVivos.find(a => /grande perigo/i.test(a.severidade)) ?? avisosChuvaVivos.find(a => /^perigo$/i.test(a.severidade.trim()));
  const mmForte = regioesMax1h?.mm1h ?? 0;
  const bannerChuva = mmForte >= 10 || !!avisoForte;
  const bannerTexto = [
    mmForte >= 10 && regioesMax1h ? `${mm(regioesMax1h.mm1h ?? 0)} mm na última hora em ${regioesMax1h.nome} (medição Cemaden)` : null,
    avisoForte ? `Aviso INMET: ${avisoForte.descricao} (${avisoForte.severidade}), válido até ${avisoForte.fim}` : null,
  ].filter(Boolean).join(" · ");
  const regiaoShare = !regioesOk ? `Chuva por região em Juiz de Fora, medida pelos pluviômetros do Cemaden, no ChuvaJF (projeto independente): ${SITE}` : regioesChuva24.length ? `Chuva medida em JF (pluviômetros Cemaden): ${regioesChuva24.slice(0, 3).map(r => `${r.nome} ${mm(r.mm24h ?? 0)} mm em 24h`).join(" · ")}. Todas as regiões no ChuvaJF (projeto independente): ${SITE}` : `Pluviômetros do Cemaden sem chuva acumulada em JF nas últimas 24h. Acompanhe no ChuvaJF (projeto independente): ${SITE}`;
  const forecastShare = `${rainVerdict}${bairro ? ` no bairro ${bairro.nome}` : ""} em Juiz de Fora. Previsão hora a hora, Rio Paraibuna e relatos da cidade no ChuvaJF (projeto independente): ${SITE}/#previsao`;
  const contagemPorTipo = liveReports.reduce((acc, r) => { acc[r.kind] = (acc[r.kind] ?? 0) + 1; return acc; }, {} as Record<string, number>);
  const visibleReports = liveReports.filter(r => (kind === "all" || r.kind === kind) && `${r.street} ${r.neighborhood}`.toLocaleLowerCase("pt-BR").includes(query.toLocaleLowerCase("pt-BR")));
  const toPoint = (r: Report): Ponto => ({ id: r.id, nome: r.street, descricao: `${labels[r.kind]} · ${dateTime(r.observed_at)} · Relato da comunidade, não verificado · ${r.seen_count} apoios`, lat: r.lat, lng: r.lng, tipo: r.kind, media: r.media, views: r.view_count });
  function gps() {
    setLocationNote("Buscando sua localização…");
    if (!navigator.geolocation) { setLocationNote("GPS indisponível. Escolha o ponto no mapa."); return; }
    navigator.geolocation.getCurrentPosition(p => {
      if (!validLocation(p.coords.latitude, p.coords.longitude)) { setLocationNote("Localização fora da região. Escolha a ocorrência no mapa."); return; }
      setLocation({ lat: p.coords.latitude, lng: p.coords.longitude }); setLocationNote("Confira se o ponto corresponde à ocorrência, não apenas a onde você está.");
    }, () => setLocationNote("Não foi possível obter o GPS. Toque no mapa para escolher o local."), { timeout: 10000, maximumAge: 0 });
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!API || !location || sending) return;
    const form = e.currentTarget; const fd = new FormData(form);
    const observed = new Date(`${fd.get("observed_at")}:00-03:00`);
    if (!Number.isFinite(observed.getTime()) || observed.getTime() > Date.now() || Date.now() - observed.getTime() > 2 * 3600000) { setSubmission("Informe uma observação das últimas 2 horas, sem horário futuro."); return; }
    setSending(true); setSubmission("");
    try {
      const id = requestId || crypto.randomUUID(); setRequestId(id);
      let media: ReportMedia[] = [];
      if (mediaFile) {
        media = [await uploadReportMedia(mediaFile, id,
          () => setSubmission("Reduzindo o tamanho do vídeo…"),
          () => setSubmission("Enviando foto ou vídeo…"))];
      }
      await submitCommunityReport({ request_id: id, street: fd.get("street"), neighborhood: fd.get("neighborhood"), kind: fd.get("kind"), description: fd.get("description"), observed_at: observed.toISOString(), ...location, website: fd.get("website"), media });
      setSubmission("Relato publicado como relato da comunidade, não verificado. Não é um chamado de emergência."); form.reset(); setLocation(null); setRequestId(""); setMediaFile(null); setRefresh(r => r + 1);
    } catch (error) { setSubmission(error instanceof Error ? error.message : "Envio não confirmado. Atualize a lista antes de tentar novamente."); }
    finally { setSending(false); }
  }
  async function react(id: string, action: "seen" | "flag" | "withdraw") {
    if (acting) return;
    if (action === "flag" && !window.confirm("Denunciar este relato como incorreto, abusivo ou com dados pessoais? Não use para indicar que a rua ficou segura.")) return;
    if (action === "withdraw" && !window.confirm("Retirar este relato? Só funciona para o autor, neste mesmo navegador. Retirar um relato não declara que o local ficou seguro.")) return;
    setActing(true); setActionNote("");
    try { if (action === "withdraw") await withdrawCommunityReport(id); else await reactToCommunityReport(id, action); setActionNote(action === "withdraw" ? "Seu relato foi retirado do mapa." : action === "seen" ? "Seu apoio foi registrado. O relato continua não verificado." : "Denúncia registrada. Três sessões diferentes ocultam o relato."); setRefresh(r => r + 1); }
    catch (error) { setActionNote(error instanceof Error ? error.message : "Ação não confirmada. Atualize a lista."); }
    finally { setActing(false); }
  }
  function reportShare(r: Report) {
    return `${labels[r.kind]} em ${r.street}, ${r.neighborhood}, observado às ${clock(r.observed_at)}. Relato da comunidade, não verificado. Compartilhado pelo ChuvaJF, projeto independente: ${SITE}/#ocorrencias`;
  }
  // NATAL: o tema so entra depois da checagem de abertura (aguardandoModo),
  // para as luzes nao piscarem e sumirem quando o modo alerta liga.
  const natal = !modo.ativo && !aguardandoModo && temaNatalAtivo(); // NATAL
  // Placa de vidro do radar: inclinação 3D sutil com o ponteiro,
  // achata na hora ao tocar/arrastar para o mapa continuar preciso.
  const tiltRadar = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = e.currentTarget; const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5; const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(-y * 2.6).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${(x * 3.4).toFixed(2)}deg`);
    el.style.setProperty("--mx", `${((x + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty("--my", `${((y + 0.5) * 100).toFixed(1)}%`);
  };
  const achatarRadar = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.style.setProperty("--rx", "0deg");
    e.currentTarget.style.setProperty("--ry", "0deg");
  };
  const mapa = <section key="ocorrencias" id="ocorrencias" className="streets"><div className="section-heading"><div><div className="eyebrow">RADAR REGIONAL E OCORRÊNCIAS</div><h2>{modo.ativo ? "Alagamentos e ocorrências" : "A cidade no mapa"}</h2><p>{modo.ativo ? "Radar e relatos da comunidade." : "Chuva observada por radar e relatos de alagamentos, interdições, deslizamentos e falta de luz."}</p><span className="community-pill"><ShieldCheck size={14}/>{reportsStatus === "ready" ? `${liveReports.length} ${liveReports.length === 1 ? "relato ativo" : "relatos ativos"} · da comunidade, não verificados` : "Relatos da comunidade · não verificados"}</span></div><div className="head-actions">{!modo.ativo && <a className="primary" href="https://www.cemig.com.br/mapa-de-fornecimento-de-energia/" target="_blank" rel="noopener noreferrer"><Zap size={18}/>Mapa oficial da Cemig</a>}<button className="primary" onClick={() => { setShowForm(!showForm); setSubmission(""); }}><Plus size={18}/>Relatar ocorrência</button></div></div>
      <div className="notice"><b>Relatos da comunidade · não verificados.</b> Publicados sem revisão prévia. “Também vi” reforça uma observação, não a torna oficial. Saem do mapa {saidaTxt}, sem indicar que a rua ficou segura.<details><summary>Como funciona e privacidade</summary><p>Sem cadastro: uma sessão anônima fica neste navegador. Limite de 30 relatos por hora e 1 por minuto; 1 apoio ou denúncia por relato e sessão, até 30 ações por hora. Outra sessão não prova ser outra pessoa. Não é uma verificação de identidade. Não se coloque em risco para confirmar nada.</p><p>Rua, bairro, descrição, ponto, horário e a foto ou vídeo anexado ficam visíveis a quem abrir o site. Não envie nomes, telefones, fotos de pessoas nem endereço de residência. Anexos: fotos de até 8 MB e vídeos de até 7 MB. O pino e a mídia saem do mapa {saidaTxt}. Os arquivos são excluídos pela limpeza automática após esse prazo, normalmente em até alguns minutos. Falhas temporárias podem atrasar a exclusão; cópias feitas por terceiros não são controladas pelo site. Não publique conteúdo sensível. Seu GPS só é consultado se você pedir; confirme o ponto da ocorrência antes de enviar. Identificadores da sessão não aparecem na consulta pública. Dados vencidos ficam fora do mapa e são apagados do banco após 7 dias na próxima publicação. O serviço de autenticação mantém sessões anônimas. O autor pode retirar seu relato usando este mesmo navegador. Denuncie conteúdo incorreto ou pessoal no botão de cada relato: 3 sessões diferentes o ocultam. Apoios e denúncias podem falhar ou sofrer abuso. Sem atendimento garantido.</p><p>Serviço gratuito sujeito a pausas e limites. Para emergências: 199 ou 193.</p></details></div>
      {showForm && <section className="report-form card" aria-label="Novo relato"><div className="section-line"><h3>Onde está a ocorrência?</h3><button aria-label="Fechar formulário" className="text-btn" onClick={() => setShowForm(false)}><X/></button></div>{!API ? <p>Envio ainda indisponível. Esta função será liberada após configurar o banco e os responsáveis pela análise. Para emergências, ligue 199 ou 193.</p> : <form onSubmit={submit}><p>Conte apenas o que você viu nas últimas 2 horas, em Juiz de Fora e entorno. O relato aparece na hora, sem verificação. Não se coloque em risco.</p><div className="form-grid"><label>Rua ou referência<input name="street" required minLength={3} maxLength={120}/></label><label>Bairro<input name="neighborhood" required minLength={2} maxLength={80}/></label><label>Tipo<select name="kind">{Object.entries(labels).map(([v,l]) => <option key={v} value={v}>{l}</option>)}</select></label><label>Quando você viu? (horário de JF)<input name="observed_at" type="datetime-local" required/></label></div><label>O que você observou?<textarea name="description" required minLength={10} maxLength={600} placeholder="Descreva a situação sem nomes, telefones ou dados pessoais."/></label><label>Foto ou vídeo do local (opcional)<input name="media" type="file" accept="image/jpeg,image/png,image/webp,image/heic,video/mp4,video/quicktime,video/webm" onChange={e => setMediaFile(e.target.files?.[0] || null)}/></label><p className="caption">{mediaFile ? `Anexo: ${mediaFile.name} (${(mediaFile.size / 1048576).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB)` : `Foto de até ${Math.round(mediaMaxBytes / 1048576)} MB ou vídeo de até ${Math.round(videoMaxBytes / 1048576)} MB.`} O anexo fica público junto com o relato, sem revisão prévia. Não envie imagens de pessoas nem dados pessoais.</p><label className="trap" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off"/></label><button type="button" className="secondary" onClick={gps}><Navigation size={15}/>Usar meu GPS</button><p className="caption">Ou toque no mapa abaixo para marcar a ocorrência. {location ? `Ponto: ${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}` : "Nenhum ponto selecionado."} {locationNote}</p><label className="check"><input type="checkbox" required/>Confirmo o local e sei que o texto, o ponto e o anexo deste relato serão públicos, sem revisão prévia.</label><button className="primary" disabled={!location || sending}>{sending ? "Enviando…" : "Publicar relato da comunidade"}</button><p role="status">{submission}</p></form>}</section>}
      <div className="street-grid"><div className="map-card card glass-plate" onPointerMove={tiltRadar} onPointerDown={achatarRadar} onPointerLeave={achatarRadar}><div className="section-line map-heading"><b><MapPin size={17}/>Radar e ocorrências</b><span className="map-toggles"><label className="radar-toggle"><input type="checkbox" checked={vias} onChange={e => setVias(e.target.checked)}/>Ruas interditadas{viasAoVivo?.vias.length ? ` (${viasAoVivo.vias.length} ao vivo)` : ""}</label><a href="https://embed.waze.com/iframe?zoom=13&lat=-21.764&lon=-43.350&ct=livemap&lang=pt-BR" target="_blank" rel="noopener noreferrer">Ver no Waze</a><label className="radar-toggle"><input type="checkbox" checked={radar} onChange={e => setRadar(e.target.checked)}/>Camada de chuva</label></span></div><AvisosTemperatura avisos={avisos} agora={now} status={officialStatus}/><div className="map-area">{mounted && <Suspense fallback={<p>Carregando mapa…</p>}><MapBoundary><RainMap modoAlerta={modo.ativo} showVias={vias} viasAoVivo={viasAoVivo?.vias ?? []} pontos={reportsStatus === "ready" ? visibleReports.map(toPoint) : []} showRadar={radar} foco={focus} radarFrames={!environmentStale ? environment?.radar.frames : []} radarStatus={environmentStale ? "error" : environment?.radar.status} rv={rvError ? null : rv} onPick={showForm && !!API ? (lat: number, lng: number) => { if (validLocation(lat, lng)) { setLocation({ lat, lng }); setLocationNote("Confira a rua e o ponto antes de enviar."); } } : undefined} selected={location}/></MapBoundary></Suspense>}</div><p className="caption map-caption"><span className="mc-ico" aria-hidden="true">⚠</span><span>{showForm && API ? "Toque no local da ocorrência para marcar. " : ""}<b>Sem marcadores não significa caminho seguro.</b> Nunca atravesse uma área alagada.</span></p></div>
      <div className="report-list card"><div className="section-line"><h3>Relatos recentes</h3><span className="count">{reportsStatus === "ready" ? visibleReports.length : "—"}</span></div><label className="sr-label" htmlFor="search">Buscar rua ou bairro</label><input id="search" type="search" placeholder="Buscar rua ou bairro" value={query} onChange={e => setQuery(e.target.value)}/><label className="sr-label" htmlFor="kind">Filtrar tipo</label><select id="kind" value={kind} onChange={e => setKind(e.target.value)}><option value="all">Todos os tipos{liveReports.length ? ` (${liveReports.length})` : ""}</option>{Object.entries(labels).map(([v,l]) => <option key={v} value={v}>{l}{contagemPorTipo[v] ? ` (${contagemPorTipo[v]})` : ""}</option>)}</select>{reportsStatus !== "ready" ? <div className="empty"><MapPin size={30}/><b>{reportsStatus === "unconfigured" ? "Ainda sem relatos compartilhados" : reportsStatus === "error" ? "Relatos indisponíveis" : "Consultando relatos…"}</b><p>{reportsStatus === "error" ? "A consulta falhou. Não é possível afirmar quais ruas estão livres." : "Quando o serviço estiver ativo, os relatos da comunidade aparecerão aqui."}</p></div> : visibleReports.length === 0 ? <div className="empty"><ShieldCheck size={30}/><b>Nenhum relato recente encontrado</b><p>Isso não confirma que as ruas estão livres de alagamento.</p></div> : <ul className="incidents">{visibleReports.map(r => <li key={r.id}><button onClick={() => setFocus(toPoint(r))}><span className="incident-kind">{labels[r.kind]}</span><b>{r.street}</b><span>{r.neighborhood}</span><p>{r.description}</p>{r.media?.length ? <small>{r.media.some(m => m.kind === "video") ? "🎬" : "📷"} Toque no pino do mapa para ver {r.media.some(m => m.kind === "video") ? "o vídeo" : "a foto"}.</small> : null}<small>Relato da comunidade · não verificado<br/>Observado em {dateTime(r.observed_at)}<br/>Sai do mapa às {clock(r.expires_at)}</small></button><div className="report-actions"><button className="secondary" disabled={acting} onClick={() => react(r.id, "seen")}>Também vi · {r.seen_count}</button><a className="text-btn wa-link" href={waShare(reportShare(r))} onClick={shareTap(reportShare(r))} target="_blank" rel="noopener noreferrer">WhatsApp</a><button className="text-btn" disabled={acting} onClick={() => react(r.id, "flag")}>Denunciar</button><button className="text-btn" disabled={acting} onClick={() => react(r.id, "withdraw")}>Retirar meu relato</button></div></li>)}</ul>}<p role="status" className="caption">{actionNote}</p><button className="text-btn" onClick={() => setRefresh(r => r + 1)}>Atualizar relatos</button>{reportsAt && <p className="caption">Consulta às {clock(reportsAt)}. Relatos vencidos saem automaticamente da lista.</p>}</div></div></section>;
  const designV2 = `/* ============================================================
   ChuvaJF · design v2 — console meteorológico
   Camada final: nova paleta, tipografia e componentes.
   ============================================================ */
.ajf{
  --ink:#e9f5f8; --ink-2:#a8bdc8; --ink-3:#7d94a1;
  --line:rgba(255,255,255,.08); --line-2:rgba(255,255,255,.15);
  --mint:#3ad9c6; --mint-2:#7cf3e2; --amber:#ffb35c; --danger:#ff6b5a;
  --surface:rgba(255,255,255,.04); --teal:#2fc2b4;
  background:radial-gradient(1100px 520px at 12% -12%,rgba(47,194,180,.22),transparent 62%),radial-gradient(900px 460px at 88% -6%,rgba(86,120,255,.16),transparent 60%),linear-gradient(180deg,#07111a 0%,#050b12 55%,#040a10 100%);
  background-attachment:fixed;color:var(--ink);
  font-family:'Inter','Archivo',system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.6;
  -webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;
}
.ajf::before{content:"";position:fixed;inset:0;z-index:0;pointer-events:none;
  background-image:linear-gradient(rgba(255,255,255,.022) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.022) 1px,transparent 1px);
  background-size:72px 72px;
  -webkit-mask-image:radial-gradient(circle at 50% 0%,#000 0%,transparent 70%);
  mask-image:radial-gradient(circle at 50% 0%,#000 0%,transparent 70%);}
.ajf>*{position:relative;z-index:1}
.ajf p{color:var(--ink-2)}
.ajf h1,.ajf h2,.ajf h3,.ajf .brand,.ajf .big-number{font-family:'Bricolage Grotesque','Archivo',sans-serif;font-feature-settings:'ss01' 1}
.ajf ::selection{background:rgba(58,217,198,.28);color:#fff}
.ajf :focus-visible{outline:2px solid var(--mint);outline-offset:3px}

/* ---------- topo ---------- */
.ajf .top{position:relative;top:auto;z-index:5;height:76px;background:rgba(6,14,21,.74);
  -webkit-backdrop-filter:blur(18px) saturate(1.6);backdrop-filter:blur(18px) saturate(1.6);
  border-bottom:1px solid var(--line);box-shadow:0 18px 40px -34px #000;
  padding:0 max(22px,calc((100% - 1200px)/2));}
.ajf .brand{font-size:22px;font-weight:700;letter-spacing:-.025em;color:var(--ink)}
.ajf .brand>span:not(.brand-icon){color:var(--mint-2)}
.ajf .brand-icon{height:42px;width:42px;border-radius:14px;margin-right:11px;color:#04231f;
  background:linear-gradient(150deg,#6ff5e3,#1f9f94 72%);
  box-shadow:0 10px 24px -10px rgba(60,224,208,.8),inset 0 1px 0 rgba(255,255,255,.55)}
.ajf .brand small{font-size:9.5px;letter-spacing:.2em;font-weight:600;color:var(--ink-3);
  margin-left:18px;padding-left:18px;border-left:1px solid var(--line-2)}
.ajf nav{gap:6px;font-size:13px;align-items:center}
.ajf nav a{padding:9px 13px;border-radius:999px;color:var(--ink-2);font-weight:500;
  transition:background .2s,color .2s,transform .2s}
.ajf nav a:hover{color:#fff;background:rgba(255,255,255,.07)}
.ajf nav a.emergency{background:rgba(255,107,90,.13);border:1px solid rgba(255,107,90,.38);
  color:#ffbcb2;padding:9px 15px;font-weight:600;gap:6px}
.ajf nav a.emergency b{color:#fff;font-weight:700}
.ajf nav a.emergency:hover{background:rgba(255,107,90,.24);transform:translateY(-1px)}

/* ---------- estrutura ---------- */
.ajf main{max-width:1200px;padding:44px 0 0}
@media(max-width:1240px){.ajf main{padding-left:20px;padding-right:20px}}

/* ---------- hero ---------- */
.ajf main>.eyebrow{display:inline-flex;align-items:center;gap:9px;font-size:10.5px;letter-spacing:.22em;
  font-weight:700;color:#8ff0e4;background:rgba(58,217,198,.09);border:1px solid rgba(58,217,198,.26);
  border-radius:999px;padding:7px 14px 7px 12px;margin-bottom:20px}
.ajf main>.eyebrow::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--mint);
  box-shadow:0 0 0 4px rgba(58,217,198,.16);animation:v2dot 2.4s ease-in-out infinite}
@keyframes v2dot{50%{box-shadow:0 0 0 8px rgba(58,217,198,0)}}
.ajf .intro{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:40px;align-items:center;margin:0 0 34px}
.ajf .intro h1{font-size:clamp(42px,5.6vw,70px);line-height:.98;letter-spacing:-.038em;font-weight:700;
  color:#f4fbfd;margin:0 0 18px}
.ajf .intro h1 span{background:linear-gradient(100deg,#8ff7e8 0%,#33c9bb 48%,#7f9dff 100%);
  -webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent}
.ajf .intro p{max-width:520px;font-size:15.5px;line-height:1.62;color:var(--ink-2);margin:0}
.ajf .hero-cta{gap:12px;margin-top:22px}
.ajf .hero-cta a{border-radius:999px;padding:13px 21px;font-size:14px;font-weight:700;letter-spacing:-.01em;
  transition:transform .18s,box-shadow .22s,background .22s}
.ajf .hero-cta-main{background:linear-gradient(135deg,#79f6e6,#25b7ab 78%);color:#042924!important;
  box-shadow:0 16px 34px -18px rgba(58,217,198,.9),inset 0 1px 0 rgba(255,255,255,.55)}
.ajf .hero-cta-main:hover{transform:translateY(-2px);box-shadow:0 22px 40px -18px rgba(58,217,198,1)}
.ajf .hero-cta-sec{border:1px solid var(--line-2);background:rgba(255,255,255,.05);color:#dff6f4;
  -webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
.ajf .hero-cta-sec:hover{background:rgba(255,255,255,.1);transform:translateY(-2px)}
.ajf .independent{gap:13px;font-size:12.5px;line-height:1.45;color:#d5e6eb;padding:18px 20px;border-radius:18px;
  background:linear-gradient(160deg,rgba(255,255,255,.08),rgba(255,255,255,.02));
  border:1px solid var(--line);box-shadow:inset 0 1px 0 rgba(255,255,255,.09),0 18px 40px -32px #000;
  max-width:290px}
.ajf .independent svg{color:var(--mint-2);flex:none;padding:9px;box-sizing:content-box;border-radius:12px;
  background:rgba(58,217,198,.12);border:1px solid rgba(58,217,198,.22)}
.ajf .independent small{color:var(--ink-3);font-size:11px}

/* ---------- tarjas ---------- */
.ajf .modo-alerta-banner{background:linear-gradient(135deg,rgba(255,150,80,.16),rgba(255,90,60,.07));
  border:1px solid rgba(255,155,90,.38);border-left:3px solid #ffb66e;border-radius:20px;
  box-shadow:0 24px 50px -34px rgba(255,120,60,.7),inset 0 1px 0 rgba(255,255,255,.08)}
.ajf .modo-alerta-banner h1{font-family:'Bricolage Grotesque','Archivo',sans-serif;letter-spacing:-.02em}
.ajf .verdict{border-radius:18px;padding:16px 20px;margin:0 0 20px;
  background:linear-gradient(100deg,rgba(58,217,198,.13),rgba(58,217,198,.03) 60%,rgba(127,157,255,.06));
  border:1px solid rgba(58,217,198,.24);box-shadow:inset 0 1px 0 rgba(255,255,255,.06)}
.ajf .verdict p{font-size:14.5px;line-height:1.5;color:#dff7f4}
.ajf .verdict b{color:var(--mint-2)}
.ajf .dc-signup{background:linear-gradient(160deg,rgba(255,255,255,.06),rgba(255,255,255,.02));
  border:1px solid var(--line);border-radius:18px;padding:15px 20px;margin:0 0 24px}
.ajf .banner-chuva{background:linear-gradient(135deg,#c23c2e,#8f2a22);border:1px solid rgba(255,140,120,.35);
  border-radius:18px;box-shadow:0 22px 44px -30px rgba(200,60,45,.9)}

/* Faixa de consulta sem bloquear o painel. */
.ajf .modo-checando{display:flex;align-items:center;gap:12px;background:var(--surface);
  border:1px solid var(--line);border-radius:16px;padding:12px 14px;color:var(--ink-2)}
.ajf:not(.modo-alerta) .abertura-contatos a{color:var(--ink);border-color:var(--line)}
.ajf:not(.modo-alerta) .abertura-contatos a:hover,.ajf:not(.modo-alerta) .abertura-contatos a:focus-visible{background:var(--line)}
.ajf .modo-checando svg{color:var(--mint);flex:none}
.ajf .modo-checando[data-pendente] svg{animation:checando 1.6s ease-in-out infinite}
.ajf .modo-checando b{color:var(--ink);font-size:14px}
.ajf .modo-checando p{margin:2px 0 0;font-size:12px;line-height:1.5}
@keyframes checando{50%{opacity:.35}}
@media(prefers-reduced-motion:reduce){.ajf .modo-checando[data-pendente] svg{animation:none}}

/* ---------- cartões ---------- */
/* desktop: a fileira fica com a altura do card mais cheio; distribui o
   conteúdo dos demais para não sobrar um bloco vazio no fim do card */
@media(min-width:901px){
  .ajf .env-card{display:flex;flex-direction:column;justify-content:space-evenly}
  .ajf .env-card>.wa-share{margin-top:14px}
}
.ajf .card{background:linear-gradient(180deg,rgba(255,255,255,.055),rgba(255,255,255,.018));
  border:1px solid var(--line);border-radius:20px;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 26px 50px -40px #000;
  transition:border-color .25s,box-shadow .25s}
.ajf .card:hover{border-color:rgba(111,240,224,.24)}
.ajf .environment-cards{gap:16px}
.ajf .env-card{padding:24px}
.ajf .env-card h3{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#b9d2db;margin:12px 0 8px}
.ajf .big-number{font-size:clamp(30px,3.4vw,40px);letter-spacing:-.03em;color:#8ff0e4;line-height:1.15}
.ajf .env-card p{font-size:12px;line-height:1.6;color:var(--ink-2)}
.ajf .env-card small{font-size:11px;color:var(--ink-3)}
.ajf .eyebrow{font-size:10px;letter-spacing:.2em;font-weight:700;color:#7fb8bf}
.ajf .fresh{font-size:9px;letter-spacing:.08em;color:#9ce9e1;background:rgba(58,217,198,.12);
  border:1px solid rgba(58,217,198,.28);border-radius:99px;padding:3px 9px}
.ajf .fresh.stale{color:#ffd39a;border-color:rgba(255,179,92,.4);background:rgba(255,179,92,.12)}

/* ---------- previsão ---------- */
.ajf .weather{border-radius:20px;overflow:hidden}
.ajf .weather-summary{background:linear-gradient(165deg,rgba(58,217,198,.17),rgba(58,217,198,.04) 65%,rgba(255,255,255,.02))}
.ajf .weather-summary h2{font-size:26px;letter-spacing:-.03em;color:#f2fbfd}
.ajf .weather-summary>svg{color:var(--mint-2)}
.ajf .weather-summary small{color:#8fc4cb}
.ajf .hours-panel{padding:26px}
.ajf .official{border-radius:20px;padding:20px 24px}

/* ---------- títulos de secção ---------- */
.ajf .streets{padding-top:56px}
.ajf .section-heading{align-items:flex-end;margin-bottom:22px;gap:24px}
.ajf h2{font-size:clamp(27px,3.2vw,38px);line-height:1.05;letter-spacing:-.035em;font-weight:700;color:#f2fbfd;margin:8px 0 8px}
.ajf .section-heading p{font-size:13px;color:var(--ink-2)}

/* ---------- botões e campos ---------- */
.ajf .primary,.ajf .secondary{border-radius:999px;padding:12px 20px;font-size:12.5px;font-weight:700;
  letter-spacing:-.01em;transition:transform .18s,box-shadow .22s,background .22s}
.ajf .primary{background:linear-gradient(135deg,#79f6e6,#25b7ab 80%);color:#042924;
  box-shadow:0 14px 30px -18px rgba(58,217,198,.9),inset 0 1px 0 rgba(255,255,255,.5)}
.ajf .primary:hover{transform:translateY(-1px)}
.ajf .secondary{background:rgba(255,255,255,.07);border:1px solid var(--line-2);color:#dff6f4}
.ajf .secondary:hover{background:rgba(255,255,255,.12)}
.ajf .count{background:rgba(58,217,198,.14);color:var(--mint-2);border:1px solid rgba(58,217,198,.26);
  border-radius:999px;font-size:11px;font-weight:700;padding:3px 10px}
.ajf input:not([type=checkbox]),.ajf textarea,.ajf select{background:rgba(255,255,255,.05);
  border:1px solid var(--line-2);border-radius:11px;color:var(--ink);font-size:13px;padding:11px 13px}
.ajf input::placeholder,.ajf textarea::placeholder{color:#6d8490}
.ajf input:not([type=checkbox]):focus,.ajf textarea:focus,.ajf select:focus{border-color:rgba(58,217,198,.5);
  background:rgba(58,217,198,.07);box-shadow:0 0 0 4px rgba(58,217,198,.12)}

/* ---------- mapa e relatos ---------- */
.ajf .street-grid{gap:22px}
.ajf .map-card{border-radius:20px;overflow:hidden}
.ajf .map-heading{padding:16px 18px}
.ajf .map-toggles .radar-toggle,.ajf .map-toggles>a{background:rgba(255,255,255,.06);border:1px solid var(--line-2);
  color:#dff6f4;border-radius:999px;font-weight:600;transition:background .2s,border-color .2s}
.ajf .map-toggles .radar-toggle:hover,.ajf .map-toggles>a:hover{background:rgba(58,217,198,.14);border-color:rgba(58,217,198,.4)}
.ajf .report-list{padding:22px}
.ajf .report-list h3,.ajf h3{letter-spacing:-.01em}
.ajf .empty{color:var(--ink-3)}
.ajf .quem-faz.card{background:linear-gradient(160deg,rgba(255,255,255,.06),rgba(255,255,255,.015));
  border-color:var(--line);border-radius:20px}

/* ---------- rodapé ---------- */
.ajf footer{border-top:1px solid var(--line);padding:30px 0 40px;gap:28px}
.ajf footer p{font-size:11px;line-height:1.6;color:var(--ink-3)}
.ajf footer a{background:rgba(255,255,255,.05);border:1px solid var(--line);border-radius:999px;
  padding:7px 13px;color:#cfe3e9;font-size:11px;transition:background .2s}
.ajf footer a:hover{background:rgba(58,217,198,.14);border-color:rgba(58,217,198,.35);color:#eafffd}
.ajf footer .brand{font-size:18px;color:#eaf6f9}

/* ---------- celular ---------- */
@media(max-width:900px){
  .ajf .intro{grid-template-columns:1fr;gap:24px;align-items:start}
  .ajf .independent{max-width:none;width:100%}
  .ajf .top{height:68px}
  .ajf .brand small{display:none}
  .ajf .street-grid{gap:16px}
  .ajf main>.eyebrow{margin-bottom:16px}
}
@media(max-width:600px){
  /* Uma única margem interna no celular, sem somar às margens do layout-base. */
  .ajf main{margin-inline:0;padding:26px 8px 0}
  .ajf .intro h1{font-size:clamp(34px,9.5vw,46px);letter-spacing:-.03em}
  .ajf .intro p{font-size:14.5px}
  .ajf .hero-cta a{flex:1;justify-content:center}
  .ajf .streets{padding-top:38px}
  .ajf .card{border-radius:16px}
  .ajf .env-card{padding:18px}
  .ajf .hours-panel{padding:18px}
}
@media(max-width:480px){.ajf .section-heading{align-items:stretch}}
@media(prefers-reduced-motion:reduce){.ajf main>.eyebrow::before{animation:none}}
/* natal: mantém as luzes e o gorro, mas com a paleta v2 */
.ajf.natal{background:radial-gradient(1100px 520px at 12% -12%,rgba(47,194,180,.22),transparent 62%),radial-gradient(900px 460px at 88% -6%,rgba(86,120,255,.16),transparent 60%),linear-gradient(180deg,#07111a 0%,#050b12 55%,#040a10 100%) fixed;background-attachment:fixed}
.ajf.natal .top{position:relative;top:auto;z-index:5;height:76px;background:rgba(6,14,21,.74);border-bottom:1px solid rgba(255,255,255,.08)}
.ajf.natal .card{border-color:rgba(255,255,255,.08);box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 26px 50px -40px #000}
.ajf.natal .card:hover{border-color:rgba(111,240,224,.24)}
@media(max-width:900px){.ajf.natal .top{height:68px}}
.ajf .top .brand-icon{background:linear-gradient(150deg,#6ff5e3,#1f9f94 72%);border:0;color:#04231f;box-shadow:0 10px 24px -10px rgba(60,224,208,.8),inset 0 1px 0 rgba(255,255,255,.55)}
`;
  // Design v3 — premium 3D: cena WebGL de tempestade atrás da página,
  // radar como placa de vidro flutuante, painel editorial numerado.
  // Direção: Refero/Linear (console atrás de vidro escuro), React Bits
  // (Aurora/BlurText/CountUp), Scrolltide (shader + parallax),
  // Navbar Gallery (Factory), CTA Gallery (Kite).
  const designV3 = `
.ajf{background:#03090f}
.storm-scene{position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none}
.ajf>*{position:relative;z-index:1}
.ajf .top{position:sticky;top:14px;z-index:30;margin:14px auto 0;max-width:1200px;width:calc(100% - 28px);
  border:1px solid rgba(255,255,255,.1);border-radius:18px;height:64px;
  background:rgba(5,13,20,.62);-webkit-backdrop-filter:blur(20px) saturate(1.7);backdrop-filter:blur(20px) saturate(1.7);
  box-shadow:0 24px 50px -30px rgba(0,0,0,.9),inset 0 1px 0 rgba(255,255,255,.08);padding:0 18px}
.ajf nav a{border:1px solid transparent;border-radius:10px}
.ajf nav a:hover{border-color:rgba(255,255,255,.12);background:rgba(255,255,255,.05)}
.ajf .intro h1{font-weight:300;letter-spacing:-.045em}
.ajf .intro h1 span{font-weight:650}
.ajf .eyebrow{font-family:ui-monospace,'SF Mono',Menlo,monospace;letter-spacing:.24em}
.ajf .card{background:linear-gradient(165deg,rgba(255,255,255,.07),rgba(255,255,255,.02) 55%,rgba(255,255,255,.008));
  -webkit-backdrop-filter:blur(14px) saturate(1.4);backdrop-filter:blur(14px) saturate(1.4);
  border-color:rgba(255,255,255,.09);border-radius:22px;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.09),0 34px 64px -42px rgba(0,0,0,.95)}
.ajf .glass-plate{transform:perspective(1400px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg));
  transition:transform .35s cubic-bezier(.2,.8,.2,1);will-change:transform;position:relative}
.ajf .glass-plate::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:3;
  background:radial-gradient(520px 300px at var(--mx,50%) var(--my,0%),rgba(160,255,244,.13),transparent 65%)}
.ajf .map-area{border-radius:14px;overflow:hidden}
.ajf .big-number{font-weight:300;font-size:clamp(34px,3.8vw,46px);color:#eafffb}
.ajf .big-number.alert-text{font-weight:350}
.ajf .environment-cards{counter-reset:env}
.ajf .env-card{position:relative}
.ajf .env-card::before{counter-increment:env;content:"0" counter(env);position:absolute;top:18px;right:22px;
  font-family:ui-monospace,'SF Mono',Menlo,monospace;font-size:11px;letter-spacing:.18em;color:rgba(143,240,228,.45)}
.ajf h2{font-weight:350;letter-spacing:-.04em}
.ajf .dc-signup{border-radius:22px;padding:22px 24px;
  background:linear-gradient(150deg,rgba(58,217,198,.12),rgba(20,30,60,.35) 60%,rgba(255,255,255,.02))}
.ajf section,.ajf .verdict,.ajf .dc-signup{animation:v3in .8s cubic-bezier(.2,.8,.2,1) both}
@keyframes v3in{from{opacity:0;transform:translateY(16px);filter:blur(6px)}to{opacity:1;transform:none;filter:none}}
@media(max-width:900px){.ajf .top{top:10px;height:60px;border-radius:16px}}
@media(prefers-reduced-motion:reduce){.ajf section,.ajf .verdict,.ajf .dc-signup{animation:none}.ajf .glass-plate{transform:none;transition:none}}
`;

  return <div className={`ajf${natal ? " natal" : ""}${modo.ativo ? " modo-alerta" : ""}`}>
    <style>{styles + (natal ? natalCss : "") + designV2 + designV3}</style><style>{glassControls}</style><StormScene />{natal && <NatalTema />}
    <a className="skip" href="#main">Pular para o conteúdo</a>
    <header className="top"><a href="/" className="brand"><span className="brand-icon"><CloudRain size={24}/>{natal && <GorroNatal />}</span>Chuva<span>JF</span><small>JUIZ DE FORA · MG</small></a>{natal && <NatalLuzes />}<nav><a href="#previsao">Previsão</a><a href="#ocorrencias">Ruas e relatos</a><a href="tel:199" className="emergency">Emergência <b>199</b><ArrowUpRight size={15}/></a></nav></header>
    <main id="main">
      <div aria-live="polite" aria-atomic="true">{modo.ativo ? (
        <section className="modo-alerta-banner" aria-labelledby="modo-alerta-titulo">
          <div className="modo-alerta-header"><TriangleAlert size={23} aria-hidden="true"/><div><span>MONITORAMENTO · JUIZ DE FORA</span><h1 id="modo-alerta-titulo">Modo alerta</h1></div></div>
          <ul>
            {modo.inmet && <li><a href="https://portal.inmet.gov.br/avisos" target="_blank" rel="noreferrer">INMET</a>: {modo.inmet.descricao} · {modo.inmet.severidade} · até {modo.inmet.fim}{officialStatus === "erro" ? " (última consulta válida)" : ""}</li>}
            {modo.tempestade && <li><a href={URL_SIMGE} target="_blank" rel="noreferrer">SIMGE/IGAM</a>: {modo.tempestade.descricao} · até {dateTime(new Date(modo.tempestade.fimTs).toISOString())}{modo.statusSimge === "erro" ? " (última consulta válida)" : ""}</li>}
            {modo.radar && modo.eco && <li><a href="https://www.rainviewer.com/" target="_blank" rel="noreferrer">RainViewer</a>: eco forte sobre JF no quadro das {clock(modo.eco.instante)}. Não confirma chuva no chão.</li>}
          </ul>
          <p>Nunca atravesse áreas alagadas. O ChuvaJF é independente e não substitui as orientações oficiais.</p>
        </section>
      ) : (
        <section className="modo-checando" data-pendente={aguardandoModo || undefined}>
          <CloudRain size={20} aria-hidden="true"/>
          <div>
            <b>{aguardandoModo ? "Verificando alertas oficiais" : fonteAlertaIndisponivel ? "Consulta de alertas incompleta" : "Alertas e monitoramento de Juiz de Fora"}</b>
            <p>{aguardandoModo ? "A consulta continua enquanto você usa o painel." : fonteAlertaIndisponivel ? "Uma ou mais fontes não responderam. Acompanhe os canais oficiais." : "Acompanhe as condições e siga as orientações oficiais."}</p>
          </div>
        </section>
      )}</div>
      <div className="modo-alerta-contatos abertura-contatos" aria-label="Contatos de emergência"><a href="tel:199">Defesa Civil <b>199</b></a><a href="tel:193">Bombeiros <b>193</b></a></div>
      {mapa}
      {!modo.ativo && bannerChuva && <div className="banner-chuva" role="alert"><CloudRain size={20}/><div><b>Chuva forte em Juiz de Fora</b><p>{bannerTexto ? `${bannerTexto}. ` : "Chuva intensa detectada agora pelas estações da cidade. "}Evite áreas de alagamento e não atravesse enxurrada. Em perigo, ligue <a href="tel:199">199</a>. <a href="#ocorrencias">Ver o mapa</a></p></div></div>}
      {!modo.ativo && <><div className="eyebrow">PAINEL AMBIENTAL · JUIZ DE FORA / MG</div>
      <section className="intro"><div><h1>Juiz de Fora.<br/><span>De olho no tempo.</span></h1><p>Radar de chuva, Rio Paraibuna e ocorrências da cidade. Dados com origem e horário, sem falsa sensação de segurança.</p><div className="hero-cta"><a className="hero-cta-main" href="#ocorrencias"><MapPin size={17}/>Ver mapa da chuva</a><a className="hero-cta-sec" href="#previsao"><CloudRain size={17}/>Previsão</a></div></div><div className="independent"><ShieldCheck size={21}/><span>Projeto independente<br/><small>Não substitui os canais oficiais.</small></span></div></section>

      </>}
      <section className="verdict" aria-live="polite"><CloudRain size={20}/><div className="verdict-text"><p><b>Agora em JF:</b> {rainVerdict}{bairro ? ` (previsão do bairro ${bairro.nome})` : ""} · {riverVerdict}{avisosVivos.length > 0 ? ` · Aviso INMET: ${avisosVivos[0]?.descricao}` : ""}</p>{statusDC === "ok" && (alertaDC ? <p className="dc"><b>Último alerta da Defesa Civil</b> ({horaAlertaDC(alertaDC.emitido)}): {alertaDC.texto} <small>{Date.parse(alertaDC.expira) > Date.now() ? `Em vigor até ${horaAlertaDC(alertaDC.expira)}` : "Encerrado"} · {alertaDC.origem} · via Defesa Civil Alerta{fonteDC ? ` · atualizada ${horaAlertaDC(fonteDC)}` : ""}</small></p> : <p className="dc"><b>Defesa Civil:</b> nenhum alerta recente para JF. <small>Fonte: Defesa Civil Alerta{fonteDC ? ` · atualizada ${horaAlertaDC(fonteDC)}` : ""}</small></p>)}</div></section>
      <section className="dc-signup"><div className="dc-signup-text"><b>Receba os alertas oficiais no seu celular</b><span>Grátis, direto da Defesa Civil. Alertas enviados só por SMS podem não aparecer aqui.</span></div><div className="dc-signup-btns"><a className="dc-wa" href="https://wa.me/556120344611" target="_blank" rel="noopener noreferrer">WhatsApp</a><a className="dc-sms" href="sms:40199">SMS 40199 (envie o CEP)</a></div></section>
      <InstallApp/>
      <details className={`source-status${anaAttention ? " source-status-attention" : ""}`} aria-label="Status das fontes"><summary><Clock3 size={14}/>Status das fontes{environment && <small>consulta {clock(environment.checkedAt)}</small>}</summary><div role="status" aria-live="polite" aria-atomic="true"><p>{anaStatus}{estimateStatus}</p><ul><li>Radar: {rvFresh ? "RainViewer com imagem recente" : !environmentStale && environment?.radar.status === "ok" ? "imagem INPE disponível" : "sem imagem recente nesta consulta"}.</li><li>CEMADEN: {!environmentStale && environment?.alerts.status === "ok" ? "consulta disponível, veja os avisos no card" : "consulta indisponível ou desatualizada"}.</li><li>Raios INPE: {raios && !raiosError ? "consulta disponível, veja horário e limites no card" : "sem consulta válida agora"}.</li><li>Avisos INMET: {officialStatus === "carregando" ? "consultando" : officialStatus === "erro" ? "consulta indisponível" : "consulta disponível"}.</li><li>Alertas de tempestade SIMGE/IGAM: {modo.statusSimge === "carregando" ? "consultando" : modo.statusSimge === "erro" ? "consulta indisponível" : "consulta disponível"}.</li></ul><small>O status descreve o que o site conseguiu consultar, não confirma queda geral da fonte. Sem dado não significa ausência de risco. As consultas são automáticas.</small></div></details>

      <section className="environment-cards" aria-label="Situação ambiental">
        <article className="card env-card"><div className="eyebrow">CHUVA OBSERVADA · RADAR<Fresco ts={environment?.checkedAt ?? null}/></div><h3>Radar de chuva ao vivo</h3><RadarSelo rv={rvError ? null : rv} local={bairro ? { lat: bairro.lat, lon: bairro.lon } : null} nomeLocal={bairro ? bairro.nome : null} modelo={hours[0] ? { mm: hours[0].mm, probabilidade: hours[0].probability } : null} estacao={chuvaEstacao ? { ultimaHora: chuvaEstacao.ultimaHora, leituraEm: chuvaEstacao.leituraEm, fresca: chuvaEstacao.fresca } : null} regioes={regioesOk ? { estacoes: regioes.length, max1h: regioesMax1h?.mm1h ?? 0 } : null}/><strong className="big-number alert-text">{rvFresh ? "Radar atualizado" : environmentStale || environment?.radar.status !== "ok" ? "Sem imagem recente" : "Radar disponível"}</strong>{regioesOk ? <p className="mm-line">{regioesMax24 ? <><b>até {mm(regioesMax24.mm24h ?? 0)} mm em 24h</b> na cidade · {regioesMax24.nome} (Cemaden)</> : <><b>0 mm em 24h</b> nas {regioes.length} estações da cidade (Cemaden)</>}{(regioesMax1h?.mm1h ?? 0) > 0 ? <> · <b>{mm(regioesMax1h!.mm1h ?? 0)} mm</b> na última hora · {regioesMax1h!.nome}</> : " · 0 mm na última hora"}</p> : null}{chuvaEstacao ? <><p className="mm-line"><b>{mm(chuvaEstacao.ultimaHora)} mm</b> na hora encerrada às {clock(chuvaEstacao.leituraEm)} · <b>{mm(chuvaEstacao.acumulado24h)} mm</b> {chuvaEstacao.completa ? "em 24h" : "registrados (parcial)"}</p><small className="mm-src">{environment?.rain.code === "58480501" ? "Referência" : "Estação alternativa, referência sem leitura"}: ANA {environment?.rain.station} ({environment?.rain.code}), {environment?.rain.onde}. Não é um total da cidade.</small><small className="mm-src">Janela: {dateTime(chuvaEstacao.inicioEm)} a {dateTime(chuvaEstacao.leituraEm)} · {chuvaEstacao.horasValidas}/24 horas com dados{chuvaEstacao.completa ? " · cobertura completa" : " · cobertura incompleta: horas ausentes não contam como zero"}{chuvaEstacao.fresca ? "" : " · leitura atrasada"}.</small></> : null}{!chuvaEstacao && !sourceLoading ? <><p className="mm-line"><b>Sem leitura</b> da estação ANA Marmelos agora.</p><small className="mm-src">Sem leitura não significa ausência de chuva. Veja o radar e o aviso da Defesa Civil.</small></> : null}<small>{rvFresh && rvLast ? `Último quadro: ${clock(rvLast.time * 1000)} · atualiza a cada ~10 min · histórico observado, sem previsão` : environment?.radar.frames.at(-1) ? `Última imagem INPE: ${dateTime(environment.radar.frames.at(-1)!.time)}` : "Aguardando fontes de radar…"}</small><details><summary>Cobertura e limites</summary><p>Ecos de chuva medidos por radares meteorológicos, com atraso de minutos entre a medição e a exibição. O mapa usa o mosaico mundial do RainViewer, atualizado a cada ~10 minutos, e a animação mostra apenas imagens já observadas, sem previsão de chuva futura; o detalhe regional do radar INPE/DECEA de Pico do Couto entra quando está recente. É chuva observada, sujeita a falhas de cobertura. Sem eco não garante que não chove no solo. Os milímetros vêm de estações telemétricas da ANA em Juiz de Fora (Marmelos Montante 1, Marmelos Barramento e Joasal Barramento), que medem a chuva hora a hora. A referência de chuva é Marmelos Montante 1, mesmo que outra estação atualize depois. As demais só entram se a referência não tiver leitura válida. A janela de 24h termina na última leitura horária completa disponível da estação, sempre com data e hora. Horários duplicados contam uma única vez (em conflito, fica o maior valor); horas ausentes tornam a soma parcial, não zero medido. O card informa a cobertura de horas; chuva de verão varia por bairro, então estações diferentes podem marcar valores diferentes no mesmo período. Se a leitura atrasa, o último valor medido continua visível marcado como leitura atrasada; quando nenhuma estação responde, aparece uma estimativa de modelo (Open-Meteo), sempre identificada como estimativa. O acumulado "na cidade" é o maior valor medido entre os pluviômetros do Cemaden em JF, sempre com a região indicada: é leitura real de estação, não média nem estimativa.</p>{environment && environment.rain.fontes.length > 1 ? <p>Estações consultadas agora: {environment.rain.fontes.map((f) => `${f.station} (${f.code}), leitura das ${clock(f.leituraEm)}`).join(" · ")}.</p> : null}<a href="https://www.rainviewer.com/" target="_blank" rel="noreferrer">Dados de radar: RainViewer ↗</a><a href={environment?.rain.source || "https://telemetriaws1.ana.gov.br/ServiceANA.asmx"} target="_blank" rel="noreferrer">Chuva medida: estação ANA ↗</a><a href="https://data.inpe.br/dados/radares-meteorologicos/" target="_blank" rel="noreferrer">Dados e metodologia INPE ↗</a></details><a className="wa-share" href={waShare(radarShare)} onClick={shareTap(radarShare)} target="_blank" rel="noopener noreferrer"><Share2 size={14}/>Compartilhar no WhatsApp</a></article>
        <article className="card env-card chuva-regiao"><div className="eyebrow">CHUVA POR REGIÃO · CEMADEN<Fresco ts={environment?.checkedAt ?? null}/></div><h3>Pluviômetros da cidade</h3><strong className="big-number alert-text">{!regioesOk ? "Sem consulta" : regioesChuva1h.length ? `Chuva na última hora em ${regioesChuva1h.length} ${regioesChuva1h.length === 1 ? "região" : "regiões"}` : regioesChuva24.length ? `Choveu em ${regioesChuva24.length} de ${regioes.length} regiões` : "Sem chuva medida"}</strong><p>{!regioesOk ? "Consulta aos pluviômetros do Cemaden indisponível ou desatualizada no momento. Isso não significa ausência de chuva." : regioesChuva24.length ? `${regioes.length} pluviômetros ativos na cidade; abaixo, os maiores acumulados das últimas 24h.` : `Nenhum dos ${regioes.length} pluviômetros ativos acumulou chuva nas últimas 24h.`}</p><details className="mob-extra history-details region-details"><summary>Ver chuva por região ({Math.min(regioes.length, 6)})</summary>{regioesOk ? <>{regioes.slice(0, 6).map((r) => <p key={r.id} className="mm-line"><b>{r.nome}</b> · {r.mm24h != null ? <b>{mm(r.mm24h)} mm/24h</b> : "sem acumulado em 24h"}{r.mm1h != null && r.mm1h > 0 ? ` · ${mm(r.mm1h)} mm na última hora` : ""}<br/><small className="mm-src">Pluviômetro Cemaden · leitura {clock(r.lidoEm)}</small></p>)}{regioes.length > 6 ? <p className="mm-line"><small className="mm-src">+ {regioes.length - 6} estações ativas. Lista completa em "Sobre esta medição".</small></p> : null}</> : <p className="mm-line"><small className="mm-src">Fonte oficial indisponível ou desatualizada no momento. Sem dado não significa ausência de chuva.</small></p>}</details><small>{regioesOk && environment ? `Medição real de estação, não previsão · consulta às ${clock(environment.checkedAt)}` : "Consultando os pluviômetros do Cemaden…"}</small><details><summary>Sobre esta medição</summary>{regioes.map((r) => <p key={r.id} className="mm-line"><b>{r.nome}</b> · {r.mm24h != null ? <b>{mm(r.mm24h)} mm/24h</b> : "sem acumulado em 24h"}{r.mm1h != null && r.mm1h > 0 ? ` · ${mm(r.mm1h)} mm na última hora` : ""} <small className="mm-src">· leitura {clock(r.lidoEm)}</small></p>)}<p>Leituras dos pluviômetros do Cemaden dentro do município de Juiz de Fora (código IBGE 3136702). Segundo a Defesa Civil de JF, a cidade tem 25 estações do Cemaden: 24 pluviômetros e 1 régua de rio. Entram aqui os pluviômetros com leitura recente (até ~2h30); estação parada há mais tempo sai da lista até voltar a transmitir. Os acumulados de 1h e 24h vêm do próprio Cemaden, calculados das leituras de cada estação. "Sem acumulado" significa que a estação não registrou chuva no período. Chuva de verão varia por bairro: valores diferentes entre regiões no mesmo período são normais. É medição de estação, não previsão nem estimativa de modelo.</p><a href="https://resources.cemaden.gov.br/graficos/interativo/" target="_blank" rel="noreferrer">Mapa de estações do Cemaden ↗</a></details><a className="wa-share" href={waShare(regiaoShare)} onClick={shareTap(regiaoShare)} target="_blank" rel="noopener noreferrer"><Share2 size={14}/>Compartilhar no WhatsApp</a></article>
        <article className="card env-card river-level-card"><div className="eyebrow">RIO PARAIBUNA · ANA<Fresco ts={environment?.checkedAt ?? null}/></div><h3>Nível na estação {environment?.river.station.replace(/^PCH /, "") || "Marmelos"}</h3><small className="mm-src">Régua fixa: Marmelos Montante 1 (58480501)</small><strong className="big-number">{river ? `${(river.cm / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m` : "Sem leitura"}</strong><p>{river ? (riverStale || environmentStale) ? `Última leitura válida da ANA, ${riverStamp}. Sem tendência atual.` : `Cota da régua · ${previousRiver ? river.cm > previousRiver.cm ? "subiu" : river.cm < previousRiver.cm ? "desceu" : "sem variação" : "sem comparação"} desde a leitura anterior` : "Não há leitura disponível de Marmelos Montante 1 nesta consulta. Não trocamos de régua para evitar comparar medidas diferentes."}</p><small>{river ? `${dateTime(river.time)} · ${riverAge === null ? "" : riverAge >= 1440 ? `há ${Math.floor(riverAge / 1440)} d` : riverAge >= 60 ? `há ${Math.floor(riverAge / 60)} h` : `há ${riverAge} min`}${riverStale || environmentStale ? " · leitura atrasada" : ""}` : "Aguardando ANA"}</small>{river && environment ? <details className="mob-extra history-details"><summary>Últimas leituras da estação</summary><small className="mm-src">Compare só leituras da mesma estação.</small>{environment.river.readings.slice(-6).reverse().map((r) => <p key={r.time} className="mm-line"><b>{(r.cm / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m</b> · {dateTime(r.time)}</p>)}</details> : null}<details><summary>Sobre esta medição</summary><p>Estação exibida: {environment?.river.station} ({environment?.river.code}). O valor principal é exclusivo da estação Marmelos Montante 1 (58480501), a régua de referência do site. Se a consulta falhar, o card informa que está sem leitura. Se o dado atrasar, mantém a leitura desta mesma estação com o aviso de atraso. Não substituímos esta régua por Marmelos Barramento ou Joasal Barramento: elas podem usar outra referência de cota. Cada estação tem a própria régua de referência: os valores não são comparáveis entre estações, compare só leituras da mesma estação. É cota em uma régua, não a profundidade do rio nem nível de toda a cidade. Sem limite local de transbordamento validado. Dados telemétricos podem atrasar ou conter erros.</p><a href={environment?.river.source || "https://telemetriaws1.ana.gov.br/ServiceANA.asmx"} target="_blank" rel="noreferrer">Ver fonte ANA ↗</a></details><a className="wa-share" href={waShare(riverShare)} onClick={shareTap(riverShare)} target="_blank" rel="noopener noreferrer"><Share2 size={14}/>Compartilhar no WhatsApp</a></article>
        <article className="card env-card other-rivers-card"><div className="eyebrow">OUTROS RIOS DE JF · ANA<Fresco ts={environment?.checkedAt ?? null}/></div><h3>Níveis medidos pela ANA</h3>{!environmentStale && environment?.outrosRios?.length ? environment.outrosRios.map((r) => r.cm == null ? <p key={r.code} className="mm-line"><b>{r.rio}</b>: sem leitura recente da ANA agora<br/><small className="mm-src">{r.station} ({r.code}) · {r.onde}</small></p> : <p key={r.code} className="mm-line"><b>{r.rio}</b>: {(r.cm / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m · {r.tendencia === "subindo" ? "subindo" : r.tendencia === "descendo" ? "descendo" : "estável"}<br/><small className="mm-src">{r.station} ({r.code}) · {r.onde} · leitura {dateTime(r.leituraEm)}</small></p>) : <p>Sem leitura recente das outras estações da ANA na cidade.</p>}<div className="mob-extra"><p className="mm-line"><small className="mm-src">Ribeirão da Estiva: estação da ANA sem transmitir no momento. Sem leitura não significa rio seguro.</small></p></div><details><summary>Sobre esta medição</summary><p>Cota da régua de cada estação telemétrica da ANA dentro de Juiz de Fora, não a profundidade do rio. Cada régua tem referência própria: compare só leituras da mesma estação. Dados telemétricos podem atrasar ou falhar. O Ribeirão da Estiva tem estação na ANA, mas ela está sem transmitir no momento.</p><a href="https://telemetriaws1.ana.gov.br/ServiceANA.asmx" target="_blank" rel="noreferrer">Ver fonte ANA ↗</a></details><a className="wa-share" href={waShare(outrosShare)} onClick={shareTap(outrosShare)} target="_blank" rel="noopener noreferrer"><Share2 size={14}/>Compartilhar no WhatsApp</a></article>
        <article className="card env-card hazard-card"><div className="eyebrow">DESLIZAMENTOS · CEMADEN<Fresco ts={environment?.checkedAt ?? null}/></div><h3>Alertas de movimentos de massa em JF</h3><strong className="big-number alert-text">{environmentStale || environment?.alerts.status !== "ok" ? "Sem consulta" : movementAlerts.length ? movementAlerts.map(a => a.level).join(" / ") : "Sem aviso listado"}</strong><p>{environmentStale || environment?.alerts.status !== "ok" ? "Fonte oficial indisponível ou desatualizada no momento. Isso não significa ausência de risco." : movementAlerts.length ? movementAlerts.map(a => a.event).join(" · ") : "Nenhum alerta de movimentos de massa emitido para o município de Juiz de Fora nesta consulta. Alertas de cidades vizinhas não entram aqui."}</p><small>{environment ? `Consulta às ${clock(environment.checkedAt)}` : "Consultando fonte oficial…"}</small><div className="mob-extra">{!environmentStale && environment?.alerts.status === "ok" ? movementAlerts.length ? movementAlerts.map((a) => <p key={a.id} className="mm-line"><b>{a.level}</b> · {a.event}<br/><small className="mm-src">Fonte: CEMADEN · atualização: {a.time}</small></p>) : <p className="mm-line"><small className="mm-src">Nenhum aviso de movimentos de massa emitido para Juiz de Fora nesta consulta. Sem aviso não significa ausência de risco.</small></p> : <p className="mm-line"><small className="mm-src">Fonte oficial indisponível ou desatualizada no momento. Isso não significa ausência de risco.</small></p>}</div><details><summary>Entenda o aviso</summary><p>Só entram avisos emitidos para o município de Juiz de Fora (código IBGE 3136702); alertas de cidades vizinhas não aparecem. Alerta municipal, não diagnóstico de uma encosta. Sem aviso não significa ausência de risco. Trincas, movimentação de terra ou água barrenta exigem atenção e contato com a Defesa Civil.</p>{movementAlerts.map(a => <p key={a.id}>Fonte: CEMADEN · atualização: {a.time}</p>)}<a href="https://painelalertas.cemaden.gov.br/" target="_blank" rel="noreferrer">Abrir painel oficial ↗</a></details><a className="wa-share" href={waShare(movShare)} onClick={shareTap(movShare)} target="_blank" rel="noopener noreferrer"><Share2 size={14}/>Compartilhar no WhatsApp</a></article>
        <article className="card env-card lightning-card"><div className="eyebrow">RAIOS · INPE<Fresco ts={raios && !raiosError ? (raios.atualizado.includes("T") ? raios.atualizado : raios.atualizado.replace(" ", "T") + "Z") : null}/></div><h3>Descargas elétricas em JF</h3><strong className="big-number alert-text">{raiosError || !raios ? "Sem consulta" : raios.descargas > 0 ? `${raios.descargas} descargas` : "Nenhuma descarga"}</strong>{raiosError || !raios ? <small className="mm-src">Consulta à rede de detecção do INPE indisponível ou atrasada · ausência de dado não significa ausência de raios na cidade</small> : raios.descargas > 0 ? <small className="mm-src">Descargas somadas das células de tempestade que tocam o município · a célula pode passar dos limites de JF · com descarga na cidade, evite área aberta</small> : <small className="mm-src">Nenhuma célula com descarga sobre o município nesta leitura · sem registro não significa céu seguro</small>}<small>{raios && !raiosError ? `Atualizado às ${clock(raios.atualizado.includes("T") ? raios.atualizado : raios.atualizado.replace(" ", "T") + "Z")} · janela de ~5 min · fonte INPE` : "Consultando a rede de detecção do INPE…"}</small><div className="mob-extra"><p className="mm-line"><small className="mm-src">Ouviu trovão? Procure abrigo fechado e evite áreas abertas. A leitura cobre as células de tempestade que tocam o município e atrasa alguns minutos.</small></p></div><details><summary>Sobre esta medição</summary><p>Rede de detecção de descargas atmosféricas do INPE/CPTEC, nas células de tempestade que tocam o município de Juiz de Fora. Não mostra cada raio nem o ponto exato da queda. Sem registro não significa céu seguro.</p><a href="https://www.gov.br/inpe/pt-br/acesso-a-informacao/perguntas-frequentes/principais-produtos-e-servicos-do-inpe/monitoramento-do-territorio-raios/monitoramento-do-territorio-raios" target="_blank" rel="noreferrer">Fonte: INPE ↗</a></details><a className="wa-share" href={waShare(raiosShare)} onClick={shareTap(raiosShare)} target="_blank" rel="noopener noreferrer"><Share2 size={14}/>Compartilhar no WhatsApp</a></article>
        <VentoCard />
      </section>
      <section id="previsao" className="weather card" aria-labelledby="forecast-title">
        <div className="weather-summary"><div className="eyebrow">PREVISÃO · PRÓXIMAS HORAS</div><CloudRain size={42} strokeWidth={1.4}/><h2 id="forecast-title">{loading ? "Consultando a previsão" : weatherStale ? "Previsão indisponível" : wet ? `Chuva prevista na faixa das ${clock(wet.time)}` : "Pouca chuva prevista nas próximas horas"}</h2><p>{weatherStale ? "Não há dados recentes suficientes. Isso não significa ausência de chuva ou de risco." : bairro ? `Estimativa para o bairro ${bairro.nome}. Vizinhos podem ter chuva diferente.` : "Estimativa para a cidade. Pode chover em um bairro e não em outro."}</p><small><Clock3 size={13}/>{forecast ? `Consulta às ${clock(forecast.fetchedAt)}${weatherStale ? " · dados sem validade atual" : ""}` : "Aguardando dados"}</small><a className="wa-share" href={waShare(forecastShare)} onClick={shareTap(forecastShare)} target="_blank" rel="noopener noreferrer"><Share2 size={14}/>Compartilhar no WhatsApp</a></div>
        <div className="hours-panel"><div className="bairro-picker"><MapPin size={15}/>{bairro ? <span className="bairro-chip">Previsão para <b>{bairro.nome}</b><button className="text-btn" aria-label="Voltar para a previsão da cidade" onClick={() => escolherBairro(null)}><X size={13}/></button></span> : <div className="bairro-search"><label className="sr-label" htmlFor="bairro">Escolha seu bairro</label><input id="bairro" type="search" placeholder="Previsão no seu bairro: digite para buscar" value={bairroQuery} autoComplete="off" onChange={(e) => { setBairroQuery(e.target.value); setBairroOpen(true); }} onFocus={() => setBairroOpen(true)} onBlur={() => setTimeout(() => setBairroOpen(false), 150)}/>{bairroOpen && <ul className="bairro-list">{buscarBairros(bairroQuery).slice(0, 8).map((b) => <li key={b.nome}><button type="button" onMouseDown={(e) => { e.preventDefault(); escolherBairro(b); }}>{b.nome}</button></li>)}{buscarBairros(bairroQuery).length === 0 && <li className="bairro-vazio">Esse bairro ainda não está na lista. Use a localização do aparelho.</li>}</ul>}</div>}<button type="button" className="secondary gps-btn" onClick={usarGpsBairro}><Navigation size={13}/>Usar minha localização</button></div>{gpsNote && <p className="caption" role="status">{gpsNote}{gpsSugestao && <> <button type="button" className="secondary" onClick={() => escolherBairro(gpsSugestao)}>Usar {gpsSugestao.nome}</button> <button type="button" className="text-btn" onClick={() => { setGpsSugestao(null); setGpsNote(""); }}>Não</button></>}</p>}<div className="section-line"><b>Chuva hora a hora{bairro ? ` · ${bairro.nome}` : ""}</b><button className="text-btn" onClick={() => { setLoading(true); setRefresh(r => r + 1); }} disabled={loading}><RefreshCw size={14}/>Atualizar</button></div>{!weatherStale ? <div className="fchart" role="img" aria-label="Chuva prevista hora a hora, em milimetros, com probabilidade">{hours.map(h => { const ePico = picoPrev !== null && h === picoPrev && picoPrev.mm >= 0.1; const fx = h.mm >= 10 ? "f3" : h.mm >= 2 ? "f2" : h.mm > 0 ? "f1" : "f0"; return <div className="fcol" key={h.time}><span className="fval">{ePico ? h.mm.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : ""}</span><div className={`fbar ${fx}${ePico ? " fpico" : ""}`} title={`${clock(h.time)}: ${h.mm.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mm, ${h.probability}% de chance`} style={{ height: `${Math.max(4, (h.mm / maxMmPrev) * 56)}px` }}/><span className="fh">{clock(h.time).replace(":00", "h")}</span><span className="fp">{h.probability}%</span></div>; })}</div> : <div className="weather-empty">{loading ? "Carregando previsão…" : "Tente atualizar em alguns instantes. Consulte também os avisos oficiais abaixo."}</div>}<p className="caption">Probabilidade (%) e volume previsto por hora (mm). Previsão por modelos, não medição na sua rua. <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Dados: Open-Meteo</a>.</p></div>
      </section>
      <section id="avisos-inmet" className="official card" aria-label="Avisos oficiais do INMET"><div className="official-label"><ShieldCheck size={20}/><b>Avisos oficiais</b><span>INMET</span></div>{officialStatus === "carregando" ? <p>Consultando o INMET…</p> : officialStatus === "erro" ? <p>Não foi possível consultar os avisos. <a href="https://portal.inmet.gov.br/avisos" target="_blank" rel="noreferrer">Consultar no INMET ↗</a></p> : avisos.length === 0 ? <p>Nenhum aviso encontrado para JF nesta consulta. Isso não garante ausência de risco.</p> : <div className="official-list">{avisos.map(a => { const expirado = a.fimTs !== null && a.fimTs <= now; const futuro = a.inicioTs !== null && a.inicioTs > now; return <details key={a.id} className={expirado ? "aviso-expirado" : ""}><summary>{a.descricao} · {a.severidade}<em className={`validade${expirado ? " off" : ""}`}>{expirado ? "Expirado" : futuro ? `Previsto para ${a.inicio}` : a.inicioTs === null || a.fimTs === null ? "Vigência não confirmada" : `Válido até ${a.fim}`}</em><span>Ver orientações +</span></summary><p>De {a.inicio} até {a.fim}.</p>{a.riscos && <p>{a.riscos}</p>}<ul>{a.instrucoes.map((t, i) => <li key={i}>{t}</li>)}</ul></details>; })}</div>}{atualizado && <small>Consulta: {atualizado}</small>}</section>
      <section className="quem-faz card"><div className="eyebrow">QUEM FAZ</div><p>O ChuvaJF é um projeto independente e gratuito, criado e mantido por um morador de Juiz de Fora. Não tem vínculo com Prefeitura, Defesa Civil, INMET ou qualquer órgão público. Os dados vêm das fontes oficiais indicadas em cada bloco.</p></section>
      <footer><div className="brand">Chuva<span>JF</span></div><p>Projeto independente, sem vínculo com Prefeitura, Defesa Civil ou INMET.<br/>Previsões e relatos podem falhar ou atrasar e não substituem os alertas oficiais. Em perigo, busque um local seguro e os canais oficiais.</p><div><a href="tel:199">Defesa Civil <b>199</b></a><a href="tel:193">Bombeiros <b>193</b></a><a className="social" href={SOCIAL.instagram.url} target="_blank" rel="noopener noreferrer" aria-label={`Instagram do ChuvaJF (${SOCIAL.instagram.handle})`} title={`Instagram ${SOCIAL.instagram.handle}`}><Instagram size={15}/><span>Instagram</span></a><a className="social" href={SOCIAL.tiktok.url} target="_blank" rel="noopener noreferrer" aria-label={`TikTok do ChuvaJF (${SOCIAL.tiktok.handle})`} title={`TikTok ${SOCIAL.tiktok.handle}`}><TikTokIcon size={15}/><span>TikTok</span></a></div></footer>
      <details className="legal"><summary>Aviso legal e privacidade</summary><p><b>Aviso legal.</b> O ChuvaJF é um projeto independente, sem vínculo com a Prefeitura de Juiz de Fora, a Defesa Civil, o INMET ou qualquer órgão oficial. As informações vêm de fontes públicas e de relatos da comunidade e podem falhar, atrasar ou estar erradas. Elas não substituem os alertas oficiais da Defesa Civil. Em perigo, ligue 199 (Defesa Civil) ou 193 (Bombeiros).</p><p><b>Termos de uso.</b> Os relatos da comunidade não são verificados: use-os como referência, não como garantia. Decisões de segurança devem considerar os canais oficiais. Relatos falsos, abusivos ou fora do tema podem ser removidos. O serviço é gratuito, sem garantia de disponibilidade, e pode mudar ou sair do ar a qualquer momento.</p><p><b>Privacidade.</b> Para enviar um relato, o site cria uma sessão anônima: sem nome, e-mail ou cadastro. Guardamos só o conteúdo do relato (local, tipo, descrição, horário e a foto ou vídeo enviados), que fica público no mapa enquanto o relato estiver no ar. Relatos são apagados automaticamente em até 7 dias, e você pode retirar o seu a qualquer momento em "Retirar meu relato". Não usamos cookies de rastreamento nem vendemos dados. Previsões, avisos e medições vêm de serviços públicos (Open-Meteo, INMET, Cemaden e RainViewer), cada um com a própria política de privacidade.</p></details>
    </main>
  </div>;
}

const styles = `
.ajf .modo-alerta-banner{background:#281f1b;border:1px solid #a86c3b;border-left:4px solid #ffb66e;border-radius:16px;padding:17px 20px;color:#fff5eb;box-shadow:0 12px 28px #07121c55}
.ajf .modo-alerta-header{display:flex;gap:12px;align-items:center;color:#ffca92}
.ajf .modo-alerta-header svg{flex:none}
.ajf .modo-alerta-header span{font-size:10px;letter-spacing:.14em;font-weight:800}
.ajf .modo-alerta-header h1{font-size:clamp(24px,5vw,36px);line-height:1.1;margin:1px 0 0;color:#fff5eb}
.ajf .modo-alerta-banner ul{padding-left:18px;display:grid;gap:5px;margin:11px 0 7px;font-size:14px;line-height:1.45}
.ajf .modo-alerta-banner p{margin:0;font-size:12px;line-height:1.5;color:#ffddbd}
.ajf .modo-alerta-banner ul a{color:#fff5eb;text-decoration:underline;text-underline-offset:2px;font-weight:700}
.ajf .modo-alerta-contatos{display:flex;flex-wrap:wrap;gap:7px;margin-top:10px}
.ajf .modo-alerta-contatos a{color:#fff5eb;border:1px solid #986237;border-radius:7px;padding:4px 8px;min-height:36px;display:inline-flex;align-items:center;gap:4px;font-size:12px;text-decoration:none}
.ajf .modo-alerta-contatos a:hover,.ajf .modo-alerta-contatos a:focus-visible{background:#6b462b}
.ajf #main > .streets{padding-top:17px;margin-bottom:24px}
.ajf.modo-alerta .streets .section-heading{margin-bottom:10px}
.ajf.modo-alerta .streets .section-heading h2{font-size:clamp(21px,4.7vw,31px);margin:3px 0 4px}
.ajf.modo-alerta .streets{display:flex;flex-direction:column}
.ajf.modo-alerta .streets .notice{order:1;margin:12px 0 0}
.ajf.modo-alerta .streets .head-actions .primary{min-height:36px;padding:6px 12px}
.ajf.modo-alerta .streets .map-toggles>a{display:none}
.ajf.modo-alerta .streets .section-heading .community-pill{margin-top:3px}
@media(max-width:600px){.ajf.modo-alerta main{padding-top:16px}.ajf .modo-alerta-banner{padding:12px 13px}.ajf #main > .streets{padding-top:12px}}

.ajf .source-status{margin:0 0 12px;padding:2px;border:none;background:transparent;color:#8fb0ba;font-size:11px;line-height:1.5}.ajf .source-status-attention{color:#e8c98f}.ajf .source-status>summary{display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;list-style:none}.ajf .source-status>summary::-webkit-details-marker{display:none}.ajf .source-status>summary small{margin-left:auto;font-weight:400;opacity:.8}.ajf .source-status>div{padding:8px 4px 2px;border-top:1px solid #1c3742;margin-top:6px}.ajf .source-status p{margin:4px 0;color:inherit}.ajf .source-status ul{margin:6px 0;padding-left:18px}.ajf .source-status div>small{display:block;font-size:10px;opacity:.85}

.ajf .head-actions{display:flex;flex-wrap:wrap;gap:10px}.ajf a.primary{text-decoration:none}.ajf .report-actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:12px}.ajf .incidents .report-actions button{width:auto;display:inline-flex;flex-direction:row;padding:8px 10px;font-size:11px}.ajf .incidents .report-actions .secondary{background:#1d4148;color:#9fe7e3}.ajf .notice summary{margin-top:6px}.ajf .notice details p{font-size:12px;color:#d3c29e}.ajf .check{line-height:1.6}.ajf .report-form .primary{max-width:100%;white-space:normal}

html{scroll-behavior:smooth}.ajf .dark-base{filter:brightness(1.35) contrast(1.15)}.ajf .dark-labels{filter:invert(1) brightness(1.1)}.ajf .dark-base-reserva{filter:invert(1) hue-rotate(180deg) saturate(.1) brightness(.8)}

.ajf{background:#f5f7f8;color:#192e3c;min-height:100vh;font:15px/1.55 'Archivo',Arial,sans-serif;--teal:#127e86}.ajf *{box-sizing:border-box}.ajf a{color:inherit}.ajf button,.ajf input,.ajf select,.ajf textarea{font:inherit}.ajf button,.ajf summary{cursor:pointer}.ajf button:disabled{opacity:.55;cursor:not-allowed}.ajf button:focus-visible,.ajf a:focus-visible,.ajf input:focus-visible,.ajf select:focus-visible,.ajf textarea:focus-visible,.ajf summary:focus-visible{outline:3px solid #127e86;outline-offset:3px}.ajf .skip{position:absolute;left:12px;top:-60px;background:white;padding:12px;z-index:9999}.ajf .skip:focus{top:10px}.ajf .top{height:88px;background:white;border-bottom:1px solid #e1e7eb;display:flex;align-items:center;justify-content:space-between;padding:0 max(24px,calc((100% - 1180px)/2));gap:24px}.ajf .brand{display:flex;align-items:center;gap:0;font-size:23px;font-weight:700;text-decoration:none;white-space:nowrap;letter-spacing:-1px}.ajf .brand>span:not(.brand-icon){color:var(--teal)}.ajf .brand-icon{display:grid;place-items:center;background:#e9f5f3;color:var(--teal);height:44px;width:44px;border-radius:13px;margin-right:10px}.ajf .brand small{font-size:10px;letter-spacing:1.5px;margin-left:23px;padding-left:23px;border-left:1px solid #d8e2e7;color:#687985}.ajf nav{display:flex;align-items:center;gap:26px;font-size:13px}.ajf nav a{text-decoration:none}.ajf .emergency{display:flex;gap:6px;align-items:center;background:#fff1ec;color:#a84225;padding:10px 14px;border-radius:9px}.ajf main{max-width:1180px;margin:auto;padding:42px 0 0}.ajf .eyebrow{font-size:10px;letter-spacing:1.8px;font-weight:700;color:#537580}.ajf .env-card .eyebrow{display:flex;align-items:baseline;gap:6px;padding-right:40px}.ajf .fresh{margin-left:auto;font-size:8px;letter-spacing:.6px;font-weight:700;color:#41636f;background:rgba(255,255,255,.45);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);border:1px solid rgba(15,40,55,.14);border-radius:99px;padding:1px 7px;white-space:nowrap}.ajf .fresh.stale{color:#8a6a1f;border-color:rgba(138,106,31,.35)}.ajf .intro{display:flex;justify-content:space-between;align-items:center;margin:13px 0 30px}.ajf h1{font-size:48px;line-height:1.12;letter-spacing:-2px;font-weight:600;margin:0 0 17px}.ajf h1 span{color:var(--teal)}.ajf p{margin:8px 0;color:#607380}.ajf .intro p{max-width:520px;font-size:15px}.ajf .independent{display:flex;align-items:center;gap:12px;font-size:12px;color:#405d68;background:#edf1f3;padding:14px 18px;border-radius:12px}.ajf .independent small{color:#6c7e88;font-size:11px}.ajf .card{background:white;border:1px solid #dfe7eb;border-radius:17px;overflow:hidden;box-shadow:0 3px 8px #21384a03}.ajf .weather{display:grid;grid-template-columns:340px 1fr}.ajf .weather-summary{background:#e7f3f2;padding:26px 28px;display:flex;align-items:flex-start;flex-direction:column}.ajf .weather-summary>svg{color:var(--teal);margin-top:20px}.ajf .weather-summary h2{font-size:25px;line-height:1.25;font-weight:600;margin:13px 0 7px;letter-spacing:-.6px}.ajf .weather-summary p{font-size:12px;line-height:1.6}.ajf .weather-summary small{display:flex;gap:6px;align-items:center;margin-top:16px;font-size:10px;color:#4d7478}.ajf .hours-panel{padding:25px;min-width:0}.ajf .section-line{display:flex;align-items:center;justify-content:space-between;gap:12px}.ajf .section-line>b{display:flex;align-items:center;gap:7px;font-size:13px}.ajf .text-btn{background:none;border:0;color:var(--teal);display:inline-flex;align-items:center;gap:6px;font-size:11px;padding:6px}.ajf .fchart{display:flex;align-items:flex-end;gap:3px;margin:16px 0 18px}.ajf .fcol{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:2px;min-width:0}.ajf .fval{font-size:9px;font-weight:700;min-height:12px;color:#0f6bb8}.ajf .fbar{width:100%;border-radius:3px 3px 1px 1px;opacity:.82}.ajf .fbar.fpico{opacity:1}.ajf .fbar.f0{background:#e4ebee}.ajf .fbar.f1{background:#b2dfdb}.ajf .fbar.f2{background:#4db6ac}.ajf .fbar.f3{background:#1976d2}.ajf .fh{font-size:9px;color:#526976}.ajf .fp{font-size:8px;color:#6d808b}
.ajf .hours{display:flex;overflow-x:auto;margin:30px 0 24px;gap:5px;padding-bottom:14px}.ajf .hour{min-width:72px;display:flex;align-items:center;flex-direction:column;gap:10px;padding:13px 7px;border-radius:11px;background:#f7f9fa}.ajf .hour b{font-size:11px;color:#526976}.ajf .hour strong{font-size:17px;font-weight:600}.ajf .hour span{font-size:11px;color:#6d808b}.ajf .caption{font-size:10px;line-height:1.7;color:#6c7d88}.ajf .caption a{text-decoration:underline}.ajf .weather-empty{padding:55px 22px;font-size:14px;color:#6c7d88;text-align:center}.ajf .official{display:flex;align-items:flex-start;gap:20px;padding:19px 23px;margin-top:16px;font-size:12px}.ajf .official-label{display:flex;align-items:center;gap:8px;flex-shrink:0;color:#476575}.ajf .official-label span{font-size:9px;padding:2px 6px;background:#ecf0f3;border-radius:4px}.ajf .official .validade{font-style:normal;font-size:9px;letter-spacing:.5px;font-weight:700;color:#3f8f6a;background:#e6f4ec;border:1px solid #cde7d8;border-radius:99px;padding:1px 7px;margin:0 8px;white-space:nowrap}.ajf .official .validade.off{color:#8a6a1f;background:#f4f1ea;border-color:#ddd6c3}.ajf .official details.aviso-expirado{opacity:.55}.ajf .official p{margin:0}.ajf .official>a,.ajf .official a{color:var(--teal);text-decoration:underline}.ajf .official>small{margin-left:auto;white-space:nowrap;font-size:9px;color:#73838e}.ajf .official-list{flex:1}.ajf details+details{margin-top:10px}.ajf summary{font-weight:600}.ajf summary span{font-size:10px;font-weight:400;float:right;margin-left:12px;color:var(--teal)}.ajf details p,.ajf details ul{margin-top:10px}.ajf .streets{padding-top:44px}.ajf .section-heading{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-bottom:20px}.ajf h2{font-size:28px;line-height:1.2;font-weight:600;letter-spacing:-.8px;margin:9px 0}.ajf .section-heading p{font-size:12px}.ajf .primary,.ajf .secondary{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px 17px;border:0;border-radius:9px;font-size:12px;font-weight:600;background:var(--teal);color:white}.ajf .secondary{background:#edf5f5;color:var(--teal)}.ajf .notice{background:#fff7e6;color:#826329;border:1px solid #f0e0ba;border-radius:11px;padding:13px 17px;font-size:12px;margin-bottom:18px}.ajf .notice b{font-weight:600}.ajf .street-grid{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:20px}.ajf .map-heading{padding:17px 20px}.ajf .radar-toggle{display:flex;align-items:center;gap:6px;color:#637b87;font-size:11px}.ajf input[type=checkbox]{accent-color:var(--teal)}.ajf .map-area{height:420px;position:relative;background:#e9eff1}.ajf .map-caption{padding:2px 19px 10px}.ajf .report-list{padding:20px}.ajf h3{font-size:15px;font-weight:600;margin:0}.ajf .count{background:#e9f3f2;color:var(--teal);padding:2px 9px;border-radius:20px;font-size:11px}.ajf input:not([type=checkbox]),.ajf textarea,.ajf select{width:100%;background:#f9fbfc;border:1px solid #dce5e9;padding:10px 12px;border-radius:8px;color:#294653;font-size:12px}.ajf .report-list>input{margin-top:17px}.ajf .report-list>select{margin-top:9px}.ajf .empty{padding:45px 10px;text-align:center;display:flex;align-items:center;flex-direction:column;gap:12px}.ajf .empty svg{color:#93aaaF}.ajf .empty b{font-size:13px;max-width:220px}.ajf .empty p{font-size:11px;max-width:230px;margin:0}.ajf .help{display:flex;justify-content:space-between;align-items:center;gap:20px;background:#e9f1f5;border-radius:13px;margin:28px 0 36px;padding:24px}.ajf .help>div{display:flex;align-items:center;gap:15px}.ajf .help svg{color:#547c8e;flex-shrink:0}.ajf .help h3{font-size:14px}.ajf .help p{font-size:12px;margin-bottom:0}.ajf .help a{display:flex;align-items:center;gap:10px;font-size:11px;white-space:nowrap;text-decoration:none}.ajf footer{padding:25px 0 35px;display:flex;justify-content:space-between;gap:25px;align-items:center;border-top:1px solid #dfe7eb}.ajf footer p{font-size:10px;max-width:590px}.ajf footer>div:last-child{display:flex;gap:17px}.ajf footer a{font-size:10px;text-decoration:none;white-space:nowrap}.ajf .report-form{padding:24px;margin-bottom:20px}.ajf .report-form p{font-size:12px}.ajf .form-grid{display:grid;grid-template-columns:1fr 1fr;gap:15px;margin:15px 0}.ajf .report-form label{display:block;font-size:12px}.ajf .report-form label>input,.ajf textarea,.ajf .report-form label>select{margin-top:5px}.ajf textarea{min-height:90px}.ajf .report-form .secondary{margin-top:12px}.ajf .check{margin:14px 0}.ajf .check input{width:auto;margin-right:8px}.ajf .trap{position:absolute;left:-10000px}.ajf .incidents{list-style:none;padding:0;margin:15px 0;max-height:340px;overflow:auto}.ajf .incidents li+li{border-top:1px solid #e2e9ed}.ajf .incidents button{border:0;background:none;text-align:left;padding:14px 0;width:100%;display:flex;flex-direction:column;gap:4px}.ajf .incident-kind{font-size:10px;color:#9a542d;background:#fff2e7;padding:2px 7px;border-radius:4px}.ajf .incidents b{font-size:13px}.ajf .incidents span,.ajf .incidents p,.ajf .incidents small{font-size:10px;color:#667e89}.ajf .sr-label{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}.ajf .leaflet-container{font-family:inherit;background:#101c29}.ajf .leaflet-popup{max-width:calc(100vw - 48px)}.ajf .leaflet-popup-content-wrapper{max-width:100%;background:rgba(16,28,36,.58);-webkit-backdrop-filter:blur(20px) saturate(1.5);backdrop-filter:blur(20px) saturate(1.5);border:1px solid rgba(255,255,255,.16);border-radius:20px;box-shadow:0 14px 34px rgba(6,14,20,.4),inset 0 1px 0 rgba(255,255,255,.14);color:#eef5f8}.ajf .leaflet-popup-tip{background:rgba(16,28,36,.58);border:1px solid rgba(255,255,255,.16);-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px);box-shadow:none}.ajf .leaflet-popup-close-button{color:#d8e6ec !important;text-shadow:0 1px 2px rgba(0,0,0,.4)}.ajf .leaflet-popup-content{font-size:12px;max-width:100%;margin:12px 14px;color:#eef5f8}.ajf .leaflet-popup-content strong{color:#fff}.ajf .leaflet-popup-content p{color:#c7d8df}.ajf .leaflet-popup-content .popup-share{display:inline-flex;align-items:center;gap:6px;margin-top:8px;padding:5px 12px;border-radius:999px;background:#1f9d55;color:#fff !important;font-size:11px;font-weight:700;text-decoration:none}.ajf .pin{display:grid;place-items:center;width:32px;height:32px;border:2px solid white;border-radius:50%;box-shadow:0 2px 8px #0003;color:white}.ajf .popup-media img,.ajf .popup-media video{display:block;width:auto;max-width:100%;max-height:280px;border-radius:8px;margin:8px auto 0}.ajf .popup-media small{display:block;font-size:11.5px;line-height:1.35;color:#d3e3ea;margin-top:6px;padding:5px 8px;border-radius:8px;background:rgba(255,255,255,.07)}.ajf .popup-media-carousel{position:relative;margin-top:8px}.ajf .popup-media-viewport{overflow:hidden;border-radius:8px}.ajf .popup-media-track{display:flex;transition:transform .25s ease}.ajf .popup-media-slide{flex:0 0 100%;min-width:0}.ajf .popup-media-slide>img,.ajf .popup-media-slide>video,.ajf .popup-media-slide>a>img{display:block;width:100%;max-height:280px;object-fit:contain;border-radius:8px;margin:0 auto}.ajf .popup-media-nav{position:absolute;top:50%;transform:translateY(-50%);z-index:2;width:28px;height:28px;border:0;border-radius:50%;background:rgba(16,28,36,.6);color:#eef5f8;font-size:16px;line-height:1;display:grid;place-items:center;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.ajf .popup-media-nav.prev{left:6px}.ajf .popup-media-nav.next{right:6px}.ajf .popup-media-dots{display:flex;justify-content:center;gap:6px;margin-top:7px}.ajf .popup-media-dots button{width:7px;height:7px;border-radius:50%;border:0;background:rgba(255,255,255,.3);padding:0;cursor:pointer}.ajf .popup-media-dots button.on{background:#fff}.ajf .report-form input[type=file]{padding:9px 12px;font-size:11px}.ajf .report-form input[type=file]::file-selector-button{background:#edf5f5;color:var(--teal);border:0;border-radius:7px;padding:8px 12px;font-size:11px;font-weight:600;margin-right:10px;cursor:pointer}.ajf .radar-status{position:absolute;z-index:500;bottom:25px;left:10px;right:10px;padding:8px 12px;background:#fffffff0;border-radius:8px;font-size:10px;color:#405c69}
.ajf .mm-line{font-size:13px;color:#294653;margin:10px 0 2px}.ajf .mm-line b{font-size:17px;font-weight:700}.ajf .mm-src{display:block;font-size:10px;color:#6c7d88;margin-top:2px}
@media(max-width:1240px){.ajf main{margin:0 24px}.ajf .top{padding:0 24px}}@media(max-width:800px){.ajf .brand small{display:none}.ajf .top{height:72px}.ajf nav{gap:14px}.ajf .intro{align-items:flex-start}.ajf .independent{display:none}.ajf h1{font-size:39px}.ajf .weather{grid-template-columns:1fr}.ajf .weather-summary{padding:24px}.ajf .weather-summary>svg{display:none}.ajf .weather-summary h2{font-size:26px;max-width:440px}.ajf .hours-panel{padding:20px}.ajf .hours{margin:18px 0 10px}.ajf .official{flex-direction:column;gap:8px}.ajf .official>small{margin-left:0}.ajf .official-list{width:100%}.ajf .street-grid{grid-template-columns:1fr}.ajf .map-area{height:340px}.ajf .report-list{min-height:270px}.ajf .empty{padding:28px}.ajf footer{flex-wrap:wrap}.ajf .help{align-items:flex-start;flex-direction:column}.ajf .help a{margin-left:40px}}@media(max-width:480px){.ajf main{margin:0 16px;padding-top:27px}.ajf .top{padding:0 16px;gap:10px}.ajf nav>a:not(.emergency){display:none}.ajf .emergency{font-size:11px;padding:8px 10px}.ajf h1{font-size:36px}.ajf .intro{margin-bottom:23px}.ajf .intro p{font-size:13px}.ajf .section-heading{flex-direction:column;align-items:flex-start;gap:8px}.ajf .community-pill{display:flex;justify-content:center;text-align:center;width:fit-content;max-width:100%;margin-left:auto;margin-right:auto}.ajf .section-heading .head-actions{width:100%}.ajf .section-heading .primary{width:100%}.ajf h2{font-size:26px}.ajf .streets{padding-top:31px}.ajf .form-grid{grid-template-columns:1fr}.ajf .report-form{padding:18px}.ajf .map-heading{padding:15px 12px}.ajf .map-heading>b{font-size:11px}.ajf .radar-toggle{font-size:10px}.ajf .map-area{height:320px}.ajf .help{padding:20px}.ajf footer{gap:12px}.ajf footer p{order:3}.ajf .official{padding:17px}.ajf summary span{float:none;display:block;margin-left:0}}

.ajf{background:#0b1420;color:#e2edf4}.ajf .top{background:#101d2b;border-color:#203346}.ajf .brand small{color:#7c99ab;border-color:#2a4050}.ajf main{padding-top:32px}.ajf .intro{margin-bottom:25px}.ajf h1{font-size:43px}.ajf h1 span{color:#55c6c2}.ajf p{color:#9bb0be}.ajf .eyebrow{color:#6ea4b4}.ajf .fresh{color:#b9d3dd;background:rgba(255,255,255,.08);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);border-color:rgba(255,255,255,.16)}.ajf .fresh.stale{color:#e6c98a;border-color:rgba(230,201,138,.3)}.ajf .independent{background:#142536;color:#bad0db}.ajf .independent small{color:#8da6b5}.ajf .card{background:#101e2c;border-color:#26394a;box-shadow:none}.ajf .environment-cards{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;grid-auto-flow:dense}.ajf .env-card{padding:22px}.ajf .env-card h3{font-size:13px;margin:10px 0;color:#c4d7e1}.ajf .big-number{font-size:34px;letter-spacing:-1px;color:#7ed8d4;line-height:1.4;display:block}.ajf .big-number.alert-text{font-size:22px;margin:12px 0}.ajf .env-card p{font-size:11px;line-height:1.6}.ajf .env-card small{font-size:10px;color:#90b2c5}.ajf .env-card details{border-top:1px solid #263b4b;padding-top:12px;margin-top:15px;font-size:10px}.ajf .env-card summary{color:#7ebbbd}.ajf .env-card a{color:#7ed8d4;font-size:10px}.ajf .streets{padding-top:32px}.ajf .street-grid{grid-template-columns:minmax(0,1fr) 320px}.ajf .map-area{height:530px;background:#0c1722}.ajf .map-heading{background:#142536}.ajf .radar-toggle{color:#afc5d2}.ajf .map-caption{color:#a9bfcd}.ajf .notice{background:#30271b;border-color:#584323;color:#e6c68a}.ajf .primary{background:#2caaa7;color:#071c23}.ajf .count{background:#1e3b44;color:#70d0ce}.ajf input:not([type=checkbox]),.ajf textarea,.ajf select{background:#0c1825;border-color:#2a4254;color:#c0d5e1}.ajf .report-list>input,.ajf .report-list>select{background:rgba(255,255,255,.06);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:11px 13px;color:#dcebf2;font-size:13px}.ajf .report-list>input::placeholder{color:#7d95a5}.ajf .report-list .count{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);color:#b9d3dd;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}.ajf .report-list .empty svg{color:#6f8ea0;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:50%;padding:11px;width:44px;height:44px;box-sizing:border-box}.ajf .report-list .empty b{font-weight:600}.ajf .empty b{color:#bdd1dc}.ajf .weather{margin-top:28px;grid-template-columns:300px 1fr}.ajf .weather-summary{background:#123039}.ajf .weather-summary h2{color:#d6eeee}.ajf .weather-summary small{color:#84babf}.ajf .fval{color:#7fe3da}.ajf .fbar.f0{background:#1d3442}.ajf .fbar.f1{background:#23555e}.ajf .fbar.f2{background:#2fa4a9}.ajf .fbar.f3{background:#4aa8e0}.ajf .fh{color:#9cb8c9}.ajf .fp{color:#6f8a99}.ajf .hour{background:#152838}.ajf .hour b,.ajf .hour span{color:#9cb8c9}.ajf .hour strong{color:#b9e0e3}.ajf .caption{color:#8da7b8}.ajf .text-btn{color:#73ccc8}.ajf .official-label{color:#a4c4d5}.ajf .official-label span{background:#243b4b}.ajf .official .validade{color:#7bd9a8;background:#0f2c22;border-color:#1e4a38}.ajf .official .validade.off{color:#e6c98a;background:#302a1b;border-color:#584e23}.ajf .official a,.ajf summary span{color:#70ccc7}.ajf .help{background:rgba(255,255,255,.05);-webkit-backdrop-filter:blur(12px) saturate(1.4);backdrop-filter:blur(12px) saturate(1.4);border:1px solid rgba(255,255,255,.11);border-radius:14px}.ajf .help h3{color:#b5d1df}.ajf .help a{background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.13);border-radius:99px;padding:7px 13px}.ajf main>.eyebrow{color:#7fb8b3;letter-spacing:.16em}.ajf .top .brand-icon{background:rgba(255,255,255,.08);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);border:1px solid rgba(255,255,255,.14);color:#70ccc7}.ajf .top .emergency{background:rgba(179,55,44,.2);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);border:1px solid rgba(255,120,110,.35);color:#ffb4ab;border-radius:12px}.ajf .quem-faz.card{background:rgba(255,255,255,.04);-webkit-backdrop-filter:blur(12px) saturate(1.4);backdrop-filter:blur(12px) saturate(1.4);border-color:rgba(255,255,255,.1)}.ajf footer a{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:99px;padding:6px 12px;font-size:11px}.ajf footer a b{font-weight:700}.ajf footer a.social{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:0;border-radius:50%}.ajf footer a.social span{display:none}.ajf .help svg{color:#76b8c3}.ajf footer{border-color:#233a49}.ajf .incidents li+li{border-color:#29404e}.ajf .incidents b{color:#d2e3eb}.ajf .radar-status{background:#102333ef;color:#c4e1e5;border:1px solid #325564;bottom:26px}.ajf .leaflet-container{background:#101c29}.ajf .official{margin-bottom:30px}.ajf .environment-cards+.streets .section-heading .eyebrow{color:#6ea4b4}.ajf .banner-chuva{display:flex;gap:12px;align-items:flex-start;background:linear-gradient(135deg,#b3372c,#8f2a22);color:#fff;border-radius:14px;padding:13px 16px;margin:0 0 18px;box-shadow:0 6px 20px rgba(143,42,34,.35)}.ajf .banner-chuva svg{flex-shrink:0;margin-top:1px}.ajf .banner-chuva b{font-size:14px}.ajf .banner-chuva p{margin:3px 0 0;font-size:12px;line-height:1.45;color:#ffe2de}.ajf .banner-chuva a{color:#fff;font-weight:700}.ajf .banner-chuva{background:linear-gradient(135deg,#8f2a22,#6e1f1a);box-shadow:0 6px 20px rgba(0,0,0,.5)}
.ajf .map-area:has(.rain-map-layout){height:auto}.ajf .rain-map-layout{display:flex;flex-direction:column;min-height:0}.ajf .rain-map-canvas{position:relative;flex:none;height:530px;min-height:220px}.ajf .radar-caption-outside{position:static;flex:none;padding:10px 12px;background:#102333;color:#c4e1e5;border-top:1px solid #325564;font-size:10px;line-height:1.6}.ajf .radar-caption-outside button{color:#bce7e8;min-width:32px;min-height:32px}.ajf .map-views{position:absolute;z-index:500;right:10px;top:10px;display:flex;gap:5px}.ajf .map-views button{border:1px solid #365268;border-radius:6px;background:#102333ed;color:#c1dee5;padding:7px 9px;font-size:10px}.ajf .leaflet-tooltip{background:#142c3c;color:#d5eeee;border-color:#36596b}.ajf .radar-status button{color:#bce7e8}.ajf .map-area .leaflet-control-attribution{background:#102333db;color:#abc4d0}
@media(max-width:900px){.ajf .environment-cards{grid-template-columns:1fr}.ajf .env-card{padding:18px 20px}.ajf .env-card .big-number{font-size:28px}.ajf .big-number.alert-text{font-size:20px}.ajf .street-grid{grid-template-columns:1fr}.ajf .map-area{height:470px}.ajf .weather{grid-template-columns:1fr}}@media(max-width:480px){.ajf h1{font-size:35px}.ajf .map-area{height:430px}.ajf .environment-cards{gap:10px}.ajf .env-card details{margin-top:8px}.ajf .env-card p{font-size:11px}.ajf .map-heading>b{font-size:10px}.ajf .radar-toggle{font-size:10px}}

.ajf .verdict{display:flex;align-items:center;gap:12px;background:#10293d;border:1px solid #1e4d5c;border-radius:14px;padding:14px 18px;margin:0 0 22px}.ajf .verdict>svg{flex:none;color:#55c6c2}.ajf .verdict p{margin:0;color:#d8f3f0;font-size:15px}.ajf .verdict b{color:#7fe3da}.ajf .verdict-text{display:flex;flex-direction:column;gap:6px;min-width:0}.ajf .verdict .dc{font-size:14px;color:#ffd9a0}.ajf .verdict .dc b{color:#ffb75e}.ajf .verdict .dc small{display:block;color:#9fb8c4;font-size:12px;margin-top:2px}
.ajf .install-access{margin:0 0 10px;border:none;background:transparent}.ajf .install-access summary{display:flex;align-items:center;gap:8px;padding:6px 2px;color:#83d9d4;font-size:12px;list-style:none;cursor:pointer}.ajf .install-access summary::after{content:"+";margin-left:auto;font-size:16px}.ajf .install-access details[open] summary::after{content:"−"}.ajf .install-access summary span{font-size:10px;color:#a5c4d1;font-weight:400}.ajf .install-instructions{padding:8px 4px 10px;font-size:13px;border-top:1px solid #1c3742;margin-top:4px}.ajf .install-instructions p{margin:6px 0 10px}.ajf .install-instructions .primary{margin:0 0 8px}
.ajf a.wa-share{display:inline-flex;align-items:center;gap:6px;margin-top:10px;border:1px solid #2a5a46;background:#122b22;color:#9fe7c0;border-radius:8px;padding:7px 11px;font-size:12px;text-decoration:none;width:fit-content}
.ajf a.wa-share:hover{border-color:#3f8a68}
.ajf a.text-btn.wa-link{text-decoration:none}
.ajf .community-pill{display:inline-flex;align-items:center;gap:6px;margin-top:10px;border:1px solid #365268;border-radius:999px;padding:5px 12px;font-size:12px;color:#9fc3d8}
.ajf .quem-faz{margin-top:22px;padding:18px 22px}.ajf .quem-faz p{margin:6px 0 0}
.ajf .faixa-temperatura{display:grid;gap:6px;background:#211e19;border:1px solid #574a31;border-left:3px solid #d0a44e;border-radius:10px;padding:10px 12px;margin:8px 10px;color:#e8dcb2}
.ajf .faixa-temp-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap;color:#ffda90;font-size:13px}
.ajf .faixa-temp-head span{font-size:10px;background:#3a301b;border-radius:4px;padding:1px 6px;letter-spacing:.04em}
.ajf .faixa-temperatura ul{margin:0;padding:0;list-style:none;display:grid;gap:8px;font-size:13px;line-height:1.45}
.ajf .faixa-temperatura li b{color:#ffe1a1}
.ajf .faixa-temperatura a{color:#a8e0db;margin-left:6px;font-size:12px;display:inline-block;text-decoration:underline;text-underline-offset:2px}
.ajf .faixa-temperatura p{margin:0;font-size:12px;color:#dacdb0}
.ajf .faixa-temperatura p+ul{margin-top:5px}



@media(max-width:700px){
.ajf .environment-cards{grid-template-columns:1fr 1fr;grid-auto-flow:dense;gap:8px}
.ajf .hero-cta{display:flex;gap:10px;margin-top:16px;flex-wrap:wrap}.ajf .hero-cta a{display:inline-flex;align-items:center;gap:8px;padding:11px 16px;border-radius:12px;font-weight:700;font-size:14px;text-decoration:none}.ajf .hero-cta-main{background:#2ba7a0;color:#05222a!important}.ajf .hero-cta-sec{border:1px solid #2f5566;color:#cfe6ec}.ajf .hero-cta a:active{transform:scale(.98)}
.ajf .radar-caption-outside{display:grid;gap:10px;padding:14px 16px;font-size:13px;line-height:1.4}
.ajf .rc-top{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}
.ajf .rc-badge{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.08em;background:rgba(43,167,160,.16);color:#7fe3dc}
.ajf .rc-badge i{width:8px;height:8px;border-radius:50%;background:#2ee6a6;box-shadow:0 0 0 0 rgba(46,230,166,.6);animation:rcpulse 2s infinite}
.ajf .rc-anim{background:rgba(255,210,0,.14);color:#ffd84d}.ajf .rc-anim i{background:#ffd200;animation:none}
@keyframes rcpulse{70%{box-shadow:0 0 0 7px rgba(46,230,166,0)}100%{box-shadow:0 0 0 0 rgba(46,230,166,0)}}
@media(prefers-reduced-motion:reduce){.ajf .rc-badge i{animation:none}}
.ajf .rc-src{font-size:12px;opacity:.7}
.ajf .rc-time{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px}
.ajf .rc-time b{font-size:22px;letter-spacing:.01em}.ajf .rc-time small{font-size:12px;opacity:.75}
.ajf .rc-play{justify-self:start;min-height:40px;padding:9px 16px;border:1px solid #2f7f86;border-radius:999px;background:#12333a;color:#bff1ee;font-weight:700;font-size:13px;cursor:pointer}
.ajf .rc-play:active{transform:scale(.98)}
.ajf .rc-note{margin:0;font-size:12px;line-height:1.45;opacity:.7}
.ajf p.map-caption{display:flex;gap:10px;align-items:flex-start;margin:10px 14px 14px;padding:12px 14px;border-radius:12px;background:rgba(240,122,0,.1);border:1px solid rgba(240,122,0,.35);color:#f4dcc0;font-size:13px;line-height:1.45}
.ajf p.map-caption b{color:#ffd9a8}.ajf .mc-ico{flex:none;font-size:16px;line-height:1.3;color:#f5a54a}
.ajf .env-card{position:relative;display:flex;flex-direction:column;gap:2px;padding:10px 12px;min-width:0}
.ajf .env-card>*{margin:0}
.ajf .env-card>.eyebrow{font-size:9px;letter-spacing:1.2px;line-height:1.3;padding-right:40px}
.ajf .env-card>h3,.ajf .env-card>.mm-src{padding-right:34px}
.ajf .env-card>h3,.ajf .env-card>p:not(.mm-line){display:none}.ajf .env-card>p.mm-line{display:block;margin:4px 0 0;font-size:11px}.ajf .env-card>p.mm-line b{font-size:15px}
.ajf .env-card>.big-number{font-size:18px;line-height:1.25;letter-spacing:-.4px;margin-top:2px;padding-right:34px}
.ajf .env-card>small{font-size:10px;line-height:1.35}
.ajf .mob-extra{display:block;margin-top:6px;border-top:1px solid #20394a;padding-top:7px}.ajf .mob-extra>.mm-src{font-size:9px}.ajf .mob-extra .mm-line{display:block;font-size:11px;margin:3px 0}.ajf .mob-extra .mm-line b{font-size:13px}.ajf .mob-extra .mm-line .mm-src{font-size:9px}
.ajf .env-card>details{margin-top:4px;padding:4px 0 0;border-top:0;font-size:10px}
.ajf .env-card:has(details[open]),.ajf .env-card:has(div[aria-label^="Rajadas"]){grid-column:1/-1}
.ajf .env-card:has(details[open])>h3{display:block;font-size:12px;margin-top:2px}
.ajf .env-card:has(details[open])>p,.ajf .env-card:has(div[aria-label^="Rajadas"])>p{display:block;font-size:11px;line-height:1.45}
.ajf .env-card>div[aria-label^="Rajadas"]{height:24px!important;margin:3px 0 2px!important}
.ajf .env-card a.wa-share{position:absolute;top:8px;right:10px;margin:0;padding:6px;font-size:0;gap:0;border-radius:10px;background:rgba(255,255,255,.08);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);border:1px solid rgba(255,255,255,.16);color:#b9d3dd}
.ajf .environment-cards>.env-card:first-child,.ajf .environment-cards>.env-card:last-child{grid-column:1/-1}
}

.ajf .bairro-picker{display:flex;align-items:center;gap:8px;margin-bottom:14px;color:#537580}
.ajf .bairro-search{position:relative;flex:1;min-width:0}
.ajf .bairro-search input{width:100%}
.ajf .bairro-list{position:absolute;z-index:600;top:calc(100% + 4px);left:0;right:0;background:#fff;border:1px solid #dfe7eb;border-radius:10px;list-style:none;margin:0;padding:5px;max-height:230px;overflow:auto;box-shadow:0 8px 22px #21384a22}
.ajf .bairro-list button{display:block;width:100%;text-align:left;border:0;background:none;padding:9px 11px;border-radius:7px;font-size:12px;color:#294653}
.ajf .bairro-list button:hover{background:#eef5f5}
.ajf .bairro-vazio{padding:9px 11px;font-size:11px;color:#6c7d88}
.ajf .bairro-chip{display:inline-flex;align-items:center;gap:6px;background:#e9f5f3;color:#127e86;padding:7px 10px;border-radius:9px;font-size:12px}
.ajf .bairro-chip b{font-weight:600}
.ajf .gps-btn{padding:9px 12px;font-size:11px;white-space:nowrap;flex:none}
@media(max-width:480px){.ajf .bairro-list button{padding:13px 11px}.ajf .bairro-picker{flex-wrap:wrap}.ajf .gps-btn{width:100%}}
.ajf .bairro-picker{color:#6ea4b4}
.ajf .bairro-list{background:#142536;border-color:#2a4254;box-shadow:0 8px 22px #0008}
.ajf .bairro-list button{color:#c0d5e1}
.ajf .bairro-list button:hover{background:#1a3040}
.ajf .bairro-vazio{color:#8da7b8}
.ajf .bairro-chip{background:#123039;color:#55c6c2}
.ajf .env-card.chuva-regiao{grid-column:1/-1}
.ajf .mm-line{color:#c4d7e1}.ajf .mm-line b{color:#b9e0e3}.ajf .mm-src{color:#90b2c5}
.ajf .head-actions .primary{background:rgba(43,167,160,.16);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);border:1px solid rgba(112,204,199,.35);color:#9de3de;border-radius:12px}
.ajf .community-pill{background:rgba(255,255,255,.05);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);border-color:rgba(255,255,255,.13);color:#a8c6d6}
.ajf .notice{background:rgba(214,158,46,.09);-webkit-backdrop-filter:blur(10px) saturate(1.3);backdrop-filter:blur(10px) saturate(1.3);border-color:rgba(230,198,138,.28);color:#e6c68a;border-radius:14px}
.ajf .hero-cta-main{background:rgba(43,167,160,.18);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);border:1px solid rgba(112,204,199,.4);color:#9de3de!important}.ajf .hero-cta-sec{background:rgba(255,255,255,.05);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);border-color:rgba(255,255,255,.14);color:#c4dde6}.ajf .verdict{background:rgba(255,255,255,.05);-webkit-backdrop-filter:blur(12px) saturate(1.4);backdrop-filter:blur(12px) saturate(1.4);border:1px solid rgba(255,255,255,.11);border-radius:14px}

.ajf .legal{margin:-14px 0 34px;font-size:10px;line-height:1.7;color:#8da7b8}.ajf .legal>summary{cursor:pointer;color:#70ccc7;font-weight:600;font-size:10px;list-style:none}.ajf .legal>summary::-webkit-details-marker{display:none}.ajf .legal>summary::before{content:"+ ";color:#8da7b8}.ajf .legal[open]>summary::before{content:"− "}.ajf .legal p{max-width:640px;margin:8px 0 0;color:#8da7b8}.ajf .legal b{color:#b9d3dd;font-weight:600}
.ajf .dc-signup{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.11);border-radius:14px;padding:12px 16px;margin:-10px 0 22px}.ajf .dc-signup-text{display:flex;flex-direction:column;gap:2px;font-size:12px;color:#c4dde6}.ajf .dc-signup-text b{font-size:14px;color:#d8f3f0}.ajf .dc-signup-btns{display:flex;gap:8px;flex-wrap:wrap}.ajf .dc-signup-btns a{font-size:12px;font-weight:600;text-decoration:none;padding:8px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.18);color:#d8f3f0;background:rgba(255,255,255,.07)}.ajf .dc-signup-btns a.dc-wa{background:#25d366;border-color:#25d366;color:#06310f}

/* regras do radar para todas as larguras (antes só valiam no celular) */
.ajf .rc-top{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}
.ajf .rc-badge{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.08em;background:rgba(43,167,160,.16);color:#7fe3dc}
.ajf .rc-badge i{width:8px;height:8px;border-radius:50%;background:#2ee6a6;box-shadow:0 0 0 0 rgba(46,230,166,.6);animation:rcpulse 2s infinite}
.ajf .rc-anim{background:rgba(255,210,0,.14);color:#ffd84d}.ajf .rc-anim i{background:#ffd200;animation:none}
@keyframes rcpulse{70%{box-shadow:0 0 0 7px rgba(46,230,166,0)}100%{box-shadow:0 0 0 0 rgba(46,230,166,0)}}
@media(prefers-reduced-motion:reduce){.ajf .rc-badge i{animation:none}}
.ajf .rc-src{font-size:12px;opacity:.7}
.ajf .rc-time{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px}
.ajf .rc-time b{font-size:22px;letter-spacing:.01em}.ajf .rc-time small{font-size:12px;opacity:.75}
.ajf .rc-play{justify-self:start;min-height:40px;padding:9px 16px;border:1px solid #2f7f86;border-radius:999px;background:#12333a;color:#bff1ee;font-weight:700;font-size:13px;cursor:pointer}
.ajf .rc-play:active{transform:scale(.98)}
.ajf .rc-note{margin:0;font-size:12px;line-height:1.45;opacity:.7}
.ajf p.map-caption{display:flex;gap:10px;align-items:flex-start;margin:10px 14px 14px;padding:12px 14px;border-radius:12px;background:rgba(240,122,0,.1);border:1px solid rgba(240,122,0,.35);color:#f4dcc0;font-size:13px;line-height:1.45}
.ajf p.map-caption b{color:#ffd9a8}.ajf .mc-ico{flex:none;font-size:16px;line-height:1.3;color:#f5a54a}
.ajf .map-card .map-heading{display:flex;flex-direction:column;align-items:stretch;gap:10px;padding:14px 16px 12px}
.ajf .map-card .map-heading>b{display:flex;align-items:center;gap:8px;font-size:15px;line-height:1.2;white-space:nowrap}
.ajf .map-toggles{display:grid;grid-template-columns:repeat(3,auto);gap:8px;justify-content:start}
.ajf .map-toggles .radar-toggle,.ajf .map-toggles>a{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;padding:6px 12px;border-radius:999px;font-size:12.5px;font-weight:600;line-height:1.2;text-decoration:none;white-space:nowrap;color:#d8f3f0;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14)}
.ajf .map-toggles .radar-toggle input{margin:0;width:15px;height:15px;accent-color:#2ba7a0}
.ajf .map-toggles>a{order:3;color:#7fe3da}
@media(max-width:520px){.ajf .map-toggles{grid-template-columns:1fr 1fr;gap:6px}.ajf .map-toggles>a{grid-column:1 / -1}.ajf .map-toggles .radar-toggle,.ajf .map-toggles>a{min-height:32px;padding:5px 8px;gap:5px;font-size:11px;white-space:normal;text-align:center;line-height:1.15}.ajf .map-toggles .radar-toggle input{width:13px;height:13px;flex:none}}
.ajf .rain-map-layout .radar-legend{margin:0;border:0;border-top:1px solid rgba(255,255,255,.1);border-radius:0;background:rgba(255,255,255,.03);padding:12px 16px;gap:8px}
.ajf .rain-map-layout .radar-legend-head{display:flex;align-items:baseline;justify-content:space-between}
.ajf .rain-map-layout .radar-legend-head span{display:inline;font-size:11px}
.ajf .rain-map-layout .radar-legend-head b{font-size:11px;letter-spacing:.1em}
.ajf .rain-map-layout .radar-legend-bar{height:6px;border-radius:3px}
.ajf .rain-map-layout .radar-legend-items{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px 8px}
.ajf .rain-map-layout .radar-legend-items li{font-size:12px;gap:6px}
.ajf .rain-map-layout .radar-legend-items li>i{width:9px;height:9px;border-radius:50%}
.ajf .rain-map-layout .radar-legend-note{font-size:11px;opacity:.55}
.ajf .rain-map-layout .radar-caption-outside{grid-template-columns:1fr auto;align-items:center;gap:8px 12px;padding:12px 16px;border-top:1px solid rgba(255,255,255,.1)}
.ajf .radar-caption-outside .rc-top{grid-column:1 / -1}
.ajf .radar-caption-outside .rc-time b{font-size:24px;line-height:1}
.ajf .radar-caption-outside .rc-time small{flex-basis:100%;font-size:11.5px}
.ajf .radar-caption-outside .rc-play{justify-self:end;min-height:38px;padding:7px 14px;font-size:12.5px;white-space:nowrap}
.ajf .radar-caption-outside .rc-note{grid-column:1 / -1}
.ajf p.map-caption{margin:0;padding:12px 16px;border-radius:0 0 14px 14px;border-width:1px 0 0;background:rgba(240,122,0,.08);border-color:rgba(240,122,0,.3);font-size:12.5px}
.ajf .rain-map-canvas .noel-faixa{left:10px;right:68px;bottom:30px;min-height:0;display:flex;align-items:center;font-size:10px;line-height:1.25;padding:4px 7px;border-radius:10px}
.ajf .rain-map-canvas .noel-botao{width:44px;height:44px;right:12px;bottom:30px}
.ajf .rain-map-canvas .noel-botao svg{width:30px;height:30px}

/* Auditoria visual: hierarquia de leitura em celular e estados vazios. */
.ajf .street-grid{align-items:start}
.ajf .report-list{align-self:start;min-height:0}
.ajf .report-list .empty{padding:18px 10px;gap:9px}
.ajf .history-details{display:block;margin-top:6px;border-top:1px solid #263b4b;padding-top:7px;font-size:10px}
.ajf .history-details>summary{color:#7ebbbd;cursor:pointer;font-weight:600}
.ajf .history-details[open]{padding-bottom:2px}
@media(max-width:700px){
 .ajf .environment-cards{grid-template-columns:1fr 1fr;grid-auto-flow:row;gap:10px}
 .ajf .environment-cards>.river-level-card,.ajf .environment-cards>.other-rivers-card,.ajf .environment-cards>.hazard-card,.ajf .environment-cards>.lightning-card{grid-column:1/-1}
 .ajf .report-list{padding:16px}
 .ajf .report-list .empty{padding:12px 8px;gap:7px}
 .ajf .weather-summary{padding:20px 22px}
 .ajf .weather-summary h2{margin:8px 0 5px}
 .ajf .weather-summary small{margin-top:9px}
 .ajf .hours-panel{padding:15px}
 .ajf .fchart{margin:12px 0;gap:4px}
 .ajf .fh{font-size:10px}
 .ajf .fp{font-size:9px}
 .ajf .bairro-picker{margin-bottom:10px}
 .ajf .quem-faz{margin-bottom:22px}
 .ajf footer{display:grid;grid-template-columns:1fr;align-items:start;gap:10px;padding:20px 0 28px}
 .ajf footer p{order:initial;max-width:none;margin:0}
 .ajf footer>div:last-child{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
 .ajf footer>div:last-child a{display:flex;justify-content:center;gap:5px;padding:9px 10px}
 .ajf footer>div:last-child a.social{width:auto;height:auto;padding:9px 10px;border-radius:99px;justify-self:stretch;gap:7px;background:rgba(43,167,160,.16);border:1px solid rgba(112,204,199,.35);color:#9de3de}
 .ajf footer a.social span{display:inline;font-size:11px;font-weight:600}
 .ajf .env-card.chuva-regiao{grid-column:1/-1}
}

`;
