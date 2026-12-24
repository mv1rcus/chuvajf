export type RainViewerFrame = { time: number; path: string; forecast?: boolean };
export type RainViewerData = { host: string; frames: RainViewerFrame[]; fetchedAt: number };

// RainViewer public Weather Maps API: https://www.rainviewer.com/api.html
// Free for small community projects, attribution required, no key.
export async function getRainViewer(): Promise<RainViewerData> {
  // Retry antes de qualquer fallback: falha transitória de rede no celular
  // não pode derrubar o radar se a API está respondendo.
  let data: unknown = null;
  let lastError: unknown = null;
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    try {
      const response = await fetch("https://api.rainviewer.com/public/weather-maps.json", { signal: AbortSignal.timeout(12000), cache: "no-store" });
      if (!response.ok) throw Error("RainViewer indisponível");
      data = await response.json();
      break;
    } catch (error) {
      lastError = error;
      if (tentativa < 2) await new Promise((r) => setTimeout(r, 1200 * (tentativa + 1)));
    }
  }
  if (!data) throw lastError instanceof Error ? lastError : Error("RainViewer indisponível");
  const payload = data as { host?: unknown; radar?: { past?: unknown; nowcast?: unknown } };
  const host = typeof payload.host === "string" && payload.host.startsWith("https://") ? payload.host : "";
  const valid = (f: unknown): f is RainViewerFrame => Number.isSafeInteger((f as RainViewerFrame)?.time) && typeof (f as RainViewerFrame)?.path === "string" && (f as RainViewerFrame).path.startsWith("/v2/radar/");
  const past: RainViewerFrame[] = (Array.isArray(payload.radar?.past) ? payload.radar.past : [])
    .filter(valid)
    .map((f: RainViewerFrame) => ({ time: f.time, path: f.path }))
    .filter((f: RainViewerFrame) => f.time * 1000 <= Date.now() + 5 * 60000)
    .sort((a: RainViewerFrame, b: RainViewerFrame) => a.time - b.time)
    .slice(-13);
  const nowcast: RainViewerFrame[] = (Array.isArray(payload.radar?.nowcast) ? payload.radar.nowcast : [])
    .filter(valid)
    .map((f: RainViewerFrame) => ({ time: f.time, path: f.path, forecast: true as const }))
    .sort((a: RainViewerFrame, b: RainViewerFrame) => a.time - b.time)
    .slice(0, 4);
  if (!host || !past.length) throw Error("RainViewer sem quadros");
  return { host, frames: [...past, ...nowcast], fetchedAt: Date.now() };
}
