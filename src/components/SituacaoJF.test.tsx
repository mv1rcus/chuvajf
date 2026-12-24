import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SituacaoJF } from "./SituacaoJF";

describe("Situação em JF", () => {
  const now = Date.parse("2026-12-23T20:10:00Z");
  const base = { environment: null, environmentStale: true, loading: false, raiosError: false, now };
  it("mostra as quatro linhas na ordem, com detalhes inicialmente fechados", () => {
    const { container } = render(<SituacaoJF {...base} raios={null} />);
    expect([...container.querySelectorAll(".situacao-nome")].map(node => node.firstChild?.textContent))
      .toEqual(["Rio Paraibuna", "Raios", "Deslizamentos", "Vento"]);
    expect(container.querySelectorAll("details[open]")).toHaveLength(0);
    expect(screen.queryByText(/km\/h/)).not.toBeInTheDocument();
  });
  it("mostra células, e não vende a soma como raios caídos no município", () => {
    const { container } = render(<SituacaoJF {...base} raios={{ descargas: 42, celulas: 2, atualizado: "2026-12-23T20:00:00Z" }} />);
    expect(screen.getByText("células")).toBeInTheDocument();
    expect(screen.queryByText(/42/)).not.toBeInTheDocument();
    expect(container.querySelectorAll("[data-alerta]")).toHaveLength(1);
  });
  it("não mostra zero nem alerta com janela atrasada", () => {
    const { container } = render(<SituacaoJF {...base} raios={{ descargas: 0, celulas: 0, atualizado: "2026-12-23T19:00:00Z" }} />);
    expect(screen.getByText("Leitura atrasada")).toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
    expect(container.querySelectorAll("[data-alerta]")).toHaveLength(0);
  });
});
