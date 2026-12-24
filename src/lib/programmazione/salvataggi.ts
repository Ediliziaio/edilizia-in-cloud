import { giornoBreve, type Giornata } from "./giornata";

/** `giaPresente`: era già così nella giornata salvata, non lo porta questa modifica. Il salvataggio non si ferma per quello. */
export interface ProblemaGiornate { giorno: string; tipo: string; personaId?: string; interventoId?: string; bloccante: boolean; giaPresente?: boolean }
export interface AnteprimaGiornate { versioni: Record<string, number>; problemi: ProblemaGiornate[]; precedenti?: Record<string, Giornata> }
export interface EsitoGiornate { versioni: Record<string, number>; giaApplicata: boolean }
export interface OpzioniSalvaGiornate { versioni?: Record<string, number>; richiesta?: string; origineNota?: {giorno:string; revisione:number; nota:number}; nomeDi?: NomeDi }
/** Il nome di una persona dal suo id, se si conosce: «assente» da solo non dice chi. */
export type NomeDi = (personaId: string) => string | null | undefined;
interface RpcGiornate { rpc: (nome: string, argomenti: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }

/** Che cosa non va, detto della persona se se ne sa il nome. */
export function motivoProblema(p: Pick<ProblemaGiornate, "tipo" | "personaId">, nomeDi?: NomeDi): string {
  const nome = p.personaId ? nomeDi?.(p.personaId)?.trim() : undefined;
  switch (p.tipo) {
    case "assenza": return `${nome || "persona"} assente o a riposo`;
    case "persona_non_disponibile": return `${nome || "persona"} non più disponibile`;
    case "assenza_oraria": return nome ? `${nome} ha un'assenza a ore: verifica la fascia di lavoro` : "assenza espressa in ore: verifica la fascia di lavoro con la persona";
    case "cantiere_non_operativo": return "cantiere sospeso, concluso o non disponibile";
    case "cantiere_mancante": return "cantiere da scegliere";
    case "sovrapposizione": return nome ? `${nome} ha orari sovrapposti` : "orari sovrapposti per la stessa persona";
    case "orario_non_valido": return "orario da correggere";
    default: return "programmazione da verificare";
  }
}

/** «lun 28 dic: Luca Bianchi assente o a riposo». */
export const etichettaProblema = (p: ProblemaGiornate, nomeDi?: NomeDi) => `${giornoBreve(p.giorno)}: ${motivoProblema(p, nomeDi)}`;

/** Ferma il salvataggio: è grave e lo porta questa modifica. */
export const fermaIlSalvataggio = (p: ProblemaGiornate) => p.bloccante && !p.giaPresente;

/** I primi problemi con il nome del lavoro: «cantiere concluso» da solo non dice quale togliere. */
export function elencoProblemi(problemi: ProblemaGiornate[], giornate: Giornata[], nomeDi?: NomeDi): string {
  const righe = [...new Set(problemi.map(p => {
    const lavoro = giornate.find(g => g.giorno === p.giorno)?.interventi.find(i => i.id === p.interventoId)?.titolo;
    return `${etichettaProblema(p, nomeDi)}${lavoro ? ` («${lavoro}»)` : ""}`;
  }))];
  return `${righe.slice(0, 5).join("; ")}${righe.length > 5 ? `; e altri ${righe.length - 5}` : ""}`;
}

/** Perché il server ha rifiutato un salvataggio di più giornate: null se l'errore è un altro. Quando risponde così non ha scritto niente. */
export function problemiDelRifiuto(error: unknown): ProblemaGiornate[] | null {
  const { code, details } = (error ?? {}) as { code?: string; details?: unknown };
  if (code !== "22023" || typeof details !== "string") return null;
  try {
    const problemi = JSON.parse(details) as ProblemaGiornate[];
    const fermano = Array.isArray(problemi) ? problemi.filter(p => !!p && fermaIlSalvataggio(p)) : [];
    return fermano.length ? fermano : null;
  } catch { return null; }
}

/** Lo stesso rifiuto detto a parole; codice e dettaglio restano, per chi sa rimediare (vedi `copie.ts`). */
function rifiutoSpiegato(error: unknown, giornate: Giornata[], nomeDi?: NomeDi): unknown {
  const problemi = problemiDelRifiuto(error);
  if (!problemi) return error;
  const { code, details } = error as { code: string; details: string };
  return Object.assign(new Error(`Nessuna giornata modificata. ${elencoProblemi(problemi, giornate, nomeDi)}`), { code, details });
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
    const problemi = anteprima.problemi.filter(fermaIlSalvataggio);
    if (problemi.length) throw new Error(`Nessuna giornata modificata. ${elencoProblemi(problemi, giornate, opzioni.nomeDi)}`);
    versioni = anteprima.versioni;
  }
  if (!versioniValide(versioni, giornate)) throw new Error("Mancano le versioni delle giornate. Riapri l’anteprima.");
  const origine = opzioni.origineNota;
  const { data, error } = await db.rpc(origine ? "programmazione_ripeti_nota" : "programmazione_salva_giorni", {
    ...(origine ? {p_origine: origine.giorno, p_revisione: origine.revisione, p_nota: origine.nota} : {}),
    p_company_id: companyId, p_giornate: giornate, p_versioni: versioni,
    p_richiesta: opzioni.richiesta ?? crypto.randomUUID(),
  });
  if (error) throw rifiutoSpiegato(error, giornate, opzioni.nomeDi);
  const esito = data as EsitoGiornate | null;
  if (!esito || !versioniValide(esito.versioni, giornate)) throw new Error("Esito non verificabile: ricarica prima di ripetere la modifica.");
  return esito;
}
