import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import type { EnvironmentData } from "@/lib/environment";
import { ESTACAO_VAZAO } from "@/lib/vazao";
import { riverReadingStale } from "@/lib/river-freshness";
import type { Raios } from "@/lib/raios";
import "./situacao-jf.css";

const fmt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const localDate = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo",
});
const dataHora = (time: string) => Number.isFinite(Date.parse(time)) ? localDate.format(new Date(time)) : "horário não informado";

function Linha({ index, name, source, value = "—", unit, status, arrow, alert, children }: {
  index: string; name: string; source: string; value?: string | undefined; unit?: string | undefined;
  status: string; arrow?: string | undefined; alert?: boolean; children: ReactNode;
}) {
  return <details className="situacao-linha" data-alerta={alert || undefined}>
    <summary>
      <span className="situacao-num" aria-hidden="true">{index}</span>
      <span className="situacao-nome">{name}<small>{source}</small></span>
      <span className="situacao-escore">
        <span className={value.length > 6 ? "situacao-valor situacao-valor-texto" : "situacao-valor"}>{value}{unit && <small> {unit}</small>}{arrow && <span className="situacao-seta" aria-hidden="true"> {arrow}</span>}</span>
        <span className="situacao-status">{status}</span>
      </span>
      <ChevronDown className="situacao-chevron" size={15} aria-hidden="true" />
    </summary>
    <div className="situacao-detalhe">{children}</div>
  </details>;
}

export function SituacaoJF({ environment, environmentStale, loading, raios, raiosError, now }: {
  environment: EnvironmentData | null; environmentStale: boolean; loading: boolean;
  raios: Raios | null; raiosError: boolean; now: number;
}) {
  const station = environment?.river;
  const flows = station?.flowReadings ?? [];
  const flow = flows.at(-1);
  const previous = flows.at(-2);
  const river = station?.readings.at(-1);
  const flowFresh = !!flow && !environmentStale && !riverReadingStale(flow.time, now);
  const previousFresh = !!previous && !riverReadingStale(previous.time, now) && previous.time !== flow?.time;
  const delta = flow && flowFresh && previous && previousFresh ? Math.sign(flow.m3s - previous.m3s) : null;
  const flowStatus = flowFresh ? delta === null ? "Leitura recente" : delta > 0 ? "Subindo" : delta < 0 ? "Descendo" : "Estável" : loading ? "Consultando" : flow ? "Leitura atrasada" : "Sem leitura";
  const flowArrow = delta === null ? undefined : delta > 0 ? "↗" : delta < 0 ? "↘" : "→";

  const lightningTime = raios ? Date.parse(raios.atualizado) : NaN;
  const lightningFresh = !!raios && !raiosError && Number.isFinite(lightningTime) && lightningTime <= now && now - lightningTime <= 20 * 60_000;
  const lightningAlert = lightningFresh && raios.descargas > 0;
  const lightningStatus = lightningFresh ? lightningAlert ? "Descargas detectadas" : "Sem registro" : raiosError ? "Sem leitura" : raios ? "Leitura atrasada" : "Consultando";

  const movementFresh = !environmentStale && environment?.alerts.status === "ok";
  const movement = movementFresh ? environment.alerts.items.filter(a => /^movimento/i.test(a.event.trim())) : [];
  const riskOrder = (s: string) => /muito alto/i.test(s) ? 3 : /alto/i.test(s) ? 2 : /moderado/i.test(s) ? 1 : 0;
  const risk = [...movement].sort((a, b) => riskOrder(b.level) - riskOrder(a.level))[0]?.level.trim();

  return <section id="situacao-jf" className="situacao-jf" aria-labelledby="situacao-titulo">
    <div className="situacao-topo"><div><div className="eyebrow">MONITORAMENTO</div><h2 id="situacao-titulo">Situação em JF</h2></div><span>Toque para detalhes</span></div>
    <Linha index="01" name="Rio Paraibuna" source="Vazão · ANA" value={flow ? fmt.format(flow.m3s) : undefined} unit={flow ? "m³/s" : undefined} status={flowStatus} arrow={flowArrow}>
      <p>Vazão medida na estação {ESTACAO_VAZAO.station} ({ESTACAO_VAZAO.code}), em Juiz de Fora. Não usamos estimativa ou previsão. A tendência só compara medições recentes desta mesma estação.</p>
      {flow && <p>Última vazão disponível da estação: <b>{fmt.format(flow.m3s)} m³/s</b> · {dataHora(flow.time)}{flowFresh ? "." : " · leitura atrasada."}</p>}
      {river && <p>Última cota na estação {station?.station} ({station?.code}): <b>{(river.cm / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m</b> · {dataHora(river.time)}. Cota não é profundidade nem indica, por si só, risco de transbordamento.</p>}
      <a href={station?.source.replace("codEstacao=58480501", `codEstacao=${ESTACAO_VAZAO.code}`) || "https://telemetriaws1.ana.gov.br/ServiceANA.asmx"} target="_blank" rel="noreferrer">Ver fonte ANA ↗</a>
    </Linha>
    <Linha index="02" name="Raios" source="Células sobre JF · INPE" value={lightningFresh ? raios.celulas.toLocaleString("pt-BR") : undefined} unit={lightningFresh ? raios.celulas === 1 ? "célula" : "células" : undefined} status={lightningStatus} alert={lightningAlert}>
      <p>Número de células de tempestade detectadas pelo INPE que tocam Juiz de Fora, numa janela de cerca de 5 minutos. As células podem ultrapassar o limite do município. A fonte não informa a contagem exata de raios dentro da cidade.</p>
      {lightningFresh && <p>Quadro das {dataHora(raios.atualizado)}.</p>}
      <p>Sem registro não significa céu seguro. Ouviu trovão? Procure abrigo fechado.</p>
      <a href="https://sftp.cptec.inpe.br/nowcasting/RAIOS/" target="_blank" rel="noreferrer">Ver fonte INPE ↗</a>
    </Linha>
    <Linha index="03" name="Deslizamentos" source="Risco · Cemaden" value={risk || undefined} status={!movementFresh ? loading ? "Consultando" : "Sem consulta" : movement.length ? "Alerta ativo" : "Sem aviso listado"} alert={movement.length > 0}>
      {movement.length > 0 ? <ul>{movement.map(a => <li key={a.id}><b>{a.level}</b> · {a.event} · {a.time}</li>)}</ul> : <p>{movementFresh ? "Nenhum alerta municipal de movimentos de massa listado nesta consulta." : "A fonte está indisponível ou desatualizada."}</p>}
      <p>Sem aviso não significa ausência de risco. Um alerta municipal não avalia uma encosta específica. Em perigo, ligue <a href="tel:199">199 (Defesa Civil)</a>.</p>
      <a href="https://painelalertas.cemaden.gov.br/" target="_blank" rel="noreferrer">Ver painel do Cemaden ↗</a>
    </Linha>
    <Linha index="04" name="Vento" source="Velocidade · estação" status="Sem leitura">
      <p>Não há uma leitura recente de vento de estação validada para este painel. Não usamos previsão ou estimativa de modelo. Sem leitura não significa ausência de vento forte.</p>
      <a href="https://tempo.inmet.gov.br/GraficosDiarios/A518" target="_blank" rel="noreferrer">Ver estação do INMET em JF ↗</a>
    </Linha>
  </section>;
}
