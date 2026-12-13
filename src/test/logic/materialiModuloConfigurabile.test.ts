import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  avanzamentoMancante, componiValori, componiValoriRiga, campiDelLivello, leggiConfigMateriali, leggiSchema, leggiValori,
  mancanti, mancantiRiga, MATERIALI_COME_OGGI, SCHEMA_COME_OGGI, sorgenteDellaRiga, unitaAmmesse,
  UNITA_MATERIALE_STANDARD, validaSchema, valoriDaStampare, valoriRigaInBozza,
  type CampoModulo, type ModuloSchema,
} from "../../../supabase/functions/_shared/moduliCantiere";
import { buildRapportinoMaterials, mancanzaMaterialeInItaliano, mancantiMateriali, restoreRapportinoMaterials, unitaDelModulo } from "@/lib/campo/rapportinoMaterials";
import { righeMaterialiEsportazione, type RigaRapportino } from "@/lib/campo/esportaRapportini";
import { erroriGiorni, giornoVuoto } from "@/lib/campo/rapportiniUfficio";
import { bloccoFasi } from "../../../supabase/functions/genera-pdf-rapportino/model";

const campo = (p: Partial<CampoModulo> = {}): CampoModulo =>
  ({ chiave: "lotto", etichetta: "Lotto", tipo: "text", livello: "riga_materiale", stampa: "interno", ...p }) as CampoModulo;
const schema = (p: Partial<ModuloSchema> = {}): ModuloSchema => ({ ...SCHEMA_COME_OGGI, ...p });

/** Lotto 4 (08/12/2026): il blocco materiali lo decide l'azienda, e i campi propri scendono sulla riga. */
describe("configurazione dei materiali: senza scelte tutto resta come oggi", () => {
  it("lo schema vuoto ammette tutte le provenienze, nessun obbligo e l'elenco fisso delle unità", () => {
    expect(leggiSchema(null).materiali).toEqual(MATERIALI_COME_OGGI);
    expect(MATERIALI_COME_OGGI).toEqual({ sorgenti: ["computo", "magazzino", "libero"], unita: [], quantita_obbligatoria: false, fase_obbligatoria: false });
    expect(unitaAmmesse(undefined)).toEqual([...UNITA_MATERIALE_STANDARD]);
  });
  it("un'unità già scritta sulla riga resta scegliibile, anche se non è nell'elenco", () => {
    expect(unitaAmmesse(MATERIALI_COME_OGGI, "ml")).toContain("ml");
    expect(unitaDelModulo({ ...MATERIALI_COME_OGGI, unita: ["sacco"] }, "ml")).toEqual(["sacco", "ml"]);
  });
  it("nessuna provenienza ammessa sarebbe un blocco incompilabile: torna a tutte", () => {
    expect(leggiConfigMateriali({ sorgenti: [] }).sorgenti).toEqual(["computo", "magazzino", "libero"]);
    expect(leggiConfigMateriali({ sorgenti: ["inventata"] }).sorgenti).toEqual(["computo", "magazzino", "libero"]);
    expect(leggiConfigMateriali({ sorgenti: ["libero", "magazzino"] }).sorgenti).toEqual(["magazzino", "libero"]);
  });
  it("le unità dell'azienda si ripuliscono: senza spazi, senza doppie, al massimo venti", () => {
    const c = leggiConfigMateriali({ unita: ["  ml  ", "ml", "", 7, "x".repeat(40), ...Array.from({ length: 25 }, (_, i) => `u${i}`)] });
    expect(c.unita.slice(0, 3)).toEqual(["ml", "x".repeat(12), "u0"]);
    expect(c.unita.length).toBe(20);
  });
  it("gli obblighi valgono solo se scritti true", () => {
    expect(leggiConfigMateriali({ quantita_obbligatoria: "sì", fase_obbligatoria: 1 })).toMatchObject({ quantita_obbligatoria: false, fase_obbligatoria: false });
    expect(leggiConfigMateriali({ quantita_obbligatoria: true })).toMatchObject({ quantita_obbligatoria: true });
  });
  it("la provenienza di una riga si legge dai suoi riferimenti, non dal nome", () => {
    expect(sorgenteDellaRiga({ stock_item_id: "s1", order_item_id: "a1" })).toBe("magazzino");
    expect(sorgenteDellaRiga({ order_item_id: "a1" })).toBe("computo");
    expect(sorgenteDellaRiga({})).toBe("libero");
  });
  it("la validazione rifiuta le configurazioni che non si possono compilare", () => {
    expect(validaSchema(schema({ materiali: { ...MATERIALI_COME_OGGI, sorgenti: [] } }))).toContain("Ammetti almeno una provenienza per i materiali.");
    expect(validaSchema(schema({ materiali: { ...MATERIALI_COME_OGGI, unita: ["pz", "pz"] } }))).toContain("Un'unità di misura è ripetuta.");
    expect(validaSchema(schema({ materiali: { ...MATERIALI_COME_OGGI, unita: ["  "] } }))).toContain("Ogni unità di misura deve avere un nome.");
    expect(validaSchema(schema())).toEqual([]);
  });
  it("i campi di riga senza il blocco materiali sono un errore detto, non un campo invisibile", () => {
    const con = schema({ campi: [campo()] });
    expect(validaSchema(con)).toEqual([]);
    expect(validaSchema({ ...con, blocchi: { ...con.blocchi, materiali: false } }))
      .toContain("I campi sulla riga di materiale servono il blocco materiali: accendilo o archiviali.");
    expect(validaSchema({ ...con, blocchi: { ...con.blocchi, materiali: false }, campi: [campo({ archiviato: true })] })).toEqual([]);
  });
});

describe("livello riga_materiale: i valori stanno nella riga, non nel rapportino", () => {
  const campi = [campo(), campo({ chiave: "note", etichetta: "Note", livello: "rapportino" })];
  it("il livello si legge dal database e torna «rapportino» se è scritto male", () => {
    expect(leggiSchema({ campi: [{ chiave: "a", etichetta: "A", tipo: "text", livello: "riga_materiale" }] }).campi[0].livello).toBe("riga_materiale");
    expect(leggiSchema({ campi: [{ chiave: "a", etichetta: "A", tipo: "text", livello: "inventato" }] }).campi[0].livello).toBe("rapportino");
    expect(campiDelLivello(campi, "riga_materiale").map(c => c.chiave)).toEqual(["lotto"]);
  });
  it("i campi di riga non finiscono nei campi del rapportino", () => {
    expect(componiValori(campi, { lotto: "A12", note: "ok" }).map(v => v.chiave)).toEqual(["note"]);
    expect(mancanti(campi.map(c => ({ ...c, obbligatorio: true })), {})).toEqual(["Note"]);
  });
  it("il valore porta con sé etichetta e tipo, così un modello cambiato non riscrive il passato", () => {
    const valori = componiValoriRiga(campi, { lotto: "A12" });
    expect(valori).toEqual([{ chiave: "lotto", etichetta: "Lotto", tipo: "text", valore: "A12", stampa: "interno" }]);
    expect(valoriRigaInBozza(valori)).toEqual({ lotto: "A12" });
    // Il campo tolto dal modello resta sulla riga com'era: etichetta e valore di allora.
    expect(componiValoriRiga([campo({ chiave: "altro", etichetta: "Altro" })], {}, valori)).toEqual(valori);
  });
  it("un campo di riga obbligatorio si dice per etichetta", () => {
    expect(mancantiRiga([campo({ obbligatorio: true })], {})).toEqual(["Lotto"]);
    expect(mancantiRiga([campo({ obbligatorio: true })], { lotto: "A12" })).toEqual([]);
  });
});

describe("quello che manca sui materiali", () => {
  const riga = { nome: "Guaina", quantita: 0, unita: "m²", orderItemId: "a1" };
  it("senza configurazione non si pretende niente, nemmeno l'unità dell'elenco fisso", () => {
    expect(mancantiMateriali({ a1: { ...riga, unita: "ml" } }, undefined)).toEqual([]);
    expect(mancantiMateriali({ a1: { ...riga, unita: "" } }, undefined)).toEqual([]);
    // Con l'elenco dichiarato, la riga senza unità non può rientrarci.
    expect(mancantiMateriali({ a1: { ...riga, unita: "" } }, { ...MATERIALI_COME_OGGI, unita: ["pz"] })).toEqual([{ motivo: "unita", nome: "Guaina" }]);
  });
  it("la quantità obbligatoria si controlla sullo zero, non sul campo vuoto", () => {
    const config = { ...MATERIALI_COME_OGGI, quantita_obbligatoria: true };
    expect(mancantiMateriali({ a1: riga }, config)).toEqual([{ motivo: "quantita", nome: "Guaina" }]);
    expect(mancantiMateriali({ a1: { ...riga, quantita: 12.5 } }, config)).toEqual([]);
  });
  it("la fase si chiede solo quando il rapportino dichiara delle fasi", () => {
    const config = { ...MATERIALI_COME_OGGI, fase_obbligatoria: true };
    const r = { ...riga, quantita: 1 };
    expect(mancantiMateriali({ a1: r }, config, [], [])).toEqual([]);
    // Con una fase sola il materiale va lì da sé; con due va detto.
    expect(mancantiMateriali({ a1: r }, config, [], ["f1"])).toEqual([]);
    expect(mancantiMateriali({ a1: r }, config, [], ["f1", "f2"])).toEqual([{ motivo: "fase", nome: "Guaina" }]);
    expect(mancantiMateriali({ a1: { ...r, faseId: "f2" } }, config, [], ["f1", "f2"])).toEqual([]);
  });
  it("l'elenco chiuso delle unità vale solo se l'azienda l'ha dichiarato", () => {
    const config = { ...MATERIALI_COME_OGGI, unita: ["m²"] };
    expect(mancantiMateriali({ a1: { ...riga, quantita: 1 } }, config)).toEqual([]);
    expect(mancantiMateriali({ a1: { ...riga, quantita: 1, unita: "ml" } }, config)).toEqual([{ motivo: "unita_non_ammessa", nome: "Guaina" }]);
  });
  it("un campo di riga obbligatorio manca con la sua etichetta, e in italiano si legge", () => {
    const manca = mancantiMateriali({ a1: { ...riga, quantita: 1 } }, MATERIALI_COME_OGGI, [campo({ obbligatorio: true })]);
    expect(manca).toEqual([{ motivo: "campo", nome: "Guaina", etichetta: "Lotto" }]);
    expect(manca.map(mancanzaMaterialeInItaliano)).toEqual(["Lotto di «Guaina»"]);
  });
  it("l'ufficio dice le stesse cose del telefono", () => {
    const oggi = "2026-12-08";
    const g = { ...giornoVuoto(oggi, "a"), descrizione: "Posa", materiali: { a1: "12,5" } };
    const articoli = [{ id: "a1", nome: "Guaina", unita: "m²" }];
    expect(erroriGiorni([g], oggi, [], new Map(), { config: MATERIALI_COME_OGGI, articoli })).toEqual([]);
    expect(erroriGiorni([g], oggi, [], new Map(), { config: { ...MATERIALI_COME_OGGI, unita: ["sacco"] }, articoli }))
      .toEqual(["Materiali: manca un'unità ammessa per «Guaina»."]);
    expect(erroriGiorni([g], oggi, [campo({ obbligatorio: true })], new Map(), { config: MATERIALI_COME_OGGI, articoli }))
      .toEqual(["Materiali: manca Lotto di «Guaina»."]);
    expect(erroriGiorni([{ ...g, fasi: ["f1", "f2"] }], oggi, [], new Map(), { config: { ...MATERIALI_COME_OGGI, fase_obbligatoria: true }, articoli }))
      .toEqual(["Materiali: manca la fase di «Guaina»."]);
  });
});

describe("la riga salvata e riletta", () => {
  it("i campi finiscono dentro la riga, con etichetta e tipo", () => {
    const righe = buildRapportinoMaterials({ a1: { nome: "Guaina", quantita: 12.5, unita: "m²", orderItemId: "a1", campi: { lotto: "A12" } } }, [], [campo()]);
    expect(righe[0]).toMatchObject({ nome: "Guaina", quantita: 12.5, unita: "m²", order_item_id: "a1" });
    expect(righe[0].campi).toEqual([{ chiave: "lotto", etichetta: "Lotto", tipo: "text", valore: "A12", stampa: "interno" }]);
    // Senza campi la chiave non si scrive: la riga resta identica a quella di sempre.
    expect(buildRapportinoMaterials({ a1: { nome: "Guaina", quantita: 1, unita: "pz", orderItemId: "a1" } })[0]).not.toHaveProperty("campi");
  });
  it("un rapportino vecchio, senza campi, si rilegge come prima", () => {
    const vecchia = restoreRapportinoMaterials([{ nome: "Sabbia", quantita: 3, unita: "sacco", order_item_id: "a1" }]);
    expect(vecchia.a1).toMatchObject({ nome: "Sabbia", quantita: 3, unita: "sacco" });
    expect(vecchia.a1).not.toHaveProperty("campi");
    expect(leggiValori(undefined)).toEqual([]);
  });
  it("una riga coi campi torna in bozza modificabile, e il valore scritto resta", () => {
    const tornata = restoreRapportinoMaterials([{ nome: "Guaina", quantita: 2, unita: "m²", order_item_id: "a1",
      campi: [{ chiave: "lotto", etichetta: "Lotto", tipo: "text", valore: "A12", stampa: "interno" }] }]);
    expect(tornata.a1.campi).toEqual({ lotto: "A12" });
    // Riaperta e risalvata con l'etichetta di adesso; tolto il campo dal modello, resta quella di allora.
    expect(buildRapportinoMaterials(tornata, [], [campo({ etichetta: "Partita" })])[0].campi?.[0])
      .toMatchObject({ etichetta: "Partita", valore: "A12" });
    expect(buildRapportinoMaterials(tornata, [], [])[0].campi?.[0]).toMatchObject({ etichetta: "Lotto", valore: "A12" });
  });
});

describe("i campi di riga arrivano in Excel e nel PDF", () => {
  const riga: RigaRapportino = {
    data_lavoro: "2026-12-08", stato: "approvato", ore_lavorate: 8, descrizione_lavori: "Posa",
    autore: { first_name: "Mario", last_name: "Rossi" }, campi_extra: [],
    fasi_lavorate: [{ phase_id: "f1", nome: "Impermeabilizzazione" }],
    materiali_usati: [
      { nome: "Guaina", quantita: 12.5, unita: "m²", order_item_id: "a1", fase_id: "f1",
        campi: [{ chiave: "lotto", etichetta: "Lotto", tipo: "text", valore: "A12", stampa: "interno" }] },
      { nome: "Sabbia", quantita: 3, unita: "sacco", stock_item_id: "s1" },
    ],
  };
  it("il foglio «Materiali» ha una colonna per campo e dice da dove viene la riga", () => {
    const { colonne, righe } = righeMaterialiEsportazione([riga]);
    expect(colonne).toEqual(["Data", "Materiale", "Quantità", "Unità", "Fase", "Provenienza", "Lotto"]);
    expect(righe[0]).toEqual(["08/12/2026", "Guaina", 12.5, "m²", "Impermeabilizzazione", "Articolo della commessa", "A12"]);
    expect(righe[1]).toEqual(["08/12/2026", "Sabbia", 3, "sacco", "", "Dal magazzino", ""]);
  });
  it("niente materiali, niente foglio", () => {
    expect(righeMaterialiEsportazione([{ ...riga, materiali_usati: [] }]).righe).toEqual([]);
  });
  /* L'unione col lotto 6 (08/12/2026): il primo foglio ha le colonne scelte, il secondo no — i campi di
     riga di materiale vivono là e non si scelgono. Ma il `destinatario` vale su tutti e due, altrimenti
     un campo «interno» uscirebbe verso il committente passando dal foglio dei materiali. */
  it("con le colonne scelte il foglio «Materiali» esce lo stesso, coi suoi campi di riga", () => {
    const { colonne } = righeMaterialiEsportazione([riga], { colonne: ["data"] });
    expect(colonne).toContain("Lotto");
  });
  it("al committente un campo di riga «interno» non esce dal foglio dei materiali", () => {
    const perNoi = righeMaterialiEsportazione([riga], { destinatario: "noi" });
    expect(perNoi.colonne).toContain("Lotto");
    expect(perNoi.righe[0]).toContain("A12");
    const perLui = righeMaterialiEsportazione([riga], { destinatario: "committente" });
    expect(perLui.colonne).not.toContain("Lotto");
    expect(perLui.righe[0]).not.toContain("A12");
  });

  it("il PDF porta i campi sulla riga e li stampa secondo il loro «stampa»", () => {
    const { fasi } = bloccoFasi({ ...riga, fasi_lavorate: riga.fasi_lavorate }, new Map([["f1", "Impermeabilizzazione"]]));
    const m = fasi[0].materiali[0];
    expect(m).toMatchObject({ nome: "Guaina", unita: "m²" });
    expect(valoriDaStampare(m.campi, "interno").map(v => v.etichetta)).toEqual(["Lotto"]);
    expect(valoriDaStampare(m.campi, "cliente")).toEqual([]);
  });
});

describe("il server non si fida dello schermo", () => {
  const sql = readFileSync("supabase/migrations/20290825130000_materiali_rapportino_configurabili.sql", "utf8");
  it("un trigger controlla ogni scrittura dei materiali, da qualunque strada arrivi", () => {
    expect(sql).toContain("create trigger trg_campo_rapportino_materiali_regole");
    expect(sql).toMatch(/before insert or update of materiali_usati on public\.campo_rapportini/);
    expect(sql).toContain("security definer");
  });
  it("la funzione nasce chiusa", () => {
    expect(sql).toContain("revoke all on function public.campo_rapportino_materiali_regole() from public, anon, authenticated;");
  });
  it("l'elenco chiuso delle unità vale solo se l'azienda ne ha dichiarate", () => {
    expect(sql).toContain("cardinality(v_unita) > 0");
  });
  it("la fase si pretende solo con più di una fase dichiarata", () => {
    expect(sql).toContain("jsonb_array_length(new.fasi_lavorate)");
    expect(sql).toMatch(/fase_obbligatoria'\)::boolean is true and v_fasi > 1/);
  });
  it("un campo di riga già usato non si può cancellare in silenzio", () => {
    expect(sql).toContain("moduli_cantiere_conta_uso");
    expect(sql).toContain("materiali_usati");
  });
});

/**
 * L'interruttore «quanto si è fatto» (09/12/2026). Di suo spento: chi segna una volta a settimana
 * continua come prima. Acceso, chiede il «quanto» solo dove c'è qualcosa da misurare.
 */
describe("avanzamentoMancante", () => {
  const conVoci = [{ id: "F1", nome: "Centrale termica", vociIds: ["a", "b"] }];
  const senzaVoci = [{ id: "F2", nome: "Sicurezza", vociIds: [] as string[] }];
  const niente = { fatte: [] as string[], avanzate: {} as Record<string, { quantita?: number; percentuale?: number }> };

  it("spento non chiede niente, nemmeno sulla lavorazione dichiarata a vuoto", () => {
    expect(avanzamentoMancante(undefined, conVoci, niente)).toEqual([]);
    expect(avanzamentoMancante({ quantita_obbligatoria: false }, conVoci, niente)).toEqual([]);
  });

  it("acceso nomina la lavorazione dichiarata senza dire quanto", () => {
    expect(avanzamentoMancante({ quantita_obbligatoria: true }, conVoci, niente)).toEqual(["Centrale termica"]);
  });

  it("basta UNA voce: finita, con una quantità o con una percentuale", () => {
    const acceso = { quantita_obbligatoria: true };
    expect(avanzamentoMancante(acceso, conVoci, { fatte: ["b"], avanzate: {} })).toEqual([]);
    expect(avanzamentoMancante(acceso, conVoci, { fatte: [], avanzate: { a: { quantita: 12 } } })).toEqual([]);
    expect(avanzamentoMancante(acceso, conVoci, { fatte: [], avanzate: { a: { percentuale: 40 } } })).toEqual([]);
  });

  // Uno zero non è una dichiarazione: è il campo rimasto vuoto.
  it("una quantità a zero non conta", () => {
    expect(avanzamentoMancante({ quantita_obbligatoria: true }, conVoci, { fatte: [], avanzate: { a: { quantita: 0 } } }))
      .toEqual(["Centrale termica"]);
  });

  // Pretenderlo qui bloccherebbe il rapportino senza via d'uscita.
  it("la lavorazione senza voci non si chiede", () => {
    expect(avanzamentoMancante({ quantita_obbligatoria: true }, senzaVoci, niente)).toEqual([]);
  });
});
