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
