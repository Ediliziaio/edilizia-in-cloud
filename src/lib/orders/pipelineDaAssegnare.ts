/**
 * Le commesse create la cui pipeline non è stata assegnata (28/12/2026). Stanno in un elenco a parte: prima erano
 * scritte solo nella bozza, e «Riprova assegnazione» si ritrovava solo riaprendo lo stesso preventivo.
 */
export interface PipelineDaAssegnare { commessa: string; nome: string; pipelineId: string; faseId: string }

const chiave = (azienda: string) => `commesse-pipeline-da-assegnare-${azienda}`;

export function leggiPipelineDaAssegnare(azienda: string): PipelineDaAssegnare[] {
  try {
    const righe: unknown = JSON.parse(localStorage.getItem(chiave(azienda)) ?? "[]");
    return Array.isArray(righe) ? righe.filter((r): r is PipelineDaAssegnare =>
      !!r && typeof r.commessa === "string" && typeof r.nome === "string" && typeof r.pipelineId === "string" && typeof r.faseId === "string") : [];
  } catch { return []; }
}

function scrivi(azienda: string, righe: PipelineDaAssegnare[]) {
  try {
    if (righe.length) localStorage.setItem(chiave(azienda), JSON.stringify(righe));
    else localStorage.removeItem(chiave(azienda));
  } catch { /* senza memoria del browser l'assegnazione si fa dalla bacheca */ }
}

export function ricordaPipelineDaAssegnare(azienda: string, riga: PipelineDaAssegnare) {
  scrivi(azienda, [...leggiPipelineDaAssegnare(azienda).filter((r) => r.commessa !== riga.commessa), riga].slice(-20));
}

export function dimenticaPipelineDaAssegnare(azienda: string, commessa: string) {
  scrivi(azienda, leggiPipelineDaAssegnare(azienda).filter((r) => r.commessa !== commessa));
}
