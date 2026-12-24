import { describe, expect, it, vi } from "vitest";
import { buscarAvisos, ehAvisoDeTemperatura, type Aviso } from "./inmet";
import { emVigor, priorizarAvisosDeTempo } from "./avisos-vigentes";
import { lerAvisosSimge } from "./simge";

const agora = Date.parse("2026-12-12T21:00:00-03:00");
const MIN = 60_000;
const aviso = (
  inicioTs: number | null,
  fimTs: number | null,
  severidade = "Perigo Potencial",
): Aviso => ({
  id: severidade,
  descricao: "Chuvas Intensas",
  severidade,
  cor: "#FFFE00",
  inicio: "",
  fim: "",
  inicioTs,
  fimTs,
  riscos: "",
  instrucoes: [],
});
const boletim = (cidades: string, hora = "20:44") =>
  `<p><strong>Alerta de Tempestade Severa com granizo, vendaval e chuva forte às ${hora}h com duração de 02:00h. Cidades:</strong> ${cidades}. FONTE: SIMGE/IGAM</p>`;
const artigo = (linhas: string, dia = "12") =>
  `<div class="journal-content-article " data-analytics-asset-title="Sábado, ${dia} de dezembro de 2026">${linhas}</div>`;

describe("Avisos vigentes", () => {
  it("lista os avisos vigentes do maior ao menor nível, sem usar os futuros", () => {
    const amarelo = aviso(agora - MIN, agora + MIN);
    const laranja = aviso(agora, agora + MIN, "Perigo");
    const vermelhoFuturo = aviso(agora + MIN, agora + 2 * MIN, "Grande Perigo");
    expect(priorizarAvisosDeTempo([amarelo, laranja, vermelhoFuturo], agora)).toEqual([laranja, amarelo]);
  });
  it("não trata uma vigência futura, vencida ou não confirmada como ativa", () => {
    expect(priorizarAvisosDeTempo([
      aviso(agora + MIN, agora + 2 * MIN), aviso(agora - MIN, agora),
      aviso(null, agora + MIN), aviso(agora, null),
    ], agora)).toEqual([]);
  });
  it("deixa avisos só de temperatura para a faixa própria", () => {
    const calor = { ...aviso(agora - MIN, agora + MIN, "Perigo"), id: "calor", descricao: "Onda de Calor" };
    const chuva = { ...aviso(agora - MIN, agora + MIN), id: "chuva" };
    expect(priorizarAvisosDeTempo([calor, chuva], agora)).toEqual([chuva]);
  });
  it("classifica só as categorias oficiais de temperatura, preservando o nome", () => {
    expect(ehAvisoDeTemperatura({ descricao: "Onda de Calor" })).toBe(true);
    expect(ehAvisoDeTemperatura({ descricao: "Onda de Frio" })).toBe(true);
    expect(ehAvisoDeTemperatura({ descricao: "Declínio de Temperatura" })).toBe(true);
    expect(ehAvisoDeTemperatura({ descricao: "Declinio de Temperatura" })).toBe(true);
    expect(ehAvisoDeTemperatura({ descricao: "Chuvas Intensas" })).toBe(false);
    expect(ehAvisoDeTemperatura({ descricao: "Tempestade com Chuva Intensa" })).toBe(false);
    expect(ehAvisoDeTemperatura({ descricao: "Baixa Umidade" })).toBe(false);
  });
});

describe("SIMGE/IGAM", () => {
  it("usa data explícita, hora e duração do comunicado e somente Juiz de Fora", () => {
    const html = artigo(boletim("Coronel Pacheco e Juiz de Fora") + boletim("Matias Barbosa"));
    const avisos = lerAvisosSimge(html, agora);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]?.fimTs).toBe(Date.parse("2026-12-12T22:44:00-03:00"));
    expect(emVigor(avisos[0]!, agora)).toBe(true);
    expect(emVigor(avisos[0]!, avisos[0]!.fimTs)).toBe(false);
    expect(lerAvisosSimge(artigo(boletim("Juiz de Fora de Minas")), agora)).toEqual([]);
  });
  it("não reabre alertas de ontem ou de amanhã, mas respeita vigência que cruza meia-noite", () => {
    const html = artigo(boletim("Juiz de Fora"), "11") + artigo(boletim("Juiz de Fora"), "13");
    expect(lerAvisosSimge(html, agora)).toEqual([]);
    expect(
      lerAvisosSimge(
        artigo(boletim("Juiz de Fora", "23:30")),
        Date.parse("2026-12-13T00:30:00-03:00"),
      ),
    ).toHaveLength(1);
  });
  it("revela formato quebrado em vez de presumir ausência de aviso", () => {
    expect(() => lerAvisosSimge(artigo("<p>formato inesperado</p>"), agora)).toThrow();
    expect(() => lerAvisosSimge("<h1>403 Forbidden</h1>", agora)).toThrow();
  });
});

it("lê o horário de Brasília dos dois formatos do INMET e filtra por IBGE", async () => {
  const campos = {
    id_aviso: 1,
    descricao: "Chuvas Intensas",
    severidade: "Perigo",
    geocodes: "3136702,1234567",
    encerrado: false,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          hoje: [
            { ...campos, inicio: "2026-12-12 20:00:00", fim: "2026-12-12 22:00:00" },
            { ...campos, id_aviso: 3, geocodes: "3136703" },
            { ...campos, id_aviso: 4, encerrado: "true" },
          ],
          futuro: [
            {
              ...campos,
              id_aviso: 2,
              data_inicio: "2026-12-13T00:00:00.000Z",
              hora_inicio: "08:00",
              data_fim: "2026-12-13T00:00:00.000Z",
              hora_fim: "19:00",
            },
          ],
        }),
      ),
    ),
  );
  try {
    const avisos = await buscarAvisos();
    expect(avisos).toHaveLength(2);
    expect(avisos.map((a) => a.inicioTs)).toEqual([
      Date.parse("2026-12-12T20:00:00-03:00"),
      Date.parse("2026-12-13T08:00:00-03:00"),
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});
