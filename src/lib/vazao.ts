export type FlowPoint = { time: string; m3s: number };
// A régua de cota do site continua em Marmelos Montante 1 (58480501).
// A ANA transmite vazão em Marmelos Barramento; são séries distintas.
export const ESTACAO_VAZAO = { code: "58487000", station: "PCH Marmelos Barramento" } as const;
