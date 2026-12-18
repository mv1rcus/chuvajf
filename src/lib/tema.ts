/*
 * Tema de Natal (temporário, vai até o fim do dia 25/12, horário de Brasília; some à 00h do dia 26). ÚNICO PONTO DE LIGA/DESLIGA:
 * troque NATAL_LIGADO para false (ou deixe true: ele desliga sozinho depois de NATAL_ATE).
 * Desligado, o site fica exatamente como era: nada do tema é renderizado.
 * Para remover de vez: apague este arquivo, src/components/NatalTema.tsx e as linhas marcadas "NATAL" em src/routes/index.tsx.
 */
export const NATAL_LIGADO = false;
export const NATAL_ATE = "2026-12-25T23:59:59.999-03:00";
export const temaNatalAtivo = () => NATAL_LIGADO && Date.now() <= Date.parse(NATAL_ATE);
