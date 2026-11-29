import { describe, expect, it } from "vitest";
import { CATALOGO_INTERVENTI_EDILIZI, completezzaInterventoEdilizio, computaInterventiEdilizi, creaInterventoEdilizio, firmaInterventoEdilizio, primitiveInterventiEdilizi, misuraTrattoIntervento, riferimentoEvidenzaSicuro, validaInterventiEdilizi, type FamigliaInterventoEdilizio, type InterventoEdilizio } from "../../../shared/planimetrie/interventiEdilizi.ts";
import type { StatoPianta } from "../../../shared/planimetrie/modello.ts";

const contesto = { installati: { "intervento-manutenzione": { impiantoId: "impianto-test", verbaleId: "verbale-test", stato: "verificato" as const } } };
const pianta: StatoPianta = { muri: [], locali: [{ id: "bagno", nome: "Bagno", destinazione: "bagno", origine: "rilevata", altezza: 270, contorno: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }] }], aperture: [], quote: [], testi: [], elementi: [{ id: "pompa", tipo: "pompa", posizione: { x: 100, y: 100 }, larghezza: 50, profondita: 40, rotazione: 0, origine: "rilevata" }] };
function completa(famiglia: FamigliaInterventoEdilizio): InterventoEdilizio {
  const s = CATALOGO_INTERVENTI_EDILIZI.find(s => s.id === famiglia)!;
  const i = creaInterventoEdilizio(famiglia, `intervento-${famiglia}`);
  i.condizioneEsistente = "Condizione documentata da rilievo"; i.commessa = "commessa-test"; i.fase = "Fase di test";
  i.oggetti = [{ tipo: "locale", id: "bagno" }];
  i.geometrie = [{ tipo: "area", punti: pianta.locali[0].contorno, origine: "rilevata", fonte: "Rilievo-test" }, { tipo: "percorso", punti: [{ x: 0, y: 0 }, { x: 300, y: 400 }], origine: "rilevata", fonte: "Percorso-test" }];
  i.evidenze = [{ id: "foto-1", tipo: "foto", titolo: "Rilievo", riferimento: "foto:rilievo-test" }];
  for (const c of s.campi) i.datiTecnici[c.id] = c.tipo === "numero" ? 10 : "Dato da documento-test";
  i.lavorazioni = i.lavorazioni.map(l => { const v = s.voci.find(v => v.id === l.id)!; return { ...l, ...(l.scelta === "opzionale" ? { motivazione: "Da valutare separatamente" } : {}), ...(v.base === "manuale" ? { misura: { quantita: 2, unita: v.unita, origine: "da_documento" as const, fonte: "Progetto-test" } } : {}), prezzo: { valore: 5, fonte: "Listino-test", data: "2026-11-29" } }; });
  if (["reti_esterne", "gas", "elettrico", "dati_sicurezza"].includes(famiglia)) {
    i.nodi = [{ id: "contatore", nome: "Origine", ruolo: "origine", posizione: { x: 0, y: 0 }, quotaCm: 0, origine: "rilevata", fonte: "Rilievo-test" }, { id: "utenza", nome: "Utenza", ruolo: "utenza", posizione: { x: 300, y: 400 }, quotaCm: -10, origine: "rilevata", fonte: "Rilievo-test" }];
    i.tratti = [{ id: "collegamento", daId: "contatore", aId: "utenza", vertici: [], diametroMm: 100, materiale: "Materiale-test", quotaInizioCm: 0, quotaFineCm: -10, larghezzaScavoCm: 60, profonditaScavoCm: 80, larghezzaRipristinoCm: 100, origine: "rilevata", fonte: "Rilievo-test" }];
  }
  if (famiglia === "manutenzione") i.installato = { elementoId: "pompa", versioneModello: "v3", matricola: "matricola-test", garanzia: "Garanzia-test", impiantoId: "impianto-test", verbaleId: "verbale-test", verbale: "verbale:consegna", asBuilt: "as-built:progetto", prossimaManutenzione: "2027-11-29" };
  i.verifiche = i.verifiche.map(v => ({ ...v, scadenza: "2026-12-15" }));
  if (s.richiedeTecnico) i.riscontro = { tecnico: "Tecnico-test", riferimento: "Progetto-test", data: "2026-11-29", firma: firmaInterventoEdilizio(i, pianta) };
  return i;
}

describe("cicli edilizi collegati alla pianta", () => {
  it.each(CATALOGO_INTERVENTI_EDILIZI.map(s => [s.id, s.nome] as const))("rende compilabile e chiudibile la famiglia %s", famiglia => {
    const i = completa(famiglia);
    expect(validaInterventiEdilizi([i])).toEqual([]);
    expect(completezzaInterventoEdilizio(i, pianta, contesto)).toMatchObject({ stato: "eseguibile", mancanti: [] });
    const righe = computaInterventiEdilizi([i], pianta, contesto);
    expect(righe.length).toBeGreaterThan(0);
    expect(righe.every(r => r.quantita !== null && r.quantita > 0 && !r.quantitaIndicativa && r.fonti.length > 0 && r.importo !== null)).toBe(true);
    i.verifiche = i.verifiche.map(v => ({ ...v, esito: "conforme", fonte: "Verbale-test", data: "2026-11-29", firma: firmaInterventoEdilizio(i, pianta) }));
    i.evidenze.push({ id: "verbale", titolo: "Verbale", tipo: "verbale", riferimento: "verbale:test" }, { id: "as-built", titolo: "As built", tipo: "as_built", riferimento: "as-built:test" });
    expect(completezzaInterventoEdilizio(i, pianta, contesto)).toEqual({ stato: "chiuso", mancanti: [], chiusuraMancante: [] });
  });
  it("non trasforma una semplice scelta di catalogo in intervento eseguibile", () => {
    for (const s of CATALOGO_INTERVENTI_EDILIZI) {
      const i = creaInterventoEdilizio(s.id, s.id);
      expect(validaInterventiEdilizi([i])).toEqual([]);
      expect(completezzaInterventoEdilizio(i, pianta, contesto).stato).toBe("bozza");
      expect(computaInterventiEdilizi([i], pianta, contesto).every(r => r.quantita === null)).toBe(true);
    }
  });
  it("calcola area, percorso, volume con conversione cm e conserva formula e fonte", () => {
    const i = completa("balconi_cls");
    const righe = computaInterventiEdilizi([i], pianta, contesto);
    const rimozione = righe.find(r => r.id.endsWith(":rimozione"))!;
    expect(rimozione).toMatchObject({ unita: "mc", fonti: ["Rilievo-test"] });
    expect(rimozione.quantita).toBeCloseTo(1.2); expect(rimozione.importo).toBeCloseTo(6);
    expect(righe.find(r => r.id.endsWith(":finitura"))?.quantita).toBe(12);
    expect(righe.some(r => r.id.endsWith(":ferri"))).toBe(false);
    const umido = completa("risanamento");
    umido.geometrie = []; umido.oggetti = [{ tipo: "locale", id: "bagno" }];
    expect(computaInterventiEdilizi([umido], pianta)[0]).toMatchObject({ quantita: 12, origine: "rilevata", fonti: ["Locale Bagno (bagno)"] });
  });
  it("unisce le porzioni sovrapposte alla stessa quota e tiene separate quote diverse", () => {
    const i = completa("risanamento");
    i.geometrie.push({ ...structuredClone(i.geometrie[0]), fonte: "Secondo rilievo della stessa area" });
    expect(computaInterventiEdilizi([i], pianta)[0].quantita).toBe(12);
    i.geometrie.at(-1)!.quotaCm = 300;
    expect(computaInterventiEdilizi([i], pianta)[0].quantita).toBe(24);
    i.geometrie.at(-1)!.quotaCm = 0;
    i.geometrie.at(-1)!.punti = [{ x: 200, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 300 }, { x: 200, y: 300 }];
    expect(computaInterventiEdilizi([i], pianta)[0].quantita).toBe(18);
  });
  it("l'installato demolito non risulta utilizzabile e ogni modifica invalida il verbale di versione", () => {
    const i = completa("manutenzione"), nuovaPianta = structuredClone(pianta);
    nuovaPianta.elementi[0].stato = "da_demolire";
    expect(completezzaInterventoEdilizio(i, nuovaPianta, contesto).stato).toBe("bozza");
    const firma = firmaInterventoEdilizio(i, pianta); nuovaPianta.elementi[0].posizione.x += 40;
    expect(firmaInterventoEdilizio(i, nuovaPianta)).not.toBe(firma);
  });
  it("misura la rete senza contare due volte il percorso e blocca sezioni incomplete", () => {
    const i = completa("reti_esterne");
    let righe = computaInterventiEdilizi([i], pianta, contesto);
    expect(righe.find(r => r.id.endsWith(":tubi"))?.quantita).toBeCloseTo(Math.hypot(500, 10) / 100);
    expect(righe.find(r => r.id.endsWith(":scavo"))?.quantita).toBeCloseTo(Math.hypot(500, 10) / 100 * .6 * .8);
    expect(righe.find(r => r.id.endsWith(":ripristino"))?.quantita).toBeCloseTo(Math.hypot(500, 10) / 100);
    expect(righe.find(r => r.id.endsWith(":nodi"))?.quantita).toBe(2);
    delete i.tratti[0].profonditaScavoCm;
    righe = computaInterventiEdilizi([i], pianta, contesto);
    expect(righe.find(r => r.id.endsWith(":scavo"))?.quantita).toBeNull();
    expect(completezzaInterventoEdilizio(i, pianta, contesto).stato).toBe("bozza");
  });
  it("interpola le quote lungo i vertici e misura la lunghezza fisica 3D della rete", () => {
    const i = completa("reti_esterne"), tr = i.tratti[0];
    i.nodi[1].posizione = { x: 400, y: 0 }; tr.vertici = [{ x: 100, y: 0 }]; tr.quotaInizioCm = 0; tr.quotaFineCm = -300;
    expect(misuraTrattoIntervento(i, tr)).toEqual({ lunghezzaM: 5, quoteCm: [0, -75, -300], indicativa: false });
    const p = primitiveInterventiEdilizi([i], pianta).find(p => p.quoteCm)!;
    expect(p.quoteCm).toEqual([0, -75, -300]);
    const r = computaInterventiEdilizi([i], pianta).find(r => r.id.endsWith(":tubi"))!;
    expect(r.quantita).toBe(5); expect(r.formula).toContain("pendenza costante");
    delete tr.quotaFineCm;
    expect(misuraTrattoIntervento(i, tr)).toEqual({ lunghezzaM: 4, indicativa: true });
    const senzaQuota = primitiveInterventiEdilizi([i], pianta).find(p => p.fonte === tr.fonte && p.tipo === "percorso" && p.punti.length === 3)!;
    expect(senzaQuota.quotaCm).toBeUndefined(); expect(senzaQuota.quoteCm).toBeUndefined();
    const indicativa = computaInterventiEdilizi([i], pianta).find(r => r.id.endsWith(":tubi"))!;
    expect(indicativa).toMatchObject({ quantita: 4, quantitaIndicativa: true, importo: null });
    expect(indicativa.controlli.join(" ")).toContain("lunghezza 2D indicativa");
  });
  it("ammette un montante verticale con estremi quotati e rifiuta vertici intermedi indeterminati", () => {
    const i = completa("gas"), tr = i.tratti[0]; i.geometrie = [];
    i.nodi[1].posizione = { ...i.nodi[0].posizione }; tr.quotaInizioCm = 0; tr.quotaFineCm = 300;
    expect(validaInterventiEdilizi([i])).toEqual([]);
    expect(misuraTrattoIntervento(i, tr)).toEqual({ lunghezzaM: 3, quoteCm: [0, 300], indicativa: false });
    i.riscontro!.firma = firmaInterventoEdilizio(i, pianta);
    expect(computaInterventiEdilizi([i], pianta).find(r => r.id.endsWith(":tubi"))).toMatchObject({ quantita: 3, quantitaIndicativa: false, importo: 15 });
    expect(completezzaInterventoEdilizio(i, pianta).stato).toBe("eseguibile");
    tr.vertici = [{ ...i.nodi[0].posizione }];
    expect(misuraTrattoIntervento(i, tr)).toEqual({ lunghezzaM: 0, indicativa: true });
    expect(completezzaInterventoEdilizio(i, pianta).stato).toBe("bozza");
    const percorso = completa("gas"); percorso.geometrie = [{ tipo: "percorso", punti: [{ x: 0, y: 0 }, { x: 0, y: 0 }], origine: "rilevata", fonte: "Test" }];
    expect(validaInterventiEdilizi([percorso]).join(" ")).toContain("geometria");
  });
  it("revoca il riscontro quando cambia il progetto o l'oggetto selezionato", () => {
    const i = completa("risanamento"); i.geometrie = [];
    i.riscontro!.firma = firmaInterventoEdilizio(i, pianta);
    expect(completezzaInterventoEdilizio(i, pianta, contesto).stato).toBe("eseguibile");
    const nuovaPianta = structuredClone(pianta); nuovaPianta.locali[0].contorno[1].x = 450;
    expect(completezzaInterventoEdilizio(i, nuovaPianta).mancanti).toContain("Riscontro del tecnico sulla versione corrente di geometria e dati");
    i.datiTecnici.trattamento = "Altro trattamento";
    expect(completezzaInterventoEdilizio(i, pianta, contesto).stato).toBe("bozza");
  });
  it("revoca il riscontro degli oggetti selezionati anche con una porzione delimitata separatamente", () => {
    const i = completa("risanamento");
    const nuovaPianta = structuredClone(pianta); nuovaPianta.locali[0].altezza += 20;
    expect(firmaInterventoEdilizio(i, nuovaPianta)).not.toBe(i.riscontro!.firma);
    expect(completezzaInterventoEdilizio(i, nuovaPianta).stato).toBe("bozza");
  });
  it("lascia distinta una quantità stimata, una fonte mancante e un'esclusione motivata", () => {
    const i = completa("risanamento");
    i.geometrie[0].origine = "stimata";
    let r = computaInterventiEdilizi([i], pianta, contesto)[0];
    expect(r).toMatchObject({ quantita: 12, quantitaIndicativa: true, stimata: true });
    i.lavorazioni[0].scelta = "esclusa";
    expect(computaInterventiEdilizi([i], pianta, contesto).some(r => r.id.endsWith(":preparazione"))).toBe(false);
    expect(completezzaInterventoEdilizio(i, pianta, contesto).mancanti.some(s => s.includes("Motivare"))).toBe(true);
    i.lavorazioni[1].misura = { quantita: 4, unita: "mq", origine: "rilevata", fonte: "" };
    r = computaInterventiEdilizi([i], pianta, contesto)[0];
    expect(r.quantitaIndicativa).toBe(true); expect(r.controlli).toContain("Fonte della quantità mancante");
  });
  it("esporta tracce di area, tratti e nodi con riferimenti per il rendering", () => {
    const i = completa("gas");
    const p = primitiveInterventiEdilizi([i], pianta);
    expect(p.some(p => p.tipo === "area")).toBe(true);
    expect(p.filter(p => p.tipo === "percorso")).toHaveLength(2);
    expect(p.filter(p => p.tipo === "punto")).toHaveLength(2);
    expect(p.find(p => p.tipo === "percorso" && p.quotaCm === 0)?.punti).toEqual([{ x: 0, y: 0 }, { x: 300, y: 400 }]);
    expect(p.every(p => p.interventoId === i.id && p.famiglia === "gas")).toBe(true);
  });
  it("non accetta collegamenti a nodi assenti, ID duplicati o poligoni incrociati", () => {
    const i = completa("reti_esterne");
    i.tratti[0].aId = "assente";
    expect(validaInterventiEdilizi([i]).join(" ")).toContain("tratti");
    expect(validaInterventiEdilizi([completa("gas"), completa("gas")]).join(" ")).toContain("identificativo");
    i.geometrie[0].punti = [{ x: 0, y: 0 }, { x: 200, y: 200 }, { x: 0, y: 200 }, { x: 200, y: 0 }];
    expect(validaInterventiEdilizi([i]).join(" ")).toContain("geometria");
  });
  it("rifiuta URL attivi e valori ostili senza eccezioni nel caricamento", () => {
    for (const ref of ["javascript:alert(1)", "data:image/png;base64,abc", "file:///etc/passwd", "https://user:pass@example.com/x", "documento:../../file", "https://example.com/\nfile"]) expect(riferimentoEvidenzaSicuro(ref)).toBe(false);
    for (const ref of ["https://example.com/foto.jpg", "documento:progetto/v3", "foto:123"]) expect(riferimentoEvidenzaSicuro(ref)).toBe(true);
    const i = completa("risanamento");
    i.evidenze[0].riferimento = "javascript:alert(1)"; i.lavorazioni[0].prezzo!.data = "2026-99-99";
    expect(() => validaInterventiEdilizi([i])).not.toThrow();
    expect(validaInterventiEdilizi([i]).length).toBeGreaterThan(1);
    expect(validaInterventiEdilizi([{ id: "x", installato: null }]).length).toBeGreaterThan(0);
  });
  it("non considera gli UUID come prova di esistenza o di appartenenza all'azienda", () => {
    const i = completa("manutenzione");
    expect(completezzaInterventoEdilizio(i, pianta).stato).toBe("bozza");
    expect(computaInterventiEdilizi([i], pianta).every(r => r.importo === null && r.controlli.some(c => c.includes("azienda corrente")))).toBe(true);
    expect(completezzaInterventoEdilizio(i, pianta, contesto).stato).toBe("eseguibile");
    const altroContesto = { installati: { [i.id]: { impiantoId: "altro-impianto", verbaleId: "verbale-test", stato: "verificato" as const } } };
    expect(completezzaInterventoEdilizio(i, pianta, altroContesto).stato).toBe("bozza");
  });
  it("sospende importi esecutivi senza riscontro del tecnico o con una verifica non conforme", () => {
    const i = completa("gas");
    expect(computaInterventiEdilizi([i], pianta).every(r => r.importo !== null)).toBe(true);
    delete i.riscontro;
    expect(computaInterventiEdilizi([i], pianta).every(r => r.quantita !== null && r.importo === null && r.controlli.some(c => c.includes("Riscontro del tecnico")))).toBe(true);
    i.riscontro = { tecnico: "Tecnico-test", riferimento: "Progetto-test", data: "2026-11-29", firma: firmaInterventoEdilizio(i, pianta) };
    i.verifiche[0].esito = "non_conforme";
    expect(computaInterventiEdilizi([i], pianta).every(r => r.importo === null && r.controlli.some(c => c.includes("non conformi")))).toBe(true);
  });
  it("rifiuta ID e discriminanti JSON ostili senza invocare conversioni di oggetti", () => {
    const i = completa("gas") as unknown as Record<string, unknown>;
    i.id = JSON.parse('{"toString":null,"valueOf":null}');
    expect(() => validaInterventiEdilizi([i])).not.toThrow();
    expect(validaInterventiEdilizi([i]).length).toBeGreaterThan(0);
    const area = completa("risanamento"); (area.geometrie[0] as unknown as Record<string, unknown>).tipo = JSON.parse('{"toString":null}');
    expect(() => validaInterventiEdilizi([area])).not.toThrow();
    expect(validaInterventiEdilizi([area]).length).toBeGreaterThan(0);
  });
  it("limita i punti complessivi oltre ai singoli elenchi", () => {
    const i = completa("gas"), g = structuredClone(i.geometrie[1]);
    g.punti = Array.from({ length: 1000 }, (_, n) => ({ x: n, y: 0 }));
    i.geometrie = Array.from({ length: 5 }, () => structuredClone(g));
    expect(validaInterventiEdilizi([i]).join(" ")).toContain("4000 punti");
    i.geometrie = [];
    i.tratti = Array.from({ length: 9 }, (_, n) => ({ ...structuredClone(i.tratti[0]), id: `tratto-${n}`, vertici: g.punti }));
    expect(validaInterventiEdilizi([i]).join(" ")).toContain("8000 punti");
  });
  it("non chiude una scheda con prova non conforme o riscontro scaduto dopo modifica", () => {
    const i = completa("gas"); i.verifiche[0].esito = "non_conforme";
    expect(completezzaInterventoEdilizio(i, pianta, contesto).mancanti).toContain("Risolvere le verifiche non conformi");
    const m = completa("manutenzione"); m.installato!.elementoId = "rimosso";
    expect(completezzaInterventoEdilizio(m, pianta).mancanti).toContain("Elemento installato presente nella pianta corrente");
  });
});
