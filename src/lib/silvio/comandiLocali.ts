// Corrispondenza completa per non interpretare richieste ambigue come comandi.
const comandi = [
  { id: "flows.open", richiesta: /^(?:apri |mostra )?(?:le )?automazioni$/, nome: "Automazioni", url: "/azienda/automazioni", diritto: "automazioni" },
  { id: "orders.open", richiesta: /^(?:apri |mostra )?(?:le )?commesse$/, nome: "Commesse", url: "/azienda/ordini", diritto: "ordini" },
  { id: "tasks.open", richiesta: /^(?:mostra le |elenco )attività$/, nome: "Elenco attività", url: "/azienda/attivita", diritto: "attivita" },
  { id: "receivables.open", richiesta: /^(?:quali crediti sono ancora aperti|crediti aperti|da incassare)$/, nome: "Da incassare · tutti gli anni", url: "/azienda/scadenzario?vista=da_incassare&periodo=anno&anno=all", diritto: "scadenze" },
  { id: "receivables.overdue", richiesta: /^(?:quali incassi sono scaduti|incassi scaduti|scadenze scadute)$/, nome: "Scadute · incassi e pagamenti", url: "/azienda/scadenzario?vista=scadute&periodo=anno&anno=all", diritto: "scadenze" },
  { id: "payables.month", richiesta: /^(?:quali pagamenti sono previsti questo mese|pagamenti del mese|da pagare questo mese)$/, nome: "Da pagare · mese corrente", url: "/azienda/scadenzario?vista=da_pagare", diritto: "scadenze" },
  { id: "ddt.received", richiesta: /^(?:ddt|apri ddt|ddt ricevuti)$/, nome: "DDT ricevuti", url: "/azienda/ordini?tab=ddt", diritto: "ordini" },
  { id: "orders.prepare", richiesta: /^(?:nuova commessa|prepara commessa)$/, nome: "Prepara commessa", url: "/azienda/ordini/nuovo", diritto: "creazione" },
  { id: "tasks.prepare", richiesta: /^(?:nuova attività|apri attività|prepara attività)$/, nome: "Attività", url: "/azienda/attivita?tab=attivita", diritto: "attivita" },
  { id: "support.request", richiesta: /^(?:assistenza|chiedi assistenza|apri assistenza)$/, nome: "Assistenza", url: null as string | null, diritto: "assistenza" },
] as const;

export function comandoLocale(testo: string, diritti: Partial<Record<typeof comandi[number]["diritto"], boolean>>) {
  if (testo.length > 100) return null;
  const frase = testo.toLowerCase().trim().replace(/[?.!]$/, "").replace(/\s+/g, " ");
  return comandi.find(c => diritti[c.diritto] === true && c.richiesta.test(frase)) ?? null;
}
