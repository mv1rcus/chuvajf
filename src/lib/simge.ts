import { createServerFn } from "@tanstack/react-start";

export const URL_SIMGE = "https://simge.mg.gov.br/alerta-de-tempestade-severa";
export type AvisoSimge = { descricao: string; inicioTs: number; fimTs: number };

const meses =
  "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split(
    " ",
  );
const MINUTO = 60_000;

// O portal do IGAM apresenta um artigo por dia e o arquivo histórico separado.
// Só aceitamos linhas completas de um artigo com data explícita; nunca usamos
// a data da consulta ou a expressão relativa "modificado há ..." como início.
export function lerAvisosSimge(html: string, agora: number): AvisoSimge[] {
  const porInicio = new Map<number, AvisoSimge>();
  let artigos = 0;
  let linhasValidasDosArtigos = 0;
  for (const bloco of html.matchAll(
    /<div\b([^>]*\bjournal-content-article\b[^>]*)>([\s\S]*?)<\/div\s*>/gi,
  )) {
    const titulo = bloco[1]?.match(/\bdata-analytics-asset-title="([^"]+)"/i)?.[1] ?? "";
    const data = titulo.match(/^[^,]+,\s*(\d{1,2}) de ([a-zç]+) de (\d{4})$/iu);
    if (!data) continue;
    const mes = meses.indexOf(data[2]!.toLowerCase()) + 1;
    const dia = Number(data[1]);
    const ano = Number(data[3]);
    const meiaNoite = Date.UTC(ano, mes - 1, dia, 3);
    if (!mes || new Date(meiaNoite).getUTCDate() !== dia) continue;
    artigos++;
    for (const paragrafo of (bloco[2] ?? "").matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)) {
      const texto = paragrafo[1]!
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;|&#(?:160|x[aA]0);/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
      // Uma publicação pode ter vários comunicados no mesmo parágrafo.
      for (const linha of texto.matchAll(
        /\b(Alerta de [^.]+?)\s+às\s+(\d{2}):(\d{2})\s*h?\s+com duração de\s+(\d{2}):(\d{2})\s*h?\s*\.\s*Cidades:\s*([^.!?]+)\s*\.\s*FONTE:\s*SIMGE\s*\/\s*IGAM\b/giu,
      )) {
        const [, descricao, hora, minuto, durHoras, durMin, cidades] = linha;
        const h = Number(hora),
          m = Number(minuto),
          dh = Number(durHoras),
          dm = Number(durMin);
        if (h > 23 || m > 59 || dm > 59 || dh >= 24 || dh * 60 + dm === 0) continue;
        linhasValidasDosArtigos++;
        if (!cidades!.split(/,|;|\s+e\s+/i).some((cidade) => /^juiz de fora$/i.test(cidade.trim())))
          continue;
        const inicioTs = meiaNoite + (h * 60 + m) * MINUTO;
        const fimTs = inicioTs + (dh * 60 + dm) * MINUTO;
        if (inicioTs <= agora && agora < fimTs)
          porInicio.set(inicioTs, { descricao: descricao!, inicioTs, fimTs });
      }
    }
  }
  if (!artigos || !linhasValidasDosArtigos) throw new Error("Formato do SIMGE não reconhecido");
  return [...porInicio.values()].sort((a, b) => b.inicioTs - a.inicioTs);
}

let cache: { at: number; avisos: AvisoSimge[] } | undefined;
let consulta: Promise<AvisoSimge[]> | undefined;

// O portal não permite leitura de outra origem no navegador.
export const buscarAvisosSimge = createServerFn({ method: "GET" }).handler(async () => {
  if (cache && Date.now() - cache.at < 2 * MINUTO) return cache.avisos;
  consulta ??= (async () => {
    try {
      const r = await fetch(URL_SIMGE, {
        headers: { Accept: "text/html", "User-Agent": "ChuvaJF/1.0 (+https://chuvajf.vercel.app)" },
        signal: AbortSignal.timeout(9000),
      });
      if (!r.ok || !r.headers.get("content-type")?.includes("text/html"))
        throw new Error("Fonte SIMGE indisponível");
      const at = Date.now();
      const avisos = lerAvisosSimge(await r.text(), at);
      cache = { at, avisos };
      return avisos;
    } finally {
      consulta = undefined;
    }
  })();
  return consulta;
});
