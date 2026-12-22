import { describe, expect, it } from "vitest";
import { CAMPI_E_CELLULARE, campiMancanti, cellulareDiAltri, cfDiAltraPersona, datiDaSalvare, erroriBozza, leggiElenco, senzaDatiConsulente } from "@/lib/personale/datiConsulente";
import { calcolaOrario, orarioProposto, personePerOrario } from "@/lib/personale/orarioInsieme";
import { cellulareValido } from "@/lib/personale/cellulare";
import type { HrProfilo } from "@/types/hr";

const p = (id: string, cognome: string, nome: string, altro: Partial<HrProfilo> = {}) => ({
  id, cognome, nome, attivo: true, tipo_contratto: "indeterminato", codice_fiscale: null, data_assunzione: null, data_cessazione: null, data_nascita: null, sesso: null, ...altro,
}) as HrProfilo;
const COLOMBO = "CLMGNN80A01H501J", CONTI = "CNTNDR75C12F839U";
const OGGI = "2026-12-22";

describe("dati per il consulente", () => {
  it("chiede solo quello che manca, mai a chi è uscito o ha partita IVA", () => {
    expect(campiMancanti(p("a", "Colombo", "Giovanni"))).toEqual(["codice_fiscale", "data_assunzione"]);
    expect(campiMancanti(p("a", "Colombo", "Giovanni", { codice_fiscale: COLOMBO }))).toEqual(["data_assunzione"]);
    expect(campiMancanti(p("a", "Colombo", "Giovanni", { attivo: false }))).toEqual([]);
    expect(campiMancanti(p("a", "Colombo", "Giovanni", { tipo_contratto: "partita_iva" }))).toEqual([]);
    expect(senzaDatiConsulente([p("b", "Verdi", "Ugo"), p("a", "Abate", "Zoe")]).map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("il cellulare si chiede solo dove serve: anche a chi ha partita IVA, non a chi ne ha già uno", () => {
    const chiede = (altro: Partial<HrProfilo>) => campiMancanti(p("a", "Colombo", "Giovanni", { codice_fiscale: COLOMBO, data_assunzione: "2020-01-01", ...altro }), CAMPI_E_CELLULARE);
    expect(chiede({})).toEqual(["telefono"]);
    expect(chiede({ telefono_privato: "333 1112223" })).toEqual([]);
    expect(chiede({ codice_fiscale: null, tipo_contratto: "partita_iva" })).toEqual(["telefono"]);
    expect(chiede({ attivo: false })).toEqual([]);
    for (const n of ["333 1112223", "+39 333 1112223", "393331112223", "0039 3331112223", "3771234567", "+40 721 234 567"]) expect(cellulareValido(n), n).toBe(true);
    for (const n of ["02 1234567", "+39 02 1234567", "333", "333 11122", "vedi scheda", "3331112223 casa"]) expect(cellulareValido(n), n).toBe(false);
    const c = p("a", "Colombo", "Giovanni");
    expect(erroriBozza(c, { telefono: "081 1234567" }, [c], {}, OGGI).telefono).toContain("non torna");
    expect(datiDaSalvare(c, { telefono: " 333 1112223 " })).toEqual({ telefono: "333 1112223" });
    expect(cellulareDiAltri("333 1112223", "a", [c, p("b", "X", "Y", { telefono: "+393331112223" })], {})).toBe(true);
    expect(cellulareDiAltri("333 1112223", "a", [c], { a: { telefono: "333 1112223" } })).toBe(false);
  });

  it("dall'elenco incollato prende anche il cellulare, senza confonderlo con date e codici", () => {
    const tutti = [p("a", "Colombo", "Giovanni"), p("b", "Conti", "Andrea")];
    const testo = `Colombo Giovanni\t${COLOMBO}\t03/02/2020\t333 111 2223\nConti Andrea ${CONTI} +39 340.4445556`;
    const { bozze } = leggiElenco(testo, tutti, CAMPI_E_CELLULARE);
    expect(bozze.a).toEqual({ codice_fiscale: COLOMBO, data_assunzione: "2020-02-03", telefono: "333 111 2223" });
    expect(cellulareValido(bozze.b.telefono!)).toBe(true);
    // Per il consulente il numero non si chiede: non si legge.
    expect(leggiElenco(testo, tutti).bozze.a.telefono).toBeUndefined();
  });

  it("ferma codici sbagliati, già usati o doppi, e date impossibili", () => {
    const c = p("a", "Colombo", "Giovanni");
    expect(erroriBozza(c, { codice_fiscale: COLOMBO.toLowerCase(), data_assunzione: "2020-02-03" }, [c], {}, OGGI)).toEqual({});
    expect(erroriBozza(c, { codice_fiscale: "CLMGNN80A01H501X" }, [c], {}, OGGI).codice_fiscale).toContain("non torna");
    // Undici cifre sono una partita IVA, non il codice fiscale di una persona.
    expect(erroriBozza(c, { codice_fiscale: "01234567897" }, [c], {}, OGGI).codice_fiscale).toContain("non torna");
    expect(erroriBozza(c, { codice_fiscale: COLOMBO }, [c, p("b", "X", "Y", { codice_fiscale: COLOMBO })], {}, OGGI).codice_fiscale).toContain("Esiste già");
    expect(erroriBozza(c, { codice_fiscale: COLOMBO }, [c], { a: { codice_fiscale: COLOMBO }, b: { codice_fiscale: COLOMBO } }, OGGI).codice_fiscale).toContain("Esiste già");
    expect(erroriBozza(c, { data_assunzione: "0024-02-03" }, [c], {}, OGGI).data_assunzione).toBeTruthy();
    expect(erroriBozza(p("a", "C", "G", { data_cessazione: "2020-01-01" }), { data_assunzione: "2021-01-01" }, [], {}, OGGI).data_assunzione).toContain("cessazione");
  });

  it("riconosce il codice di un'altra persona, non chi ha nome e cognome scambiati", () => {
    expect(cfDiAltraPersona(COLOMBO, { cognome: "Colombo", nome: "Giovanni" })).toBe(false);
    expect(cfDiAltraPersona(COLOMBO, { cognome: "Giovanni", nome: "Colombo" })).toBe(false);
    expect(cfDiAltraPersona(COLOMBO, { cognome: "Bello", nome: "Antonio" })).toBe(true);
  });

  it("dal codice fiscale ricava nascita e sesso, senza toccare quelli già scritti", () => {
    expect(datiDaSalvare(p("a", "Colombo", "Giovanni"), { codice_fiscale: ` ${COLOMBO.toLowerCase()} ` })).toEqual({ codice_fiscale: COLOMBO, data_nascita: "1980-01-01", sesso: "M" });
    expect(datiDaSalvare(p("a", "Colombo", "Giovanni", { data_nascita: "1981-01-01", sesso: "M" }), { codice_fiscale: COLOMBO })).toEqual({ codice_fiscale: COLOMBO });
    expect(datiDaSalvare(p("a", "Colombo", "Giovanni"), { data_assunzione: "2020-02-03", codice_fiscale: "" })).toEqual({ data_assunzione: "2020-02-03" });
  });

  it("legge un elenco incollato: ogni riga alla sua persona, i dubbi restano fuori", () => {
    const profili = [p("c", "Colombo", "Giovanni"), p("n", "Conti", "Andrea", { data_assunzione: "2019-01-01" }), p("d", "D'Amico", "Niccolò"), p("r1", "Russo", "Luca"), p("r2", "Russo", "Luca")];
    const { bozze, nonRiconosciute } = leggiElenco([
      "Cognome\tNome\tCodice fiscale\tNascita\tAssunzione",
      `COLOMBO\tGIOVANNI\t${COLOMBO}\t01/01/1980\t3/2/2020`,
      `Conti Andrea;${CONTI};2020-05-05`,
      "Niccolo D'Amico 15.03.2021",
      "Russo Luca 01/01/2020",
      "Mai Visto 01/01/2020", "",
    ].join("\n"), profili);
    expect(bozze).toEqual({ c: { codice_fiscale: COLOMBO, data_assunzione: "2020-02-03" }, n: { codice_fiscale: CONTI }, d: { data_assunzione: "2021-03-15" } });
    expect(nonRiconosciute).toEqual(["Russo Luca 01/01/2020", "Mai Visto 01/01/2020"]);
  });

  it("un codice fiscale che non è della persona scritta accanto non si assegna, e con due date non si indovina", () => {
    const profili = [p("c", "Colombo", "Giovanni"), p("b", "Bello", "Antonio")];
    expect(leggiElenco(`Bello Antonio ${COLOMBO}`, profili).bozze.b).toBeUndefined();
    expect(leggiElenco("Bello Antonio 01/01/2020 05/06/2021", profili).bozze).toEqual({});
  });
});

describe("un orario per più persone", () => {
  const con = (id: string, inizio: string, fine: string, altro: Partial<HrProfilo> = {}) =>
    p(id, id, "X", { orario_inizio: `${inizio}:00`, orario_fine: `${fine}:00`, pausa_pranzo_minuti: 60, ore_giornaliere: 8, giorni_lavorativi: ["Ven", "Lun"], ...altro } as Partial<HrProfilo>);

  it("propone l'orario più usato, senza contare i part time", () => {
    expect(orarioProposto([])).toEqual({ giorni: ["Lun", "Mar", "Mer", "Gio", "Ven"], inizio: "08:00", fine: "17:00", pausa: 60 });
    expect(orarioProposto([con("a", "07:00", "16:00"), con("b", "07:00", "16:00"), con("c", "08:00", "17:00"),
      ...["d", "e", "f"].map((x) => con(x, "08:00", "12:00", { orario_tipo: "part_time" } as Partial<HrProfilo>))])).toEqual({ giorni: ["Lun", "Ven"], inizio: "07:00", fine: "16:00", pausa: 60 });
  });

  it("divide chi non ce l'ha da chi ce l'ha, solo dipendenti attivi", () => {
    const r = personePerOrario([con("a", "08:00", "17:00"), p("b", "B", "B"), p("c", "C", "C", { tipo_contratto: "partita_iva" }), p("d", "D", "D", { attivo: false })]);
    expect([r.senza.map((x) => x.id), r.con.map((x) => x.id)]).toEqual([["b"], ["a"]]);
  });

  it("calcola le ore e dice perché un orario non va", () => {
    const o = { giorni: ["Sab", "Lun"], inizio: "08:00", fine: "17:00", pausa: 60 };
    expect(calcolaOrario(o)).toMatchObject({ ore: 8, settimana: 16, dati: { giorni_lavorativi: ["Lun", "Sab"], ore_giornaliere: 8, ore_settimanali: 16, pausa_pranzo_minuti: 60, pausa_pranzo_inizio: null, pausa_pranzo_fine: null } });
    expect(calcolaOrario({ ...o, pausa: 90 })).toMatchObject({ ore: 7.5 });
    for (const storto of [{ giorni: [] as string[] }, { inizio: "" }, { fine: "07:00" }, { pausa: 540 }, { pausa: -5 }]) expect(calcolaOrario({ ...o, ...storto })).toHaveProperty("errore");
  });
});
