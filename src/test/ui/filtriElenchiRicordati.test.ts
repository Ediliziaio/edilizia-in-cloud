/**
 * Gli elenchi che il 01/12/2026 hanno avuto la memoria dei filtri.
 *
 * «Sulle fatture ricevute se apro una fattura e torno indietro la ricerca resta; sulle
 * emesse no, e nemmeno sul resto.» Il comportamento vero è provato dal vivo in
 * `filtriUrl.test.tsx` (la memoria dell'elenco) e in `ricercaRicordata.test.tsx` (il campo
 * di ricerca legato all'indirizzo nei due versi). Qui si controlla che QUESTE pagine ci
 * siano sopra, e che non ci ricaschino: sono pagine da mille righe e i loro altri test
 * fanno lo stesso, disegnarle costerebbe più di quello che proverebbe.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const leggi = (percorso: string) => readFileSync(percorso, "utf8");

describe("le fatture emesse", () => {
  const pagina = leggi("src/pages/azienda/fatturazione/DocumentiFiscaliList.tsx");

  it("hanno i filtri nell'indirizzo con la memoria dell'elenco", () => {
    expect(pagina).toContain('useFiltriUrl("emesse"');
  });

  it("la ricerca sta nel campo legato all'indirizzo, non in un useState letto una volta", () => {
    expect(pagina).toContain("useRicercaUrl(");
    expect(pagina, "la ricerca è tornata in useState").not.toMatch(/const \[searchRaw, set/);
  });

  it("la pagina mostrata è quella dell'indirizzo, così chi torna ai risultati li ritrova", () => {
    expect(pagina).toContain('const page = Math.max(0, (Number(searchParams.get("pagina")) || 1) - 1)');
    expect(pagina, "la pagina è tornata una copia in useState").not.toMatch(/\[page, setPage\]/);
  });
});

describe("i rapportini", () => {
  const pagina = leggi("src/pages/azienda/RapportiniCommesse.tsx");
  // La chiamata alla memoria, dall'inizio alla parentesi che la chiude.
  const memoria = pagina.slice(
    pagina.indexOf("useOperationalViewMemory("),
    pagina.indexOf("useOperationalViewMemory(") + 700,
  );

  it("ricordano i filtri, che stavano già tutti nell'indirizzo", () => {
    expect(pagina).toContain('useOperationalViewMemory(\n    "rapportini"');
    for (const filtro of ["rap_sezione", "rap_periodo", "rap_cantiere", "rap_persona", "rap_stato", "rap_q"]) {
      expect(memoria, `${filtro} non è ricordato`).toContain(filtro);
    }
  });

  it("non ricordano il rapportino aperto: non è un filtro", () => {
    expect(memoria).not.toContain('"rap_id"');
  });

  it("gli arretrati si ricordano ma non si rimettono, come il Cestino", () => {
    expect(memoria).toContain('nonRipristinare: { rap_arretrato: ["1"] }');
  });
});

describe("i preventivi", () => {
  const elenco = leggi("src/components/marketing/preventivi/UnifiedPreventiviList.tsx");

  it("hanno i filtri nell'indirizzo con la memoria dell'elenco", () => {
    expect(elenco).toContain('useFiltriUrl("preventivi"');
    expect(elenco).toContain("useRicercaUrl(");
  });

  it("nessun filtro è rimasto in useState", () => {
    for (const filtro of ["search", "statoTab", "filters", "vista", "visualizzazione"]) {
      expect(elenco, `${filtro} è ancora in useState`).not.toMatch(
        new RegExp(`const \\[${filtro}, set`),
      );
    }
  });

  it("la vista si salva da sola: restano i filtri, non la ricerca e le date", () => {
    expect(elenco).toContain('["tipi", "stati", "comm", "min", "max", "sort"]');
    expect(elenco).not.toContain("Vista personale\")");
  });

  it("anche importi, date e stati del pannello finiscono nell'indirizzo", () => {
    // Prima ne andavano solo tre (tipi, commerciale, ordine): gli altri si perdevano
    // anche col tasto indietro.
    for (const chiave of ["stati:", "min:", "max:", "dal:", "al:"]) {
      expect(elenco).toContain(chiave);
    }
  });

  it("non c'è più l'effetto che rispecchiava i filtri nell'indirizzo", () => {
    // Era lui a riscrivere l'indirizzo con lo stato vuoto appena la memoria lo ripristinava.
    expect(elenco).not.toContain("Sync URL ←→ stato filtri");
  });
});

describe("il giornale dei lavori", () => {
  const pagina = leggi("src/pages/azienda/GiornaleLavori.tsx");

  it("ricorda il cantiere scelto", () => {
    expect(pagina).toContain('useFiltriUrl("giornale", { ordine: "" })');
    expect(pagina).not.toMatch(/useState\(orderIdFisso \|\|/);
  });

  it("dentro una commessa il cantiere resta quello della commessa", () => {
    expect(pagina).toContain("selectedOrderId={orderIdFisso}");
  });
});

describe("lo scadenzario", () => {
  const pagina = leggi("src/pages/azienda/billing/Scadenzario.tsx");

  it("ha i filtri nell'indirizzo con la memoria dell'elenco", () => {
    expect(pagina).toContain('useFiltriUrl(\n    "scadenzario"');
    expect(pagina).toContain("useRicercaUrl(");
  });

  it("nessun filtro è rimasto in useState", () => {
    // Periodo, anno e date l'indirizzo le aveva già; ricerca, modalità, fornitore,
    // cantiere, importi e note si perdevano a ogni uscita dalla pagina.
    for (const filtro of [
      "tab", "search", "datePreset", "yearFilter", "customFrom", "customTo",
      "filterMetodo", "filterFornitore", "filterCommessa", "filterAltri", "ritornoPeriodo",
    ]) {
      expect(pagina, `${filtro} è ancora in useState`).not.toMatch(
        new RegExp(`const \\[${filtro}, set`),
      );
    }
  });

  it("il fornitore e il cantiere portano anche l'etichetta, se no il filtro torna senza nome", () => {
    expect(pagina).toContain("forn_et");
    expect(pagina).toContain("comm_et");
  });

  it("le annullate non si rimettono, e «Arretrato» non si ricorda affatto", () => {
    expect(pagina).toContain('{ vista: ["annullate"] }');
    expect(pagina).toContain('["arretrato", "rp", "ra", "rd", "rl"]');
  });

  it("non c'è più l'effetto che riscriveva l'indirizzo dalle scelte", () => {
    // Era lui a cancellare il ripristino della memoria, e buttava via gli altri parametri.
    expect(pagina).not.toContain("Le scelte restano nell'indirizzo");
  });
});

describe("la prima nota", () => {
  const pagina = leggi("src/pages/azienda/PrimaNota.tsx");

  it("ha i filtri nell'indirizzo, dove prima non c'era niente", () => {
    expect(pagina).toContain('useFiltriUrl("prima-nota"');
    expect(pagina).toContain("useRicercaUrl(");
  });

  it("nessun filtro è rimasto in useState", () => {
    for (const filtro of ["contoFiltro", "fromDate", "toDate", "direction", "search", "autoView"]) {
      expect(pagina, `${filtro} è ancora in useState`).not.toMatch(
        new RegExp(`const \\[${filtro}, set`),
      );
    }
  });

  it("senza niente in memoria si apre sul mese corrente, come prima", () => {
    expect(pagina).toContain("conto: \"tutti\", dal: meseDiPartenza.da, al: meseDiPartenza.a");
  });
});

describe("i contatti", () => {
  const pagina = leggi("src/pages/azienda/marketing/MarketingContacts.tsx");

  it("ricordano i filtri, che l'indirizzo aveva già quasi tutti", () => {
    expect(pagina).toContain('useOperationalViewMemory(\n    "contatti"');
    expect(pagina).toContain("useRicercaUrl(");
  });

  it("il pannello dei filtri non è più l'unico rimasto in useState", () => {
    expect(pagina).not.toMatch(/const \[filters, set/);
    expect(pagina).toContain("leggiFiltriContatti(urlFilters.filtri)");
    expect(pagina).toContain("scriviFiltriContatti(f)");
  });

  it("le deviazioni dai grafici stanno nell'indirizzo ma non in memoria", () => {
    // Chi arriva da un grafico deve vedere quel taglio e nient'altro, se no il numero del
    // grafico e quello dell'elenco non tornano.
    expect(pagina).toContain('nonRicordare: ["filter", "assegnati", "mese", "source"]');
  });
});

describe("la contabilità generale", () => {
  const pagina = leggi("src/components/contabilita/ContabilitaGenerale.tsx");

  it("ricorda vista, esercizio e conto del mastrino", () => {
    expect(pagina).toContain('useOperationalViewMemory("contabilita", ["vista", "anno", "conto", "iva"])');
  });

  it("non ricorda «Nuova scrittura»: è una finestra, non un filtro", () => {
    const memoria = pagina.slice(pagina.indexOf('useOperationalViewMemory("contabilita"'), pagina.indexOf('const richiesta'));
    expect(memoria).not.toContain("nuova");
  });

  it("scritture e libro giornale: ricerca, mese, origine e storni nell'indirizzo", () => {
    expect(pagina).toContain('useFiltriUrl("cg-scritture"');
    for (const filtro of ["cerca", "mese", "filtro", "mostraStorico"]) {
      expect(pagina, `${filtro} è ancora in useState`).not.toMatch(
        new RegExp(`const \\[${filtro}, set`),
      );
    }
  });

  it("i nomi hanno il prefisso cg_: «mese» nell'indirizzo è già il mese fiscale", () => {
    // Senza prefisso il filtro del mese delle scritture e il mese fiscale (1-12) delle
    // altre viste si pestano i piedi nello stesso indirizzo.
    expect(pagina).toContain("cg_mese");
    expect(pagina).not.toMatch(/useFiltriUrl\("cg-scritture", \{[^}]*\bmese:/);
  });

  it("il piano dei conti ricorda ricerca e «solo da confermare»", () => {
    expect(pagina).toContain('useFiltriUrl("cg-conti", { pc_cerca: "", pc_daconf: "0" })');
    expect(pagina).not.toMatch(/const \[ricerca, set/);
    expect(pagina).not.toMatch(/const \[soloDaConfermare, set/);
  });
});
