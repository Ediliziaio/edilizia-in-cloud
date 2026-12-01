/**
 * completezzaTesti — la riga leggibile dell'indice di completezza (01/12/2026).
 *
 * PERCHÉ ESISTE. Su Impresa Vulcano un buco da 151.036,59 € è cresciuto per
 * OTTO MESI. I contatori c'erano quasi tutti — uscite di banca non abbinate,
 * note di credito scollegate, rate senza scadenza — sparsi fra lo scadenzario e
 * la quadratura, ognuno dietro una pagina che bisognava andare ad aprire.
 * Nessuno era sbagliato: nessuno li guardava.
 *
 * Qui i sette numeri di `ops_completezza_aziende()` diventano UNA riga per
 * azienda nel rapporto del mattino. Non una tabella di sette colonne: la frase
 * che dice **qual è la cosa peggiore** e **di quanto è cambiata da ieri**. Chi
 * legge alle sei del mattino deve capire in tre secondi se qualcosa sta
 * peggiorando, e le aziende che peggiorano vengono prima.
 *
 * L'andamento è la parte che conta: un buco fermo è un lavoro arretrato, un
 * buco che cresce è un guasto. Sono due cose diverse e si dicono con parole
 * diverse.
 *
 * Due voci si dicono SEMPRE, qualunque sia la cosa peggiore, perché non sono
 * arretrato ma silenzio: i mesi che la banca non copre e gli addebiti Ri.Ba./RID
 * dietro cui non risulta nessuna rata. Un silenzio che non si nomina diventa
 * «tutto a posto».
 *
 * Logica pura (niente Deno, niente rete): la usano il rapporto del mattino e i
 * test.
 */
import { euro, giorno } from "./quadraturaAllarmeTesti.ts";

/** Un periodo in cui la banca non porta nessun movimento. */
export interface PeriodoScoperto {
  dal: string | null;
  al: string | null;
  mesi: number;
}

/** Una delle parti dell'indice. */
export interface VoceCompletezza {
  quante?: number | null;
  importo?: number | null;
  /** Solo per le distinte fuori soglia: è un massimo, non una somma. */
  scarto_massimo?: number | null;
  /** Solo per gli addebiti senza rate: il più grosso, e quanti per strumento. */
  massimo?: number | null;
  riba?: number | null;
  rid?: number | null;
  /** Solo per i mesi senza copertura. */
  periodi?: PeriodoScoperto[] | null;
}

/** Una misura: quella di oggi, o quella conservata di un giorno passato. */
export interface MisuraCompletezza {
  giorno?: string | null;
  aperti: number;
  euro: number;
  mesi_scoperti: number;
  voci: Record<string, VoceCompletezza | undefined>;
}

/** Com'è fatta la copertura bancaria, da `banca_copertura`. */
export interface CoperturaBanca {
  /**
   * Falso quando chi chiede non ha il permesso sui costi: allora non arrivano
   * zeri, arriva questo. Dal controllo di piattaforma è sempre vero (gira col
   * service role), ma il campo c'è perché è lo stesso dato che legge il browser
   * e uno zero si leggerebbe «coperto».
   */
  permesso?: boolean;
  dal?: string | null;
  al?: string | null;
  mesi?: number | null;
  mesi_scoperti?: number | null;
  movimenti?: number | null;
  primo_movimento?: string | null;
  ultimo_movimento?: string | null;
  conti?: number | null;
  conti_manuali?: number | null;
  periodi?: PeriodoScoperto[] | null;
}

/** Un'azienda, come la dà `ops_completezza_aziende()`. */
export interface AziendaCompletezza extends MisuraCompletezza {
  company_id: string;
  azienda: string;
  copertura?: CoperturaBanca | null;
  avvisi_spenti?: boolean | null;
  ieri: MisuraCompletezza | null;
}

/** Nell'email si elencano le prime, poi «e altre N». */
export const AZIENDE_IN_EMAIL = 12;

/**
 * Le parti dell'indice e come si chiamano, in ordine di gravità: prima i soldi
 * usciti dal conto senza un documento dietro (è l'unica traccia di una fattura
 * che non è mai arrivata), per ultime le cose che si sistemano con un clic.
 * L'ordine decide anche i pari merito.
 */
export const VOCI: Array<{ chiave: string; etichetta: string }> = [
  { chiave: "uscite_banca_senza_documento", etichetta: "uscite in banca senza documento" },
  { chiave: "distinte_non_abbinate", etichetta: "distinte Ri.Ba. senza abbinamento" },
  { chiave: "rid_non_abbinati", etichetta: "addebiti RID senza abbinamento" },
  { chiave: "distinte_con_scarto", etichetta: "addebiti che non quadrano con la banca" },
  { chiave: "fatture_non_registrate", etichetta: "fatture ricevute senza costo" },
  { chiave: "note_credito_scollegate", etichetta: "note di credito scollegate" },
  { chiave: "rate_senza_data", etichetta: "rate senza scadenza" },
];

const n = (v: number | null | undefined) => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

/** Quanto pesa una voce in euro: per le distinte fuori soglia, lo scarto più grosso. */
export function pesoVoce(voce: VoceCompletezza | undefined): number {
  if (!voce) return 0;
  return n(voce.importo) || Math.abs(n(voce.scarto_massimo));
}

export interface VocePeggiore {
  chiave: string;
  etichetta: string;
  quante: number;
  peso: number;
  testo: string;
}

/**
 * La cosa peggiore: la voce che pesa di più in euro. Dove nessuna voce ha un
 * importo (capita: rate senza scadenza a zero euro) vince quella con più pezzi,
 * e a pari merito l'ordine di `VOCI`. I mesi senza copertura non partecipano:
 * non sono una cosa da sistemare, sono la cecità del controllo, e si dicono a
 * parte — sempre.
 */
export function vocePeggiore(m: MisuraCompletezza): VocePeggiore | null {
  let vinta: VocePeggiore | null = null;
  for (const { chiave, etichetta } of VOCI) {
    const voce = m.voci?.[chiave];
    const quante = n(voce?.quante);
    if (quante === 0) continue;
    const peso = pesoVoce(voce);
    const scarto = chiave === "distinte_con_scarto";
    const candidata: VocePeggiore = {
      chiave,
      etichetta,
      quante,
      peso,
      testo: `${quante} ${etichetta}` +
        (peso > 0 ? (scarto ? ` — fino a ${euro(peso)} di scarto` : ` per ${euro(peso)}`) : ""),
    };
    if (vinta == null) { vinta = candidata; continue; }
    // Più soldi vince; a soldi pari (o tutti a zero) più pezzi; poi l'ordine.
    if (candidata.peso > vinta.peso) vinta = candidata;
    else if (candidata.peso === vinta.peso && candidata.quante > vinta.quante) vinta = candidata;
  }
  return vinta;
}

/** «+3», «-12», «=» — il segno c'è sempre, perché è il segno che si legge. */
function delta(oggi: number, ieri: number): number {
  return Math.round((oggi - ieri) * 100) / 100;
}

const conSegno = (v: number) => (v > 0 ? `+${v}` : String(v));
const euroConSegno = (v: number) => (v > 0 ? `+${euro(v)}` : `-${euro(Math.abs(v))}`);

/**
 * L'andamento rispetto all'ultima misura: la parte che conta. Un buco fermo è
 * un lavoro arretrato, un buco che cresce è un guasto.
 *
 * Senza la misura di prima non si dice «come ieri» — sarebbe una bugia
 * rassicurante: si dice che è la prima.
 *
 * Il confronto è con l'ultima misura ESISTENTE, non necessariamente con ieri:
 * se il controllo non ha girato per un giorno si cita la data, invece di
 * chiamare «ieri» una misura di tre giorni fa.
 */
export function andamento(a: AziendaCompletezza, oggiIso?: string | null): string {
  const ieri = a.ieri;
  if (!ieri) return "prima misura: da domani si vede se cresce";

  const quando = (() => {
    const g = ieri.giorno ? String(ieri.giorno).slice(0, 10) : null;
    const o = (oggiIso ?? a.giorno) ? String(oggiIso ?? a.giorno).slice(0, 10) : null;
    if (!g) return "dall'ultima misura";
    if (o) {
      const diff = Math.round((Date.parse(`${o}T00:00:00Z`) - Date.parse(`${g}T00:00:00Z`)) / 86_400_000);
      if (diff === 1) return "da ieri";
    }
    return `dal ${giorno(g)}`;
  })();

  const dAperti = delta(n(a.aperti), n(ieri.aperti));
  const dEuro = delta(n(a.euro), n(ieri.euro));
  const dMesi = delta(n(a.mesi_scoperti), n(ieri.mesi_scoperti));
  const dBuio = delta(senzaRate(a), n(ieri.voci?.["addebiti_senza_rate"]?.quante));

  const pezzi: string[] = [];
  if (dAperti !== 0) pezzi.push(`${conSegno(dAperti)} ${Math.abs(dAperti) === 1 ? "cosa" : "cose"}`);
  if (dEuro !== 0) pezzi.push(euroConSegno(dEuro));
  if (dBuio !== 0) pezzi.push(`${conSegno(dBuio)} ${Math.abs(dBuio) === 1 ? "addebito" : "addebiti"} senza rate`);
  if (dMesi !== 0) pezzi.push(`${conSegno(dMesi)} ${Math.abs(dMesi) === 1 ? "mese scoperto" : "mesi scoperti"}`);

  if (pezzi.length === 0) return `fermo ${quando}: è arretrato da smaltire, non un guasto`;
  const peggiora = dAperti > 0 || dEuro > 0 || dMesi > 0 || dBuio > 0;
  return `${pezzi.join(" e ")} ${quando}${peggiora ? " — sta crescendo" : ""}`;
}

/** Quanti addebiti Ri.Ba./RID hanno il vuoto dietro. */
export function senzaRate(a: MisuraCompletezza): number {
  return n(a.voci?.["addebiti_senza_rate"]?.quante);
}

/**
 * Gli addebiti Ri.Ba./RID dietro cui non risulta NIENTE: la banca ha ritirato
 * e in piattaforma non c'è nessuna rata. Si dice SEMPRE, come i mesi scoperti,
 * e per la stessa ragione: non è arretrato da smaltire, è un pagamento di cui
 * non si sa niente, e finché nessuno lo nomina l'indice sembra a posto.
 *
 * Si dice anche il PIÙ GROSSO, e quante sono Ri.Ba. e quante RID. Su Impresa
 * Vulcano sono diciotto per 23.337,45 €: diciassette RID piccoli — leasing e
 * utenze che nessuno registra — e una distinta Ri.Ba. da 14.623,73 € (la terza
 * Ri.Ba. della fattura 101 di CAME) che per un punto nella causale non
 * compariva da nessuna parte. Il totale da solo l'avrebbe seppellita.
 */
export function addebitiSenzaRateTesto(a: MisuraCompletezza): string | null {
  const voce = a.voci?.["addebiti_senza_rate"];
  const quante = n(voce?.quante);
  if (quante === 0) return null;
  const riba = n(voce?.riba);
  const rid = n(voce?.rid);
  // Ri.Ba. e RID sono due problemi diversi: una distinta che non risulta e un
  // addebito automatico che nessuno ha registrato. Si dice quanti di ognuno.
  const quali = riba > 0 && rid > 0 ? ` (${riba} Ri.Ba. e ${rid} RID)` : "";
  if (quante === 1) {
    const che = riba > 0 ? "Ri.Ba." : rid > 0 ? "RID" : "";
    return `1 addebito${che ? ` ${che}` : ""} da ${euro(voce?.importo)} e dietro non risulta nessuna rata`;
  }
  const massimo = n(voce?.massimo);
  return `${quante} addebiti${quali} per ${euro(voce?.importo)} e dietro non risulta nessuna rata` +
    (massimo > 0 ? `, il più grosso ${euro(massimo)}` : "");
}

/**
 * I mesi che la banca non copre, detti con le parole che il titolare può
 * verificare sull'estratto conto: «dal 01/01/2026 al 18/08/2026». Dove non c'è
 * nemmeno un conto collegato si dice quello, che è un'altra cosa: non è un
 * periodo mancante, è che il confronto non esiste.
 */
export function mesiScopertiTesto(a: AziendaCompletezza): string | null {
  const mesi = n(a.mesi_scoperti);
  if (mesi === 0) return null;
  const copertura = a.copertura ?? {};
  const periodi = (a.voci?.["mesi_senza_copertura"]?.periodi ?? copertura.periodi ?? []) as PeriodoScoperto[];
  const quali = periodi.length > 0
    ? periodi.map((p) => `dal ${giorno(p.dal)} al ${giorno(p.al)}`).join(", ")
    : `${mesi} ${mesi === 1 ? "mese" : "mesi"}`;
  if (n(copertura.conti) === 0) {
    return `nessun conto bancario collegato: ${quali} il confronto con la banca non esiste`;
  }
  return `${quali}: il confronto con la banca non copre quel periodo` +
    (mesi === 1 ? " (1 mese)" : ` (${mesi} mesi)`);
}

/** Il totale, con le sue parti già sommate: «313 cose aperte, 1.420.880,98 € da spiegare». */
export function totaleTesto(a: AziendaCompletezza): string {
  const aperti = n(a.aperti);
  if (aperti === 0) return "niente di aperto nei documenti";
  return `${aperti} ${aperti === 1 ? "cosa aperta" : "cose aperte"}` +
    (n(a.euro) > 0 ? `, ${euro(a.euro)} da spiegare` : "");
}

/**
 * Quanto «peggiora» un'azienda, per metterla in cima: prima la crescita in
 * euro, poi la crescita in cose, poi quanto è grossa. Un'azienda che sta
 * peggiorando viene prima di una più grossa ma ferma, perché è l'unica delle
 * due su cui c'è qualcosa da fare oggi.
 */
export function peggioramento(a: AziendaCompletezza): { euro: number; cose: number; totale: number } {
  const ieri = a.ieri;
  return {
    euro: ieri ? delta(n(a.euro), n(ieri.euro)) : 0,
    // Un addebito al buio in più conta come un peggioramento anche a documenti
    // fermi: è un pagamento nuovo di cui non si sa niente.
    cose: ieri
      ? delta(n(a.aperti), n(ieri.aperti)) +
        delta(senzaRate(a), n(ieri.voci?.["addebiti_senza_rate"]?.quante))
      : 0,
    totale: n(a.euro),
  };
}

/** Le aziende in ordine: chi cresce prima, poi chi ha di più. */
export function perPeggioramento(elenco: AziendaCompletezza[]): AziendaCompletezza[] {
  return [...elenco].sort((x, y) => {
    const a = peggioramento(x), b = peggioramento(y);
    if (b.euro !== a.euro) return b.euro - a.euro;
    if (b.cose !== a.cose) return b.cose - a.cose;
    return b.totale - a.totale;
  });
}

/**
 * La riga di un'azienda nel rapporto del mattino: la cosa peggiore, di quanto è
 * cambiata, il totale e — quando c'è — il periodo che la banca non copre.
 */
export function rigaCompletezza(a: AziendaCompletezza): Record<string, unknown> {
  const peggiore = vocePeggiore(a);
  const riga: Record<string, unknown> = { azienda: a.azienda };
  riga["la cosa peggiore"] = peggiore ? peggiore.testo : "nessun documento aperto";
  riga["andamento"] = andamento(a);
  riga["in tutto"] = totaleTesto(a);
  const buio = addebitiSenzaRateTesto(a);
  if (buio) riga["nessuna rata dietro"] = buio;
  const cieco = mesiScopertiTesto(a);
  if (cieco) riga["la banca non copre"] = cieco;
  if (a.avvisi_spenti) riga["nota"] = "gli avvisi della quadratura sono spenti per questa azienda";
  return riga;
}

/** Tutte le righe, dalle aziende che peggiorano; le altre si contano. */
export function righeCompletezza(elenco: AziendaCompletezza[]): Array<Record<string, unknown>> {
  const ordinate = perPeggioramento(elenco);
  const righe = ordinate.slice(0, AZIENDE_IN_EMAIL).map(rigaCompletezza);
  if (ordinate.length > AZIENDE_IN_EMAIL) {
    righe.push({ azienda: "e altre", dettaglio: `${ordinate.length - AZIENDE_IN_EMAIL} aziende, più piccole` });
  }
  return righe;
}
