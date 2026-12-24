import type { Giornata } from "./giornata";

export interface ProblemaGiornate { giorno: string; tipo: string; personaId?: string; interventoId?: string; bloccante: boolean }
export interface AnteprimaGiornate { versioni: Record<string, number>; problemi: ProblemaGiornate[]; precedenti?: Record<string, Giornata> }
export interface EsitoGiornate { versioni: Record<string, number>; giaApplicata: boolean }
export interface OpzioniSalvaGiornate { versioni?: Record<string, number>; richiesta?: string; origineNota?: {giorno:string; revisione:number; nota:number} }
interface RpcGiornate { rpc: (nome: string, argomenti: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }

export const etichettaProblema = (p: ProblemaGiornate) => `${p.giorno}: ${({
  assenza: "persona assente o a riposo", persona_non_disponibile: "persona non più disponibile",
  assenza_oraria: "assenza espressa in ore: verifica la fascia di lavoro con la persona",
  cantiere_non_operativo: "cantiere sospeso, concluso o non disponibile", cantiere_mancante: "cantiere da scegliere",
  sovrapposizione: "orari sovrapposti per la stessa persona", orario_non_valido: "orario da correggere",
} as Record<string, string>)[p.tipo] ?? "programmazione da verificare"}`;

/** I primi problemi con il nome del lavoro: «cantiere concluso» da solo non dice quale togliere. */
function elencoProblemi(problemi: ProblemaGiornate[], giornate: Giornata[]): string {
  const righe = [...new Set(problemi.map(p => {
    const lavoro = giornate.find(g => g.giorno === p.giorno)?.interventi.find(i => i.id === p.interventoId)?.titolo;
    return `${etichettaProblema(p)}${lavoro ? ` («${lavoro}»)` : ""}`;
  }))];
  return `${righe.slice(0, 5).join("; ")}${righe.length > 5 ? `; e altri ${righe.length - 5}` : ""}`;
}

/** Il server ricontrolla anche dopo l'anteprima: se rifiuta, manda gli stessi problemi nel dettaglio dell'errore. */
function rifiutoSpiegato(error: unknown, giornate: Giornata[]): unknown {
  const { code, details } = (error ?? {}) as { code?: string; details?: unknown };
  if (code !== "22023" || typeof details !== "string") return error;
  try {
    const problemi = JSON.parse(details) as ProblemaGiornate[];
    const bloccanti = Array.isArray(problemi) ? problemi.filter(p => p?.bloccante) : [];
    return bloccanti.length ? Object.assign(new Error(`Nessuna giornata modificata. ${elencoProblemi(bloccanti, giornate)}`), { code, details }) : error;
  } catch { return error; }
}

function versioniValide(value: unknown, giornate: Giornata[]): value is Record<string, number> {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return giornate.every(g => typeof record[g.giorno] === "number" && Number.isSafeInteger(record[g.giorno]) && (record[g.giorno] as number) >= 0);
}

export async function verificaGiornate(db: RpcGiornate, companyId: string, giornate: Giornata[]): Promise<AnteprimaGiornate> {
  const { data, error } = await db.rpc("programmazione_verifica_giorni", { p_company_id: companyId, p_giornate: giornate });
  if (error) throw error;
  const anteprima = data as AnteprimaGiornate | null;
  if (!anteprima || !versioniValide(anteprima.versioni, giornate) || !Array.isArray(anteprima.problemi))
    throw new Error("Il controllo delle giornate non è disponibile. Nessuna modifica applicata.");
  return anteprima;
}

/** Unica richiesta atomica: una rete interrotta si ritenta con lo stesso UUID.
 * Il server rilegge disponibilità e versioni anche dopo l'anteprima. */
export async function salvaGiornate(db: RpcGiornate, companyId: string, giornate: Giornata[], opzioni: OpzioniSalvaGiornate = {}): Promise<EsitoGiornate> {
  if (!giornate.length) throw new Error("Scegli almeno una giornata.");
  let versioni = opzioni.versioni;
  if (!versioni) {
    const anteprima = await verificaGiornate(db, companyId, giornate);
    const problemi = anteprima.problemi.filter(p => p.bloccante);
    if (problemi.length) throw new Error(`Nessuna giornata modificata. ${elencoProblemi(problemi, giornate)}`);
    versioni = anteprima.versioni;
  }
  if (!versioniValide(versioni, giornate)) throw new Error("Mancano le versioni delle giornate. Riapri l’anteprima.");
  const origine = opzioni.origineNota;
  const { data, error } = await db.rpc(origine ? "programmazione_ripeti_nota" : "programmazione_salva_giorni", {
    ...(origine ? {p_origine: origine.giorno, p_revisione: origine.revisione, p_nota: origine.nota} : {}),
    p_company_id: companyId, p_giornate: giornate, p_versioni: versioni,
    p_richiesta: opzioni.richiesta ?? crypto.randomUUID(),
  });
  if (error) throw rifiutoSpiegato(error, giornate);
  const esito = data as EsitoGiornate | null;
  if (!esito || !versioniValide(esito.versioni, giornate)) throw new Error("Esito non verificabile: ricarica prima di ripetere la modifica.");
  return esito;
}
