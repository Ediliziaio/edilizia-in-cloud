/**
 * Come l'azienda gestisce rapportini e presenze di cantiere (04/10/2026).
 *
 * Il software si adatta al modo di lavorare dell'azienda, non il contrario:
 * chi ha un capocantiere vuole UN rapportino per cantiere e giorno, chi lavora
 * a squadre piccole vuole che ognuno scriva il suo; le ore possono venire dalle
 * timbrature o essere scritte dal capo. Tre scelte, per azienda, nella pagina
 * Impostazioni → Rapportini e presenze.
 *
 * Senza scelte valgono i valori «come oggi»: nessuna azienda cambia
 * comportamento finché non decide. Modulo puro: niente React, niente Supabase.
 */

/**
 * Chi scrive il *racconto* del cantiere (lavori, foto, materiali, avanzamento).
 *   'ognuno'      ogni operaio scrive il suo rapportino completo (come oggi)
 *   'capo'        lo scrive il capocantiere; gli operai timbrano e basta
 *   'ore_proprie' lo scrive il capocantiere, ma ogni operaio manda le SUE ore
 */
export type ChiCompila = "ognuno" | "capo" | "ore_proprie";
/** Da dove arrivano le ore di ogni persona nel rapportino di squadra. */
export type OreDalle = "capo" | "timbrature";
/** Chi lavora su un cantiere dove non è in squadra (07/12/2026): solo l'ufficio assegna, oppure si aggiunge da sé. */
export type CantieriNonAssegnati = "solo_ufficio" | "si_aggiunge";
/** Con «si_aggiunge»: solo i capisquadra/capocantiere, o tutti. */
export type AutoassegnazioneChi = "capi" | "tutti";

export interface RegoleCampo {
  chiCompila: ChiCompila;
  oreDalle: OreDalle;
  /** Minuti di differenza tra ore scritte e timbrate oltre i quali avvisare; null = mai. */
  avvisoScostamentoMinuti: number | null;
  /** Quanti giorni indietro si può mandare un rapportino o chiedere una correzione: 1 = oggi e ieri. */
  giorniIndietro?: number;
  /** Cantieri dove la persona non è in squadra: «solo_ufficio» = come oggi. */
  cantieriNonAssegnati?: CantieriNonAssegnati;
  autoassegnazioneChi?: AutoassegnazioneChi;
}

export const REGOLE_COME_OGGI: RegoleCampo = {
  chiCompila: "ognuno",
  oreDalle: "capo",
  avvisoScostamentoMinuti: null,
  giorniIndietro: 1,
  cantieriNonAssegnati: "solo_ufficio",
  autoassegnazioneChi: "capi",
};

/** Scelte proposte nella pagina delle impostazioni (il database accetta da 0 a 7). */
export const GIORNI_INDIETRO_PROPOSTI = [0, 1, 2, 3, 5, 7] as const;

/** Soglie proposte nella pagina delle impostazioni. */
export const SCOSTAMENTI_PROPOSTI = [15, 30, 45, 60, 90, 120] as const;
export const SCOSTAMENTO_PREDEFINITO = 30;

/** Legge ciò che manda il database; ogni campo non valido torna al «come oggi». */
export function leggiRegole(raw: unknown): RegoleCampo {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const minuti = r.avviso_scostamento_minuti == null ? NaN : Number(r.avviso_scostamento_minuti);
  const giorni = r.giorni_indietro_rapportino == null ? NaN : Number(r.giorni_indietro_rapportino);
  return {
    chiCompila: r.chi_compila === "capo" ? "capo" : r.chi_compila === "ore_proprie" ? "ore_proprie" : "ognuno",
    oreDalle: r.ore_dalle === "timbrature" ? "timbrature" : "capo",
    avvisoScostamentoMinuti: Number.isFinite(minuti) && minuti >= 5 && minuti <= 480 ? Math.round(minuti) : null,
    giorniIndietro: Number.isInteger(giorni) && giorni >= 0 && giorni <= 7 ? giorni : 1,
    cantieriNonAssegnati: r.cantieri_non_assegnati === "si_aggiunge" ? "si_aggiunge" : "solo_ufficio",
    autoassegnazioneChi: r.autoassegnazione_chi === "tutti" ? "tutti" : "capi",
  };
}

/**
 * Nel flusso «ore_proprie» l'operaio semplice manda SOLO le sue ore: il racconto
 * del cantiere (lavori, foto, materiali, avanzamento) è del capocantiere. Vale
 * solo dove il cantiere ha davvero un capo; senza capo l'operaio racconta la sua
 * giornata come sempre (altrimenti il racconto non lo scriverebbe nessuno).
 */
export function operaioSoloOre(regole: RegoleCampo, esisteCapo: boolean): boolean {
  return regole.chiCompila === "ore_proprie" && esisteCapo;
}

/** Una sola decisione per tutti gli ingressi del rapportino, incluso il vocale. */
export function flussoPersona(regole: RegoleCampo, ruolo: { isCapocantiere?: boolean; isCaposquadra?: boolean; esisteCapo?: boolean }, subappaltatore = false) {
  const responsabile = !!(ruolo.isCapocantiere || ruolo.isCaposquadra);
  // Le ditte rendicontano il proprio incarico: non ereditano le regole delle presenze dei dipendenti.
  const delegato = !!ruolo.esisteCapo && !subappaltatore;
  return {
    responsabile,
    soloTimbratura: delegato && !responsabile && regole.chiCompila === "capo",
    soloOre: delegato && !responsabile && regole.chiCompila === "ore_proprie",
    registraSquadra: responsabile && !(delegato && regole.chiCompila === "ore_proprie"),
  };
}

/** 7,5 → «7h 30»; 8 → «8h»; 0,25 → «15 min». */
export function oreInTesto(ore: number): string {
  const minuti = Math.round(Math.abs(ore) * 60);
  const h = Math.floor(minuti / 60);
  const m = minuti % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, "0")}`;
}

/**
 * Le ore da proporre per una persona partendo dalle timbrature. Se non ha
 * timbrato, o è ancora dentro (le ore non sono definitive), non si propone
 * nulla: le scrive il capo.
 */
export function proponiOre(timbrate: number | null | undefined, ancoraDentro?: boolean): number | "" {
  if (ancoraDentro || timbrate == null || !Number.isFinite(timbrate) || timbrate <= 0) return "";
  return Math.min(24, Math.round(timbrate * 100) / 100);
}

export interface Scostamento {
  /** Positivo: il capo ha scritto più ore di quelle timbrate. */
  minuti: number;
  fuori: boolean;
}

/** Confronto tra ore scritte e ore timbrate; null se manca un dato o l'avviso è spento. */
export function scostamento(
  scritte: number | "" | undefined,
  timbrate: number | null | undefined,
  sogliaMinuti: number | null,
): Scostamento | null {
  if (sogliaMinuti == null || scritte === "" || scritte == null || timbrate == null) return null;
  if (!Number.isFinite(scritte) || !Number.isFinite(timbrate)) return null;
  const minuti = Math.round((scritte - timbrate) * 60);
  return { minuti, fuori: Math.abs(minuti) > sogliaMinuti };
}

/** Una persona della lista del capo, per la regola «chi si può selezionare». */
export interface MembroPerRegola {
  rapportino_inviato?: boolean;
  gia_registrato_da_altri?: boolean;
}

/**
 * Chi non si può mettere nelle presenze: ha già mandato il suo rapportino
 * (le ore sono lì) o un collega l'ha già registrato oggi. Vale per ogni
 * flusso: una persona non si conta due volte nello stesso giorno e cantiere.
 */
export function giaCoperto(m: MembroPerRegola): "suo" | "collega" | null {
  if (m.rapportino_inviato) return "suo";
  if (m.gia_registrato_da_altri) return "collega";
  return null;
}
