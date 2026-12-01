import type { ArchivioRisorse } from "./salvaPianoRisorse";
import type { CorrezioneFabbisogno } from "./rettificheFabbisogno";
import { leggiCorrezioneFabbisogno } from "./scelteInSospeso";

export interface AmbitoRettifiche { companyId: string; orderId: string; computoId: string }
export interface PianoRettificheFabbisogno {
  versione: 1;
  revisione: number;
  company_id: string;
  order_id: string;
  computo_id: string;
  salvato_da: string;
  salvato_il: string;
  correzioni: Record<string, CorrezioneFabbisogno>;
}
const CHIAVE = "_rettifiche_fabbisogno_v1";
const oggetto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const canonico = (a: Record<string, CorrezioneFabbisogno>) => JSON.stringify(Object.entries(a).sort(([x], [y]) => x.localeCompare(y))
  .map(([k, c]) => [k, Object.entries(c).filter(([, v]) => v !== undefined).sort(([x], [y]) => x.localeCompare(y))]));
const stesse = (a: Record<string, CorrezioneFabbisogno>, b: Record<string, CorrezioneFabbisogno>) => canonico(a) === canonico(b);

export function leggiRettificheFabbisogno(raw: unknown, ambito: AmbitoRettifiche): PianoRettificheFabbisogno | null {
  if (!oggetto(raw) || raw[CHIAVE] == null) return null;
  const p = raw[CHIAVE];
  if (!oggetto(p) || p.versione !== 1 || !Number.isInteger(p.revisione) || Number(p.revisione) < 1
    || !oggetto(p.correzioni) || typeof p.salvato_da !== "string" || !p.salvato_da
    || typeof p.salvato_il !== "string" || !Number.isFinite(Date.parse(p.salvato_il))) throw new Error("Archivio delle rettifiche non valido: confronta le scelte salvate prima di rigenerare.");
  if (p.company_id !== ambito.companyId || p.order_id !== ambito.orderId || p.computo_id !== ambito.computoId) throw new Error("Le rettifiche non appartengono a questa azienda, commessa e computo.");
  const correzioni: Record<string, CorrezioneFabbisogno> = Object.create(null);
  for (const [k, x] of Object.entries(p.correzioni)) {
    const c = leggiCorrezioneFabbisogno(x);
    if (!c || c.chiave !== k) throw new Error("Rettifica archiviata incompleta: verifica le scelte salvate prima di rigenerare.");
    correzioni[k] = c;
  }
  return { versione: 1, revisione: Number(p.revisione), company_id: ambito.companyId, order_id: ambito.orderId,
    computo_id: ambito.computoId, salvato_da: p.salvato_da, salvato_il: p.salvato_il, correzioni };
}

/** Riusa il CAS dell'archivio computo. Anche esclusioni a zero restano scelte durevoli, non articoli. */
export async function salvaRettificheFabbisogno(archivio: ArchivioRisorse, ambito: AmbitoRettifiche & { userId: string }, revisioneAttesa: number,
  correzioni: Record<string, CorrezioneFabbisogno>): Promise<PianoRettificheFabbisogno | null> {
  if (!ambito.userId || !Number.isInteger(revisioneAttesa) || revisioneAttesa < 0) throw new Error("Contesto di salvataggio delle rettifiche non valido.");
  const piano: PianoRettificheFabbisogno = { versione: 1, revisione: revisioneAttesa + 1, company_id: ambito.companyId, order_id: ambito.orderId,
    computo_id: ambito.computoId, salvato_da: ambito.userId, salvato_il: new Date().toISOString(), correzioni };
  // Stesso lettore sul dato che si sta per scrivere: una bozza non valida non diventa archivio.
  leggiRettificheFabbisogno({ [CHIAVE]: piano }, ambito);
  for (let tentativo = 0; tentativo < 3; tentativo++) {
    const attuale = await archivio.leggi();
    if (attuale.raw != null && !oggetto(attuale.raw)) throw new Error("Archivio computo non modificabile: nessuna rettifica salvata.");
    const precedente = leggiRettificheFabbisogno(attuale.raw, ambito);
    // Recupero di una risposta persa: non crea una seconda revisione della medesima scelta.
    if (precedente?.revisione === revisioneAttesa + 1 && precedente.salvato_da === ambito.userId && stesse(precedente.correzioni, correzioni)) return precedente;
    if ((precedente?.revisione ?? 0) !== revisioneAttesa) throw new Error("Le rettifiche sono cambiate in un'altra sessione: rileggi e confrontale prima di salvare.");
    if (!precedente && !Object.keys(correzioni).length) return null;
    if (await archivio.scrivi({ ...(attuale.raw as Record<string, unknown> | null ?? {}), [CHIAVE]: piano }, attuale.updated_at)) return piano;
  }
  throw new Error("Il computo sta cambiando: nessuna rettifica sovrascritta, aggiorna e riprova.");
}
