/**
 * Un computo o un preventivo diventa le fasi di una commessa che esiste già (14/11/2026).
 *
 * Ogni capitolo è una fase, ogni riga una sottofase con quantità, unità e importo: è quello che
 * i SAL leggono. Le righe arrivano da un file (Excel, PriMus, PDF…), da un computo del gestionale
 * o da un preventivo; qui si raggruppano e si dice quali fasi la commessa ha già. Le scrive la
 * funzione del database `commessa_importa_fasi`, che salta da sola le fasi e le righe già presenti
 * e rifiuta gli importi oltre contratto e varianti (22/12/2026): qui nessun controllo doppio.
 * Le detrazioni passano col segno meno e riducono la loro fase.
 */
import { arrotondaDecimale, ePercentuale, calcolaVoce, voceVuota, type VoceEditor } from "@/lib/computo/editorNativo";
import { conAvvisi, type VoceImportata } from "@/lib/computo/importaVoci";

export interface RigaDaImportare {
  capitolo: string;
  descrizione: string;
  unita: string;
  quantita: number;
  /** Negativo per una detrazione. */
  importo: number;
  /** Da dove viene: con questi lo stesso documento non entra due volte, neanche a fasi rinominate. */
  documento?: string;
  riga?: string;
}

/** Il documento scelto: un computo si riconosce riga per riga, il resto dal contenuto. */
export interface DocumentoOrigine { tipo: string; id?: string }

export interface FaseDaImportare {
  nome: string;
  voci: Array<Pick<RigaDaImportare, "descrizione" | "unita" | "quantita" | "importo" | "documento" | "riga">>;
  /** Somma degli importi delle righe: il venduto della fase. */
  importo: number;
  /** La commessa ha già una fase con questo nome: si salta. */
  presente: boolean;
}

export const CAPITOLO_SENZA_NOME = "Lavorazioni";

const normalizza = (t: string) => t.trim().replace(/\s+/g, " ").toLowerCase();
const tondo = (n: number) => arrotondaDecimale(n);

/** L'importo della voce: quello scritto nel documento finché quantità, prezzo e unità non si toccano. */
function importoVoce(v: VoceEditor & Pick<Partial<VoceImportata>, "valoriDocumento">): { quantita: number; importo: number } {
  const { quantita, prezzo, importo } = calcolaVoce(v);
  const d = v.valoriDocumento;
  const intatta = d?.importo != null && d.quantita != null && quantita != null && prezzo === d.prezzo
    && Math.abs(quantita) === Math.abs(d.quantita) && v.unita.trim() === d.unita.trim();
  const valore = intatta ? Math.abs(d!.importo!) * Math.sign(importo || d!.importo!) : importo ?? 0;
  return { quantita: Math.abs(quantita ?? 0), importo: tondo(v.detrazione ? -Math.abs(valore) : valore) };
}

/**
 * Le righe di un computo (file letto o computo del gestionale). Le righe senza descrizione restano
 * fuori; le detrazioni entrano col segno meno.
 * Solo il computo del gestionale ha righe con un id che resta: un preventivo le ricrea a ogni
 * salvataggio e un file non ne ha, quindi il database le riconosce dal contenuto.
 */
export function righeDaVociComputo(voci: readonly (VoceEditor & Partial<Pick<VoceImportata, "origine" | "valoriDocumento">>)[], fonte?: DocumentoOrigine): RigaDaImportare[] {
  const righe: RigaDaImportare[] = [];
  for (const v of voci) {
    if (!v.descrizione.trim()) continue;
    const documento = fonte?.id ? `${fonte.tipo}:${fonte.id}` : v.origine ? `file:${v.origine}` : undefined;
    righe.push({
      capitolo: (v.capitolo || "").trim() || CAPITOLO_SENZA_NOME,
      descrizione: v.descrizione.trim(),
      unita: (v.unita || "").trim(),
      ...importoVoce(v),
      ...(documento ? { documento } : {}),
      ...(fonte?.id && fonte.tipo === "computo" ? { riga: v.id } : {}),
    });
  }
  return righe;
}

export interface RigaPreventivo {
  name: string | null;
  description: string | null;
  quantity: number | null;
  unit_of_measure: string | null;
  line_total: number | null;
  unit_price?: number | null;
  is_optional?: boolean | null;
  custom_field_values?: unknown;
}

/** Le righe di un preventivo: il capitolo se è nato da un computo, altrimenti il titolo del preventivo. */
export function righeDaPreventivo(righe: readonly RigaPreventivo[], titolo: string): RigaDaImportare[] {
  const fuori: RigaDaImportare[] = [];
  for (const r of righe) {
    if (r.is_optional) continue;
    const descrizione = (r.name || r.description || "").trim();
    if (!descrizione) continue;
    const cf = r.custom_field_values as { computo?: { capitolo?: unknown } } | null | undefined;
    const capitolo = typeof cf?.computo?.capitolo === "string" && cf.computo.capitolo.trim() ? cf.computo.capitolo.trim() : titolo;
    fuori.push({
      capitolo,
      descrizione,
      unita: (r.unit_of_measure || "").trim(),
      quantita: Math.abs(Number(r.quantity) || 0),
      importo: Number(r.line_total) || 0,
    });
  }
  return fuori;
}

/** Una fase per capitolo, nell'ordine in cui compaiono; segna quelle che la commessa ha già. */
export function fasiDaRighe(righe: readonly RigaDaImportare[], fasiEsistenti: readonly string[]): FaseDaImportare[] {
  const esistenti = new Set(fasiEsistenti.map(normalizza));
  const perNome = new Map<string, FaseDaImportare>();
  for (const r of righe) {
    const chiave = normalizza(r.capitolo);
    let f = perNome.get(chiave);
    if (!f) {
      f = { nome: r.capitolo.slice(0, 160), voci: [], importo: 0, presente: esistenti.has(chiave) };
      perNome.set(chiave, f);
    }
    f.voci.push({ descrizione: r.descrizione, unita: r.unita, quantita: r.quantita, importo: tondo(r.importo),
      ...(r.documento ? { documento: r.documento } : {}), ...(r.riga ? { riga: r.riga } : {}) });
    f.importo = tondo(f.importo + r.importo);
  }
  return [...perNome.values()];
}

/**
 * Quello che parte verso il database: le fasi scelte. Partono anche quelle che la commessa ha già:
 * le salta il database, che così sa distinguere due righe uguali di capitoli diversi. Oltre il
 * massimo si ferma tutto col messaggio, invece di perdere in silenzio le fasi in fondo.
 */
export function fasiPerIlDatabase(fasi: readonly FaseDaImportare[], scelte: ReadonlySet<string>) {
  return fasi
    .filter((f) => scelte.has(f.nome))
    .map((f) => ({ nome: f.nome, voci: f.voci }));
}

/** Un numero come lo scrive l'editor del computo: virgola italiana, niente zeri inutili. */
const testoNumero = (n: number) => arrotondaDecimale(n, 4).toString().replace(".", ",");

/**
 * Le righe di un preventivo come voci da rivedere (14/11/2026): così un preventivo del gestionale
 * passa dalla stessa schermata di scelta di un file, voce per voce e per capitolo. Le righe
 * opzionali restano fuori; il prezzo è quello unitario, o il totale diviso per la quantità quando
 * manca o quando la riga ha uno sconto. L'importo resta quello della riga del preventivo. Una riga
 * negativa è una detrazione.
 */
export function vociDaPreventivo(righe: readonly RigaPreventivo[], titolo: string): VoceImportata[] {
  const fuori: VoceImportata[] = [];
  for (const r of righe) {
    if (r.is_optional) continue;
    const descrizione = [r.name, r.description].map((t) => (t || "").trim()).filter(Boolean)
      .filter((t, i, a) => a.indexOf(t) === i).join("\n");
    if (!descrizione) continue;
    const cf = r.custom_field_values as { computo?: { capitolo?: unknown } } | null | undefined;
    const capitolo = typeof cf?.computo?.capitolo === "string" && cf.computo.capitolo.trim() ? cf.computo.capitolo.trim() : titolo;
    const q = Number(r.quantity ?? 1);
    const quantita = Math.abs(q);
    const prezzo = Number(r.unit_price ?? 0);
    const totale = Number(r.line_total ?? prezzo * q);
    const detrazione = totale < 0;
    const unita = (r.unit_of_measure || "").trim();
    // quote_items moltiplica direttamente. L'editor divide la base percentuale per 100.
    const netto = quantita === 0 || tondo(Math.abs(prezzo) * quantita) === tondo(Math.abs(totale))
      ? Math.abs(prezzo) : Math.abs(totale) / quantita;
    const unitario = ePercentuale(unita) ? netto * 100 : netto;
    const v = { ...voceVuota(), capitolo, descrizione, unita, quantita: testoNumero(quantita), prezzo: testoNumero(unitario), detrazione };
    const letti = calcolaVoce(v);
    fuori.push({ ...conAvvisi(v, titolo), valoriDocumento: { quantita: letti.quantita, prezzo: letti.prezzo, unita: v.unita, importo: tondo(totale) } });
  }
  return fuori;
}

/** Un documento del gestionale da cui importare: computo o preventivo, in un elenco solo. */
export interface DocumentoGestionale {
  id: string;
  tipo: "computo" | "preventivo";
  titolo: string;
  cliente: string;
  numero: string | null;
  stato: string | null;
  voci: number | null;
  totale: number | null;
  aggiornato: string | null;
}

/** Cerca in titolo, cliente e numero; i più recenti prima. */
export function filtraDocumenti(docs: readonly DocumentoGestionale[], testo: string, tipo: "tutti" | DocumentoGestionale["tipo"]): DocumentoGestionale[] {
  const parole = testo.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return docs
    .filter((d) => tipo === "tutti" || d.tipo === tipo)
    .filter((d) => { const t = `${d.titolo} ${d.cliente} ${d.numero ?? ""}`.toLowerCase(); return parole.every((p) => t.includes(p)); })
    .sort((a, b) => (b.aggiornato ?? "").localeCompare(a.aggiornato ?? ""));
}
