import { Thermometer } from "lucide-react";
import { ehAvisoDeTemperatura, type Aviso, type StatusAvisos } from "@/lib/inmet";

/** Faixa discreta de avisos oficiais de temperatura (INMET) para Juiz de Fora,
 *  exibida junto ao radar. O radar continua mostrando só chuva observada; aqui
 *  entram apenas avisos de temperatura que incluem JF, com nome oficial,
 *  severidade, validade e fonte. Distingue ausência de avisos e falha de consulta.
 *  A consulta é a mesma dos "Avisos oficiais" (IBGE 3136702), sem serviço novo. */
export function AvisosTemperatura({
  avisos,
  agora,
  status,
}: {
  avisos: Aviso[];
  agora: number;
  status: StatusAvisos;
}) {
  const ativos = avisos.filter(
    (a) => ehAvisoDeTemperatura(a) && (a.fimTs === null || a.fimTs > agora),
  );
  const estado =
    status === "carregando"
      ? "Consultando o INMET…"
      : status === "erro"
        ? ativos.length
          ? "Consulta ao INMET indisponível. Mostrando a última consulta válida."
          : "Consulta ao INMET indisponível."
        : !ativos.length
          ? "Nenhum aviso de temperatura para JF nesta consulta."
          : null;
  return (
    <section className="faixa-temperatura" aria-label="Avisos de temperatura para Juiz de Fora">
      <div className="faixa-temp-head">
        <Thermometer size={16} aria-hidden="true" />
        <b>Avisos de temperatura</b>
        <span>INMET</span>
      </div>
      <div aria-live="polite">
        {estado && <p>{estado}</p>}
        {ativos.length > 0 && (
          <ul>
            {ativos.map((a) => {
              const futuro = a.inicioTs !== null && a.inicioTs > agora;
              const vigencia =
                a.inicioTs === null || a.fimTs === null
                  ? "Vigência não confirmada"
                  : futuro
                    ? `Previsto de ${a.inicio} a ${a.fim}`
                    : `Válido até ${a.fim}`;
              return (
                <li key={a.id}>
                  <b>{a.descricao}</b> · {a.severidade} · {vigencia}
                  <a href="https://portal.inmet.gov.br/avisos" target="_blank" rel="noreferrer">
                    Ver no INMET ↗
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
