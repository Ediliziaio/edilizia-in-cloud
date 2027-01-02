import { contestoOperativo } from "./contestoOperativo";
import { suggerisciTermine } from "./ortografia";
import { argomenti } from "./argomenti";
import { alternative, orienta, destinazione } from "./intenti";
import { AZIONI, CONCETTI, REGOLE, VUOTE } from "./linguaggio";

export interface GuidaIndicizzata {
  id: string; titolo: string; titoloBreve?: string; percorso: string;
  /** Altri modi in cui i clienti fanno la stessa domanda. */
  domande?: string[];
  /** Domande collegate (FAQ): stanno nella guida ma non sono il suo argomento. */
  faq?: string[];
  /** Testo secondario: scopo, passaggi, FAQ. Pesa poco: serve a non perdere niente. */
  testo?: string;
  /** Le guide sui bisogni più comuni passano avanti a quelle sui dettagli, a parità di pertinenza. */
  principale?: boolean;
}

export const LIMITE = "Questo lavoro si fa in una pagina che il tuo accesso non apre: ti manca il permesso, oppure quella parte non è attiva. Chiedi a chi gestisce gli utenti nella tua azienda.";

export type EsitoRicerca =
  /** Una risposta chiara. `altre` sono vicine, non equivalenti. */
  | { tipo: "trovata"; guida: GuidaIndicizzata; altre: GuidaIndicizzata[] }
  /** Più guide plausibili: si fanno scegliere. */
  | { tipo: "scegli"; guide: GuidaIndicizzata[] }
  /** Si è capito solo l'argomento («ho un problema con la fatturazione»): si chiede che cosa succede. */
  | { tipo: "generica"; argomento: string; guide: GuidaIndicizzata[] }
  /** Meglio dirlo che dare una guida sbagliata. */
  | { tipo: "nessuna"; vicine: GuidaIndicizzata[]; /** Una sola domanda, prima di proporre qualcosa. */ chiedi?: string };

export function normalizza(testo: string): string {
  return testo.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(nn)\b/g, "non").replace(/\b(xke|xche|xk)\b/g, "perche").replace(/e-mail/g, "email").replace(/%/g, " per cento ").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Toglie la desinenza: fattura/fatture, scartata/scartato, cliente/clienti. Le parole corte restano intere. */
export function radice(parola: string): string {
  if (parola.length < 4 || /^\d+$/.test(parola)) return parola;
  // Il bollo (la tassa, la marca) non è la bolla di consegna.
  if (/^boll[oi]$/.test(parola)) return "bollo";
  return parola.replace(/(?:h?[ei]|[aou])$/, "").replace(/(.)\1$/, "$1");
}

const radici = (testo: string) => normalizza(testo).split(" ").filter(Boolean).map(radice).join(" ");

const FRASI = CONCETTI.flatMap(c => c.frasi.map(f => ({ id: "#" + c.id, frase: radici(f) })))
  .sort((a, b) => b.frase.length - a.frase.length);
/** Le frasi per le prime due parole: leggere un testo non deve provarle tutte, sono migliaia per ventimila testi. */
const PER_INIZIO = new Map<string, number[]>();
FRASI.forEach(({ frase }, i) => { const k = frase.split(" ", 2).join(" "); const elenco = PER_INIZIO.get(k); if (elenco) elenco.push(i); else PER_INIZIO.set(k, [i]); });
const VERBI = new Map(Object.entries(AZIONI).flatMap(([azione, parole]) => parole.map(p => [p, azione] as const)));

export interface Lettura { concetti: Set<string>; parole: string[]; azioni: Set<string> }

/** Legge una frase: concetti riconosciuti, parole rimaste, cosa si vuole fare. */
export function leggi(testo: string): Lettura {
  const pulito = normalizza(testo);
  const azioni = new Set<string>();
  for (const p of pulito.split(" ")) { const a = VERBI.get(p); if (a) azioni.add(a); }
  if (/\bsi fa(nno)?\b/.test(pulito)) azioni.add("creare");
  // «Non voglio eliminarlo», «senza cancellare»: chi lo scrive cerca il contrario.
  if (/\b(non (voglio|vorrei|devo|intendevo)( piu)?|senza|evitare di)( che)?( \w+){0,2} (elimin|cancell|rimuov|rimoss|togli|scolleg|disconnett)/.test(pulito) || /^non (elimin|cancell|rimuov|togli|scolleg)/.test(pulito)) {
    azioni.delete("eliminare");
    azioni.add("mantenere");
  }
  // «Mi deve dei soldi» è un debito, «mi deve confermare» no.
  const frase = ` ${radici(pulito.replace(/\b(?:mi |ci )?dev(?:o|i|e|ono)(?: ancora)? (?!pagare|saldare|incassare|prendere|ricevere|avere)(?=\w+(?:are|ere|ire|armi|irmi|ermi)\b)/g, ""))} `;
  const concetti = new Set<string>();
  let resto = frase;
  const scritte = frase.trim().split(" ");
  const possibili = new Set<number>();
  scritte.forEach((p, i) => {
    for (const n of PER_INIZIO.get(p) ?? []) possibili.add(n);
    if (i + 1 < scritte.length) for (const n of PER_INIZIO.get(`${p} ${scritte[i + 1]}`) ?? []) possibili.add(n);
  });
  for (const f of [...possibili].sort((a, b) => a - b).map(i => FRASI[i])) {
    if (!frase.includes(` ${f.frase} `)) continue;
    concetti.add(f.id);
    resto = resto.split(` ${f.frase} `).join("  ");
  }
  const vuote = VUOTE_RADICI;
  const parole = [...new Set(resto.split(" ").filter(p => p && !vuote.has(p) && !VERBI_RADICI.has(p)))];
  for (const g of REGOLE) {
    if (g.se.every(c => concetti.has("#" + c)) && (!g.azione || azioni.has(g.azione)) && g.parola.test(pulito) && !g.tranne?.test(pulito)) concetti.add("#" + g.allora);
  }
  // La frase lunga ha già detto tutto: «non mi ha pagato» non deve valere anche come «mi ha pagato».
  if (concetti.has("#dacredito")) concetti.delete("#incasso");
  if (concetti.has("#nonricevuta")) concetti.delete("#invio");
  if (concetti.has("#notacredito")) azioni.delete("eliminare");
  return { concetti, parole, azioni };
}
const VUOTE_RADICI = new Set([...VUOTE].map(radice));
const VERBI_RADICI = new Set([...VERBI.keys()].map(radice));

export function refuso(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length > b.length) return refuso(b, a);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

/** «Non me lo fa fare», «non funziona niente»: c'è un guaio ma non si sa quale. Indovinare qui manda fuori strada. */
export function eVaga(domanda: string): boolean {
  const resto = ` ${normalizza(domanda)} `
    .replace(/ (non (me lo |mi |ci |si |lo )?(fa|funziona|va|riesco|parte|succede|capisco)( fare)?|(e |sono )?(tutto |tutta )?(bloccat[oa]|ferm[oa]|rott[oa])|aiut\w+|ho (premuto|cliccato|schiacciato)( su)?( invia| salva| ok| il pulsante| il tasto)?|(non )?(e|ho|mi da|da) (successo|un errore|errore)|errore|help|problem[ai]) /g, "  ").trim().split(/\s+/);
  return / (non|bloccat[oa]|aiut\w+|errore|help|problem[ai]|ferm[oa]) /.test(` ${normalizza(domanda)} `)
    && resto.every(p => !p || /^(ma|e|ed|niente|nulla|piu|qui|qua|il|la|lo|un|una|mi|ho|che|cosa|faccio|ora|adesso|sempre|tutto|e|o|programma|gestionale|non|perche|si|ci|per|favore|fare)$/.test(p));
}

/**
 * Frasi che da sole non dicono quale guida serve: si fa UNA domanda, quella che separa le cause più comuni.
 * I dati di un'azienda visti da un'altra non sono una guida da cercare: ci si ferma e si avvisa l'assistenza.
 */
const PRIMA_DI_RISPONDERE: { se: RegExp; chiedi: string; guide: string[] }[] = [
  { se: /\b(ved\w+|vist[oi]|compa\w+|appa\w+|trov\w+|legg\w+)\b.*\b(dati|fattur\w+|client[ei]|commess[ae]|document[io]|preventiv[io])\b.*\b(di un altr[oa]|di altr[ei]|di un altra (ditta|azienda|impresa)|non (sono |e )?(mi[oea]|miei|suo[i]?|nostr\w+))\b/,
    chiedi: "Fermati: non aprire e non modificare altro. Segna pagina, ora e chi se n’è accorto, senza copiare i dati, e scrivi subito all’assistenza.", guide: [] },
  { se: /^(non (vedo|trovo|c e|mi compare|compare|appare)( piu)?|(e )?(sparit[oa]|scompars[oa])|ho perso) (un |una |il |la |il mio |la mia )?(cantiere|commessa|lavoro)$|^(un |una |il |la )?(cantiere|commessa|lavoro) (e )?(sparit[oa]|scompars[oa])$/,
    chiedi: "Lo cerchi dal computer o dal telefono? Dal computer togli prima i filtri e scegli «Tutti gli anni». Dal telefono si vedono solo i lavori assegnati a te.", guide: ["comm-azzerare-filtri-ricerca", "comm-squadra-pubblica", "acc-decidere-permessi"] },
  { se: /^(il |i )?(cost[oi]|margine|guadagno) (della |del |di una |di un )?(commessa|cantiere|lavoro) (e |sono |mi sembra )?(sbagliat[oi]|non torna(no)?|errat[oi]|stran[oi])$/,
    chiedi: "Quale numero non torna: materiali, manodopera, ditte esterne o il totale? Apri la voce e guarda da quale documento arriva.", guide: ["comm-guadagno", "acq-fattura-confronto-ordine", "cant-rapportino-ufficio"] },
  // Guai tecnici senza una guida: meglio una risposta breve che una guida di un altro lavoro.
  { se: /\b(pagina|schermata|schermo) (e |resta |rimane )?(tutt[oa] )?bianc[oa]\b|\b(programma|gestionale|sito|app|pagina)\b.*\b(lent[oa]|non (si )?(carica|apre))\b|^(e )?(tutto )?(molto )?lent[oa]$/,
    chiedi: "Ricarica la pagina (Ctrl+R, sul Mac ⌘+R). Se resta così prova un’altra connessione, poi scrivi all’assistenza indicando pagina e ora.", guide: [] },
  { se: /\b(install\w+|scaric\w+|mett\w+ (?:l )?(?:app|gestionale|programma|icona))\b.*\b(telefono|cellulare|smartphone|iphone|android)\b|\b(install\w+|scaric\w+) (l )?app\b/,
    chiedi: "Apri il gestionale dal browser del telefono. Su iPhone: Condividi, poi «Aggiungi alla schermata Home». Su Android: menu del browser, poi «Installa app».", guide: ["cant-foto-telefono"] },
  { se: /\b(non (vedo|trovo|c e|mi compare|compare|appare)|manca|sparit[oa])\b.*\b(pulsante|bottone|tasto|voce (di|del) menu)\b/,
    chiedi: "Di solito è un permesso: chiedi a chi gestisce gli utenti nella tua azienda. Sul telefono controlla anche in fondo alla pagina.", guide: ["acc-decidere-permessi"] },
];

function daChiedere(domanda: string): { chiedi: string; guide: string[] } | undefined {
  const pulita = normalizza(domanda);
  return PRIMA_DI_RISPONDERE.find(p => p.se.test(pulita))
    ?? (eVaga(domanda) ? { chiedi: "Che cosa stavi facendo? Scrivi il lavoro e che cosa succede, per esempio «il rapportino non parte».", guide: [] } : undefined);
}

interface Voce { guida: GuidaIndicizzata; pesi: Map<string, number>; domande: { termini: Set<string>; azioni: Set<string> }[]; azioni: Set<string>; titolo: Set<string> }

const PESI = { titolo: 6, domande: 5.5, faq: 2.5, testo: 1 };
const FATTI = new Set(CONCETTI.filter(c => c.fatto).map(c => "#" + c.id));
const SPECIFICI = new Set([...FATTI, "#notacredito", "#proforma", "#bozza", "#fornitore", "#passiva", "#dapagare", "#ritenuta", "#parlante", "#funziona"]);
const CONTORNO = new Set(CONCETTI.filter(c => c.contorno).map(c => "#" + c.id));
const insieme = (l: Lettura) => new Set([...l.concetti, ...l.parole]);

/** Quanto pesa la somiglianza a pezzi di parola nell'ordine dei risultati, rispetto al voto degli argomenti. */
const PESO_PEZZI = 0.9;
/** Una parola della domanda è ritrovata in una guida se ci sono almeno questi pezzi. */
const PAROLA_RITROVATA = 0.75;
/** Con meno del 40% delle parole ritrovate, o con una sola, la somiglianza è un caso: non si propone niente. */
const DOMANDA_RITROVATA = 0.4;
/** Sotto questa somiglianza con ogni modo di chiederla, una domanda è di un altro mondo: «quale banca dà il mutuo migliore». */
const SOMIGLIANZA_MINIMA = 0.4;

/** Saluti e «come faccio a»: stanno in quasi ogni domanda e non dicono di che cosa si parla. */
const CORTESIA = new Set("fare faccio facciamo fa fanno ciao buongiorno buonasera salve grazie scusa scusate volevo vorrei sapere favore".split(" ").map(radice));

/** Una parola a pezzi di tre lettere: «assgenato» e «assegnato», «appaltatore» e «appalto» ne hanno molti in comune. */
const aPezzi = (parola: string) => Array.from({ length: parola.length }, (_, i) => `_${parola}_`.slice(i, i + 3));
/** Le parole che dicono qualcosa, ognuna coi suoi pezzi. */
const paroleAPezzi = (testo: string) => normalizza(testo).split(" ").map(radice)
  .filter(p => p.length > 1 && !VUOTE_RADICI.has(p) && !CORTESIA.has(p)).map(aPezzi);

/**
 * Somiglianza fra domanda e guide a pezzi di parola (BM25). Trova ciò che il vocabolario non conosce: refusi, parole
 * derivate, modi di dire scritti quasi uguali nei titoli. Da sola non basta: non sa che «bolla» e «DDT» sono la stessa cosa.
 */
/** Ogni quante guide la preparazione si lascia interrompere. */
const OGNI = 25;

function* preparaPezzi(guide: GuidaIndicizzata[]): Generator<undefined, (domanda: string) => {
  simile: Float64Array; ritrovata: (g: GuidaIndicizzata) => boolean;
}> {
  const quante: Map<string, number>[] = [];
  for (const g of guide) {
    if (quante.length % OGNI === 0) yield;
    const m = new Map<string, number>();
    const segna = (testo: string, peso: number) => { for (const t of paroleAPezzi(testo).flat()) m.set(t, (m.get(t) ?? 0) + peso); };
    segna(g.titolo, 2);
    for (const d of g.domande ?? []) segna(d, 1);
    for (const d of g.faq ?? []) segna(d, 0.5);
    quante.push(m);
  }
  const lunghezze = quante.map(m => { let s = 0; for (const n of m.values()) s += n; return s; });
  const media = lunghezze.reduce((a, b) => a + b, 0) / (guide.length || 1) || 1;
  const dove = new Map<string, { guida: number; peso: number }[]>();
  quante.forEach((m, guida) => {
    for (const [t, n] of m) {
      const voce = { guida, peso: n * 2.2 / (n + 1.2 * (0.5 + 0.5 * lunghezze[guida] / media)) };
      const elenco = dove.get(t);
      if (elenco) elenco.push(voce); else dove.set(t, [voce]);
    }
  });
  return (domanda: string) => {
    const punti = new Float64Array(guide.length);
    const scritte = paroleAPezzi(domanda);
    for (const t of new Set(scritte.flat())) {
      const elenco = dove.get(t) ?? [];
      const rarita = Math.log(1 + (guide.length - elenco.length + 0.5) / (elenco.length + 0.5));
      for (const { guida, peso } of elenco) punti[guida] += rarita * peso;
    }
    const massimo = punti.reduce((a, b) => Math.max(a, b), 0) || 1;
    /** Le parole della domanda devono stare insieme nella stessa frase della guida, non sparse fra domande diverse. */
    const ritrovata = ({ titolo, domande = [], faq = [] }: GuidaIndicizzata) => [titolo, ...domande, ...faq].some(frase => {
      const presenti = new Set(paroleAPezzi(frase).flat());
      const quanteParole = scritte.filter(p => p.filter(t => presenti.has(t)).length >= p.length * PAROLA_RITROVATA).length;
      return quanteParole >= 2 && quanteParole >= scritte.length * DOMANDA_RITROVATA;
    });
    return { simile: punti.map(p => p / massimo), ritrovata };
  };
}

/**
 * Somiglianza fra il racconto di chi scrive e tutti i modi di dire di una guida messi insieme, a pezzi di quattro
 * lettere. Chi scrive «esportare tutto, cambio programma» non usa nessun argomento conosciuto, e il voto lasciava fuori
 * la guida giusta. Serve solo a riempire le candidate: si prepara alla prima domanda incerta, non all'apertura.
 */
function preparaRacconti(guide: GuidaIndicizzata[]) {
  const pezzi = (testo: string) => {
    const m = new Map<string, number>();
    for (const parola of normalizza(testo).split(" ")) {
      const p = ` ${parola} `;
      for (let i = 0; i === 0 || i + 4 <= p.length; i++) { const t = p.slice(i, i + 4); m.set(t, (m.get(t) ?? 0) + 1); }
    }
    return m;
  };
  const dove = new Map<string, { guida: number; peso: number }[]>();
  guide.forEach((g, guida) => {
    for (const [t, n] of pezzi([g.titolo, ...(g.domande ?? [])].join(" "))) {
      const voce = { guida, peso: 1 + Math.log(n) };
      const elenco = dove.get(t);
      if (elenco) elenco.push(voce); else dove.set(t, [voce]);
    }
  });
  const rarita = (quante: number) => 1 + Math.log((1 + guide.length) / (1 + quante));
  const lunghezze = new Float64Array(guide.length);
  for (const elenco of dove.values()) {
    const r = rarita(elenco.length);
    for (const v of elenco) lunghezze[v.guida] += (v.peso * r) ** 2;
  }
  return (domanda: string, quante: number) => {
    const punti = new Float64Array(guide.length);
    for (const [t, n] of pezzi(domanda)) {
      const elenco = dove.get(t);
      if (!elenco) continue;
      const r = rarita(elenco.length);
      for (const v of elenco) punti[v.guida] += (1 + Math.log(n)) * r * v.peso * r;
    }
    return guide.map((guida, i) => ({ guida, voto: punti[i] / Math.sqrt(lunghezze[i] || 1) })).filter(r => r.voto > 0)
      .sort((a, b) => b.voto - a.voto).slice(0, quante).map(r => r.guida);
  };
}

export const proposte = (e: EsitoRicerca) => e.tipo === "trovata" ? [e.guida, ...e.altre] : e.tipo === "nessuna" ? e.vicine : e.guide;

/** Vale la pena di chiedere un aiuto solo se la ricerca non ha già risposto, chiesto un chiarimento o trovato un argomento. */
export const incerta = (e: EsitoRicerca, domanda: string) => (e.tipo === "scegli" || (e.tipo === "nessuna" && !e.chiedi)) && normalizza(domanda).split(" ").length >= 2;

/** Come si presenta una guida a chi sceglie: due titoli possono essere quasi uguali, le frasi dei clienti li distinguono. */
export const voceGuida = (g: GuidaIndicizzata) => (g.domande?.length ? `${g.titolo} — ${g.domande.slice(-2).join(" / ")}` : g.titolo).slice(0, 200);

/** Mette davanti le guide scelte. Nessuna scelta: quelle vicine restano visibili, ma non passano per una risposta. */
export function conScelte(e: EsitoRicerca, scelte: GuidaIndicizzata[]): EsitoRicerca {
  const prima = proposte(e);
  if (!scelte.length) return { tipo: "nessuna", vicine: prima.slice(0, 3) };
  return { tipo: "scegli", guide: [...new Set([...scelte, ...prima])].slice(0, 5) };
}

/** Le scelte comprendono anche le pagine chiuse. Se la più adatta è una di quelle lo si dice, senza mostrarne il titolo, e
 * sotto restano solo le altre scelte che si possono aprire. */
export function conAccesso(e: EsitoRicerca, scelte: string[], trova: (id: string) => GuidaIndicizzata | undefined): EsitoRicerca {
  const aperte = scelte.map(trova).filter((g): g is GuidaIndicizzata => !!g);
  return scelte.length && !trova(scelte[0]) ? { tipo: "nessuna", vicine: aperte, chiedi: LIMITE } : conScelte(e, aperte);
}

/** Quante delle meglio votate entrano comunque fra le candidate. */
const MEGLIO_VOTATE = 8;

const RACCONTI = new WeakMap<GuidaIndicizzata[], ReturnType<typeof preparaRacconti>>();
function racconti(guide: GuidaIndicizzata[]) {
  let pronti = RACCONTI.get(guide);
  if (!pronti) RACCONTI.set(guide, pronti = preparaRacconti(guide));
  return pronti;
}

type Motore = ReturnType<typeof prepara> extends Generator<unknown, infer R> ? R : never;
const PRONTI = new WeakMap<GuidaIndicizzata[], Motore>();
const AVVIATI = new WeakMap<GuidaIndicizzata[], ReturnType<typeof prepara>>();

/** Manda avanti la preparazione dell'elenco finché `ancora` lo permette; da dove era rimasta. */
function avanza(guide: GuidaIndicizzata[], ancora: () => boolean): Motore | undefined {
  let motore = PRONTI.get(guide);
  if (motore) return motore;
  let lavoro = AVVIATI.get(guide);
  if (!lavoro) AVVIATI.set(guide, lavoro = prepara(guide));
  do {
    const passo = lavoro.next();
    if (passo.done) {
      motore = passo.value;
      PRONTI.set(guide, motore);
      AVVIATI.delete(guide);
      return motore;
    }
  } while (ancora());
  return undefined;
}

/** Preparare duemila guide blocca la pagina per qualche istante: si fa una volta sola per lo stesso elenco. */
export function creaRicerca(guide: GuidaIndicizzata[]): Motore {
  return avanza(guide, () => true)!;
}

/**
 * Prepara la ricerca prima che serva, un pezzetto alla volta: chi poi scrive non trova la pagina ferma.
 * Se scrive mentre la preparazione è a metà, `creaRicerca` finisce il resto. Restituisce come fermarla.
 */
export function scaldaRicerca(guide: GuidaIndicizzata[]): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const pezzo = () => {
    const fino = performance.now() + 12;
    if (!avanza(guide, () => performance.now() < fino)) timer = setTimeout(pezzo, 16);
  };
  // La pagina prima si disegna, poi si lavora in sottofondo.
  timer = setTimeout(pezzo, 600);
  return () => clearTimeout(timer);
}

function* prepara(guide: GuidaIndicizzata[]) {
  const presenze = new Map<string, number>();
  const voci: Voce[] = [];
  for (const guida of guide) {
    if (voci.length % OGNI === 0) yield;
    const pesi = new Map<string, number>();
    const segna = (termini: Iterable<string>, peso: number) => { for (const t of termini) pesi.set(t, Math.max(pesi.get(t) ?? 0, peso)); };
    const titolo = leggi(guida.titolo);
    const domande = (guida.domande ?? []).map(leggi);
    segna(insieme(titolo), PESI.titolo);
    for (const d of domande) segna(insieme(d), PESI.domande);
    for (const f of guida.faq ?? []) segna(insieme(leggi(f)), PESI.faq);
    if (guida.testo) segna(insieme(leggi(guida.testo)), PESI.testo);
    for (const t of pesi.keys()) presenze.set(t, (presenze.get(t) ?? 0) + 1);
    voci.push({ guida, pesi, domande: [titolo, ...domande].map(d => ({ termini: insieme(d), azioni: d.azioni })), azioni: new Set([...titolo.azioni, ...domande.flatMap(d => [...d.azioni])]), titolo: insieme(titolo) });
  }
  // Una voce senza termini in comune avrebbe comunque punteggio zero.
  const indice = new Map<string, number[]>();
  voci.forEach((v, i) => {
    for (const t of v.pesi.keys()) {
      const lista = indice.get(t);
      if (lista) lista.push(i);
      else indice.set(t, [i]);
    }
  });
  // Correggi solo termini lunghi senza corrispondenza e con una sola
  // alternativa, limitatamente ai suggerimenti nel catalogo autorizzato.
  const vocabolario = new Set(guide.flatMap(g => normalizza([g.titolo, ...(g.domande ?? [])].join(" ")).split(" ")));
  const iniziali = new Map<string, string[]>();
  for (const parola of vocabolario) {
    if (parola.length < 5) continue;
    const c = parola[0];
    if (!iniziali.has(c)) iniziali.set(c, []);
    iniziali.get(c)!.push(parola);
  }
  function correggi(p: string) {
    if (p.length < 5) return p;
    const tecnico = suggerisciTermine(p);
    if (tecnico !== p && !vocabolario.has(p)) return tecnico;
    if (vocabolario.has(p)) return p;
    const simili = iniziali.get(p[0])?.filter(v => refuso(p, v));
    return simili?.length === 1 ? simili[0] : p;
  }
  const confrontaPezzi = yield* preparaPezzi(guide);
  const perId = new Map(guide.map(g => [g.id, g]));
  const rarita = (t: string) => Math.log(1 + guide.length / (1 + (presenze.get(t) ?? 0)));
  const lessico = [...presenze.keys()].filter(t => !t.startsWith("#"));
  /** Parole dei concetti: un refuso su «fatura» o «preventvo» deve arrivare al concetto, non perdersi. */
  const paroleConcetti = FRASI.filter(f => !f.frase.includes(" ") && f.frase.length >= 3);

  function risolvi(domanda: string): Lettura {
    const l = leggi(domanda);
    const parole: string[] = [];
    for (const p of l.parole) {
      // Una parola rarissima che somiglia a un concetto è quasi sempre un refuso finito anche in una guida («fatura»).
      const nota = presenze.get(p) ?? 0;
      const concetto = nota < 3 && p.length >= 4 ? paroleConcetti.find(f => f.frase.length >= 4 && f.frase[0] === p[0] && refuso(p, f.frase)) : undefined;
      if (concetto) { l.concetti.add(concetto.id); continue; }
      if (nota || p.length < 5) { parole.push(p); continue; }
      parole.push(lessico.filter(t => t.length >= 4 && refuso(p, t)).sort((a, b) => presenze.get(b)! - presenze.get(a)!)[0]
        ?? lessico.find(t => t.startsWith(p)) ?? p);
    }
    return { ...l, parole };
  }

  function punteggi(l: Lettura, domanda: string) {
    const termini = [...insieme(l)];
    // Un concetto riconosciuto dice più di una parola qualunque; una parola mai vista nelle guide pesa quanto le altre:
    // «congelare le lasagne» non deve trovare una risposta solo perché «posso» c’è dappertutto.
    const importanza = new Map(termini.map(t => [t, rarita(t) * (CONTORNO.has(t) ? 0.4 : t.startsWith("#") ? 1.5 : 1)]));
    const totale = termini.reduce((s, t) => s + importanza.get(t)!, 0) || 1;
    const { simile, ritrovata } = confrontaPezzi(domanda);
    const candidati = new Set(termini.flatMap(t => indice.get(t) ?? []));
    const votate = [...candidati].sort((a, b) => a - b).map(i => {
      const v = voci[i];
      let punti = 0, coperti = 0;
      for (const t of termini) {
        const peso = v.pesi.get(t);
        if (!peso) continue;
        punti += importanza.get(t)! * peso;
        coperti += importanza.get(t)! * (peso >= PESI.domande ? 1 : peso >= PESI.faq ? 0.6 : 0.25);
      }
      // Quanto la domanda somiglia a uno dei modi di chiederla, nel complesso e non parola per parola.
      let vicinanza = 0;
      for (const d of v.domande) {
        let comuni = 0, unione = totale;
        for (const t of d.termini) { if (importanza.has(t)) comuni += importanza.get(t)!; else unione += rarita(t); }
        // «Ho sbagliato una fattura» e «faccio una fattura» hanno le stesse parole ma vogliono due cose diverse.
        const diversa = l.azioni.size && d.azioni.size && ![...l.azioni].some(a => d.azioni.has(a));
        vicinanza = Math.max(vicinanza, comuni / unione * (diversa ? 0.45 : 1));
      }
      const copertura = coperti / totale;
      const massimo = PESI.titolo * totale;
      let voto = 0.45 * (punti / massimo) + 0.2 * copertura + 0.35 * vicinanza;
      if (voto > 0 && l.azioni.size) {
        const uguale = [...l.azioni].some(a => v.azioni.has(a));
        if (uguale) voto += 0.04;
        else if (l.azioni.has("mantenere") && v.azioni.has("eliminare")) voto -= 0.4;
        else if (l.azioni.has("creare") && v.azioni.has("eliminare")) voto -= 0.12;
        else if (l.azioni.has("eliminare") && v.azioni.has("creare")) voto -= 0.08;
      }
      // La guida parla di un guaio che la domanda non nomina: «fare una fattura» non è «fattura scartata».
      if (voto > 0) for (const t of v.titolo) if (SPECIFICI.has(t) && !importanza.has(t)) voto -= 0.13;
      // Chi parla di preventivi e non nomina la fattura sta ancora vendendo.
      if (voto > 0 && importanza.has("#preventivo") && !importanza.has("#fattura") && v.titolo.has("#fattura")) voto -= 0.13;
      // Le guide «come funziona» sono la mappa: non passano davanti a chi ha un lavoro preciso da fare.
      if (voto > 0 && v.guida.id.startsWith("come-") && !importanza.has("#funziona")) voto -= 0.2;
      // Le guide di tutti i giorni passano davanti alle pagine di dettaglio, se rispondono a buona parte della domanda.
      if (voto > 0 && v.guida.principale) voto += copertura >= 0.5 ? 0.17 : 0.085;
      // Si afferma solo se la guida risponde a tutti gli argomenti nominati, non alla maggior parte.
      const intera = [...l.concetti].every(c => CONTORNO.has(c) || (v.pesi.get(c) ?? 0) >= PESI.domande);
      return { guida: v.guida, titolo: v.titolo, voto, copertura, vicinanza, intera, simile: simile[i], ritrovata: () => ritrovata(v.guida), fa: !l.azioni.size || [...l.azioni].some(a => v.azioni.has(a)) };
    });
    // Il voto dice se la guida risponde e decide che cosa affermare; l'ordine tiene conto anche delle parole scritte quasi uguali.
    const massimo = votate.reduce((m, r) => Math.max(m, r.voto), 0);
    return votate.filter(r => r.voto > 0).map(r => ({ ...r, ordine: r.voto + PESO_PEZZI * massimo * r.simile })).sort((a, b) => b.ordine - a.ordine);
  }

  /** Chi scrive proprio il titolo di una guida, o uno dei suoi modi di chiederla, la trova senza dover scegliere. */
  const frase = (testo: string) => normalizza(testo).replace(/^come /, "");
  const alla_lettera = new Map<string, Set<GuidaIndicizzata>>();
  for (const g of guide) for (const d of [g.titolo, ...(g.domande ?? [])]) {
    const k = frase(d);
    // Una frase sola di argomento («ferie») resta una domanda aperta; una condivisa fra due guide non sceglie.
    if (k.split(" ").length < 3) continue;
    if (!alla_lettera.has(k)) alla_lettera.set(k, new Set());
    alla_lettera.get(k)!.add(g);
  }

  // I titoli visibili identificano una lezione anche quando una vecchia domanda
  // coincide con un alias. Conserviamo le alternative per gli omonimi.
  const titoliVisibili = new Map<string, Set<GuidaIndicizzata>>();
  for (const g of guide) {
    for (const titolo of [g.titolo, g.titoloBreve]) {
      if (!titolo) continue;
      const chiave = normalizza(titolo);
      if (!titoliVisibili.has(chiave)) titoliVisibili.set(chiave, new Set());
      titoliVisibili.get(chiave)!.add(g);
    }
  }

  function principale(domanda: string): EsitoRicerca {
    const q = normalizza(domanda);
    const sicurezza = PRIMA_DI_RISPONDERE[0];
    const orientamento = sicurezza.se.test(q) ? sicurezza : orienta(q);
    if (orientamento) return { tipo: "nessuna", chiedi: orientamento.chiedi, vicine: orientamento.guide.map(id => perId.get(id)).filter((g): g is GuidaIndicizzata => !!g) };
    const titoli = titoliVisibili.get(q);
    if (titoli?.size === 1) {
      const [guida] = titoli;
      const altre = [...(alla_lettera.get(frase(q)) ?? [])].filter(g => g !== guida);
      return { tipo: "trovata", guida, altre };
    }
    if (titoli?.size) return { tipo: "scegli", guide: [...titoli] };
    const id = destinazione(q);
    if (id) {
      const guida = perId.get(id);
      return guida ? { tipo: "trovata", guida, altre: [] } : { tipo: "nessuna", vicine: [], chiedi: LIMITE };
    }
    const corrispondenze = alla_lettera.get(frase(domanda));
    if (corrispondenze && corrispondenze.size > 1) {
      // Mantieni tutte le corrispondenze testuali prima dei risultati approssimati.
      const priorita = (g: GuidaIndicizzata) => Number(!!g.principale) + Number((g.domande ?? []).some(d => normalizza(d) === q));
      return { tipo: "scegli", guide: [...corrispondenze].sort((a,b) => priorita(b) - priorita(a)) };
    }
    const scritta = corrispondenze?.values().next().value;
    if (scritta) return { tipo: "trovata", guida: scritta, altre: punteggi(risolvi(domanda), domanda).map(r => r.guida).filter(g => g !== scritta).slice(0, 4) };
    // «Tempo» e «domani» stanno in tante guide, ma il meteo non è una di quelle; e una partita di ieri non è una partita IVA.
    if (/\bpartita (di (calcio|pallone)|ieri|stasera|domenica)\b|\bmal di (testa|schiena|denti|pancia|gola)\b/.test(q)) return { tipo: "nessuna", vicine: [] };
    if (/^(che tempo (fa|fara)|previsioni del tempo|(il )?meteo (di )?(oggi|domani))\b/.test(q)) return { tipo: "nessuna", vicine: [] };
    const domandaPrima = daChiedere(domanda);
    if (domandaPrima) return { tipo: "nessuna", vicine: domandaPrima.guide.map(id => perId.get(id)).filter(g => !!g), chiedi: domandaPrima.chiedi };
    const l = risolvi(domanda);
    const termini = insieme(l);
    if (!termini.size) return { tipo: "nessuna", vicine: [] };
    const elenco = punteggi(l, domanda);
    if (!elenco.length) return { tipo: "nessuna", vicine: [] };
    const [prima] = elenco;
    /** Il voto migliore fra le altre: si afferma solo se la prima stacca davvero. */
    const seconda = elenco.slice(1).reduce((m, r) => Math.max(m, r.voto), 0);
    /** Le guide scritte con le stesse parole della domanda: si propongono dicendo che non è una risposta sicura. */
    const somiglianti = elenco.slice(0, 20).filter(r => r.vicinanza >= 0.2 && r.ritrovata()).slice(0, 3).map(r => r.guida);
    const guide = elenco.map(r => r.guida);
    // Un solo argomento e nessun fatto: si chiede, non si indovina.
    const sostanza = [...termini].filter(t => !CONTORNO.has(t));
    if (sostanza.length <= 1 && !l.azioni.size && !FATTI.has(sostanza[0])) {
      const argomento = sostanza[0] ?? [...termini][0];
      // Chi scrive solo l'argomento parte dalla mappa di quell'argomento.
      const mappa = (g: GuidaIndicizzata) => Number(g.id.startsWith("come-") && g.id !== "come-giro-lavoro" && leggi(g.titolo).concetti.has(argomento));
      const principali = elenco.filter(r => r.guida.principale).map(r => r.guida).sort((a, b) => mappa(b) - mappa(a));
      return { tipo: "generica", argomento, guide: [...new Set([...principali, ...guide])].slice(0, 8) };
    }
    // Senza nemmeno un argomento riconosciuto ci vuole una somiglianza forte con un modo di chiederla: «che tempo fa domani» non è una guida.
    if (!l.concetti.size && prima.copertura < 0.75 && (prima.copertura < 0.5 || prima.vicinanza < 0.3)) return { tipo: "nessuna", vicine: somiglianti };
    if (prima.copertura < 0.4 || prima.voto < 0.3 || prima.vicinanza < SOMIGLIANZA_MINIMA) return { tipo: "nessuna", vicine: guide.slice(0, 3) };
    // «Una bolla per portare il materiale»: se un'altra guida ha nel titolo un argomento nominato che alla prima manca, si fa scegliere.
    const contesa = elenco.slice(1, 4).some(r => r.voto >= prima.voto * 0.7 && [...l.concetti].some(c => !CONTORNO.has(c) && r.titolo.has(c) && !prima.titolo.has(c)));
    // Senza un argomento riconosciuto si propone, non si afferma. E si afferma solo se anche le parole scritte vanno lì.
    if (!contesa && prima.simile >= 0.6 && l.concetti.size && prima.voto >= 0.6 && prima.copertura >= 0.8 && prima.fa && prima.intera && prima.voto - seconda >= 0.15) return { tipo: "trovata", guida: prima.guida, altre: guide.slice(1, 5) };
    return { tipo: "scegli", guide: elenco.filter((r, i) => i < 3 || r.ordine >= prima.ordine * 0.7).slice(0, 5).map(r => r.guida) };
  }
  // Secondo indice solo per le formulazioni incerte. Non trasforma un suggerimento in un'istruzione.
  function cerca(domanda: string): EsitoRicerca {
    const originale = principale(domanda);
    const pulita = normalizza(domanda).replace(/^(buongiorno|buonasera|ciao|salve) /, "");
    if (titoliVisibili.has(normalizza(domanda))) return originale;
    const forma = pulita.split(" ").map(correggi).join(" ");
    let e = originale;
    if (forma !== pulita && !alla_lettera.has(frase(domanda))) {
      const altro = principale(forma);
      if (altro.tipo === "nessuna" && altro.chiedi?.startsWith("Fermati")) return altro;
      // Mantieni il chiarimento, ma recupera le guide pertinenti dopo la correzione.
      if (e.tipo === "nessuna" && e.chiedi) {
        return altro.tipo === "nessuna" && altro.chiedi === e.chiedi && altro.vicine.length > e.vicine.length ? altro : e;
      }
      if (altro.tipo === "trovata" && (e.tipo !== "trovata" || e.guida !== altro.guida)) e = {tipo:"scegli", guide:[altro.guida,...altro.altre]};
      else if (altro.tipo === "scegli") e = altro;
    }
    if (e.tipo === "nessuna" && e.chiedi) return e;
    const q = normalizza(domanda);
    const composte = alternative(q);
    if (composte && e.tipo !== "nessuna") {
      const guide = composte.map(id => perId.get(id)).filter((g): g is GuidaIndicizzata => !!g);
      return guide.length ? { tipo: "scegli", guide } : { tipo: "nessuna", chiedi: LIMITE, vicine: [] };
    }
    const contesto = contestoOperativo(pulita) ?? contestoOperativo(forma);
    if (contesto) {
      const guida = contesto.id && perId.get(contesto.id);
      if (guida) return { tipo: "trovata", guida, altre: [] };
      return { tipo: "nessuna", vicine: [], chiedi: contesto.avviso ?? LIMITE };
    }
    const esatte = alla_lettera.get(frase(domanda));

    const corretta = forma;
    const temi = [...new Set([...argomenti(q), ...(q === corretta ? [] : argomenti(corretta))])].map(id => perId.get(id)).filter((g): g is GuidaIndicizzata => !!g);
    if (esatte && esatte.size > 1 && e.tipo === "scegli") {
      const precise = temi.filter(g => esatte.has(g));
      return { tipo: "scegli", guide: [...new Set([...precise, ...e.guide])] };
    }
    if (temi.length && (e.tipo !== "trovata" || (!esatte && e.guida !== temi[0]))) {
      const vicine = e.tipo === "trovata" ? [e.guida, ...e.altre] : e.tipo === "nessuna" ? e.vicine : e.guide;
      return { tipo: "scegli", guide: [...new Set([...temi, ...vicine])].slice(0, 5) };
    }
    return e;
  }
  const elenco = (d: string) => punteggi(risolvi(d), d);
  /** Le guide fra cui far scegliere quando la ricerca è incerta: prima quelle già proposte e le meglio votate, poi
   * soprattutto quelle che somigliano nel racconto. Queste ultime si cercano in tutto l'archivio: se la guida giusta è
   * di una pagina chiusa va detto, invece di proporre quella sbagliata che si può aprire. */
  const candidate = (d: string, quante: number, tutte = guide) => {
    const votate = elenco(d).map(r => r.guida);
    const simili = racconti(tutte)(d, quante * 2);
    const punti = new Map<GuidaIndicizzata, number>();
    const segna = (lista: GuidaIndicizzata[], peso: number) => lista.forEach((g, i) => punti.set(g, (punti.get(g) ?? 0) + peso / (20 + i)));
    segna(simili, 2);
    segna(votate.slice(0, quante * 2), 1);
    const insiemi = [...punti].sort((a, b) => b[1] - a[1]).map(([g]) => g);
    return [...new Set([...proposte(cerca(d)), ...votate.slice(0, MEGLIO_VOTATE), ...insiemi])].slice(0, quante);
  };
  return { cerca, elenco, candidate, trova: (id: string) => perId.get(id) };
}

/**
 * Si cerca fra tutte le guide e poi si toglie ciò che la persona non può aprire: cercando solo fra le sue, a chi non
 * vede le fatture «come registro un incasso» apriva con sicurezza un'altra guida. I titoli tolti non si mostrano.
 */
export function perAccesso(esito: EsitoRicerca, ammessa: (g: GuidaIndicizzata) => boolean): EsitoRicerca {
  const negata: EsitoRicerca = { tipo: "nessuna", vicine: [], chiedi: LIMITE };
  if (esito.tipo === "trovata") return ammessa(esito.guida) ? { ...esito, altre: esito.altre.filter(ammessa) } : negata;
  if (esito.tipo === "nessuna") return { ...esito, vicine: esito.vicine.filter(ammessa) };
  const guide = esito.guide.filter(ammessa);
  return guide.length ? { ...esito, guide } : negata;
}
