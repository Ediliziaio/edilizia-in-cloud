/**
 * Dove si trova una cosa nel gestionale (08/12/2026).
 *
 * Florin preferisce il percorso passo per passo ai link. Il percorso però non
 * lo scrive il modello a memoria — si inventava menu che non esistono — ma
 * viene da qui, con i nomi veri del menu (src/lib/sidebarConfig.ts e le schede
 * della commessa in src/lib/orders/detailNavigation.ts). Il filtro dei percorsi
 * inventati (senzaPercorsiMenu) lascia passare solo questi.
 */

export const PERCORSI_APP: Record<string, string> = {
  commesse: "Cantieri & Lavori → Commesse",
  programmazione: "Cantieri & Lavori → Programmazione",
  clienti: "Cantieri & Lavori → Clienti",
  operai_e_mezzi: "Cantieri & Lavori → Manodopera e Mezzi",
  magazzino: "Cantieri & Lavori → Magazzino",
  calendario: "Cantieri & Lavori → Calendario",
  assistenza: "Cantieri & Lavori → Assistenza",
  fatture: "Finanza → Fatture",
  fatture_ricevute: "Finanza → Fatture Ricevute",
  scadenzario: "Finanza → Scadenzario",
  costi: "Finanza → Costi",
  personale: "Persone → Gestione del Personale",
};

/** Il percorso di una commessa: si cerca per codice e si apre la scheda giusta. */
export function percorsoCommessa(codice: string, scheda: "Cantiere" | null = "Cantiere"): string {
  return `${PERCORSI_APP.commesse} → cerca ${codice} → scheda ${scheda ?? "Panoramica"}`.replace(/ → scheda Panoramica$/, "");
}

// Un percorso di commessa come lo scrive percorsoCommessa (il codice può cambiare).
const PERCORSO_COMMESSA = /Cantieri & Lavori → Commesse → cerca [^\s*→]+(?: → scheda Cantiere)?/g;

/** I percorsi veri presenti nel testo, da proteggere dal filtro dei menu inventati. */
export function percorsiVeriNelTesto(testo: string): string[] {
  const trovati = new Set<string>(testo.match(PERCORSO_COMMESSA) ?? []);
  for (const p of Object.values(PERCORSI_APP)) if (testo.includes(p)) trovati.add(p);
  // Prima i più lunghi: «Commesse → cerca …» contiene «Commesse».
  return [...trovati].sort((a, b) => b.length - a.length);
}

/** Le righe da dare al modello: i soli percorsi che può citare. */
export function percorsiPerIlPrompt(): string {
  return Object.values(PERCORSI_APP).map((p) => `• ${p}`).join("\n");
}

/**
 * La regola nel prompt non basta (08/12/2026, prova dal vivo come Giulia): dopo il percorso giusto
 * il modello aggiunge «Lì vedi… Puoi filtrarle per cliente, data o stato», tutto inventato, e per
 * ciò che non è nell'elenco nomina sezioni a caso («Impostazioni o Profilo, dipende da come è
 * organizzato il menu»). Quando la domanda è «dove lo trovo nell'app?», il testo si pulisce qui.
 */
const DOMANDA_DOVE = /\bdove\b[^?\n]{0,40}?\b(?:vedo|trovo|cambio|imposto|modifico|aggiungo|carico|guardo|controllo|metto|cerco|inserisco|creo|vedere|trovare|cambiare|impostare|modificare|aggiungere|controllare)\b|\bcome ci arrivo\b/i;

export const PERCORSO_NON_NOTO = "Il percorso preciso non lo so: cercalo nell'app.";

export function eDomandaDove(domanda: string): boolean {
  return DOMANDA_DOVE.test(domanda);
}

// Frasi che descrivono la pagina: il modello non sa com'è fatta, quindi le inventa.
const DESCRIVE_PAGINA = /^(?:lì|li|là|qui|da lì|dentro)(?=[\s,]).*\b(?:trovi|vedi|puoi|c['’]è|ci sono|hai|compaiono|trovano)\b|\bpuoi (?:filtrar|ordinar|cercar|esportar|scaricar|raggruppar)|\b(?:filtri|colonne|bottone|pulsante|icona)\b/i;
const SEZIONE_NOMINATA = /\b(?:sezione|pagina|menu|voce|scheda|impostazioni|profilo)\b/i;

export function soloIlPercorso(domanda: string, risposta: string): string {
  if (!eDomandaDove(domanda)) return risposta;
  const veri = percorsiVeriNelTesto(risposta);
  if (/dipende da come/i.test(risposta) || (!veri.length && SEZIONE_NOMINATA.test(risposta))) return PERCORSO_NON_NOTO;
  return risposta
    .split("\n")
    .map((riga) => riga.split(/(?<=[.!?])\s+/).filter((frase) => !DESCRIVE_PAGINA.test(frase.trim())).join(" "))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim() || PERCORSO_NON_NOTO;
}
