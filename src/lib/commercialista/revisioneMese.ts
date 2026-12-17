/**
 * Revisione del mese (o del trimestre) dello studio: cinque controlli per cliente, ognuno con uno stato,
 * chi lo segue, chi l'ha verificato, quando e su quali numeri. Modulo puro.
 *
 * È l'organizzazione del lavoro dello studio, non la chiusura contabile: non blocca niente nel gestionale
 * dell'azienda (lì c'è la chiusura dei mesi IVA, che la pagina mostra a parte).
 *
 * Una modifica rilevante dopo la verifica riapre il controllo e ne dice la causa: una fattura in più o in
 * meno, un problema che cresce (bozze, scarti, ricevute da contabilizzare, movimenti da riconciliare), una
 * LIPE confermata che sparisce. I miglioramenti non riaprono niente.
 */
import { cambiatoDopo, controlliDocumenti, statoLipe, type PeriodoChiusura, type RigaChiusura, type SituazioneChiusura } from "@/lib/commercialista/chiusuraPeriodo";
import { eMio, type CollegaStudio, type Io } from "@/lib/commercialista/clientiStudio";

export type ChiaveControllo = "documenti_ricevuti" | "prima_nota" | "banca" | "registri_iva" | "f24";
export type StatoControllo = "da_iniziare" | "in_lavorazione" | "attesa_impresa" | "da_verificare" | "verificato" | "non_applicabile";

export const STATI_CONTROLLO: ReadonlyArray<{ value: StatoControllo; label: string; tono: string }> = [
  { value: "da_iniziare", label: "Da iniziare", tono: "text-muted-foreground" },
  { value: "in_lavorazione", label: "In lavorazione", tono: "text-blue-700 dark:text-blue-300" },
  { value: "attesa_impresa", label: "In attesa dell’impresa", tono: "text-amber-800 dark:text-amber-300" },
  { value: "da_verificare", label: "Da verificare", tono: "text-violet-700 dark:text-violet-300" },
  { value: "verificato", label: "Verificato", tono: "text-emerald-700 dark:text-emerald-300" },
  { value: "non_applicabile", label: "Non applicabile", tono: "text-muted-foreground" },
];
export const statoControllo = (s: StatoControllo) => STATI_CONTROLLO.find((x) => x.value === s)!;
export const concluso = (s: StatoControllo) => s === "verificato" || s === "non_applicabile";

/** Le chiavi sono quelle delle spunte della chiusura di prima: una spunta vecchia vale come verificato. */
export const CONTROLLI_REVISIONE: ReadonlyArray<{ value: ChiaveControllo; label: string; breve: string; cosa: string }> = [
  { value: "documenti_ricevuti", label: "Documenti del periodo", breve: "Documenti", cosa: "fatture arrivate, scarti SdI, bozze, importi mancanti e doppioni" },
  { value: "prima_nota", label: "Registrazioni", breve: "Registrazioni", cosa: "fatture ricevute contabilizzate e prima nota" },
  { value: "banca", label: "Banca", breve: "Banca", cosa: "movimenti fino a fine periodo riconciliati" },
  { value: "registri_iva", label: "IVA e LIPE", breve: "IVA", cosa: "registri IVA e, nel trimestre, la LIPE" },
  { value: "f24", label: "Scadenze e F24", breve: "F24", cosa: "F24 preparati e scadenze non arretrate" },
];

export interface RigaRevisione {
  company_id: string; controllo: ChiaveControllo; stato: StatoControllo; assegnato_a: string | null; motivo: string | null;
  verificato_da: string | null; verificato_il: string | null; fonti: Record<string, number> | null;
  sollecitato_il: string | null; revisione: number; aggiornato_da: string | null; aggiornato_il: string | null;
}

/** Un controllo che per quel cliente non fa parte dell'incarico: vale in ogni periodo come «non applicabile». */
export interface RigaPerimetro { company_id: string; controllo: ChiaveControllo; motivo: string; deciso_da: string | null; deciso_il: string | null }

/** Ciò che non viene dalla chiusura: la banca (undefined = non letta) e le scadenze arretrate del cliente. */
export interface AltriNumeri { banca?: { da_lavorare: number; con_proposta: number } | null; scadute?: number }

export interface Segnale { chiave: string; testo: string; quanti: number; pagina: string; studio?: boolean }

/** I numeri che contano per un controllo: sono gli stessi che il server fotografa alla verifica. */
export function numeriControllo(chiave: ChiaveControllo, r: RigaChiusura, altri: AltriNumeri): Record<string, number> {
  switch (chiave) {
    case "documenti_ricevuti": return { emesse: r.emesse, ricevute: r.ricevute, scartate: r.scartate, bozze: r.bozze, senza_importi: r.senza_importi, possibili_doppioni: r.possibili_doppioni };
    case "prima_nota": return { da_contabilizzare: r.da_contabilizzare };
    case "banca": return altri.banca === undefined ? {} : { movimenti: altri.banca?.da_lavorare ?? 0 };
    case "registri_iva": return { lipe_confermate: r.lipe_confermate, lipe_inviate: r.lipe_inviate };
    case "f24": return {};
  }
}

const PEGGIORA_SE_SALE = new Set(["scartate", "bozze", "senza_importi", "possibili_doppioni", "da_contabilizzare", "movimenti"]);
const PEGGIORA_SE_SCENDE = new Set(["lipe_confermate", "lipe_inviate"]);
const NOMI: Record<string, string> = {
  emesse: "fatture emesse", ricevute: "fatture ricevute", scartate: "scartate SdI", bozze: "bozze", senza_importi: "senza importi",
  possibili_doppioni: "possibili doppioni", da_contabilizzare: "ricevute da contabilizzare", movimenti: "movimenti da riconciliare",
  lipe_confermate: "LIPE confermate", lipe_inviate: "LIPE inviate",
};

/** Perché un controllo verificato va rivisto: «ricevute da contabilizzare 0 → 2». Vuoto = niente di rilevante. */
export function motiviRiapertura(fonti: Record<string, number> | null, ora: Record<string, number>): string[] {
  if (!fonti) return [];
  return Object.keys(fonti).flatMap((k) => {
    const prima = Number(fonti[k]), adesso = ora[k];
    if (adesso === undefined || Number.isNaN(prima) || adesso === prima) return [];
    const rilevante = PEGGIORA_SE_SALE.has(k) ? adesso > prima : PEGGIORA_SE_SCENDE.has(k) ? adesso < prima : true;
    return rilevante ? [`${NOMI[k] ?? k} ${prima} → ${adesso}`] : [];
  });
}

/** Cosa c'è da sistemare per ogni controllo, con la pagina dell'azienda (o dello studio) dove si sistema. */
function segnali(chiave: ChiaveControllo, r: RigaChiusura, altri: AltriNumeri, periodo: PeriodoChiusura): { segnali: Segnale[]; info: string[] } {
  const doc = controlliDocumenti(r);
  switch (chiave) {
    case "documenti_ricevuti": return {
      segnali: doc.filter((c) => c.chiave !== "da_contabilizzare" && c.quanti > 0),
      info: [r.emesse + r.ricevute === 0 ? "Nessun documento nel periodo: verifica che le fatture siano arrivate" : `${r.emesse} emesse, ${r.ricevute} ricevute`],
    };
    case "prima_nota": return { segnali: doc.filter((c) => c.chiave === "da_contabilizzare" && c.quanti > 0), info: [] };
    case "banca": {
      if (altri.banca === undefined) return { segnali: [], info: ["Movimenti bancari non letti"] };
      const n = altri.banca?.da_lavorare ?? 0, p = altri.banca?.con_proposta ?? 0;
      return n ? { segnali: [{ chiave: "movimenti", quanti: n, pagina: "/azienda/tesoreria?tab=riconciliazione",
        testo: `${n} ${n === 1 ? "movimento" : "movimenti"} da riconciliare${p ? ` (${p} con una proposta pronta)` : ""}` }], info: [] }
        : { segnali: [], info: ["Nessun movimento da riconciliare fino a fine periodo"] };
    }
    case "registri_iva": {
      const lipe = statoLipe(r, periodo);
      return { segnali: lipe === "manca" ? [{ chiave: "lipe", quanti: 1, testo: "LIPE da confermare", pagina: "/azienda/documenti?tab=fiscalita" }] : [],
        info: lipe === "inviata" ? ["LIPE inviata"] : lipe === "confermata" ? ["LIPE confermata, da inviare"] : r.mesi_chiusi_azienda > 0 ? ["L’azienda ha chiuso il periodo IVA nel gestionale"] : [] };
    }
    case "f24": {
      const n = altri.scadute ?? 0;
      return { segnali: n ? [{ chiave: "scadute", quanti: n, studio: true, testo: `${n} ${n === 1 ? "scadenza arretrata" : "scadenze arretrate"}`,
        pagina: `/commercialista/scadenzario?cliente=${encodeURIComponent(r.company_id)}&stato=ritardo` }] : [], info: [] };
    }
  }
}

export interface ControlloRevisione {
  chiave: ChiaveControllo; label: string; breve: string; cosa: string;
  /** Come si mostra: un verificato riaperto torna «Da verificare». */
  stato: StatoControllo;
  salvato: StatoControllo;
  /** Le cause, quando una modifica dopo la verifica lo ha riaperto. */
  riaperto: string[];
  segnali: Segnale[];
  info: string[];
  aperti: number;
  riga: RigaRevisione | null;
  /** Spuntato con la chiusura di prima: verificato, ma senza traccia di chi, quando e su cosa. */
  spuntaVecchia: boolean;
  /** Fuori dall'incarico del cliente (perimetro). Senza una riga del periodo vale «non applicabile». */
  fuoriIncarico: RigaPerimetro | null;
  /** I numeri di adesso: confrontati con quelli della verifica. */
  numeri: Record<string, number>;
}

/**
 * I cinque controlli di un cliente. `righe` e `esclusi`: le righe di revisione e del perimetro di QUEL cliente.
 * Precedenza: la riga del periodo, poi il perimetro (fuori incarico = non applicabile), poi la spunta di prima.
 */
export function controlliRevisione(r: RigaChiusura, righe: RigaRevisione[], altri: AltriNumeri, periodo: PeriodoChiusura, esclusi: RigaPerimetro[] = []): ControlloRevisione[] {
  return CONTROLLI_REVISIONE.map((c) => {
    const riga = righe.find((x) => x.controllo === c.value) ?? null;
    const fuoriIncarico = esclusi.find((x) => x.controllo === c.value) ?? null;
    const spuntaVecchia = !riga && !fuoriIncarico && r.controlli.includes(c.value);
    const salvato: StatoControllo = riga?.stato ?? (fuoriIncarico ? "non_applicabile" : spuntaVecchia ? "verificato" : "da_iniziare");
    const numeri = numeriControllo(c.value, r, altri);
    const riaperto = salvato === "verificato" ? motiviRiapertura(riga?.fonti ?? null, numeri) : [];
    const s = segnali(c.value, r, altri, periodo);
    return { chiave: c.value, label: c.label, breve: c.breve, cosa: c.cosa, stato: riaperto.length ? "da_verificare" : salvato, salvato, riaperto,
      segnali: s.segnali, info: s.info, aperti: s.segnali.reduce((t, x) => t + x.quanti, 0), riga, spuntaVecchia, fuoriIncarico, numeri };
  });
}

export const avanzamentoRevisione = (c: ControlloRevisione[]) => ({ fatti: c.filter((x) => concluso(x.stato)).length, totale: c.length });

/** La situazione del cliente: chiusa, cambiata dopo, pronta (tutti i controlli conclusi) o da lavorare. */
export function situazioneRevisione(r: RigaChiusura, c: ControlloRevisione[]): SituazioneChiusura {
  if (r.stato === "chiusa") return cambiatoDopo(r).length || c.some((x) => x.riaperto.length) ? "cambiata" : "chiusa";
  return c.every((x) => concluso(x.stato)) ? "pronta" : "da_lavorare";
}

/** Verifica il titolare o un amministratore dello studio, oppure il collaboratore che segue il cliente. */
export const puoVerificare = (io: Pick<CollegaStudio, "user_id" | "ruolo" | "sostituisce"> | undefined, responsabile: string | null) =>
  !!io && (io.ruolo === "owner" || io.ruolo === "admin"
    || (io.ruolo === "collaborator" && !!responsabile && (io.user_id === responsabile || !!io.sostituisce?.includes(responsabile))));

/** «Non applicabile» va sempre motivato; «Verificato» solo se resta qualcosa di aperto. */
export const serveMotivo = (stato: StatoControllo, c: Pick<ControlloRevisione, "aperti">) => stato === "non_applicabile" || (stato === "verificato" && c.aperti > 0);

export type FiltroControlli = "" | "miei" | "da_verificare" | "attesa" | "riaperti";
export const FILTRI_CONTROLLI: ReadonlyArray<{ value: FiltroControlli; label: string }> = [
  { value: "", label: "Tutti i controlli" },
  { value: "miei", label: "Assegnati a me" },
  { value: "da_verificare", label: "Da verificare" },
  { value: "attesa", label: "In attesa dell’impresa" },
  { value: "riaperti", label: "Riaperti dopo la verifica" },
];
export function nelFiltro(f: string, c: ControlloRevisione[], io?: Io): boolean {
  if (f === "miei") return c.some((x) => !concluso(x.stato) && eMio(x.riga?.assegnato_a, io));
  if (f === "da_verificare") return c.some((x) => x.stato === "da_verificare");
  if (f === "attesa") return c.some((x) => x.stato === "attesa_impresa");
  if (f === "riaperti") return c.some((x) => x.riaperto.length > 0);
  return true;
}

/**
 * Un solo sollecito per impresa, con tutto ciò che lo studio aspetta da lei in quel periodo. null se non
 * aspetta niente.
 */
export function testoSollecito(cliente: string, periodo: PeriodoChiusura, c: ControlloRevisione[]): string | null {
  const attesa = c.filter((x) => x.stato === "attesa_impresa");
  if (!attesa.length) return null;
  // Prima la nota dello studio (cosa manca, a parole), poi ciò che i numeri segnalano.
  const righe = attesa.map((x) => { const cosa = [x.riga?.motivo, ...x.segnali.map((s) => s.testo)].filter(Boolean); return `- ${x.label}${cosa.length ? `: ${cosa.join("; ")}` : ""}`; });
  return [`Buongiorno, per completare la revisione di ${periodo.label.toLowerCase()} di ${cliente} ci servono ancora:`, ...righe, "", "Grazie."].join("\n");
}
