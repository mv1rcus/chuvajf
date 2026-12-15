import { useEffect, useState } from "react";

/** Código IBGE de Juiz de Fora (MG). */
export const GEOCODE_JF = "3136702";
export const URL_AVISOS = "https://apiprevmet3.inmet.gov.br/avisos/ativos";

export type Aviso = {
  id: string;
  descricao: string;
  severidade: string;
  cor: string;
  inicio: string;
  fim: string;
  inicioTs: number | null;
  fimTs: number | null;
  riscos: string;
  instrucoes: string[];
};

type Bruto = Record<string, unknown>;

/** A API manda listas como texto, ex.: "['a', 'b']". Isso separa os itens. */
function itens(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  const s = String(v ?? "").trim();
  if (!s) return [];
  const out: string[] = [];
  for (const m of s.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)) out.push((m[1] ?? m[2] ?? "").trim());
  return out.length ? out : [s];
}

function dataBr(s: unknown): string {
  const m = String(s ?? "").match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  return m ? `${m[3]}/${m[2]} ${m[4]}:${m[5]}` : String(s ?? "");
}

/** Timestamp do fim do aviso (horário de Brasília). null se a data vier fora do formato. */
function avisoTs(s: unknown): number | null {
  const m = String(s ?? "").match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return null;
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00-03:00`);
  return Number.isFinite(t) && new Date(t - 3 * 3600_000).toISOString().slice(0, 16) === `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` ? t : null;
}

function limite(a: Bruto, qual: "inicio" | "fim"): string {
  const dia = String(a[`data_${qual}`] ?? "").match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  const hora = String(a[`hora_${qual}`] ?? "");
  return String(a[qual] ?? (dia && /^\d{2}:\d{2}$/.test(hora) ? `${dia} ${hora}` : ""));
}

/** Avisos oficiais do INMET (hoje e próximos dias) que valem para Juiz de Fora. */
export async function buscarAvisos(): Promise<Aviso[]> {
  const r = await fetch(URL_AVISOS, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`INMET ${r.status}`);
  const d = (await r.json()) as { hoje?: Bruto[]; futuro?: Bruto[] };
  if (!Array.isArray(d.hoje) || !Array.isArray(d.futuro)) throw new Error("Resposta INMET inválida");
  const vistos = new Set<string>();
  const lista: Aviso[] = [];
  for (const a of [...(d.hoje ?? []), ...(d.futuro ?? [])]) {
    const geocodes = String(a["geocodes"] ?? "").split(",").map((x) => x.trim());
    if (!geocodes.includes(GEOCODE_JF)) continue;
    if (["true", "1", "sim"].includes(String(a["encerrado"]).toLowerCase())) continue;
    const id = String(a["id_aviso"] ?? a["id"]);
    if (vistos.has(id)) continue;
    vistos.add(id);
    const inicio = limite(a, "inicio"), fim = limite(a, "fim");
    lista.push({
      id,
      descricao: String(a["descricao"] ?? "Aviso"),
      severidade: String(a["severidade"] ?? ""),
      cor: String(a["aviso_cor"] ?? "#FFFE00"),
      inicio: dataBr(inicio),
      fim: dataBr(fim),
      inicioTs: avisoTs(inicio),
      fimTs: avisoTs(fim),
      riscos: itens(a["riscos"]).join(" "),
      instrucoes: itens(a["instrucoes"]),
    });
  }
  return lista;
}

/** Avisos de temperatura emitidos pelo INMET como categoria própria.
 *  O nome oficial é preservado na exibição: "Declínio de Temperatura" não é
 *  "Onda de Frio". */
export function ehAvisoDeTemperatura(a: Pick<Aviso, "descricao">): boolean {
  return /^(onda de (calor|frio)|decl[íi]nio de temperatura)$/i.test(a.descricao.trim());
}

export type StatusAvisos = "carregando" | "ok" | "erro";

/** Busca ao abrir e depois a cada 5 minutos. Em falha, conserva a última
 *  consulta; o consumidor ainda deve respeitar a janela de validade. */
export function useAvisos() {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [status, setStatus] = useState<StatusAvisos>("carregando");
  const [atualizado, setAtualizado] = useState("");
  useEffect(() => {
    let vivo = true;
    const go = () =>
      buscarAvisos()
        .then((l) => { if (!vivo) return; setAvisos(l); setStatus("ok"); setAtualizado(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })); })
        .catch(() => { if (vivo) setStatus("erro"); });
    go();
    const t = setInterval(go, 5 * 60 * 1000);
    return () => { vivo = false; clearInterval(t); };
  }, []);
  return { avisos, status, atualizado };
}
