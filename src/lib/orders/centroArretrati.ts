/**
 * Il centro arretrati di Rapportini e Rendiconti (29/12/2026).
 *
 * Arretrato = da controllare o da ricontrollare, con data di competenza in un mese PRIMA di quello in corso. L'elenco lo
 * decide il database (`controllo_arretrati`); indicatori, filtri, gruppi e avviso si ricavano tutti da quell'elenco solo,
 * così due numeri della stessa pagina non possono dire cose diverse.
 *
 * Tre tempi, mai confusi: `giorni` dalla giornata lavorata, `ritardo` fra la giornata e l'inserimento (solo se inserito a
 * mese finito), `attesa` da quando il documento aspetta il controllo.
 */
import { campoWorkDay } from "@/lib/campo/workDay";
import { codiceAccanto, committenteDi, giorniDelMese, meseValido, nomeCantiere, nomeCommittente, oreDi, personeDi, spostaMese, type RapportinoRiga } from "./rapportiniMese";
import { dataRapportiniValida } from "./periodoRapportini";

export type TipoControllo = "rapportini" | "rendiconti";
/** Cosa mostra la scheda: il periodo scelto, gli arretrati di tutti i mesi prima, o il riepilogo dei mesi. */
export type AmbitoControllo = "periodo" | "arretrati" | "mesi";

type Scheda = { first_name?: string | null; last_name?: string | null; business_name?: string | null };
type Voce = {
  id: string; order_id: string; data: string; motivo: "mai" | "ricontrollo"; inserito_il: string; controllato_il?: string | null; evento_il?: string | null;
  corretto_da?: string | null; inserito_da?: string | null; controllato_da?: string | null; user_id?: string | null; ufficio_employee_id?: string | null;
  presenze?: unknown; ore_lavorate?: number | null; ore_straordinario?: number | null;
  stato?: string; numero?: number; righe?: number; totale?: number; senza_prezzo?: number; manodopera?: number; materiali?: number; mezzi?: number; ore?: number; dipendenti?: string[];
};
export interface RispostaArretrati {
  primo_del_mese: string;
  voci: Voce[];
  commesse: Record<string, { order_code?: string | null; customer_id?: string | null; client_name?: string | null; client_company?: string | null; description?: string | null; assigned_to?: string | null }>;
  persone: Record<string, Scheda>;
  dipendenti: Record<string, string | null>;
  squadre: Record<string, Array<{ id: string; nome: string | null }>>;
}

export interface Nome { chiave: string; nome: string }
export interface Arretrato {
  id: string; orderId: string; data: string; mese: string;
  motivo: "mai" | "ricontrollo"; inseritoIl: string; attesaDal: string; correttoDa: string | null;
  cantiere: string; committente: Nome; responsabile: Nome | null; inseritoDa: Nome | null; controllatoDa: Nome | null; userId: string | null;
  persone: Nome[]; squadre: Nome[]; ore: number;
  giorni: number; ritardo: number | null; attesa: number;
  anomalie: string[];
  /** Solo i rendiconti: un rapportino non approvato non ha ancora un costo. */
  numero?: number; righe?: number; importi?: { totale: number; manodopera: number; materiali: number; mezzi: number; senzaPrezzo: number };
}

const giornoRoma = (iso: string) => campoWorkDay(new Date(iso));
export const giorniFra = (da: string, a: string) => Math.max(0, Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${da}T00:00:00Z`)) / 86_400_000));
/** Inserito dopo la fine del mese della giornata: di quanti giorni dopo la giornata. */
export function ritardoInserimento(data: string, inseritoIl: string | null | undefined): number | null {
  if (!inseritoIl) return null;
  const giorno = giornoRoma(inseritoIl);
  return giorno.slice(0, 7) > data.slice(0, 7) ? giorniFra(data, giorno) : null;
}

const nomePersona = (s: Scheda | undefined) => [s?.first_name, s?.last_name].map((v) => v?.trim()).filter(Boolean).join(" ") || s?.business_name?.trim() || "";
const ordinaNomi = <T extends { nome: string }>(v: T[]) => v.sort((a, b) => a.nome.localeCompare(b.nome, "it"));

export function leggiArretrati(r: RispostaArretrati, oggi: string): Arretrato[] {
  const chi = (id: string | null | undefined): Nome | null => { const nome = id ? nomePersona(r.persone[id]) : ""; return id && nome ? { chiave: id, nome } : null; };
  return r.voci.flatMap((v) => {
    const o = r.commesse[v.order_id];
    if (!o) return [];
    const scheda = o.customer_id ? r.persone[o.customer_id] : undefined;
    const order = { ...o, committente: nomeCommittente(o, scheda) } as RapportinoRiga["order"];
    const dipendente = v.ufficio_employee_id ? r.dipendenti[v.ufficio_employee_id] : null;
    const riga: RapportinoRiga = { id: v.id, order_id: v.order_id, data_lavoro: v.data, presenze: v.presenze, ore_lavorate: v.ore_lavorate, ore_straordinario: v.ore_straordinario, order,
      operaio: v.user_id ? r.persone[v.user_id] ?? null : null, dipendente: dipendente ? { first_name: dipendente } : null };
    const rendiconto = v.stato !== undefined;
    const presenti = rendiconto ? [] : personeDi(riga);
    const persone = new Map<string, Nome>(rendiconto
      ? (v.dipendenti ?? []).flatMap((id) => (r.dipendenti[id] ? [[`e:${id}`, { chiave: `e:${id}`, nome: r.dipendenti[id]! }] as const] : []))
      : presenti.map((p) => [p.chiave, { chiave: p.chiave, nome: p.nome }] as const));
    const squadre = new Map<string, Nome>();
    for (const p of persone.values()) for (const s of r.squadre[p.chiave.slice(2)] ?? []) if (s.nome) squadre.set(s.id, { chiave: s.id, nome: s.nome });
    const ore = rendiconto ? Number(v.ore) || 0 : oreDi(riga);
    const codice = codiceAccanto(order), committente = committenteDi({ order });
    const attesaDal = v.evento_il ?? v.inserito_il;
    const senzaPrezzo = Number(v.senza_prezzo) || 0;
    return [{
      id: v.id, orderId: v.order_id, data: v.data, mese: v.data.slice(0, 7), motivo: v.motivo, inseritoIl: v.inserito_il, attesaDal, correttoDa: v.corretto_da ?? null,
      cantiere: codice ? `${nomeCantiere({ order })} · ${codice}` : nomeCantiere({ order }), committente: { chiave: committente.chiave, nome: committente.nome },
      responsabile: chi(o.assigned_to), inseritoDa: chi(v.inserito_da), controllatoDa: chi(v.controllato_da), userId: v.user_id ?? null,
      persone: [...persone.values()], squadre: [...squadre.values()], ore,
      giorni: giorniFra(v.data, oggi), ritardo: ritardoInserimento(v.data, v.inserito_il), attesa: giorniFra(giornoRoma(attesaDal), oggi),
      anomalie: rendiconto ? [...(senzaPrezzo > 0 ? ["Righe senza prezzo"] : []), ...(!v.righe ? ["Senza righe"] : [])]
        : [...(ore <= 0 ? ["Senza ore"] : []), ...(presenti.some((p) => p.chiave === "n:non indicato") ? ["Persona non indicata"] : [])],
      ...(rendiconto ? { numero: v.numero, righe: v.righe ?? 0, importi: { totale: Number(v.totale) || 0, manodopera: Number(v.manodopera) || 0, materiali: Number(v.materiali) || 0, mezzi: Number(v.mezzi) || 0, senzaPrezzo } } : {}),
    } satisfies Arretrato];
  });
}

export const ETA = {
  "1-7": [1, 7], "8-15": [8, 15], "16-30": [16, 30], "31-60": [31, 60], "61-90": [61, 90], "91-180": [91, 180], "oltre-180": [181, Infinity],
  // Dagli indicatori: tutto ciò che sta oltre la soglia.
  "oltre-30": [31, Infinity], "oltre-90": [91, Infinity],
} as const;
export type Eta = keyof typeof ETA;
export type StatoArretrato = "mai" | "ricontrollo" | "anomalie" | "ritardo";
export type OrdineArretrati = "vecchi" | "recenti" | "attesa" | "committente" | "cantiere" | "persona" | "inserimento" | "modifica" | "importo";
export type GruppoArretrati = "mese" | "committente" | "cantiere" | "persona" | "eta";

export interface FiltriArretrati {
  periodo: string; da: string; a: string; eta: string; stato: string; cantiere: string; committente: string; persona: string; squadra: string;
  autore: string; responsabile: string; verifica: string; q: string; ordine: string; gruppo: string;
}
export const FILTRI_ARRETRATI_VUOTI: FiltriArretrati = { periodo: "", da: "", a: "", eta: "", stato: "", cantiere: "", committente: "", persona: "", squadra: "", autore: "", responsabile: "", verifica: "", q: "", ordine: "", gruppo: "" };
/** Ordine e raggruppamento cambiano come si guarda, non cosa. */
const NON_FILTRANO: ReadonlyArray<keyof FiltriArretrati> = ["ordine", "gruppo"];
export const filtriArretratiAttivi = (f: FiltriArretrati) => (Object.keys(f) as Array<keyof FiltriArretrati>).some((k) => !!f[k] && !NON_FILTRANO.includes(k));

/** Il periodo degli arretrati finisce sempre con l'ultimo mese concluso. `null`: le due date scelte non sono valide. */
export function intervalloArretrati(f: Pick<FiltriArretrati, "periodo" | "da" | "a">, oggi: string): { da?: string; a?: string } | null {
  const corrente = oggi.slice(0, 7), anno = Number(oggi.slice(0, 4));
  const mesi = (da: string, a: string) => ({ da: `${da}-01`, a: giorniDelMese(a).at(-1)! });
  const scorso = spostaMese(corrente, -1);
  const p = f.periodo;
  if (!p) return {};
  if (p === "mese-prima") return mesi(scorso, scorso);
  if (/^ultimi-(3|6|12)$/.test(p)) return mesi(spostaMese(corrente, -Number(p.slice(7))), scorso);
  // A gennaio dell'anno in corso non c'è ancora nessun mese concluso.
  if (p === "anno") return { da: `${anno}-01-01`, a: `${anno}-12-31` };
  if (p === "anno-prima") return { da: `${anno - 1}-01-01`, a: `${anno - 1}-12-31` };
  if (/^a:\d{4}$/.test(p)) return { da: `${p.slice(2)}-01-01`, a: `${p.slice(2)}-12-31` };
  if (p.startsWith("m:") && meseValido(p.slice(2))) return mesi(p.slice(2), p.slice(2));
  if (p === "intervallo") return dataRapportiniValida(f.da) && dataRapportiniValida(f.a) && f.da <= f.a ? { da: f.da, a: f.a } : null;
  return {};
}

const semplice = (s: string) => s.toLocaleLowerCase("it").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export function filtraArretrati(voci: readonly Arretrato[], f: FiltriArretrati, oggi: string): Arretrato[] {
  const tempo = intervalloArretrati(f, oggi);
  if (!tempo) return [];
  const eta = f.eta in ETA ? ETA[f.eta as Eta] : null;
  const parole = semplice(f.q).split(/\s+/).filter(Boolean);
  return voci.filter((v) => {
    if ((tempo.da && v.data < tempo.da) || (tempo.a && v.data > tempo.a)) return false;
    if (eta && (v.giorni < eta[0] || v.giorni > eta[1])) return false;
    if ((f.stato === "mai" || f.stato === "ricontrollo") && v.motivo !== f.stato) return false;
    if (f.stato === "anomalie" && !v.anomalie.length) return false;
    if (f.stato === "ritardo" && v.ritardo === null) return false;
    if (f.cantiere && v.orderId !== f.cantiere) return false;
    if (f.committente && v.committente.chiave !== f.committente) return false;
    if (f.persona && !v.persone.some((p) => p.chiave === f.persona)) return false;
    if (f.squadra && !v.squadre.some((s) => s.chiave === f.squadra)) return false;
    if (f.autore && v.inseritoDa?.chiave !== f.autore) return false;
    if (f.responsabile && v.responsabile?.chiave !== f.responsabile) return false;
    if (f.verifica && v.controllatoDa?.chiave !== f.verifica) return false;
    if (parole.length) {
      const testo = semplice([v.cantiere, v.committente.nome, v.data, v.inseritoDa?.nome, ...v.persone.map((p) => p.nome)].filter(Boolean).join(" "));
      if (!parole.every((p) => testo.includes(p))) return false;
    }
    return true;
  });
}

export function ordinaArretrati(voci: readonly Arretrato[], ordine: string): Arretrato[] {
  const testo = (a: string, b: string) => a.localeCompare(b, "it");
  const vecchi = (a: Arretrato, b: Arretrato) => testo(a.data, b.data) || testo(a.cantiere, b.cantiere) || testo(a.id, b.id);
  const per: Record<string, (a: Arretrato, b: Arretrato) => number> = {
    recenti: (a, b) => testo(b.data, a.data), attesa: (a, b) => Date.parse(a.attesaDal) - Date.parse(b.attesaDal),
    committente: (a, b) => testo(a.committente.nome, b.committente.nome), cantiere: (a, b) => testo(a.cantiere, b.cantiere),
    persona: (a, b) => testo(a.persone[0]?.nome ?? "\uffff", b.persone[0]?.nome ?? "\uffff"),
    inserimento: (a, b) => Date.parse(b.inseritoIl) - Date.parse(a.inseritoIl), modifica: (a, b) => Date.parse(b.attesaDal) - Date.parse(a.attesaDal),
    importo: (a, b) => (b.importi?.totale ?? 0) - (a.importi?.totale ?? 0),
  };
  const primo = per[ordine];
  return [...voci].sort((a, b) => (primo ? primo(a, b) : 0) || vecchi(a, b));
}

export interface IndicatoriArretrati {
  documenti: number; cantieri: number; committenti: number; mesi: number; daRicontrollare: number; piuVecchio: number; oltre30: number; oltre90: number; inRitardo: number;
  ore: number; importi: { totale: number; manodopera: number; materiali: number; mezzi: number; altro: number; senzaPrezzo: number };
}
export function indicatoriArretrati(voci: readonly Arretrato[]): IndicatoriArretrati {
  const n = { daRicontrollare: 0, piuVecchio: 0, oltre30: 0, oltre90: 0, inRitardo: 0, ore: 0 };
  const importi = { totale: 0, manodopera: 0, materiali: 0, mezzi: 0, altro: 0, senzaPrezzo: 0 };
  const cantieri = new Set<string>(), committenti = new Set<string>(), mesi = new Set<string>();
  for (const v of voci) {
    cantieri.add(v.orderId); committenti.add(v.committente.chiave); mesi.add(v.mese);
    if (v.motivo === "ricontrollo") n.daRicontrollare += 1;
    if (v.giorni > 30) n.oltre30 += 1;
    if (v.giorni > 90) n.oltre90 += 1;
    if (v.ritardo !== null) n.inRitardo += 1;
    n.piuVecchio = Math.max(n.piuVecchio, v.giorni);
    n.ore += v.ore;
    if (v.importi) for (const k of ["totale", "manodopera", "materiali", "mezzi", "senzaPrezzo"] as const) importi[k] += v.importi[k];
  }
  const tondo = (x: number) => Math.round(x * 100) / 100;
  importi.altro = importi.totale - importi.manodopera - importi.materiali - importi.mezzi;
  for (const k of Object.keys(importi) as Array<keyof typeof importi>) importi[k] = tondo(importi[k]);
  return { documenti: voci.length, cantieri: cantieri.size, committenti: committenti.size, mesi: mesi.size, ...n, ore: tondo(n.ore), importi };
}

export type Urgenza = "ordinaria" | "media" | "alta" | "molto-alta";
export const urgenzaArretrati = (giorni: number): Urgenza => (giorni > 90 ? "molto-alta" : giorni > 60 ? "alta" : giorni > 30 ? "media" : "ordinaria");

export const FASCE_ETA: ReadonlyArray<{ chiave: string; nome: string; min: number; max: number }> = [
  { chiave: "oltre-90", nome: "Oltre 90 giorni", min: 91, max: Infinity }, { chiave: "61-90", nome: "Da 61 a 90 giorni", min: 61, max: 90 },
  { chiave: "31-60", nome: "Da 31 a 60 giorni", min: 31, max: 60 }, { chiave: "fino-30", nome: "Fino a 30 giorni", min: 0, max: 30 },
];
export interface GruppoDiArretrati { chiave: string; nome: string; voci: Arretrato[] }
/**
 * I gruppi, ognuno con le sue voci nell'ordine ricevuto. Chi lavora in più persone sullo stesso documento compare sotto
 * ciascuna: la somma dei gruppi può superare i documenti, e la pagina lo dice. Un gruppo senza voci non esiste.
 */
export function raggruppaArretrati(voci: readonly Arretrato[], per: GruppoArretrati): GruppoDiArretrati[] {
  const gruppi = new Map<string, GruppoDiArretrati>();
  const metti = (chiave: string, nome: string, v: Arretrato) => {
    const g = gruppi.get(chiave);
    if (g) g.voci.push(v); else gruppi.set(chiave, { chiave, nome, voci: [v] });
  };
  for (const v of voci) {
    if (per === "mese") metti(v.mese, v.mese, v);
    else if (per === "committente") metti(v.committente.chiave, v.committente.nome, v);
    else if (per === "cantiere") metti(v.orderId, v.cantiere, v);
    else if (per === "eta") { const f = FASCE_ETA.find((x) => v.giorni >= x.min && v.giorni <= x.max)!; metti(f.chiave, f.nome, v); }
    else if (v.persone.length) for (const p of v.persone) metti(p.chiave, p.nome, v);
    else metti("", "Nessuna persona indicata", v);
  }
  const elenco = [...gruppi.values()];
  if (per === "mese") return elenco.sort((a, b) => a.chiave.localeCompare(b.chiave));
  if (per === "eta") return FASCE_ETA.map((f) => gruppi.get(f.chiave)).filter((g): g is GruppoDiArretrati => !!g);
  return elenco.sort((a, b) => b.voci.length - a.voci.length || a.nome.localeCompare(b.nome, "it"));
}

/** Le scelte di una tendina con quanti arretrati ha ognuna. */
export function scelteArretrati(voci: readonly Arretrato[], di: (v: Arretrato) => ReadonlyArray<Nome | null>): Array<{ value: string; label: string }> {
  const n = new Map<string, Nome & { quanti: number }>();
  for (const v of voci) for (const x of di(v)) if (x) { const g = n.get(x.chiave); if (g) g.quanti += 1; else n.set(x.chiave, { ...x, quanti: 1 }); }
  return ordinaNomi([...n.values()]).map((x) => ({ value: x.chiave, label: `${x.nome} (${x.quanti})` }));
}

export interface ConteggioMese { chiave: string; totali: number; controllati: number; da_controllare: number; da_ricontrollare: number; riaperto: boolean }
/** Una cifra dopo la virgola: 100% solo quando non resta davvero niente. */
export const percentoControllato = (controllati: number, totali: number) => (!totali ? 0 : controllati === totali ? 100 : Math.min(99.9, Math.round((controllati / totali) * 1000) / 10));
/** Tutti i mesi dell'intervallo, dal più recente: quello senza documenti resta, e non è un mese completato. */
export function mesiDelRiepilogo(conteggi: readonly ConteggioMese[], da: string, a: string): Array<ConteggioMese & { vuoto: boolean }> {
  const per = new Map(conteggi.map((c) => [c.chiave, c]));
  const mesi: Array<ConteggioMese & { vuoto: boolean }> = [];
  for (let m = a.slice(0, 7); m >= da.slice(0, 7); m = spostaMese(m, -1)) {
    const c = per.get(m);
    mesi.push(c ? { ...c, vuoto: false } : { chiave: m, totali: 0, controllati: 0, da_controllare: 0, da_ricontrollare: 0, riaperto: false, vuoto: true });
  }
  return mesi;
}
/** I mesi i cui arretrati sono arrivati tutti a mese finito: solo questi possono essere mesi già completati che riaprono. */
export function mesiForseRiaperti(voci: readonly Arretrato[]): string[] {
  const per = new Map<string, boolean>();
  for (const v of voci) per.set(v.mese, (per.get(v.mese) ?? true) && giornoRoma(v.attesaDal).slice(0, 7) > v.mese);
  return [...per].filter(([, si]) => si).map(([m]) => m).sort().slice(-12);
}
