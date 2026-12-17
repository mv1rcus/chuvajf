import { useEffect, useState } from "react";
import { ehAvisoDeTemperatura, type Aviso } from "./inmet";
import type { RainViewerData } from "./rainviewer";
import { ZOOM_RADAR } from "./radarJf";
import { buscarAvisosSimge, type AvisoSimge } from "./simge";
import contorno from "../../robos/jf_poligono.json";

const MINUTO = 60_000;
const RADAR_MAX_AGE = 30 * MINUTO;
const INTERVALO = 5 * MINUTO;
export type EcoJF = { instante: number; forte: boolean };

export function emVigor(a: { inicioTs: number | null; fimTs: number | null }, agora: number) {
  return a.inicioTs !== null && a.fimTs !== null && a.inicioTs <= agora && agora < a.fimTs;
}

export function avaliarModoAlerta(
  avisos: Aviso[],
  simge: AvisoSimge[],
  eco: EcoJF | null,
  agora: number,
) {
  const peso = (a: Aviso) =>
    /grande perigo/i.test(a.severidade) ? 3 : /^perigo$/i.test(a.severidade.trim()) ? 2 : 1;
  // Aviso só de temperatura (onda de calor/frio, declínio) não é tempestade
  // nem enchente: aparece na faixa própria e não liga o modo alerta.
  const inmet = avisos
    .filter((a) => emVigor(a, agora) && !ehAvisoDeTemperatura(a))
    .sort((a, b) => peso(b) - peso(a) || a.fimTs! - b.fimTs!)[0];
  const tempestade = simge.find((a) => emVigor(a, agora));
  const radar = !!eco?.forte && eco.instante <= agora && agora - eco.instante < RADAR_MAX_AGE;
  return { ativo: !!inmet || !!tempestade || radar, inmet, tempestade, radar };
}

// Paleta Universal Blue (ID 2), chuva observada em 45 dBZ ou mais. Usamos
// cores exatas de tiles sem suavização, não a legenda aproximada do mapa.
// https://www.rainviewer.com/api/color-schemes.html
const FORTES = new Set([
  0xff4400, 0xf23600, 0xe62800, 0xd91b00, 0xcd0d00, 0xc10000, 0xa80000, 0x8f0000, 0x760000,
  0x5d0000, 0xffaaff, 0xff9fff, 0xff95ff, 0xff8bff, 0xff81ff, 0xff77ff, 0xff6cff, 0xff62ff,
  0xff58ff, 0xff4eff, 0xffffff, 0x00ff00,
]);

// Agrupa por tile apenas os pixels cujo centro cai no contorno municipal
// simplificado (mesmo contorno do mapa de raios). Não usa o bairro selecionado.
const tilesJF = (() => {
  const z = ZOOM_RADAR,
    tileSize = 256;
  const n = 2 ** z * tileSize;
  const pol = contorno.pontos.map(
    ([lon, lat]) =>
      [
        ((lon! + 180) / 360) * n,
        ((1 - Math.asinh(Math.tan((lat! * Math.PI) / 180)) / Math.PI) / 2) * n,
      ] as const,
  );
  const minX = Math.floor(Math.min(...pol.map((p) => p[0]))),
    maxX = Math.floor(Math.max(...pol.map((p) => p[0])));
  const minY = Math.floor(Math.min(...pol.map((p) => p[1]))),
    maxY = Math.floor(Math.max(...pol.map((p) => p[1])));
  const tiles = new Map<string, number[]>();
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5,
        py = y + 0.5;
      let dentro = false;
      for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) {
        const [xi, yi] = pol[i]!,
          [xj, yj] = pol[j]!;
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) dentro = !dentro;
      }
      if (!dentro) continue;
      const key = `${z}/${Math.floor(x / tileSize)}/${Math.floor(y / tileSize)}`;
      const pixels = tiles.get(key) ?? [];
      pixels.push(((y % tileSize) * tileSize + (x % tileSize)) * 4);
      tiles.set(key, pixels);
    }
  return tiles;
})();

export function imagemTemEcoForte(data: Uint8ClampedArray, pixels: number[]) {
  return pixels.some(
    (i) => data[i + 3] === 255 && FORTES.has((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!),
  );
}

async function ecoNoTile(host: string, path: string, tile: string, pixels: number[]) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((ok, erro) => {
    const falha = () => erro(new Error("Imagem do radar indisponível"));
    const timer = setTimeout(falha, 10_000);
    img.onload = () => {
      clearTimeout(timer);
      ok();
    };
    img.onerror = () => {
      clearTimeout(timer);
      falha();
    };
    img.src = `${host}${path}/256/${tile}/2/0_0.png`;
  });
  if (img.naturalWidth !== 256 || img.naturalHeight !== 256)
    throw new Error("Imagem do radar inválida");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Leitura do radar indisponível");
  ctx.drawImage(img, 0, 0);
  return imagemTemEcoForte(ctx.getImageData(0, 0, 256, 256).data, pixels);
}

async function lerEcoJF(host: string, path: string) {
  if (host !== "https://tilecache.rainviewer.com" || !/^\/v2\/radar\/[a-z0-9]+$/i.test(path)) {
    throw new Error("Origem do radar não reconhecida");
  }
  const respostas = await Promise.allSettled(
    [...tilesJF].map(([tile, pixels]) => ecoNoTile(host, path, tile, pixels)),
  );
  if (respostas.some((r) => r.status === "fulfilled" && r.value)) return true;
  if (!respostas.length || respostas.some((r) => r.status === "rejected"))
    throw new Error("Leitura incompleta do radar");
  return false;
}

export function useModoAlerta(
  rv: RainViewerData | null,
  avisos: Aviso[],
  agora: number,
  rvErro = false,
) {
  const [eco, setEco] = useState<EcoJF | null>(null);
  // Vira true quando a primeira análise de eco do radar termina (com ou sem
  // sucesso). Não volta a false nos quadros seguintes: a trava de abertura da
  // página só vale para a primeira montagem do painel.
  const [ecoChecado, setEcoChecado] = useState(false);
  const [simge, setSimge] = useState<AvisoSimge[]>([]);
  const [statusSimge, setStatusSimge] = useState<"carregando" | "ok" | "erro">("carregando");
  const host = rv?.host;
  const quadro = rv?.frames.filter((f) => !f.forecast && f.time * 1000 <= agora).at(-1);
  const instante = quadro ? quadro.time * 1000 : null;
  const path = quadro?.path;
  const recente = instante !== null && agora - instante < RADAR_MAX_AGE;
  const consultaRadar = rv?.fetchedAt;
  useEffect(() => {
    if (!host || !path || instante === null || !recente) return;
    let vivo = true;
    lerEcoJF(host, path).then(
      (forte) => {
        if (vivo) {
          setEco({ instante, forte });
          setEcoChecado(true);
        }
      },
      () => {
        /* Mantém a última leitura, apenas até expirar. */
        if (vivo) setEcoChecado(true);
      },
    );
    return () => {
      vivo = false;
    };
  }, [host, path, instante, recente, consultaRadar]);
  useEffect(() => {
    let vivo = true;
    const atualizar = () => {
      buscarAvisosSimge().then(
        (dados) => {
          if (vivo) {
            setSimge(dados);
            setStatusSimge("ok");
          }
        },
        () => {
          if (vivo) setStatusSimge("erro");
        },
      );
    };
    atualizar();
    const t = setInterval(atualizar, INTERVALO);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, []);
  // Enquanto o radar não respondeu (ou a primeira leitura de eco não
  // terminou), a página ainda não sabe se o modo alerta liga: o chamador usa
  // radarPendente para não montar o layout normal e trocar tudo em seguida.
  const radarPendente = rvErro
    ? false
    : !rv || Boolean(host && path && instante !== null && recente && !ecoChecado);
  return { ...avaliarModoAlerta(avisos, simge, eco, agora), eco, statusSimge, radarPendente };
}
