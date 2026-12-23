export const puc = {
  regione: "Centro Italia · Cratere sisma 2016",
  anno: "2026",
  versione: "PUC26-AT-RU-PR",
  nome: "PUC 2026 · Attrezzature, prodotti e risorse umane",
  url_fonte: "https://sisma2016.gov.it/puc-2026/",
  licenza: "",
};
/** Fonti ufficiali fuori dalle regioni: [nome, pagina, cosa c'è]. Verificate il 22/12/2026 dove c'è l'anno. */
export const riferimentiEsterni = [
  [
    "PUC 2026 · Cratere sisma 2016",
    puc.url_fonte,
    "Lavorazioni, attrezzature, prodotti e manodopera per la ricostruzione in Centro Italia. I prezzi delle lavorazioni sono anche in Excel (tabella di trascodifica, aggiornata al decreto 584/2026).",
  ],
  [
    "ANAS 2026 Rev. 1",
    "https://www.stradeanas.it/it/elenco-prezzi",
    "Strade: nuove costruzioni, manutenzione, sicurezza, impianti, prove. Cinque PDF. La pagina non indica una licenza: chiedere prima di caricarli.",
  ],
  [
    "RFI · Prestazioni e lavori",
    "https://www.rfi.it/it/fornitori-e-gare/regole-e-documentazione/tariffe-di-prestazioni-e-lavori.html",
    "Opere civili e manutenzioni ferroviarie. Verificare i diritti di riuso.",
  ],
  [
    "Camera di commercio di Bergamo",
    "https://bg.camcom.it/informazione-economica/statistica-e-prezzi/prezzi-informativi-delle-opere-edili",
    "Opere edili. Verificare abbonamento e diritti di importazione.",
  ],
  [
    "Camera di commercio di Cuneo",
    "https://cn.camcom.it/prezzi/prezzario-delle-opere-edili-impiantistiche",
    "Edilizia e impianti, anche in Excel. Licenza CC BY-NC-SA: vietato l'uso commerciale, non caricare senza un accordo.",
  ],
  [
    "Camera di commercio di Modena",
    "https://www.mo.camcom.it/tutela-legalita-mercato/prezzi-informativi-delle-opere-edili-in-modena",
    "Prezzi informativi provinciali. Solo consultazione.",
  ],
  [
    "Comune di Venezia",
    "https://www.comune.venezia.it/it/prezzari",
    "Prezzari comunali. Verificare edizione e licenza prima del riuso.",
  ],
];
/** Testo UTF-8 ottenuto con pdftotext -layout. Si mantiene il contesto del codice padre. */
export function matricePuc(testo: string) {
  if (!testo.includes("Prezzario PUC26"))
    throw new Error(
      "Atteso il testo con layout del PUC 2026, volume AT-RU-PR.",
    );
  const matrice = [["Codice", "Descrizione", "UDM", "Prezzo", "Capitolo"]];
  const visti = new Set<string>();
  const padri = new Map<string, string[]>();
  let corrente: string[] | undefined;
  const gruppi = {
    AT: "Attrezzature e noli",
    PR: "Prodotti da costruzione",
    RU: "Risorse umane",
  };
  for (const linea of testo.split(/[\r\n\f]+/)) {
    const s = linea.trim();
    if (!s || s.includes("Prezzario PUC26") || s.startsWith("Powered by"))
      continue;
    const codice = s.match(
      /^((AT|PR|RU)\.[^\s.]+\.[^\s.]+(?:\.[^\s.]+)?)\s+(.*)$/,
    );
    if (!codice) {
      if (/€\s*[\d.,]+$/.test(s))
        throw new Error("Prezzo senza codice. Verifica il layout del file.");
      if (
        /^\s{10,}/.test(linea) &&
        !s.includes("  ") &&
        !s.includes(" - ") &&
        !s.includes(".....") &&
        corrente
      )
        corrente[1] += " " + s;
      else corrente = undefined;
      continue;
    }
    const [, id, gruppo, corpo] = codice;
    if (id.split(".").length === 3 && !corpo.includes("€")) {
      corrente = [id, corpo];
      padri.set(id, corrente);
      continue;
    }
    if (visti.has(id)) throw new Error("Codice duplicato " + id);
    visti.add(id);
    if (/(?:n\.r\.|[\d,]+%)$/.test(corpo)) {
      corrente = [id, corpo, "", "", gruppi[gruppo as keyof typeof gruppi]];
      matrice.push(corrente);
      continue;
    }
    const campi = corpo.match(
      /^(.*?)\s{2,}(\S+(?: \S+){0,2})\s+€\s*([\d.]+,\d{2})$/,
    );
    if (!campi) {
      if (!/€\s*[\d.]+,\d{2}$/.test(corpo))
        throw new Error("Verifica prezzo alla voce " + id);
      corrente = [id, corpo, "", "", gruppi[gruppo as keyof typeof gruppi]];
      matrice.push(corrente);
      continue;
    }
    const padre = padri.get(id.substring(0, id.lastIndexOf(".")));
    corrente = [
      id,
      [padre?.[1], campi[1]].filter(Boolean).join(" · "),
      campi[2].trim().replace(/^€\//, ""),
      campi[3],
      gruppi[gruppo as keyof typeof gruppi],
    ];
    matrice.push(corrente);
  }
  if (!visti.size) throw new Error("Nessuna risorsa PUC nel testo.");
  return matrice;
}
