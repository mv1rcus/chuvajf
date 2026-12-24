import { useEffect, useState } from "react";
import type { StatusAvisos } from "./inmet";
import { buscarAvisosSimge, type AvisoSimge } from "./simge";

export function emVigor(a: { inicioTs: number | null; fimTs: number | null }, agora: number) {
  return a.inicioTs !== null && a.fimTs !== null && a.inicioTs <= agora && agora < a.fimTs;
}

/** A consulta fornece conteúdo para a lista de avisos; não controla o mapa ou o layout. */
export function useAvisosSimge() {
  const [avisos, setAvisos] = useState<AvisoSimge[]>([]);
  const [status, setStatus] = useState<StatusAvisos>("carregando");
  useEffect(() => {
    let vivo = true;
    async function atualizar() {
      try {
        const dados = await buscarAvisosSimge();
        if (vivo) { setAvisos(dados); setStatus("ok"); }
      } catch { if (vivo) setStatus("erro"); }
    }
    void atualizar();
    const timer = setInterval(atualizar, 5 * 60_000);
    return () => { vivo = false; clearInterval(timer); };
  }, []);
  return { avisos, status };
}
