import type { DDTRigaNuova } from "@/hooks/useDDTRicezione";

export const CAMPI_MEMORIA = ["codice_articolo", "descrizione", "unita_misura"] as const;
export type CampoMemoria = typeof CAMPI_MEMORIA[number];
export type CorrezioneDaRicordare = { campo: CampoMemoria; originale: string; corretto: string; chiave: string };
export type RegolaCorrezione = CorrezioneDaRicordare & { id: string; company_id: string; supplier_id: string };
export type PropostaCorrezione = { indice: number; regola: RegolaCorrezione };

export const chiaveCorrezione = (s: string) => s.trim().toLowerCase().replace(/\s+/gu, " ");
const testo = (v: unknown) => typeof v === "string" ? v.trim() : "";
export const campoMemoria = (v: unknown): v is CampoMemoria => CAMPI_MEMORIA.includes(v as CampoMemoria);
const valida = (campo: CampoMemoria, valore: string) => valore.length > 0 && valore.length <= (campo === "descrizione" ? 500 : 120);

/** Nessun dato numerico o fiscale entra nel contratto, nemmeno da JSON fuori schema. */
export function correzioniDaRicordare(righe: DDTRigaNuova[]): CorrezioneDaRicordare[] {
  const trovate = new Map<string, CorrezioneDaRicordare>();
  const ambigue = new Set<string>();
  for (const r of righe) for (const campo of CAMPI_MEMORIA) {
    const originale = testo(r.ai_originale?.[campo]);
    const corretto = testo(r[campo]);
    if (!valida(campo, originale) || !valida(campo, corretto) || chiaveCorrezione(originale) === chiaveCorrezione(corretto)) continue;
    const chiave = `${campo}:${chiaveCorrezione(originale)}`;
    const prima = trovate.get(chiave);
    if (prima && chiaveCorrezione(prima.corretto) !== chiaveCorrezione(corretto)) ambigue.add(chiave);
    trovate.set(chiave, { campo, originale, corretto, chiave });
  }
  return [...trovate.values()].filter(r => !ambigue.has(r.chiave));
}

export function proposteCorrezioni(righe: DDTRigaNuova[], regole: RegolaCorrezione[], companyId: string, supplierId: string): PropostaCorrezione[] {
  const proposte: PropostaCorrezione[] = [];
  for (const [indice, riga] of righe.entries()) for (const campo of CAMPI_MEMORIA) {
    const originale = testo(riga.ai_originale?.[campo]);
    // Una modifica fatta dall'utente non viene sostituita da una regola precedente.
    if (!originale || chiaveCorrezione(testo(riga[campo])) !== chiaveCorrezione(originale)) continue;
    const candidate = regole.filter(r => r.company_id === companyId && r.supplier_id === supplierId && r.campo === campo
      && chiaveCorrezione(r.originale) === chiaveCorrezione(originale) && valida(campo, r.corretto));
    const valori = new Set(candidate.map(r => chiaveCorrezione(r.corretto)));
    if (candidate.length && valori.size === 1 && !valori.has(chiaveCorrezione(originale))) proposte.push({ indice, regola: candidate[0] });
  }
  return proposte;
}

/** Azione esplicita: modifica un solo campo se la riga non è cambiata da quando era stata proposta. */
export function applicaCorrezione(righe: DDTRigaNuova[], proposta: PropostaCorrezione, companyId: string, supplierId: string): DDTRigaNuova[] {
  const ancoraValida = proposteCorrezioni(righe, [proposta.regola], companyId, supplierId)
    .some(p => p.indice === proposta.indice);
  if (!ancoraValida) return righe;
  return righe.map((r, i) => i === proposta.indice ? { ...r, [proposta.regola.campo]: proposta.regola.corretto } : r);
}
