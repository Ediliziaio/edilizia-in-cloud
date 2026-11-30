import type { DDTRigaNuova } from "@/hooks/useDDTRicezione";
import { correggiRiga, type TestataBolla } from "./righeBolla";
import { indiceFonteRiga, normalizzaEvidenze, type EvidenzaDocumento } from "./evidenzeLettura";

type Valore = string | number | null;
export interface PropostaLettura { campo: string; prima: Valore; dopo: Valore; fonte: EvidenzaDocumento }
export function revisioneLettura(raw: unknown) {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>).revisione : null;
  const o = r && typeof r === "object" ? r as Record<string, unknown> : {};
  const problemi = Array.isArray(o.problemi) ? o.problemi.slice(0, 60).flatMap(p => {
    if (!p || typeof p !== "object" || typeof p.messaggio !== "string") return [];
    return [{ campo: typeof p.campo === "string" ? p.campo.slice(0, 160) : "", messaggio: p.messaggio.slice(0, 600) }];
  }) : [];
  const proposte: PropostaLettura[] = Array.isArray(o.proposte) ? o.proposte.slice(0, 100).flatMap(p => {
    if (!p || typeof p !== "object" || typeof p.campo !== "string") return [];
    const fonte = normalizzaEvidenze([p.fonte])[0];
    const scalare = (v: unknown): v is Valore => v === null || typeof v === "string" || typeof v === "number" && Number.isFinite(v);
    if (!fonte || fonte.campo !== p.campo || !scalare(p.prima) || !scalare(p.dopo) || p.prima === p.dopo) return [];
    return [{campo: p.campo, prima: p.prima, dopo: p.dopo, fonte}];
  }) : [];
  return {rilettura: o.rilettura === true, completa: o.completa === true, problemi, proposte};
}

const campiRiga = { descrizione: "descrizione", codice_articolo: "codice_articolo", unita_misura: "unita_misura", quantita: "quantita", prezzo_unitario_eur: "prezzo_unitario", iva_percentuale: "iva_percentuale" } as const;
const equivalenti = (a: Valore | undefined, b: Valore) => a === b || (a == null || a === "") && (b === null || b === "");
/** Un suggerimento si applica soltanto al valore iniziale: le correzioni della persona prevalgono. */
export function preparaProposta(p: PropostaLettura, raw: unknown, testata: TestataBolla, righe: DDTRigaNuova[]): {testata?: Partial<TestataBolla>; righe?: DDTRigaNuova[]} | null {
  if (p.campo === "intestazione.numero_ddt" && typeof p.dopo === "string" && equivalenti(testata.numero, p.prima)) return {testata: {numero: p.dopo}};
  if (p.campo === "intestazione.data_ddt" && typeof p.dopo === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.dopo)
    && !Number.isNaN(Date.parse(p.dopo)) && new Date(p.dopo).toISOString().slice(0, 10) === p.dopo && equivalenti(testata.data, p.prima)) return {testata: {data: p.dopo}};
  const m = /^righe_merce\.(\d+)\.([a-z_]+)$/.exec(p.campo);
  if (!m || !Object.prototype.hasOwnProperty.call(campiRiga, m[2])) return null;
  const campo = campiRiga[m[2] as keyof typeof campiRiga];
  const candidati = righe.flatMap((r, i) => indiceFonteRiga(raw, r) === Number(m[1]) ? [i] : []);
  if (candidati.length !== 1) return null;
  const i = candidati[0];
  if (!equivalenti(righe[i][campo], p.prima)) return null;
  const numerico = ["quantita", "prezzo_unitario", "iva_percentuale"].includes(campo);
  if (numerico && p.dopo !== null && (typeof p.dopo !== "number" || !Number.isFinite(p.dopo) || p.dopo < 0)) return null;
  if (!numerico && p.dopo !== null && typeof p.dopo !== "string" || campo === "descrizione" && !p.dopo) return null;
  return {righe: correggiRiga(righe, i, {[campo]: p.dopo})};
}
