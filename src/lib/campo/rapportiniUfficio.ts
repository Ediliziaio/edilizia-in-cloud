/**
 * I rapportini che l'ufficio scrive dalla commessa (31/10/2026): uno per giorno,
 * anche più giorni insieme, completi come quelli del cantiere: fasi con
 * l'avanzamento, chi ha lavorato e le ore di ognuno, foto, materiali, mezzi
 * usati, meteo, note. Modulo puro: dalla bozza della finestra a quello che
 * riceve ufficio_crea_rapportini. Le fasi lavorate hanno lo stesso formato del
 * rapportino del cantiere (fasiLavorateDelRapportino), così l'approvazione le
 * tratta allo stesso modo.
 */
import {
  componiValori, componiValoriRiga, mancanti,
  type BloccoStandard, type CampoModulo, type ConfigMateriali, type FaseScelta,
} from "../../../supabase/functions/_shared/moduliCantiere";
import { mancanzaMaterialeInItaliano, mancantiMateriali, rapportinoMaterialUnit } from "./rapportinoMaterials";
import { faseDiAppartenenza } from "./rapportinoFasi";
import { fasiLavorateDelRapportino, type Sottofase } from "@/lib/orders/sottofasi";
import { dettagliViaggio, misureViaggioValide, unitaChilometro, voceTrasporto, type BozzaViaggio } from "./viaggiRapportino";
import { campoArrivo, erroreArrivi, type ArrivoRapportino } from "./arrivoRapportino";

export type StatoSottofaseGiorno = "lavorata" | "finita";

/** I cinque valori del cantiere (campo_rapportini_meteo_check). */
export const METEO = [
  { value: "soleggiato", label: "Sole" }, { value: "nuvoloso", label: "Nuvoloso" }, { value: "pioggia", label: "Pioggia" },
  { value: "neve", label: "Neve" }, { value: "vento", label: "Vento" },
] as const;

/** Chi può comparire nelle presenze: un dipendente (ore e costo) o una ditta (solo presenza). */
export interface PersonaPresenza { chiave: string; nome: string; employee_id?: string; subappaltatore_id?: string }

/** Una voce libera con i suoi prezzi: si salva col rapportino. */
export interface VoceUfficio {
  chiave: string; descrizione: string; quantita: string; unita: string; costo: string; vendita: string;
  viaggio?: BozzaViaggio;
  /** Voce del listino generale (14/11/2026): il database ne rifà prezzo e provenienza al salvataggio. */
  tariffa_id?: string; codice?: string | null; fonte?: string; proposta?: number | null; avviso?: string | null;
}

export interface OreAggregateUfficio { id: string; persone: string; ore: string }
export const HR_DOCUMENTI_RAPPORTINO = "__hr_documenti_rapportino_v1";

export interface GiornoUfficio {
  chiave: string;
  data: string;
  /** Vuoto = chi scrive (l'ufficio). */
  autore: string;
  descrizione: string;
  note: string;
  fasi: string[];
  sottofasi: Record<string, StatoSottofaseGiorno>;
  /** Avanzamento dichiarato per fase, 0-100: se manca resta quello di adesso. */
  percentuali?: Record<string, number>;
  /**
   * Quanto si è fatto oggi di una sottofase col computo (quantità) o senza (percentuale a scatti):
   * stessa griglia del rapportino di cantiere (`SottofasiRapportino`), stesso formato di
   * `fasiLavorateDelRapportino`. Tiene il posto di «Lavorata» quando la sottofase ha una quantità.
   */
  sottofasiAvanzate?: Record<string, { quantita?: number; percentuale?: number }>;
  /** Chiave della persona → ore scritte («7,5»). */
  presenze?: Record<string, string>;
  /**
   * Chi non è a registro (29/11/2026): chiave `n:…` → nome scritto a mano. L'interinale, l'operaio
   * di una ditta, chi passa a dare una mano per un giorno. Le ore stanno in `presenze` come per
   * tutti; il costo no, perché non c'è un'anagrafica da cui prenderlo.
   */
  persone_a_mano?: Record<string, string>;
  ore_aggregate?: OreAggregateUfficio[];
  documenti_origine?: string[];
  /** Mezzo → ore d'uso scritte (vuoto = usato, ore non dette). */
  mezzi?: Record<string, string>;
  arrivo?: ArrivoRapportino[];
  /** Articolo della commessa → quantità scritta. */
  materiali?: Record<string, string>;
  materiali_liberi?: Record<string, { nome: string; unita: string; article_family_id?: string; provenienza?: string }>;
  /** Articolo della commessa → i campi propri di livello `riga_materiale` di quella riga. */
  materiali_campi?: Record<string, Record<string, unknown>>;
  /** Articolo della commessa → la fase a cui appartiene (serve solo con più fasi scelte). */
  materiali_fase?: Record<string, string>;
  foto?: string[];
  meteo?: string;
  /** I campi propri dell'azienda, per chiave. */
  campi?: Record<string, unknown>;
  voci?: VoceUfficio[];
}

/**
 * Commessa dei trasporti (24/11/2026): «TRASPORTI», «TRASPORTI E SMALTIMENTI», «TRASPORTI C/T»…
 * Lì ogni rapportino è un viaggio: parte già con la voce del viaggio (carico, scarico, mezzo, km),
 * invece di lasciare tutto nella descrizione.
 */
export function commessaDeiTrasporti(nome?: string | null): boolean {
  return /(^|[^\p{L}])trasport[oi]([^\p{L}]|$)/iu.test(nome ?? "");
}

/**
 * Rapportino «lavori» o «trasporti» (25/11/2026): la scelta vale su ogni commessa, non solo su quelle
 * chiamate TRASPORTI. Tornando a «lavori» si tolgono solo i viaggi ancora vuoti: quelli già compilati restano.
 */
export type TipoRapportinoUfficio = "lavori" | "trasporti";

export function senzaViaggiVuoti(g: GiornoUfficio): GiornoUfficio {
  if (!g.voci?.length) return g;
  const voci = g.voci.filter((v) => !v.viaggio || Object.values(v.viaggio).some((x) => x?.trim()));
  return voci.length === g.voci.length ? g : { ...g, voci };
}

/** La voce del viaggio da aggiungere: quella del catalogo dell'azienda, se ce n'è una, con i suoi prezzi. */
export function voceViaggioNuova(
  chiave: string,
  catalogo: ReadonlyArray<{ nome: string; unita: string; costo_unitario: number | null; vendita_unitaria: number | null }> = [],
): VoceUfficio {
  const m = catalogo.find((x) => voceTrasporto(x.nome, x.unita));
  const testo = (n: number | null | undefined): string => (n == null ? "" : String(n).replace(".", ","));
  return m
    ? { chiave, descrizione: m.nome, quantita: unitaChilometro(m.unita) ? "" : "1", unita: m.unita, costo: testo(m.costo_unitario), vendita: testo(m.vendita_unitaria), viaggio: {} }
    : { chiave, descrizione: "Trasporto", quantita: "1", unita: "viaggio", costo: "", vendita: "", viaggio: {} };
}

/** «7,5» → 7.5; vuoto o non numero → null. */
export function oreLette(v: string | undefined): number | null {
  if (v == null || !v.trim()) return null;
  const n = Number(v.trim().replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

const piuUno = (d: string) => {
  const [a, m, g] = d.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, g + 1)).toISOString().slice(0, 10);
};

export function giornoVuoto(oggi: string, chiave: string, dopo?: GiornoUfficio): GiornoUfficio {
  // Il giorno dopo il precedente (mai nel futuro), con la stessa persona e le stesse fasi.
  const data = dopo ? (piuUno(dopo.data) > oggi ? oggi : piuUno(dopo.data)) : oggi;
  // Chi c'era e i mezzi si ripetono spesso giorno per giorno: si copiano, le foto no.
  return {
    chiave, data, autore: dopo?.autore ?? "", descrizione: "", note: "", fasi: dopo ? [...dopo.fasi] : [], sottofasi: {},
    presenze: dopo?.presenze ? { ...dopo.presenze } : {}, mezzi: dopo?.mezzi ? { ...dopo.mezzi } : {},
    persone_a_mano: dopo?.persone_a_mano ? { ...dopo.persone_a_mano } : {},
    materiali: {}, foto: [], meteo: dopo?.meteo ?? "", percentuali: {}, sottofasiAvanzate: {},
  };
}

/** Una parte spenta non parte, anche se l'ha letta l'AI da un documento: l'ufficio non la vedrebbe e non potrebbe toglierla. */
export function applicaParti(g: GiornoUfficio, parti: Record<BloccoStandard, boolean>): GiornoUfficio {
  return {
    ...g,
    ...(parti.fasi ? {} : { fasi: [], sottofasi: {}, percentuali: {}, sottofasiAvanzate: {} }),
    ...(parti.mezzi ? {} : { mezzi: {}, arrivo: undefined }),
    ...(parti.materiali ? {} : { materiali: {}, materiali_liberi: undefined, materiali_campi: undefined, materiali_fase: undefined }),
    ...(parti.foto ? {} : { foto: [] }),
  };
}

/** Le fasi scelte in una giornata, per i campi che si compilano una volta per fase. */
export function fasiDelGiorno(g: GiornoUfficio, nomi: ReadonlyMap<string, string>): FaseScelta[] {
  return g.fasi.map((id) => ({ id, nome: nomi.get(id) ?? "" }));
}

/**
 * Le righe di materiale di una giornata dell'ufficio nella forma del cantiere: sia righe libere sia articoli del
 * computo (`order_item_id`), con l'unità dell'articolo e i campi propri della riga.
 */
export function righeMateriali(g: GiornoUfficio, articoli: ReadonlyArray<{ id: string; nome: string; unita: string | null }> = []) {
  return Object.fromEntries(Object.entries(g.materiali ?? {}).map(([id, q]) => {
    const libero = g.materiali_liberi?.[id];
    const a = libero ?? articoli.find((x) => x.id === id);
    return [id, {
      nome: a?.nome || id, quantita: oreLette(q) ?? 0,
      unita: rapportinoMaterialUnit(a?.unita ?? undefined) || undefined,
      orderItemId: libero ? null : id, campi: g.materiali_campi?.[id] ?? {},
      ...(g.materiali_fase?.[id] ? { faseId: g.materiali_fase[id] } : {}),
    }];
  }));
}

/** Cosa manca prima di salvare; vuoto se si può. */
export function erroriGiorni(
  giorni: ReadonlyArray<GiornoUfficio>, oggi: string, campi: CampoModulo[] = [], nomiFasi: ReadonlyMap<string, string> = new Map(),
  materiali: { config?: ConfigMateriali; articoli?: ReadonlyArray<{ id: string; nome: string; unita: string | null }> } = {},
): string[] {
  const errori: string[] = [];
  giorni.forEach((g, i) => {
    const n = giorni.length > 1 ? ` (giorno ${i + 1})` : "";
    if (!g.data) errori.push(`Manca la data${n}.`);
    else if (g.data > oggi) errori.push(`La data non può essere nel futuro${n}.`);
    if (!g.descrizione.trim()) errori.push(`Scrivi cosa si è fatto${n}.`);
    for (const [, ore] of Object.entries(g.presenze ?? {})) {
      const n2 = oreLette(ore);
      if (n2 == null || n2 < 0 || n2 > 24) { errori.push(`Ore da 0 a 24 per ognuno${n}.`); break; }
    }
    // Una persona scritta a mano senza nome non si salva: il database la rifiuterebbe comunque.
    if (Object.keys(g.presenze ?? {}).some((k) => k in (g.persone_a_mano ?? {}) && !g.persone_a_mano![k].trim())) {
      errori.push(`Scrivi il nome di chi ha lavorato${n}.`);
    }
    let presenze = Object.keys(g.presenze ?? {}).length;
    for (const gruppo of g.ore_aggregate ?? []) {
      const persone = Number(gruppo.persone);
      const ore = oreLette(gruppo.ore);
      presenze += persone;
      if (!Number.isInteger(persone) || persone < 1 || persone > 60 || ore == null || ore <= 0 || ore > 24) {
        errori.push(`Indica il numero delle persone e le ore per persona (da 0,01 a 24)${n}.`);
        break;
      }
    }
    if (presenze > 60) errori.push(`Il rapportino contiene più di 60 presenze${n}.`);
    if (g.ore_aggregate?.length && !(g.documenti_origine?.length || g.foto?.length)) {
      errori.push(`Allega il documento originale per le ore senza nominativi${n}.`);
    }
    for (const [, ore] of Object.entries(g.mezzi ?? {})) {
      const n2 = oreLette(ore);
      if (ore.trim() && (n2 == null || n2 < 0 || n2 > 24)) { errori.push(`Ore dei mezzi da 0 a 24${n}.`); break; }
    }
    const erroreViaggio = g.arrivo ? erroreArrivi(g.arrivo) : null;
    if (erroreViaggio) errori.push(`Arrivo in cantiere${n}. ${erroreViaggio}`);
    for (const [id, q] of Object.entries(g.materiali ?? {})) {
      const libero = g.materiali_liberi?.[id];
      if (libero && !libero.unita.trim()) errori.push(`Scegli l'unità di «${libero.nome}»${n}.`);
      const n2 = oreLette(q);
      if (n2 == null || n2 <= 0) { errori.push(`Quantità dei materiali maggiore di zero${n}.`); break; }
    }
    // Le stesse regole del telefono: unità ammesse, quantità e campi propri della riga (la fase di una riga
    // dell'ufficio la decide la sola fase scelta, come in cantiere: faseDiAppartenenza).
    for (const m of mancantiMateriali(righeMateriali(g, materiali.articoli), materiali.config, campi, g.fasi)) {
      errori.push(`Materiali: manca ${mancanzaMaterialeInItaliano(m)}${n}.`);
    }
    if (g.voci?.some((v) => v.viaggio && !misureViaggioValide(v.viaggio))) {
      errori.push(`Controlla i chilometri e le ore dei viaggi${n}.`);
    }
    if (g.voci?.some((v) => (v.viaggio || voceTrasporto(v.descrizione, v.unita)) && (oreLette(v.quantita) ?? 0) <= 0)) {
      errori.push(`Indica una quantità maggiore di zero per ogni viaggio${n}.`);
    }
    for (const m of mancanti(campi, g.campi ?? {}, fasiDelGiorno(g, nomiFasi))) errori.push(`Compila ${m}${n}.`);
  });
  return errori;
}

/** Il carico per ufficio_crea_rapportini. */
export function caricoRapportini(
  giorni: ReadonlyArray<GiornoUfficio>,
  fasi: ReadonlyArray<{ id: string; percentuale: number }>,
  sottofasiDi: ReadonlyMap<string, ReadonlyArray<Pick<Sottofase, "id" | "peso" | "fatta">>>,
  cataloghi: {
    persone?: ReadonlyArray<PersonaPresenza>;
    mezzi?: ReadonlyArray<{ id: string; nome: string }>;
    materiali?: ReadonlyArray<{ id: string; nome: string; unita: string | null }>;
    campi?: CampoModulo[];
    nomiFasi?: ReadonlyMap<string, string>;
  } = {},
) {
  const percentuale = new Map(fasi.map((f) => [f.id, f.percentuale]));
  return giorni.map((g) => {
    const dichiarate = Object.fromEntries(g.fasi.map((id) => [id, g.percentuali?.[id] ?? percentuale.get(id) ?? 0]));
    const finite = Object.entries(g.sottofasi).filter(([, s]) => s === "finita").map(([id]) => id);
    const lavorate = Object.entries(g.sottofasi).filter(([, s]) => s === "lavorata").map(([id]) => id);
    const valori = [
      ...componiValori(cataloghi.campi ?? [], g.campi ?? {}, [], fasiDelGiorno(g, cataloghi.nomiFasi ?? new Map())),
      ...(g.arrivo ? campoArrivo(g.arrivo) : []),
      ...(g.documenti_origine?.length ? [{ chiave: HR_DOCUMENTI_RAPPORTINO, riferimenti: g.documenti_origine }] : []),
    ];
    return {
      data_lavoro: g.data,
      autore: g.autore || null,
      descrizione: g.descrizione.trim(),
      note: g.note.trim() || null,
      fasi_lavorate: fasiLavorateDelRapportino(dichiarate, sottofasiDi, finite, lavorate, g.sottofasiAvanzate ?? {}),
      presenze: [...Object.entries(g.presenze ?? {}).flatMap(([chiave, ore]) => {
        const p = cataloghi.persone?.find((x) => x.chiave === chiave);
        // Chi non è a registro: resta solo il nome scritto a mano (29/11/2026).
        const aMano = g.persone_a_mano?.[chiave]?.trim();
        if (!p && !aMano) return [];
        return [{
          ...(p?.employee_id ? { employee_id: p.employee_id } : {}),
          ...(p?.subappaltatore_id ? { subappaltatore_id: p.subappaltatore_id } : {}),
          nome: p?.nome ?? aMano!, ore: oreLette(ore) ?? 0,
        }];
      }), ...(g.ore_aggregate ?? []).flatMap(gruppo => Array.from(
        { length: Math.min(60, Math.max(0, Number(gruppo.persone) || 0)) },
        () => ({ nome: "Ore da attribuire", ore: oreLette(gruppo.ore) ?? 0, aggregato_id: gruppo.id }),
      ))],
      mezzi_usati: Object.entries(g.mezzi ?? {}).map(([id, ore]) => ({
        mezzo_id: id, nome: cataloghi.mezzi?.find((m) => m.id === id)?.nome ?? "", ...(oreLette(ore) != null ? { ore: oreLette(ore) } : {}),
      })),
      materiali_usati: Object.entries(g.materiali ?? {}).flatMap(([id, q]) => {
        const libero = g.materiali_liberi?.[id];
        const m = libero ?? cataloghi.materiali?.find((x) => x.id === id);
        if (!m) return [];
        const valoriRiga = componiValoriRiga(cataloghi.campi ?? [], g.materiali_campi?.[id] ?? {});
        const fase = faseDiAppartenenza(g.materiali_fase?.[id], g.fasi);
        return [{ nome: m.nome, quantita: oreLette(q) ?? 0, ...(m.unita ? { unita: m.unita } : {}),
          ...(libero ? {} : { order_item_id: id }),
          ...(libero?.article_family_id ? { article_family_id: libero.article_family_id } : {}),
          ...(libero?.provenienza ? { provenienza: libero.provenienza } : {}),
          ...(fase ? { fase_id: fase } : {}),
          ...(valoriRiga.length ? { campi: valoriRiga } : {}) }];
      }),
      foto_urls: g.foto ?? [],
      ...((g.voci ?? []).some((v) => v.descrizione.trim()) ? { voci_libere: (g.voci ?? []).filter((v) => v.descrizione.trim()).map((v) => ({
        descrizione: v.descrizione.trim(), quantita: oreLette(v.quantita) ?? 0, unita: v.unita.trim() || "cad",
        costo_unitario: oreLette(v.costo), vendita_unitaria: oreLette(v.vendita),
        ...(v.tariffa_id ? { tariffa_id: v.tariffa_id } : {}),
        ...(v.viaggio || (voceTrasporto(v.descrizione, v.unita) && unitaChilometro(v.unita))
          ? { viaggio: dettagliViaggio(v.viaggio ?? {}, v.unita, v.quantita) } : {}),
      })) } : {}),
      meteo: g.meteo || null,
      ...(valori.length > 0 ? { campi_extra: valori } : {}),
    };
  });
}

/**
 * Più giorni insieme (31/10/2026): un rapportino per ogni giorno da `dal` ad `al`
 * (mai nel futuro, al massimo 31), con lo stesso lavoro del giorno di partenza —
 * cosa si è fatto, fasi, chi c'era con le ore, mezzi, meteo. Foto e materiali no:
 * sono di quel giorno. I giorni già presenti non si ripetono.
 */
export function giorniDaPeriodo(
  base: GiornoUfficio,
  dal: string,
  al: string,
  oggi: string,
  soloFeriali: boolean,
  giaPresenti: ReadonlyArray<string> = [],
): GiornoUfficio[] {
  if (!dal || !al || dal > al) return [];
  const fine = al > oggi ? oggi : al;
  const out: GiornoUfficio[] = [];
  for (let d = dal; d <= fine && out.length < 31; d = piuUno(d)) {
    const giorno = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (soloFeriali && (giorno === 0 || giorno === 6)) continue;
    if (giaPresenti.includes(d)) continue;
    out.push({
      ...base, chiave: `p-${d}`, data: d, sottofasi: {},
      presenze: { ...(base.presenze ?? {}) }, mezzi: { ...(base.mezzi ?? {}) }, percentuali: { ...(base.percentuali ?? {}) },
      persone_a_mano: { ...(base.persone_a_mano ?? {}) },
      fasi: [...base.fasi], foto: [], documenti_origine: [], ore_aggregate: [],
      materiali: {}, materiali_liberi: undefined, materiali_campi: undefined, materiali_fase: undefined, campi: {}, arrivo: undefined,
      voci: base.voci?.filter((v) => !v.viaggio && !voceTrasporto(v.descrizione, v.unita)),
    });
  }
  return out;
}

/** Un rapportino letto dai documenti (ai-rapportini-da-documento), già sugli id della commessa. */
export interface RapportinoLetto {
  data: string;
  descrizione: string;
  fasi: string[];
  persone: Array<{ employee_id: string | null; nome: string; ore: number }>;
  aggregati?: Array<{ persone: number; ore_per_persona: number }>;
  mezzi: Array<{ mezzo_id: string; ore: number | null }>;
  materiali: Array<{ order_item_id: string | null; nome: string; quantita: number }>;
  meteo: string | null;
  note: string | null;
}

const virgola = (n: number) => String(n).replace(".", ",");

/**
 * Dal rapportino letto al giorno del popup, da controllare. Chi il documento
 * nomina ma l'azienda non ha tra i dipendenti conserva nome e ore senza un ID.
 * Con inserimento libero attivo anche i materiali non censiti diventano righe da verificare.
 */
export function giornoDaLetto(r: RapportinoLetto, chiave: string, ammetteLiberi = false): GiornoUfficio {
  const sconosciuti = r.persone.filter(p => !p.employee_id);
  const aMano = sconosciuti.map((p, index) => ({ ...p, id: `n:${chiave}-${index}` }));
  const liberi = r.materiali.filter(m => !m.order_item_id);
  const righeLibere = ammetteLiberi ? liberi.map((m, i) => ({ ...m, id: `libero_${chiave}_${i}` })) : [];
  const altriMateriali = ammetteLiberi ? [] : liberi.map((m) => `${m.nome} ${virgola(m.quantita)}`);
  const note = [
    r.note,
    sconosciuti.length ? `Persone da verificare: ${sconosciuti.map(p => `${p.nome} ${virgola(p.ore)} h`).join(", ")}` : null,
    altriMateriali.length ? `Materiali non in commessa: ${altriMateriali.join(", ")}` : null,
  ].filter(Boolean).join(" · ");
  return {
    chiave, data: r.data, autore: "", descrizione: r.descrizione, note, fasi: [...r.fasi], sottofasi: {}, percentuali: {},
    presenze: Object.fromEntries([
      ...r.persone.filter(p => p.employee_id).map(p => [`e:${p.employee_id}`, virgola(p.ore)]),
      ...aMano.map(p => [p.id, virgola(p.ore)]),
    ]),
    ...(aMano.length ? { persone_a_mano: Object.fromEntries(aMano.map(p => [p.id,p.nome])) } : {}),
    mezzi: Object.fromEntries(r.mezzi.map((m) => [m.mezzo_id, m.ore == null ? "" : virgola(m.ore)])),
    materiali: Object.fromEntries([
      ...r.materiali.filter(m => m.order_item_id).map(m => [m.order_item_id!, virgola(m.quantita)]),
      ...righeLibere.map(m => [m.id, virgola(m.quantita)]),
    ]),
    ...(righeLibere.length ? { materiali_liberi: Object.fromEntries(righeLibere.map(m => [m.id, { nome: m.nome, unita: "" }])) } : {}),
    foto: [], meteo: r.meteo ?? "",
    ...(r.aggregati?.length ? { ore_aggregate: r.aggregati.map((a, index) => ({ id: `${chiave}-${index}`, persone: String(a.persone), ore: virgola(a.ore_per_persona) })) } : {}),
  };
}
