/** Operational PDF only: never copy payroll, GPS or costing snapshots into it. */
import { leggiValori, type ValoreCampo } from "../_shared/moduliCantiere.ts";

export type RecordData = Record<string, unknown>;
export const record = (value: unknown): RecordData => value && typeof value === "object" && !Array.isArray(value) ? value as RecordData : {};
export const rows = (value: unknown): RecordData[] => Array.isArray(value) ? value.map(record) : [];
export const text = (value: unknown): string => typeof value === "string" ? value.trim() : "";
export function number(value: unknown): number | null {
  if ((typeof value !== "number" && typeof value !== "string") || (typeof value === "string" && !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
export function hours(value: unknown): string {
  const n = number(value);
  if (n === null) return "Non indicate";
  const minutes = Math.round(n * 60);
  return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, "0")} min` : ""}`;
}
export function percentage(value: unknown): string {
  const n = number(value);
  return n !== null && n <= 100 ? `${n.toLocaleString("it-IT")}%` : "Non rilevato";
}
export function timestamp(value: unknown): string {
  const date = new Date(text(value));
  return Number.isNaN(date.getTime()) ? "Non disponibile" : date.toLocaleString("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" });
}
export function dayLabel(value: unknown): string {
  const date = new Date(`${text(value)}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? "Non disponibile" : date.toLocaleDateString("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "long", year: "numeric" });
}
/** Calendar boundaries in Rome, including DST. No dependence on server timezone. */
export function dayBounds(day: string): { start: string; end: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const midnight = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return null;
  const atRomeMidnight = (utc: number) => {
    let guess = utc;
    for (let i = 0; i < 3; i++) {
      const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(guess));
      const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
      const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
      guess += utc - local;
    }
    return new Date(guess).toISOString();
  };
  return { start: atRomeMidnight(midnight), end: atRomeMidnight(midnight + 86400000) };
}
export interface PdfContext {
  report: RecordData;
  company: RecordData;
  branding: { primaryColor?: string; secondaryColor?: string | null; logoUrl?: string; platformName?: string; hidePoweredBy?: boolean };
  phases: RecordData[];
  punches: RecordData[];
  warnings: string[];
  revision: string;
  generatedAt: string;
  modelloPdf?: import("../_shared/modelliPdfOperativi.ts").ModelloPdf;
  /** Sottofasi della commessa (id → nome e unità), per dire cosa è avanzato quel giorno. */
  subphases?: ReadonlyMap<string, SottofaseNota>;
  /** Quanto prevede il computo di ogni materiale della commessa, per chiaveMateriale(). */
  materiali?: ReadonlyMap<string, MaterialeNota>;
  /** Voci del viaggio (24/11/2026): solo luoghi, mezzo, DDT, km e ore — i prezzi non vanno nel PDF. */
  viaggi?: RecordData[];
}

/** Una riga della tabella «Viaggi»: «—» dove manca un dato, i km e le ore all'italiana. */
export function rigaViaggio(v: RecordData): [string, string, string, string, string] {
  const d = record(v.viaggio);
  const n = (x: unknown): string => { const k = number(x); return k == null ? "" : k.toLocaleString("it-IT", { maximumFractionDigits: 1 }); };
  const ore = [n(d.oreUomo) && `${n(d.oreUomo)} h uomo`, n(d.oreMezzo) && `${n(d.oreMezzo)} h mezzo`].filter(Boolean).join(", ");
  return [
    [text(d.carico) || "—", text(d.scarico) || "—"].join(" → "),
    text(d.mezzo) || "—",
    text(d.ddt) || "—",
    n(d.km) || "—",
    ore || "—",
  ];
}
export function reportSummary(report: RecordData) {
  const crew = rows(report.presenze);
  const own = number(report.ore_lavorate);
  const extra = number(report.ore_straordinario);
  const crewHours = crew.map(p => number(p.ore));
  // The existing DB contract REPLACES author hours with presenze. Never add both.
  const total = crew.length
    ? crewHours.every(h => h !== null) ? crewHours.reduce<number>((sum, h) => sum + (h ?? 0), 0) : null
    : own === null ? null : own + (extra ?? 0);
  const status = text(report.stato) || (report.approvato === true ? "approvato" : "inviato");
  return {
    crew, total, own, extra,
    status,
    statusLabel: ({ bozza: "BOZZA", inviato: "DA APPROVARE", approvato: "APPROVATO", rifiutato: "RIFIUTATO" } as Record<string, string>)[status] || "STATO NON DISPONIBILE",
    author: [text(record(report.autore).first_name), text(record(report.autore).last_name)].filter(Boolean).join(" ") || "Compilatore non disponibile",
    authorRole: report.role_type === "subcontractor" ? "Subappaltatore" : report.role_type === "employee" ? "Personale interno" : "Ruolo non disponibile",
  };
}
/**
 * Chi ha fatto il rapportino e a che ora: è la firma del giornaliero, la registra l'app all'invio.
 * La firma del cliente sta solo nel rapporto di fine lavori (il collaudo).
 */
type Traduttore = (testo: string, valori?: Readonly<Record<string, string | number>>) => string;
const italiano: Traduttore = (testo, valori) =>
  valori ? testo.replace(/\{(\w+)\}/g, (tutto, nome: string) => (nome in valori ? String(valori[nome]) : tutto)) : testo;

/**
 * «Compilato da Mario Rossi il 21/11/26 alle 17:00». Il PDF la usa così com'è (italiano). L'area operai passa la
 * traduzione della lingua dell'operaio (`t`) e il suo formato di data (`locale`): le frasi restano le stesse chiavi.
 */
export function compilatoDa(report: RecordData, t: Traduttore = italiano, locale = "it-IT"): string {
  const quando = new Date(text(report.created_at));
  if (!text(report.created_at) || Number.isNaN(quando.getTime())) return "";
  const data = quando.toLocaleDateString(locale, { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "2-digit" });
  const ora = quando.toLocaleTimeString(locale, { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });
  const autore = record(report.autore);
  const nome = [text(autore.first_name), text(autore.last_name)].filter(Boolean).join(" ") || t("persona non indicata");
  const inserito = text(report.inserito_da);
  const valori = { nome, inserito, data, ora };
  return !text(report.ufficio_created_by) ? t("Compilato da {nome} il {data} alle {ora}", valori)
    : inserito ? t("Inserito da {inserito} (ufficio) per {nome} il {data} alle {ora}", valori)
    : t("Inserito dall'ufficio per {nome} il {data} alle {ora}", valori);
}

/** Recognize only this tenant's storage assets, not arbitrary network URLs. */
export function reportAsset(value: string, companyId: string, supabaseUrl: string): { bucket: string; path: string } | null {
  try {
    let ref = value;
    if (/^https?:\/\//i.test(value)) {
      const url = new URL(value);
      if (url.origin !== new URL(supabaseUrl).origin) return null;
      const match = url.pathname.match(/^\/storage\/v1\/object\/(?:public|sign|authenticated)\/(.+)$/);
      if (!match) return null;
      ref = decodeURIComponent(match[1]);
    }
    const [bucket, ...parts] = ref.split("/");
    if (!["campo-rapportini", "campo-firme", "foto-cantiere"].includes(bucket) || parts[0] !== companyId || parts.length < 2 || parts.some(p => !p || p === "." || p === ".." || p.includes("\\"))) return null;
    return { bucket, path: parts.join("/") };
  } catch { return null; }
}

// ── Blocchi del documento ──────────────────────────────────────────────────────────────────────

export interface MaterialeBlocco {
  nome: string; quantita: string; unita: string; origine: string;
  /** «di 300» quando il computo prevede una quantità: vuoto se non c'è niente con cui confrontarsi. */
  su: string;
  /** I campi propri che l'azienda chiede su ogni riga di materiale: escono secondo il loro `stampa`. */
  campi: ValoreCampo[];
}
export interface FaseBlocco {
  id: string;
  nome: string;
  /** Avanzamento dichiarato 0-100, null se il rapportino non lo riporta. */
  percentuale: number | null;
  ore: number | null;
  materiali: MaterialeBlocco[];
  foto: string[];
  /** I campi propri dell'azienda compilati per questa fase. */
  campi: ValoreCampo[];
  /** Le sottofasi toccate quel giorno: fatta, avanzata di quanto, o solo lavorata (15/11/2026). */
  sottofasi: { nome: string; esito: string; fatta: boolean }[];
}

/** Nome, unità e quantità a contratto di una sottofase, letti dalla commessa. */
export interface SottofaseNota { nome: string; unita?: string | null; position?: number | null; quantita?: number | null }

const quantitaIt = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });

/** Quanto ne prevede il computo di un materiale, letto dalla commessa (`order_items`). */
export interface MaterialeNota { nome?: string; quantita?: number | null; unita?: string | null }

/**
 * L'identità di un materiale dichiarato in un rapportino. Vale sia per sommare quanto se n'è usato
 * sia per ritrovare il previsto: le due parti devono incontrarsi sulla STESSA chiave, o il conto non
 * si fa. L'id della riga di computo vince sull'articolo di magazzino, che vince sul nome; il
 * materiale libero, che identità non ha, resta identificato dal nome normalizzato.
 */
export function chiaveMateriale(m: { order_item_id?: unknown; stock_item_id?: unknown; id?: unknown; name?: unknown; nome?: unknown; descrizione?: unknown }): string | null {
  const voce = text(m.order_item_id) || text(m.id);
  if (voce) return `voce:${voce}`;
  const magazzino = text(m.stock_item_id);
  if (magazzino) return `magazzino:${magazzino}`;
  const nome = (text(m.name) || text(m.nome) || text(m.descrizione)).toLowerCase();
  return nome ? `nome:${nome}` : null;
}
/** `sottofasi_fatte`, `sottofasi_avanzate` [{id, quantita?, percentuale?}] e `sottofasi_lavorate` di una voce del rapportino. */
export function sottofasiDellaVoce(v: RecordData, nomi: ReadonlyMap<string, SottofaseNota>): FaseBlocco["sottofasi"] {
  const ids = (x: unknown) => (Array.isArray(x) ? x : []).map(i => text(i)).filter(Boolean);
  const fatte = new Set(ids(v.sottofasi_fatte));
  const avanzate = new Map(rows(v.sottofasi_avanzate).map(a => [text(a.id), a] as const).filter(([id]) => !!id));
  const tutte = [...new Set([...fatte, ...avanzate.keys(), ...ids(v.sottofasi_lavorate)])];
  return tutte
    .map(id => {
      const n = nomi.get(id);
      const a = avanzate.get(id);
      const q = a ? number(a.quantita) : null, pct = a ? number(a.percentuale) : null;
      // La stessa lingua del verbale SAL: «6 di 26 cad», non «+6 cad». Il numero da solo non dice se si sta
      // sforando; con la quantità a contratto accanto sì, e chi legge il rapportino vede quello che vede sul SAL.
      const su = n?.quantita != null && n.quantita > 0 ? ` di ${quantitaIt(n.quantita)}` : "";
      const unita = n?.unita ? ` ${n.unita}` : "";
      const avanzo = q != null && q > 0 ? `${quantitaIt(q)}${su}${unita}` : pct != null && pct > 0 ? `${quantitaIt(pct)}%` : "";
      const esito = fatte.has(id) ? (avanzo ? `${avanzo} · finita` : "finita") : avanzo ? avanzo : "lavorata";
      return { nome: n?.nome || "Sottofase non più presente", esito, fatta: fatte.has(id), ordine: n?.position ?? 9999 };
    })
    .sort((x, y) => x.ordine - y.ordine)
    .map(({ nome, esito, fatta }) => ({ nome, esito, fatta }));
}

const originiMateriale = (m: RecordData) => m.da_furgone === true ? "Dal furgone" : m.order_item_id ? "Articolo commessa" : "Dichiarato";
function materiale(m: RecordData, previsti: ReadonlyMap<string, MaterialeNota>): MaterialeBlocco {
  const nota = previsti.get(chiaveMateriale(m) ?? "");
  // La stessa lingua delle lavorazioni e del verbale SAL: «20 di 300 sacchi», non «20 sacchi». Il numero
  // da solo non dice se si è a metà o se si è già sforato. Dove il previsto non c'è — materiale libero,
  // consegna senza riga di computo — resta il dichiarato, com'era.
  //
  // E si confronta solo ciò che è misurato nella STESSA unità: «17 pezzi di 1 a corpo» non è un
  // confronto, è un numero accanto a un altro. Dove le unità divergono il previsto non si scrive:
  // meglio il dichiarato nudo che un paragone che non vuol dire niente.
  const unitaDichiarata = (text(m.unita) || text(m.unita_misura)).trim().toLowerCase();
  const unitaPrevista = text(nota?.unita).trim().toLowerCase();
  const confrontabili = !unitaDichiarata || !unitaPrevista || unitaDichiarata === unitaPrevista;
  const previsto = confrontabili ? nota?.quantita : null;
  return {
    // I rapportini da WhatsApp salvano `descrizione` e `unita_misura`.
    nome: text(m.nome) || text(m.descrizione) || "Non specificato",
    quantita: number(m.quantita)?.toLocaleString("it-IT") ?? "-",
    su: previsto != null && previsto > 0 ? `di ${quantitaIt(previsto)}` : "",
    unita: text(m.unita) || text(m.unita_misura) || text(nota?.unita) || "-",
    origine: originiMateriale(m),
    campi: leggiValori(m.campi),
  };
}

/**
 * Il rapportino letto a blocchi: una scheda per ogni fase su cui si è lavorato, con i suoi
 * materiali e le sue foto, e in coda quello che non è legato a nessuna fase.
 *
 * I collegamenti stanno dentro i dati già salvati: `fasi_lavorate[].foto` (indirizzi, sottoinsieme di
 * `foto_urls`) e `materiali_usati[].fase_id`. Un rapportino senza collegamenti (vocale, WhatsApp,
 * storico) ha le fasi senza materiali né foto, e tutto il resto nelle liste generali: com'era.
 */
export function bloccoFasi(report: RecordData, nomiFasi: ReadonlyMap<string, string>, nomiSottofasi: ReadonlyMap<string, SottofaseNota> = new Map(), previstiMateriali: ReadonlyMap<string, MaterialeNota> = new Map()) {
  const voci = rows(report.fasi_lavorate);
  const idsFasi = new Set(voci.map(v => text(v.phase_id)).filter(Boolean));
  const tutteLeFoto = Array.isArray(report.foto_urls) ? report.foto_urls.filter((u): u is string => typeof u === "string" && !!u) : [];
  const usate = new Set<string>();
  const materialiTutti = rows(report.materiali_usati);
  const assegnati = new Set<number>();
  const valori = leggiValori(report.campi_extra);

  const fasi: FaseBlocco[] = voci.map((v, indice) => {
    const id = text(v.phase_id) || `senza-id-${indice}`;
    const percentuale = number(v.percentuale);
    const foto = (Array.isArray(v.foto) ? v.foto : []).filter((u): u is string => typeof u === "string" && !!u && tutteLeFoto.includes(u) && !usate.has(u));
    foto.forEach(u => usate.add(u));
    const materiali: MaterialeBlocco[] = [];
    materialiTutti.forEach((m, i) => {
      if (text(m.fase_id) && text(m.fase_id) === text(v.phase_id) && !assegnati.has(i)) { assegnati.add(i); materiali.push(materiale(m, previstiMateriali)); }
    });
    return {
      id,
      nome: text(v.nome) || text(v.name) || nomiFasi.get(text(v.phase_id)) || "Lavorazione non identificata",
      // 0 è il valore di partenza del modulo, non un avanzamento: «0% in corso» con la barra vuota non diceva niente (15/11/2026).
      percentuale: percentuale !== null && percentuale > 0 && percentuale <= 100 ? percentuale : null,
      // Zero ore non sono ore dichiarate: «0 h dichiarate» sulla scheda non diceva niente (10/11/2026).
      ore: number(v.ore) || null,
      materiali,
      foto,
      campi: valori.filter(c => !!c.phase_id && c.phase_id === text(v.phase_id)),
      sottofasi: sottofasiDellaVoce(v, nomiSottofasi),
    };
  });
  // Un materiale legato a una fase che il rapportino non elenca (fase cancellata o non dichiarata) resta tra gli altri.
  const altriMateriali = materialiTutti.filter((m, i) => !assegnati.has(i) && !(text(m.fase_id) && idsFasi.has(text(m.fase_id)))).map(m => materiale(m, previstiMateriali));
  return {
    fasi,
    altriMateriali,
    // Una fase che il rapportino non elenca più: il valore non si perde e porta con sé il nome salvato.
    altriCampi: valori.filter(c => !c.phase_id || !idsFasi.has(c.phase_id)),
    altreFoto: tutteLeFoto.filter(u => !usate.has(u)),
    totaleMateriali: materialiTutti.length,
    totaleFoto: tutteLeFoto.length,
  };
}

/** Bianco o inchiostro, quello che si legge meglio sul colore dato (contrasto WCAG). */
export function inchiostroSu(hex: number): "white" | "ink" {
  const canale = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const luminanza = 0.2126 * canale((hex >> 16) & 255) + 0.7152 * canale((hex >> 8) & 255) + 0.0722 * canale(hex & 255);
  // Contrasto col bianco: 1.05 / (L + 0.05); con l'inchiostro scuro (L ≈ 0.02): (L + 0.05) / 0.07.
  return 1.05 / (luminanza + 0.05) >= (luminanza + 0.05) / 0.07 ? "white" : "ink";
}

/** Ora italiana «07:30» di un istante. */
export function oraBreve(value: unknown): string {
  const date = new Date(text(value));
  return Number.isNaN(date.getTime()) ? "--:--" : date.toLocaleTimeString("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });
}

/** Ore come si dicono in cantiere: «8 h», «7 h 30». */
export function oreBrevi(value: unknown): string {
  const n = number(value);
  if (n === null) return "-";
  const minuti = Math.round(n * 60);
  return `${Math.floor(minuti / 60)} h${minuti % 60 ? ` ${String(minuti % 60).padStart(2, "0")}` : ""}`;
}
