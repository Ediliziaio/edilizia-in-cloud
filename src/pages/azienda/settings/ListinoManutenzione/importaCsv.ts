/**
 * Importa da CSV le tre parti di Manutenzione. Il formato è quello di «Esporta in CSV» (esportaCsv.ts): il modo più
 * semplice è esportare, cambiare il file in Excel e reimportarlo. Va bene anche un file scritto a mano, con punto e
 * virgola o virgola, intestazioni in qualunque ordine, maiuscole o accenti.
 *
 * Qui solo il piano: cosa è nuovo, cosa si aggiorna, cosa si scarta e perché. Lo esegue useListinoData, dopo che
 * l'utente l'ha visto. Si riconosce per nome (senza badare a maiuscole e spazi): l'impianto e l'intervento dal nome,
 * il prezzo dalla coppia impianto + intervento, come fa il catalogo pronto.
 */
import Papa from "papaparse";
import type { SchedaManutenzione } from "../SettingsTariffe/schede";
import type { CategoriaIntervento, ListinoPrezzo, TipoImpianto, TipoIntervento } from "./types";
import { CATEGORIE_INTERVENTO, IVA_MANUTENZIONE_PCT, IVA_OPTIONS, UNITA_LABEL, UNITA_OPTIONS } from "./constants";

export interface ImpiantoDaFile { nome: string; icona?: string | null; ordine?: number | null; attivo?: boolean }
export interface InterventoDaFile { nome: string; categoria?: CategoriaIntervento; durata_stimata_h?: number | null; attivo?: boolean }
export interface PrezzoDaFile {
  impianto: string;
  intervento: string;
  prezzo_base: number;
  iva_percentuale: number;
  unita: string;
  note?: string | null;
  valido_dal?: string | null;
  valido_al?: string | null;
  attivo?: boolean;
}

export interface PianoImportazione {
  impiantiNuovi: ImpiantoDaFile[];
  impiantiAggiornati: (ImpiantoDaFile & { id: string })[];
  interventiNuovi: InterventoDaFile[];
  interventiAggiornati: (InterventoDaFile & { id: string })[];
  prezziNuovi: PrezzoDaFile[];
  prezziAggiornati: (PrezzoDaFile & { id: string })[];
  /** Riga del file (la prima riga di dati è la 2: la 1 è l'intestazione) e perché non entra. */
  scartate: { riga: number; motivo: string }[];
  /** Il file non si legge proprio (vuoto, colonna obbligatoria mancante): niente da importare. */
  errore?: string;
}

/** Le colonne che servono, scritte come nel file esportato. */
export const COLONNE_IMPORTAZIONE: Record<SchedaManutenzione, string> = {
  impianti: "Nome (obbligatoria), Icona, Ordine, Stato",
  interventi: "Nome (obbligatoria), Categoria, Durata stimata (h), Stato",
  prezzi: "Impianto, Intervento, Prezzo (obbligatorie), Unità, IVA %, Valido dal, Valido al, Note, Stato",
};

export const chiave = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase("it");
/** «Durata stimata (h)» → «duratastimatah», «Unità» → «unita». */
const intestazione = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");

/** Le intestazioni accettate per ogni campo. */
const SINONIMI: Record<string, string[]> = {
  nome: ["nome", "tipo", "descrizione"],
  icona: ["icona"],
  ordine: ["ordine"],
  stato: ["stato", "attivo"],
  categoria: ["categoria"],
  durata: ["duratastimatah", "duratastimata", "durata", "durataore", "ore"],
  impianto: ["impianto", "tipodiimpianto", "tipoimpianto"],
  intervento: ["intervento", "tipodiintervento", "tipointervento"],
  prezzo: ["prezzo", "prezzobase", "prezzosenzaiva", "prezzonetto", "imponibile"],
  iva: ["iva", "ivapercentuale", "aliquota", "aliquotaiva"],
  unita: ["unita", "unitadimisura", "um"],
  dal: ["validodal", "dal"],
  al: ["validoal", "al"],
  note: ["note", "nota"],
};

/** «1.234,56», «1234,5», «1234.5», «€ 120» → numero; vuoto → null; altro → NaN. */
export function numeroDaTesto(v: string | undefined): number | null {
  const t = (v ?? "").replace(/[€\s%]/g, "");
  if (t === "") return null;
  const n = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  return /^-?\d+(\.\d+)?$/.test(n) ? Number(n) : NaN;
}

/** Vuoto → undefined (resta com'è, o attivo se nuovo); «Disattivato», «no», «0»… → false; il resto → true. */
function statoDaTesto(v: string | undefined): boolean | undefined {
  const t = chiave(v ?? "");
  if (t === "") return undefined;
  return !/^(disattiv|non attiv|spent|no$|0$|false$|falso$|archiviat)/.test(t);
}

/** «2026-01-31» o «31/01/2026» → «2026-01-31»; vuoto → null; altro → undefined (data non valida). */
function dataDaTesto(v: string | undefined): string | null | undefined {
  const t = (v ?? "").trim();
  if (t === "") return null;
  let a: number, m: number, g: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const it = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (iso) [a, m, g] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (it) [g, m, a] = [Number(it[1]), Number(it[2]), Number(it[3])];
  else return undefined;
  const d = new Date(Date.UTC(a, m - 1, g));
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== g) return undefined;
  return d.toISOString().slice(0, 10);
}

function categoriaDaTesto(v: string): CategoriaIntervento | undefined {
  const t = chiave(v);
  return CATEGORIE_INTERVENTO.find((c) => c.value === t || chiave(c.label) === t || chiave(c.value.replace(/_/g, " ")) === t)?.value;
}

function unitaDaTesto(v: string): string | undefined {
  const t = chiave(v);
  return UNITA_OPTIONS.find((u) => u === t || chiave(UNITA_LABEL[u]) === t);
}

export function pianoImportazione(
  scheda: SchedaManutenzione,
  testo: string,
  dati: { tipiImpianto: TipoImpianto[]; tipiIntervento: TipoIntervento[]; listino: ListinoPrezzo[] },
  opzioni: { puoCreareTipi: boolean },
): PianoImportazione {
  const piano: PianoImportazione = {
    impiantiNuovi: [], impiantiAggiornati: [], interventiNuovi: [], interventiAggiornati: [],
    prezziNuovi: [], prezziAggiornati: [], scartate: [],
  };
  const letto = Papa.parse<Record<string, string>>(testo.replace(/^\uFEFF/, ""), {
    header: true, skipEmptyLines: "greedy", transformHeader: intestazione,
  });
  const colonne = new Set(letto.meta.fields ?? []);
  const campo = (nome: string) => SINONIMI[nome].find((s) => colonne.has(s));
  const col = Object.fromEntries(Object.keys(SINONIMI).map((k) => [k, campo(k)])) as Record<string, string | undefined>;
  const val = (r: Record<string, string>, k: string) => (col[k] ? (r[col[k]!] ?? "").trim() : "");

  if (letto.data.length === 0) return { ...piano, errore: "Il file è vuoto o non è un CSV." };
  const obbligatorie = scheda === "prezzi" ? ["impianto", "intervento", "prezzo"] : ["nome"];
  const mancanti = obbligatorie.filter((k) => !col[k]);
  if (mancanti.length > 0) {
    return { ...piano, errore: `Manca la colonna ${mancanti.map((k) => `«${k[0].toUpperCase()}${k.slice(1)}»`).join(", ")}. Colonne attese: ${COLONNE_IMPORTAZIONE[scheda]}.` };
  }

  const impPerNome = new Map(dati.tipiImpianto.map((t) => [chiave(t.nome), t]));
  const intPerNome = new Map(dati.tipiIntervento.map((t) => [chiave(t.nome), t]));
  // Una riga ripetuta nel file vale una volta sola: l'ultima.
  const nuoviImp = new Map<string, ImpiantoDaFile>();
  const aggImp = new Map<string, ImpiantoDaFile & { id: string }>();
  const nuoviInt = new Map<string, InterventoDaFile>();
  const aggInt = new Map<string, InterventoDaFile & { id: string }>();
  const nuoviPrezzi = new Map<string, PrezzoDaFile>();
  const aggPrezzi = new Map<string, PrezzoDaFile & { id: string }>();

  letto.data.forEach((r, i) => {
    const riga = i + 2;
    const scarta = (motivo: string) => piano.scartate.push({ riga, motivo });
    const attivo = statoDaTesto(val(r, "stato"));

    if (scheda === "impianti") {
      const nome = val(r, "nome").replace(/\s+/g, " ");
      if (!nome) return scarta("manca il nome");
      const ordine = numeroDaTesto(val(r, "ordine"));
      if (Number.isNaN(ordine)) return scarta(`ordine non valido «${val(r, "ordine")}»`);
      const dato: ImpiantoDaFile = { nome };
      if (col.icona && val(r, "icona")) dato.icona = val(r, "icona");
      if (col.ordine) dato.ordine = ordine == null ? null : Math.round(ordine);
      if (attivo !== undefined) dato.attivo = attivo;
      const esiste = impPerNome.get(chiave(nome));
      if (esiste) aggImp.set(esiste.id, { ...dato, nome: esiste.nome, id: esiste.id });
      else nuoviImp.set(chiave(nome), dato);
      return;
    }

    if (scheda === "interventi") {
      const nome = val(r, "nome").replace(/\s+/g, " ");
      if (!nome) return scarta("manca il nome");
      const dato: InterventoDaFile = { nome };
      if (val(r, "categoria")) {
        const categoria = categoriaDaTesto(val(r, "categoria"));
        if (!categoria) return scarta(`categoria sconosciuta «${val(r, "categoria")}»: ${CATEGORIE_INTERVENTO.map((c) => c.label).join(", ")}`);
        dato.categoria = categoria;
      }
      const durata = numeroDaTesto(val(r, "durata"));
      if (Number.isNaN(durata) || (durata != null && durata < 0)) return scarta(`durata non valida «${val(r, "durata")}»`);
      if (col.durata) dato.durata_stimata_h = durata;
      if (attivo !== undefined) dato.attivo = attivo;
      const esiste = intPerNome.get(chiave(nome));
      if (esiste) aggInt.set(esiste.id, { ...dato, nome: esiste.nome, id: esiste.id });
      else nuoviInt.set(chiave(nome), dato);
      return;
    }

    // Prezzi
    const impianto = val(r, "impianto").replace(/\s+/g, " ");
    const intervento = val(r, "intervento").replace(/\s+/g, " ");
    if (!impianto) return scarta("manca l'impianto");
    if (!intervento) return scarta("manca l'intervento");
    const prezzo = numeroDaTesto(val(r, "prezzo"));
    if (prezzo == null) return scarta("manca il prezzo");
    if (Number.isNaN(prezzo) || prezzo < 0) return scarta(`prezzo non valido «${val(r, "prezzo")}»`);
    const iva = numeroDaTesto(val(r, "iva")) ?? IVA_MANUTENZIONE_PCT;
    if (!(IVA_OPTIONS as readonly number[]).includes(iva)) return scarta(`IVA non valida «${val(r, "iva")}»: ${IVA_OPTIONS.join(", ")}`);
    const unita = val(r, "unita") ? unitaDaTesto(val(r, "unita")) : "intervento";
    if (!unita) return scarta(`unità sconosciuta «${val(r, "unita")}»: ${UNITA_OPTIONS.map((u) => UNITA_LABEL[u]).join(", ")}`);
    const dal = dataDaTesto(val(r, "dal"));
    const al = dataDaTesto(val(r, "al"));
    if (dal === undefined) return scarta(`data «valido dal» non valida «${val(r, "dal")}»`);
    if (al === undefined) return scarta(`data «valido al» non valida «${val(r, "al")}»`);
    if (dal && al && dal > al) return scarta("«valido dal» viene dopo «valido al»");

    const imp = impPerNome.get(chiave(impianto));
    const int = intPerNome.get(chiave(intervento));
    if (!opzioni.puoCreareTipi) {
      if (!imp) return scarta(`l'impianto «${impianto}» non c'è: lo aggiunge l'amministratore`);
      if (!int) return scarta(`l'intervento «${intervento}» non c'è: lo aggiunge l'amministratore`);
    }
    // Chi può crearli si trova anche impianti e interventi nuovi, già attivi.
    if (!imp && !nuoviImp.has(chiave(impianto))) nuoviImp.set(chiave(impianto), { nome: impianto });
    if (!int && !nuoviInt.has(chiave(intervento))) nuoviInt.set(chiave(intervento), { nome: intervento });

    const dato: PrezzoDaFile = {
      impianto: imp?.nome ?? nuoviImp.get(chiave(impianto))!.nome,
      intervento: int?.nome ?? nuoviInt.get(chiave(intervento))!.nome,
      prezzo_base: Math.round(prezzo * 100) / 100,
      iva_percentuale: iva,
      unita,
    };
    if (col.note) dato.note = val(r, "note") || null;
    if (col.dal) dato.valido_dal = dal;
    if (col.al) dato.valido_al = al;
    if (attivo !== undefined) dato.attivo = attivo;
    const esistente = imp && int
      ? dati.listino.find((l) => l.tipo_impianto_id === imp.id && l.tipo_intervento_id === int.id)
      : undefined;
    if (esistente) aggPrezzi.set(esistente.id, { ...dato, id: esistente.id });
    else nuoviPrezzi.set(`${chiave(impianto)}::${chiave(intervento)}`, dato);
  });

  piano.impiantiNuovi = [...nuoviImp.values()];
  piano.impiantiAggiornati = [...aggImp.values()];
  piano.interventiNuovi = [...nuoviInt.values()];
  piano.interventiAggiornati = [...aggInt.values()];
  piano.prezziNuovi = [...nuoviPrezzi.values()];
  piano.prezziAggiornati = [...aggPrezzi.values()];
  return piano;
}

/** Quante righe del database cambiano. */
export function totaleImportazione(p: PianoImportazione): number {
  return p.impiantiNuovi.length + p.impiantiAggiornati.length + p.interventiNuovi.length
    + p.interventiAggiornati.length + p.prezziNuovi.length + p.prezziAggiornati.length;
}
