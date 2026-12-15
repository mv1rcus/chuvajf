import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AvisosTemperatura } from "./AvisosTemperatura";
import type { Aviso } from "@/lib/inmet";

afterEach(cleanup);

const agora = Date.parse("2026-12-15T12:00:00-03:00");
const HORA = 3600_000;
const aviso = (descricao: string, inicioTs: number | null, fimTs: number | null): Aviso => ({
  id: descricao,
  descricao,
  severidade: "Perigo",
  cor: "#FF8A00",
  inicio: "15/12 10:00",
  fim: "17/12 10:00",
  inicioTs,
  fimTs,
  riscos: "",
  instrucoes: [],
});

describe("AvisosTemperatura", () => {
  it("distingue uma consulta que falhou e identifica dados retidos", () => {
    const { rerender } = render(<AvisosTemperatura avisos={[]} agora={agora} status="erro" />);
    expect(screen.getByText("Consulta ao INMET indisponível.")).toBeInTheDocument();
    expect(screen.queryByText(/Nenhum aviso/)).not.toBeInTheDocument();
    rerender(
      <AvisosTemperatura
        avisos={[aviso("Onda de Calor", agora - HORA, agora + HORA)]}
        agora={agora}
        status="erro"
      />,
    );
    expect(screen.getByText(/última consulta válida/)).toBeInTheDocument();
  });
  it("mostra a consulta vazia sem confundir chuva com temperatura", () => {
    render(
      <AvisosTemperatura
        avisos={[aviso("Chuvas Intensas", agora - HORA, agora + HORA)]}
        agora={agora}
        status="ok"
      />,
    );
    expect(screen.getByText(/Nenhum aviso de temperatura/)).toBeInTheDocument();
  });
  it("não lista aviso de temperatura que já expirou", () => {
    render(
      <AvisosTemperatura
        avisos={[aviso("Onda de Calor", agora - 2 * HORA, agora - HORA)]}
        agora={agora}
        status="ok"
      />,
    );
    expect(screen.getByText(/Nenhum aviso de temperatura/)).toBeInTheDocument();
  });
  it("mostra aviso em vigor com nome oficial, severidade, validade e fonte", () => {
    render(
      <AvisosTemperatura
        avisos={[aviso("Onda de Calor", agora - HORA, agora + HORA)]}
        agora={agora}
        status="ok"
      />,
    );
    expect(screen.getByText("Onda de Calor")).toBeInTheDocument();
    expect(screen.getByText(/Perigo · Válido até 17\/12 10:00/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver no INMET/ })).toHaveAttribute(
      "href",
      "https://portal.inmet.gov.br/avisos",
    );
  });
  it("mostra aviso futuro como previsto e mantém o nome oficial do declínio", () => {
    render(
      <AvisosTemperatura
        avisos={[aviso("Declínio de Temperatura", agora + HORA, agora + 2 * HORA)]}
        agora={agora}
        status="ok"
      />,
    );
    expect(screen.getByText("Declínio de Temperatura")).toBeInTheDocument();
    expect(screen.getByText(/Previsto de 15\/12 10:00 a 17\/12 10:00/)).toBeInTheDocument();
  });
  it("lista mais de um aviso de temperatura ao mesmo tempo", () => {
    render(
      <AvisosTemperatura
        avisos={[
          { ...aviso("Onda de Frio", agora - HORA, agora + HORA), id: "frio" },
          { ...aviso("Declínio de Temperatura", agora + HORA, agora + 2 * HORA), id: "declinio" },
        ]}
        agora={agora}
        status="ok"
      />,
    );
    expect(screen.getByText("Onda de Frio")).toBeInTheDocument();
    expect(screen.getByText("Declínio de Temperatura")).toBeInTheDocument();
  });
});
