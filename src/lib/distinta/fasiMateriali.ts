/**
 * Materiali per fase di lavoro: in quale fase della commessa va il materiale
 * di una voce di computo, e lo stato dei materiali di ogni fase.
 *
 * La fase si propone dal capitolo/categoria del computo (PriMus:
 * super-categoria › categoria › sotto-categoria) confrontando le parole con i
 * nomi delle fasi della commessa. È una proposta: nell'anteprima l'utente la
 * cambia. Se la commessa non ha fasi, si propone di crearle dalle categorie.
 */
import { normalizzaTesto, type VoceComputo } from "./generaDistinta";
import { STATI_RIGA_ARRIVATI, STATI_RIGA_ORDINATI } from "./statoMateriale";

export interface FaseCommessa {
  id: string;
  name: string;
  position?: number | null;
}

/**
 * Il «capitolo» di una voce, cioè la fase: la categoria (Isolamento termico, Impianto termico, Infissi…).
 * Fino al 17/11/2026 era la super-categoria, che nei computi dei bonus è l'intero intervento («ECO»,
 * «SISMA»): una fase sola da milioni, più «Oneri tecnici» e «IVA» come se fossero lavori.
 */
export function capitoloVoce(v: VoceComputo): string {
  return (v.categoria || v.super_categoria || v.capitolo_nome || "").trim() || "Senza capitolo";
}

const PAROLE_VUOTE = new Set(["di", "del", "della", "dei", "delle", "e", "ed", "in", "per", "con", "a", "al", "alla", "lavori", "opere", "fase", "impianto", "impianti"]);

/** Radici delle parole significative (le prime 6 lettere: «elettrico» e «elettrici» coincidono). */
function radici(testo: string): Set<string> {
  return new Set(
    normalizzaTesto(testo)
      .split(" ")
      .filter((p) => p.length >= 3 && !PAROLE_VUOTE.has(p) && !/^\d+$/.test(p))
      .map((p) => p.slice(0, 6)),
  );
}

/** Sinonimi di cantiere: la categoria «FM» o «forza motrice» va nella fase elettrica, ecc. */
const SINONIMI: [RegExp, string][] = [
  [/\b(fm|forza motrice|luci|illuminazion|prese|quadri elettric|cavidott)/, "elettr"],
  // «Isolamento termico» è il cappotto, non l'impianto termico (17/11/2026, computo di Genzano).
  [/\b(cdz|condizionament|climatizzazion|riscaldament|(?<!isolamento )termic|idrotermic|vmc|ventilazion)/, "termoi"],
  [/\b(antincendi|rivelazion|rilevazion fumi)/, "antinc"],
  [/\b(idric|sanitari|scarichi|adduzion)/, "idrico"],
  [/\b(fotovoltaic|fv)\b/, "fotovo"],
  [/\b(murari|muratur|tramezz|intonac|massett)/, "murari"],
];

function radiciConSinonimi(testo: string): Set<string> {
  const r = radici(testo);
  const n = normalizzaTesto(testo);
  for (const [re, radice] of SINONIMI) if (re.test(n)) r.add(radice);
  return r;
}

export function somiglianza(a: string, b: string): number {
  const ra = radiciConSinonimi(a);
  const rb = radiciConSinonimi(b);
  if (!ra.size || !rb.size) return 0;
  let comuni = 0;
  for (const x of ra) if (rb.has(x)) comuni++;
  return comuni / Math.min(ra.size, rb.size);
}

/**
 * Punteggio di una fase per un testo: la somiglianza (con i sinonimi) e, a parità,
 * le parole scritte uguali. «Intonaci e cartongessi» batte «Opere murarie» per il
 * capitolo «INTONACI E CARTONGESSI», anche se il sinonimo li rende pari (14/11/2026).
 */
function punteggioFase(testo: string, fase: string): number {
  // Lo stesso nome vince sempre: a Genzano «ECO · IMPIANTO TERMICO» finiva nella fase
  // «ECO · ISOLAMENTO TERMICO…», che arrivava prima a pari punteggio (17/11/2026).
  if (normalizzaTesto(testo) === normalizzaTesto(fase)) return 10;
  const s = somiglianza(testo, fase);
  if (!s) return 0;
  const rt = radici(testo);
  const rf = radici(fase);
  let dirette = 0;
  for (const x of rf) if (rt.has(x)) dirette++;
  // A parità, la fase con meno parole in più: «Impianto termico» batte «Isolamento termico su strutture opache».
  const unione = new Set([...rt, ...rf]).size || 1;
  return s + dirette / 100 + dirette / unione / 1000;
}

/** Per ogni capitolo del computo, la fase più simile (o null se nessuna lo è abbastanza). */
export function propostaFasi(voci: VoceComputo[], fasi: FaseCommessa[], soglia = 0.5): Map<string, string | null> {
  const capitoli = [...new Set(voci.map(capitoloVoce))];
  const out = new Map<string, string | null>();
  for (const c of capitoli) {
    let migliore: FaseCommessa | null = null;
    let max = 0;
    for (const f of fasi) {
      const s = punteggioFase(c, f.name);
      if (s > max) { max = s; migliore = f; }
    }
    out.set(c, migliore && max >= soglia ? migliore.id : null);
  }
  return out;
}

/**
 * La fase di una sola voce dal suo testo (14/11/2026): per le voci senza capitolo,
 * o il cui capitolo non trova una fase, si confronta la descrizione breve con i
 * nomi delle fasi («Intonaco civile…» va in «Intonaci e rasature»).
 */
export function faseDaTesto(v: VoceComputo, fasi: FaseCommessa[], soglia = 0.5): string | null {
  const perMestiere = faseDelMestiere(v.descrizione_breve, fasi);
  if (perMestiere) return perMestiere;
  let migliore: FaseCommessa | null = null;
  let max = 0;
  for (const f of fasi) {
    const s = punteggioFase(v.descrizione_breve, f.name);
    if (s > max) { max = s; migliore = f; }
  }
  return migliore && max >= soglia ? migliore.id : null;
}

/**
 * Il mestiere di una voce dalle sue parole, e la fase che lo nomina (14/11/2026).
 * Una voce senza capitolo («Controsoffitto in cartongesso…», «Vaso sospeso…») non
 * somiglia a nessun nome di fase parola per parola: qui le parole del cantiere
 * portano alla fase giusta. In ordine: prima il mestiere più preciso (la
 * demolizione prima dell'intonaco che si toglie, il controsoffitto prima delle
 * opere murarie). La prima fase che il mestiere trova vince.
 */
const MESTIERI: [voce: RegExp, fase: RegExp][] = [
  [/^(?:demolizion|rimozion|smontaggi|scarific|spicconatur|sgombero)(?!.*\b(?:rifaciment|ricostruzion|ripristin|sostituzion))/, /demoliz|rimozion|smantell/],
  [/\b(?:controsoffitt|cartongess)/, /cartongess|controsoffitt/],
  [/\b(?:massett|sottofond|autolivell)/, /massett|sottofond/],
  [/\b(?:cappott|isolament termic)/, /cappott|isolament|facciat/],
  [/\b(?:impermeabilizz|guaina|membrana bituminos)/, /impermeab|copertur|terrazz/],
  [/\b(?:intonac|rasatur|rasante)/, /intonac|rasatur/],
  [/\b(?:muratur|tramezz|blocchi|forati|laterizi|malta|malte)/, /murari|muratur|tramezz/],
  [/\b(?:paviment|piastrell|gres|parquet|laminat|battiscopa|rivestiment|zoccolin)/, /paviment|rivestiment/],
  [/\b(?:tinteggi|idropittur|pittur|vernic|smalt[oi]\b|quarz)/, /tinteggi|pittur|verniciat/],
  [/\b(?:serrament|finestr|portafinestr|infiss|persian|tapparell|scuri|port[ae] (?:intern|blindat|tamburat|scorrevol)|porta\b|porte\b|zanzarier)/, /serrament|infiss|porte|finestre/],
  [/\b(?:caldaia|radiator|termosifon|pompa di calore|riscaldament|condizionator|climatizzator|split|fancoil|ventilconvettor|collettor|radiante)/, /termic|riscaldament|climatizz|termoidraul|meccanic/],
  [/\b(?:idric|sanitari|vaso|wc|lavabo|bidet|doccia|vasca|miscelator|rubinett|scaric|tubazion|multistrato|caldaia|radiator|scaldabagn|boiler)/, /idraul|idric|sanitari|termoidraul|bagn/],
  [/\b(?:elettric|punto luce|punti luce|punto presa|punti presa|prese?\b|interruttor|quadro|cavo|cavi|corrugat|plafonier|illuminazion|citofon|videocitofon)/, /elettric/],
  [/\b(?:fotovoltaic|inverter|modul[oi] fv|accumulo)/, /fotovolt|\bfv\b/],
];

export function faseDelMestiere(testo: string, fasi: FaseCommessa[]): string | null {
  const t = normalizzaTesto(testo);
  for (const [voce, fase] of MESTIERI) {
    if (!voce.test(t)) continue;
    const trovata = fasi.find((f) => fase.test(normalizzaTesto(f.name)));
    if (trovata) return trovata.id;
  }
  return null;
}

/** Nomi di fase da creare per i capitoli che non trovano posto (in ordine di computo). */
export function fasiDaCreare(voci: VoceComputo[], proposta: Map<string, string | null>): string[] {
  const visti = new Set<string>();
  const out: string[] = [];
  for (const v of voci) {
    const c = capitoloVoce(v);
    if (visti.has(c)) continue;
    visti.add(c);
    if (!proposta.get(c) && c !== "Senza capitolo") out.push(c);
  }
  return out;
}

// ─── Avanzamento acquisti della fase ───────────────────────────────────────

export type StatoAcquistoMateriale = "da_ordinare" | "in_offerta" | "in_bozza_oda" | "ordinato" | "consegnato";

export const ETICHETTA_STATO_ACQUISTO: Record<StatoAcquistoMateriale, string> = {
  da_ordinare: "Da ordinare",
  in_offerta: "Offerta richiesta",
  in_bozza_oda: "In bozza d'ordine",
  ordinato: "Ordinato",
  consegnato: "Consegnato",
};

/**
 * Stato d'acquisto di un materiale dalla copertura degli ordini (stesse regole
 * di planMaterial: bozza ≠ ordinato) e dallo stato della riga.
 */
export function statoAcquistoMateriale(m: {
  quantity: number;
  status?: string | null;
  supplier_rfq_item_id?: string | null;
  drafted?: number;
  issued?: number;
  /** Tutto quello che c'è: arrivato con un ordine o senza, e preso dalla scorta (planMaterial.arrivata). */
  received?: number;
}): StatoAcquistoMateriale {
  const q = Number(m.quantity) || 0;
  if ((m.received ?? 0) >= q && q > 0) return "consegnato";
  if (m.status === "installato" || STATI_RIGA_ARRIVATI.includes(m.status ?? "")) return "consegnato";
  if ((m.issued ?? 0) > 0 || STATI_RIGA_ORDINATI.includes(m.status ?? "")) return "ordinato";
  if ((m.drafted ?? 0) > 0) return "in_bozza_oda";
  if (m.supplier_rfq_item_id) return "in_offerta";
  return "da_ordinare";
}

export interface RiepilogoFase {
  totale: number;
  daOrdinare: number;
  inCorso: number;
  ordinati: number;
  consegnati: number;
  importo: number;
}

export function riepilogoFase(materiali: { stato: StatoAcquistoMateriale; quantity: number; purchase_price?: number | null }[]): RiepilogoFase {
  const r: RiepilogoFase = { totale: materiali.length, daOrdinare: 0, inCorso: 0, ordinati: 0, consegnati: 0, importo: 0 };
  for (const m of materiali) {
    if (m.stato === "da_ordinare") r.daOrdinare++;
    else if (m.stato === "in_offerta" || m.stato === "in_bozza_oda") r.inCorso++;
    else if (m.stato === "ordinato") r.ordinati++;
    else r.consegnati++;
    r.importo += (Number(m.purchase_price) || 0) * (Number(m.quantity) || 0);
  }
  r.importo = Math.round(r.importo * 100) / 100;
  return r;
}
