/**
 * Programmare un lavoro dal telefono (25/12/2026): chi è libero, dove sta chi non lo è, e come il lavoro entra nella giornata.
 * Le regole degli orari sono quelle di `giornata.ts` e del server: qui non se ne inventano altre.
 */
import {
  finePrevista, giornoBreve, nuovoId, ordina, siSovrappongonoDiSicuro, type CommessaGiorno, type Giornata, type Intervento, type PersonaGiorno,
} from "./giornata";

export type Passo = "dove" | "quando" | "chi" | "conferma";
export const PASSI: readonly Passo[] = ["dove", "quando", "chi", "conferma"];

/** «Nuovo cantiere» e «Un altro lavoro» si aprono da «Dove», e ci si torna. */
export type Schermata = Passo | "nuovo" | "altro";

/** Quello che si è scelto finora. Sta anche nella memoria della scheda: una telefonata o un ricaricamento non fanno ricominciare. */
export interface SceltaLavoro {
  /** Il lavoro senza giorno, orario e persone: dalla commessa, o scritto a mano. */
  lavoro: Intervento | null;
  commessa: CommessaGiorno | null;
  giorni: string[];
  inizio: string | null;
  fine: string | null;
  persone: string[];
  /** Chi era altrove alla stessa ora e si è scelto di portare qui. */
  sposta: string[];
  mezzi: string[];
}
export const SCELTA_VUOTA: SceltaLavoro = { lavoro: null, commessa: null, giorni: [], inizio: "08:00", fine: "17:00", persone: [], sposta: [], mezzi: [] };

export type Orario = { inizio: string | null; fine: string | null };
/** Gli orari che si usano quasi sempre. L'inizio è quello della commessa, se c'è. */
export function orariPronti(inizioCommessa?: string | null): { id: "giornata" | "mattina" | "pomeriggio"; inizio: string; fine: string }[] {
  const da = inizioCommessa && inizioCommessa < "12:00" ? inizioCommessa : "08:00";
  return [{ id: "giornata", inizio: da, fine: "17:00" }, { id: "mattina", inizio: da, fine: "12:00" }, { id: "pomeriggio", inizio: "13:00", fine: "17:00" }];
}

/** Il lavoro già presente a cui la scelta si aggiunge: stessa uscita, o stessa commessa in orari che si toccano o ancora senza nessuno. */
export function giaInProgramma(g: Giornata | null | undefined, nuovo: Intervento): Intervento | undefined {
  const simili = (g?.interventi ?? []).filter((i) => i.id === nuovo.id || (i.tipo === nuovo.tipo && (
    i.fonteId || nuovo.fonteId ? i.fonteId === nuovo.fonteId : !!i.orderId && i.orderId === nuovo.orderId)));
  const vuoto = (i: Intervento) => !i.persone.length && !i.esterni?.length;
  return simili.find((i) => i.id === nuovo.id)
    ?? simili.find((i) => !vuoto(i) && siSovrappongonoDiSicuro(i, nuovo))
    ?? simili.find(vuoto);
}

/** Gli altri lavori in cui la risorsa sta alla stessa ora, con la regola che il server fa rispettare. */
export function impegniContemporanei(g: Giornata | null | undefined, nuovo: Intervento, id: string, tipo: "persone" | "mezzi" = "persone"): Intervento[] {
  const mio = giaInProgramma(g, nuovo)?.id;
  return (g?.interventi ?? []).filter((i) => i.id !== mio && i[tipo].includes(id) && siSovrappongonoDiSicuro(i, nuovo));
}

export type Disponibilita =
  /** `assenteIl`: manca solo in alcuni dei giorni scelti; negli altri ci può andare. */
  | { stato: "libero"; assenteIl?: string[] }
  /** È già in questo lavoro. */
  | { stato: "qui" }
  | { stato: "assente"; motivo: string | null }
  | { stato: "occupato"; dove: { giorno: string; lavoro: Intervento }[] };

/**
 * Le giornate sono quelle scelte; la prima è quella aperta, di cui l'elenco conosce le assenze. `assenze` sono i giorni
 * in cui per il server quella persona non c'è: riposi, ferie e permessi anche dei giorni dopo.
 */
export function disponibilita(p: PersonaGiorno, giornate: readonly Giornata[], nuovo: Intervento, assenze?: ReadonlySet<string>): Disponibilita {
  if (giornate.length && giornate.every((g) => giaInProgramma(g, nuovo)?.persone.includes(p.id))) return { stato: "qui" };
  const manca = giornate.filter((g, n) => (n === 0 && p.assenza) || assenze?.has(g.giorno)).map((g) => g.giorno);
  if (giornate.length > 0 && manca.length === giornate.length) return { stato: "assente", motivo: p.assenza };
  const dove = giornate.flatMap((g) => impegniContemporanei(g, nuovo, p.id).map((lavoro) => ({ giorno: g.giorno, lavoro })));
  return dove.length ? { stato: "occupato", dove } : manca.length ? { stato: "libero", assenteIl: manca } : { stato: "libero" };
}

/** Chi manca e quando, dalle risposte del controllo del server. */
export function assenzeDalServer(problemi: readonly { giorno: string; tipo: string; personaId?: string }[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const p of problemi) if (p.personaId && (p.tipo === "assenza" || p.tipo === "persona_non_disponibile")) out.set(p.personaId, (out.get(p.personaId) ?? new Set()).add(p.giorno));
  return out;
}

const minuti = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const testoOra = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * La fascia più lunga (almeno un'ora) in cui la persona è libera nell'orario di lavoro, in tutti i giorni scelti.
 * Niente proposta se un impegno non ha orario: non si sa quando finisce.
 */
export function fasciaLibera(impegni: readonly Intervento[], da = "08:00", a = "17:00"): { inizio: string; fine: string } | null {
  if (impegni.some((i) => !i.inizio)) return null;
  const occupate = impegni.map((i) => [minuti(i.inizio!), finePrevista(i)] as const).sort((x, y) => x[0] - y[0]);
  let libera: [number, number] | null = null, qui = minuti(da);
  for (const [inizio, fine] of [...occupate, [minuti(a), minuti(a)] as const]) {
    const fino = Math.min(inizio, minuti(a));
    if (fino - qui >= 60 && (!libera || fino - qui > libera[1] - libera[0])) libera = [qui, fino];
    qui = Math.max(qui, fine);
  }
  return libera && { inizio: testoOra(libera[0]), fine: testoOra(libera[1]) };
}

/** Tutti gli impegni della persona nei giorni scelti, tranne questo lavoro: servono per proporre la fascia libera. */
export const impegniDi = (id: string, giornate: readonly Giornata[], nuovo: Intervento): Intervento[] =>
  giornate.flatMap((g) => { const mio = giaInProgramma(g, nuovo)?.id; return g.interventi.filter((i) => i.id !== mio && i.persone.includes(id)); });

/** Il lavoro come entrerà in giornata. */
export function lavoroScelto(s: Pick<SceltaLavoro, "lavoro" | "inizio" | "fine" | "persone" | "mezzi">): Intervento | null {
  if (!s.lavoro) return null;
  return { ...s.lavoro, inizio: s.inizio, fine: s.fine, momento: s.inizio ? null : s.lavoro.momento, persone: s.persone, mezzi: s.mezzi };
}

/**
 * La nota di prima e quella nuova restano tutte e due: chi programma due volte lo stesso cantiere aggiunge, non sostituisce.
 * Se si è partiti proprio da quella scheda la nota era già a schermo, e vale com'è stata lasciata.
 */
export function unisciNote(prima: Pick<Intervento, "id" | "note">, nuovo: Pick<Intervento, "id" | "note">): string | null {
  const a = prima.note?.trim() || null, b = nuovo.note?.trim() || null;
  if (prima.id === nuovo.id) return b;
  if (!a || !b) return a ?? b;
  return a.split("\n").some((r) => r.trim() === b) || a === b ? a : `${a}\n${b}`;
}

/**
 * Mette il lavoro nella giornata. Se c'è già si aggiorna quello, tenendo chi c'era, note, lavorazione e squadre esterne.
 * Chi è in `sposta` esce dai lavori alla stessa ora; gli altri suoi lavori restano.
 */
export function mettiLavoro(g: Giornata, nuovo: Intervento, sposta: readonly string[] = []): { giornata: Giornata; id: string } {
  const mio = giaInProgramma(g, nuovo);
  const porta = new Set(sposta.filter((id) => nuovo.persone.includes(id)));
  const unisci = (a: string[] = [], b: string[] = []) => [...new Set([...a, ...b])];
  const messo: Intervento = mio
    ? { ...mio, inizio: nuovo.inizio, fine: nuovo.fine, momento: nuovo.momento ?? null, persone: unisci(mio.persone, nuovo.persone), mezzi: unisci(mio.mezzi, nuovo.mezzi), capoId: mio.capoId ?? nuovo.capoId, note: unisciNote(mio, nuovo) }
    : { ...nuovo, id: nuovoId() };
  const altri = g.interventi.filter((i) => i.id !== mio?.id).map((i) => {
    if (!i.persone.some((p) => porta.has(p)) || !siSovrappongonoDiSicuro(i, nuovo)) return i;
    return { ...i, persone: i.persone.filter((p) => !porta.has(p)), capoId: i.capoId && porta.has(i.capoId) ? null : i.capoId };
  });
  return { giornata: { ...g, interventi: ordina([...altri, messo]) }, id: messo.id };
}

/** Cambia chi lavora in una scheda aperta: qui l'elenco è quello definitivo, chi manca esce. */
export function cambiaPersone(g: Giornata, id: string, persone: string[], sposta: readonly string[] = []): Giornata {
  const mio = g.interventi.find((i) => i.id === id);
  if (!mio) return g;
  const porta = new Set(sposta.filter((p) => persone.includes(p)));
  return { ...g, interventi: g.interventi.map((i) => {
    if (i.id === id) return { ...i, persone, capoId: i.capoId && persone.includes(i.capoId) ? i.capoId : null };
    if (!i.persone.some((p) => porta.has(p)) || !siSovrappongonoDiSicuro(i, mio)) return i;
    return { ...i, persone: i.persone.filter((p) => !porta.has(p)), capoId: i.capoId && porta.has(i.capoId) ? null : i.capoId };
  }) };
}

export const testoOrario = (i: Orario): string => i.inizio ? `${i.inizio}${i.fine ? `–${i.fine}` : ""}` : "";
/** «lun 28 dic», «lun 28 dic, mar 29 dic», «5 giorni, da lun 28 dic a ven 8 gen». */
export function testoGiorni(giorni: readonly string[], breve: (g: string) => string = giornoBreve): { testo: string; quanti: number; dal: string; al: string } {
  const d = [...giorni].sort();
  return { testo: d.map(breve).join(", "), quanti: d.length, dal: d.length ? breve(d[0]) : "", al: d.length ? breve(d[d.length - 1]) : "" };
}

const CHIAVE = "eic.programma-lavoro.";
export function leggiScelta(ambito: string, storia: Pick<Storage, "getItem"> = sessionStorage): SceltaLavoro | null {
  try {
    const s = JSON.parse(storia.getItem(CHIAVE + ambito) ?? "null") as SceltaLavoro | null;
    return s && Array.isArray(s.giorni) && Array.isArray(s.persone) ? { ...SCELTA_VUOTA, ...s } : null;
  } catch { return null; }
}
export function scriviScelta(ambito: string, s: SceltaLavoro | null, storia: Pick<Storage, "setItem" | "removeItem"> = sessionStorage) {
  try { if (s) storia.setItem(CHIAVE + ambito, JSON.stringify(s)); else storia.removeItem(CHIAVE + ambito); } catch { /* memoria piena o negata: si va avanti senza */ }
}
