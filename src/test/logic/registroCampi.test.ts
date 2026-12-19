/**
 * Il registro unico dei campi personalizzati: la parte che si prova senza montare niente.
 * Regola del lotto: una definizione in un posto, i valori dove stanno adesso.
 */
import { describe, expect, it } from "vitest";
import {
  MODIFICA_IN_LOCO, OGGETTI_MODULO, VOCI_LIBERE_FUORI_DAL_REGISTRO, chiaviDoppieFraModuli, doveSiCompila,
  nomiDoppiAltroImpianto, normalizzaNomeCampo, stampaCampoRegistro, tipoCampoRegistro,
  type CampoRegistro,
} from "@/lib/custom-fields/registroCampi";
import { OBJECT_NAME_MAP } from "@/lib/custom-fields/objects";

const riga = (p: Partial<CampoRegistro> = {}): CampoRegistro => ({
  provenienza: "modulo_cantiere",
  company_id: "c1",
  oggetto: "modulo_rapportino",
  definizione_id: "m1",
  modulo_id: "m1",
  modulo_nome: "Rapportino",
  chiave: "metri_posati",
  nome: "Metri posati",
  tipo: "number",
  obbligatorio: false,
  opzioni: [],
  unita: "m",
  aiuto: null,
  chi_compila: "tutti",
  livello: "rapportino",
  stampa: "interno",
  archiviato: false,
  documenti_con_valore: 0,
  aggiornato_il: "2026-12-01T10:00:00Z",
  gestito_in: "/azienda/impostazioni/rapportini-cantiere#campi-propri",
  ...p,
});

describe("i nomi doppi fra i due impianti", () => {
  const registro = [
    riga({ nome: "Metri posati" }),
    riga({ provenienza: "custom_field", oggetto: "contact", nome: "Lotto", chiave: "f1", definizione_id: "f1", modulo_id: null, modulo_nome: null }),
    riga({ provenienza: "custom_field", oggetto: "task", nome: "  lotto  ", chiave: "f2", definizione_id: "f2", modulo_id: null, modulo_nome: null }),
  ];

  it("avvisa di un campo omonimo nell'ALTRO impianto, maiuscole e spazi indifferenti", () => {
    const doppi = nomiDoppiAltroImpianto(registro, "  LOTTO ", "modulo_cantiere", (o) => OBJECT_NAME_MAP[o] ?? o);
    expect(doppi.map((d) => d.oggetto)).toEqual(["Contatto", "Task"]);
    expect(doppi[0].nome).toBe("Lotto");
  });

  it("non avvisa per un doppione dentro lo stesso impianto: lo controlla già chi lo crea", () => {
    expect(nomiDoppiAltroImpianto(registro, "Metri posati", "modulo_cantiere")).toEqual([]);
    expect(nomiDoppiAltroImpianto(registro, "Lotto", "custom_field")).toEqual([]);
  });

  it("dall'altro verso: un campo personalizzato che si chiama come uno del rapportino", () => {
    const doppi = nomiDoppiAltroImpianto(registro, "metri posati", "custom_field");
    expect(doppi).toHaveLength(1);
    expect(doppi[0].oggetto).toBe(OGGETTI_MODULO.modulo_rapportino);
    expect(doppi[0].gestito_in).toContain("rapportini-cantiere");
  });

  it("un nome vuoto non avvisa, e i campi archiviati non contano", () => {
    expect(nomiDoppiAltroImpianto(registro, "   ", "modulo_cantiere")).toEqual([]);
    const archiviato = [riga({ provenienza: "custom_field", oggetto: "contact", nome: "Lotto", archiviato: true })];
    expect(nomiDoppiAltroImpianto(archiviato, "Lotto", "modulo_cantiere")).toEqual([]);
  });

  it("uno stesso oggetto con due campi omonimi si nomina una volta sola", () => {
    const due = [
      riga({ provenienza: "custom_field", oggetto: "contact", nome: "Lotto", chiave: "a" }),
      riga({ provenienza: "custom_field", oggetto: "contact", nome: "lotto", chiave: "b" }),
    ];
    expect(nomiDoppiAltroImpianto(due, "Lotto", "modulo_cantiere")).toHaveLength(1);
  });

  it("normalizza come l'altro impianto: spazi interni compressi", () => {
    expect(normalizzaNomeCampo(" Metri   Posati ")).toBe("metri posati");
  });
});

describe("come si legge una riga del registro", () => {
  it("dice dove e chi compila", () => {
    expect(doveSiCompila(riga())).toBe("sul rapportino, chi compila il rapportino");
    expect(doveSiCompila(riga({ chi_compila: "capo", livello: "fase" }))).toBe("su ogni fase, solo il capocantiere");
    expect(doveSiCompila(riga({ oggetto: "modulo_verbale", livello: "rapportino" }))).toBe("sul verbale, chi compila il rapportino");
  });

  it("per i campi dell'altro impianto dice l'oggetto, non il cantiere", () => {
    const campo = riga({ provenienza: "custom_field", oggetto: "contact" });
    expect(doveSiCompila(campo)).toBe("contact");
  });

  it("traduce tipo e destino della stampa", () => {
    expect(tipoCampoRegistro("multiselect")).toBe("Più scelte");
    expect(tipoCampoRegistro("sconosciuto")).toBe("sconosciuto");
    expect(stampaCampoRegistro("mai")).toBe("Non esce dal gestionale");
    expect(stampaCampoRegistro(null)).toBe("");
  });
});

describe("le due scelte del lotto, scritte", () => {
  it("dal registro non si modifica: lo schema del modulo lo riscrive solo il suo editor", () => {
    expect(MODIFICA_IN_LOCO).toBe(false);
  });

  it("`rapportino` non è l'oggetto dei moduli: è già preso dall'altro impianto", () => {
    expect(OBJECT_NAME_MAP.rapportino).toBe("Rapportino Intervento");
    expect(Object.keys(OGGETTI_MODULO)).toEqual(["modulo_rapportino", "modulo_verbale"]);
    expect(OGGETTI_MODULO.rapportino).toBeUndefined();
  });

  it("le voci libere del rapportino restano fuori, col motivo scritto", () => {
    expect(VOCI_LIBERE_FUORI_DAL_REGISTRO).toMatch(/righe scritte su un documento/);
  });
});

describe("dopo l'unione dei lotti: riga di materiale e moduli multipli", () => {
  it("un campo di riga di materiale lo dice, invece di spacciarsi per un campo del rapportino", () => {
    expect(doveSiCompila(riga({ livello: "riga_materiale" }))).toBe("su ogni riga di materiale, chi compila il rapportino");
    expect(doveSiCompila(riga({ livello: "riga_materiale", chi_compila: "capo" }))).toBe("su ogni riga di materiale, solo il capocantiere");
  });

  it("la stessa chiave in due moduli, con etichetta o tipo diversi, si segnala", () => {
    const doppie = chiaviDoppieFraModuli([
      riga({ modulo_id: "m1", modulo_nome: "Edile", nome: "Metri posati", tipo: "number" }),
      riga({ modulo_id: "m2", modulo_nome: "Serramenti", nome: "Metri di serramento", tipo: "text" }),
    ]);
    expect(doppie).toHaveLength(1);
    expect(doppie[0].chiave).toBe("metri_posati");
    expect(doppie[0].moduli.map(m => m.modulo_nome)).toEqual(["Edile", "Serramenti"]);
  });

  it("due moduli che chiamano la stessa cosa allo stesso modo non sono un avviso: la chiave si condivide apposta", () => {
    expect(chiaviDoppieFraModuli([
      riga({ modulo_id: "m1", modulo_nome: "Edile" }),
      riga({ modulo_id: "m2", modulo_nome: "Serramenti", nome: "  metri POSATI " }),
    ])).toEqual([]);
  });

  it("un campo archiviato, o lo stesso modulo due volte, non fanno rumore", () => {
    expect(chiaviDoppieFraModuli([
      riga({ modulo_id: "m1" }),
      riga({ modulo_id: "m2", nome: "Altro", archiviato: true }),
    ])).toEqual([]);
    expect(chiaviDoppieFraModuli([riga({ modulo_id: "m1" }), riga({ modulo_id: "m1", nome: "Altro" })])).toEqual([]);
  });

  it("rapportino e verbale non si confondono: stessa chiave, oggetti diversi", () => {
    expect(chiaviDoppieFraModuli([
      riga({ modulo_id: "m1", oggetto: "modulo_rapportino" }),
      riga({ modulo_id: "m2", oggetto: "modulo_verbale", nome: "Altro" }),
    ])).toEqual([]);
  });
});
