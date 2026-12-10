/**
 * Confronto prudente di due snapshot XML già letti dal server.
 * Non certifica la provenienza SDI, non rende immutabili gli oggetti storage e
 * non autorizza da solo l'unificazione o lo spostamento dei collegamenti.
 */
import { LettoreXmlMinimo } from "./xmlMinimo.ts";
import { leggiFatturaPA, normalizzaPiva } from "./fatturapaReader.ts";

type Dati = { numero: string; data: string; tipoSdi: string; cedentePiva: string; clientePiva: string; imponibile: number | string | null; imposta: number | string | null; totale: number | string | null };
const centesimi = (v: unknown): number | null => {
  if (v == null || typeof v === "string" && v.trim() === "") return null;
  const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) : null;
};

export async function confrontaOriginaliFattura(nativo: Uint8Array, importato: Uint8Array, indiceCorpo: number | null, datiNativi: Dati, datiImportati: Dati): Promise<{ digestSha256: string }> {
  if (!nativo.length || nativo.length > 20 * 1024 * 1024 || nativo.length !== importato.length || nativo.some((v, i) => v !== importato[i])) throw new Error("Originali diversi o non disponibili");
  if (indiceCorpo !== 0) throw new Error("Posizione del documento da verificare");
  let xml: string;
  try { xml = new TextDecoder("utf-8", { fatal: true }).decode(nativo); } catch { throw new Error("Codifica XML non verificabile"); }
  const encoding = xml.match(/<\?xml[^?]*encoding\s*=\s*["']([^"']+)["']/i)?.[1];
  if (encoding && !/^(UTF-?8|US-ASCII)$/i.test(encoding)) throw new Error("Codifica XML non verificabile");
  const parser = new LettoreXmlMinimo(), document = parser.parseFromString(xml, "text/xml");
  if (!document || document.getElementsByTagName("FatturaElettronicaBody").length !== 1) throw new Error("Originale multicorpo o non leggibile");
  const fattura = leggiFatturaPA(xml, { parseFromString: () => document }, 0);
  if (!fattura || !fattura.tipoDocumentoSdi || !fattura.cedentePiva || !fattura.cessionarioPiva) throw new Error("Identità fiscale incompleta");
  for (const d of [datiNativi, datiImportati]) {
    if (!d || d.numero !== fattura.numero || d.data !== fattura.data || d.tipoSdi !== fattura.tipoDocumentoSdi || !d.cedentePiva || !d.clientePiva || normalizzaPiva(d.cedentePiva) !== normalizzaPiva(fattura.cedentePiva) || normalizzaPiva(d.clientePiva) !== normalizzaPiva(fattura.cessionarioPiva) || centesimi(d.imponibile) == null || centesimi(d.imposta) == null || centesimi(d.totale) == null || centesimi(d.imponibile) !== centesimi(fattura.imponibile) || centesimi(d.imposta) !== centesimi(fattura.imposta) || centesimi(d.totale) !== centesimi(fattura.totale)) throw new Error("Dati fiscali o intestatari discordanti");
  }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(nativo)));
  return { digestSha256: Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("") };
}
