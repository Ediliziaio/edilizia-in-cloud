import { describe, expect, it } from "vitest";
import { avanzamento, cambiatoDopo, codiceUltimoMese, coseAperte, periodiChiusura, periodoDaCodice, situazione, statoLipe, type RigaChiusura } from "@/lib/commercialista/chiusuraPeriodo";
import { contieneParole, seguitoDa, type ClienteStudio } from "@/lib/commercialista/clientiStudio";
import { calendarioFiscale } from "@/lib/commercialista/quadroStudio";
import { eAperta, filtraScadenze, perServer, raggruppaScadenze, unisciScadenze, type RigaScadenza } from "@/lib/commercialista/scadenzarioStudio";
import { annoCliente, type MeseCliente } from "@/lib/commercialista/schedaCliente";
import { erroreStudio } from "@/lib/commercialista/erroreStudio";

const cliente = (id: string, c: Partial<ClienteStudio> = {}): ClienteStudio => ({ company_id: id, nome: `Impresa ${id}`, piva: null, citta: null, responsabile: null, nota: null, iva_periodicita: "mensile", iva_regime: "ordinario", ...c });
const riga = (r: Partial<RigaScadenza>): RigaScadenza => ({ origine: "studio", id: "s", company_id: "a", chiave: null, titolo: "T", scadenza: "2026-12-16", stato: "da_fare", assegnata_a: null, nota: null, importo: null, chiusa_da: null, chiusa_il: null, ...r });
const chiusura = (r: Partial<RigaChiusura> = {}): RigaChiusura => ({ company_id: "a", emesse: 3, ricevute: 4, bozze: 0, scartate: 0, da_contabilizzare: 0, senza_importi: 0, possibili_doppioni: 0, iva_periodicita: "mensile", iva_regime: "ordinario", lipe_confermate: 0, lipe_inviate: 0, mesi_chiusi_azienda: 0,
  stato: "aperta", controlli: [], nota: null, fotografia: null, chiusa_da: null, chiusa_il: null, revisione: 0, ...r });
const TUTTI = ["documenti_ricevuti", "banca", "registri_iva", "prima_nota", "f24"];

describe("calendario", () => {
  it("copre anche i giorni passati e attraversa l'anno", () => {
    expect(calendarioFiscale("mensile", "ordinario", "2026-12-01", "2027-01-31").map((s) => `${s.data} ${s.titolo}`)).toEqual(["2026-12-16 IVA di novembre", "2026-12-28 Acconto IVA", "2027-01-18 IVA di dicembre"]);
    expect(calendarioFiscale("mensile", "forfettario", "2026-12-01", "2027-01-31")).toEqual([]);
  });
});

describe("scadenzario", () => {
  const unisci = (righe: RigaScadenza[], c = [cliente("a", { responsabile: "capo" })]) => unisciScadenze(c, righe, "2026-12-10", "2026-12-20");
  it("dal cruscotto apre solo la data e il titolo selezionati", () => {
    const voci = unisci([
      riga({ id: "prima", scadenza: "2026-12-14", titolo: "Controllo" }),
      riga({ id: "giusta", scadenza: "2026-12-15", titolo: "Controllo" }),
      riga({ id: "simile", scadenza: "2026-12-15", titolo: "Controllo IVA" }),
    ]);
    const filtri = { data: "2026-12-15", titolo: "Controllo", stato: "", cerca: "", tipo: "", cliente: "", chi: "" };
    expect(filtraScadenze(voci, filtri).map(v => v.id)).toEqual(["giusta"]);
  });
  it("oggi include solo le attività aperte della giornata e rispetta l’incaricato", () => {
    const voci = unisci([
      riga({ id: "ieri", scadenza: "2026-12-14" }),
      riga({ id: "mia", scadenza: "2026-12-15", stato: "in_corso", assegnata_a: "io" }),
      riga({ id: "altra", scadenza: "2026-12-15" }),
      riga({ id: "chiusa", scadenza: "2026-12-15", stato: "fatto" }),
      riga({ id: "esclusa", scadenza: "2026-12-15", stato: "non_dovuto" }),
    ]);
    const filtri = { oggi: "2026-12-15", stato: "oggi", cerca: "", tipo: "", cliente: "", chi: "", io: "io" };
    expect(filtraScadenze(voci, filtri).map(v => v.id).sort()).toEqual(["altra", "mia"]);
    expect(filtraScadenze(voci, { ...filtri, chi: "io" }).map(v => v.id)).toEqual(["mia"]);
  });
  it("lo stato segnato dallo studio si posa sulla data calcolata, senza raddoppiarla", () => {
    const v = unisci([riga({ id: "s1", chiave: "iva:2026-12-16", stato: "fatto", chiusa_da: "Anna" })]);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ id: "s1", titolo: "IVA di novembre", stato: "fatto", superata: false, incaricato: "capo" });
  });
  it("ciò che l'azienda ha già pagato resta fatto anche se lo studio non l'ha segnato", () => {
    const f24 = riga({ origine: "azienda", id: null, chiave: "f24:2026-12-16", titolo: "F24", stato: "fatto", importo: 10 });
    const v = unisci([f24, riga({ id: "s2", chiave: "f24:2026-12-16", stato: "da_fare", assegnata_a: "luca" })]).find((x) => x.tipo === "f24")!;
    expect(v).toMatchObject({ stato: "fatto", statoDaAzienda: true, incaricato: "luca", id: "s2" });
  });
  it("una data segnata che non c'è più resta visibile e lo dice; un cliente senza delega sparisce", () => {
    const v = unisci([riga({ id: "s3", chiave: "lipe:2026-12-11" }), riga({ id: "s4", company_id: "altro" })]);
    expect(v.find((x) => x.id === "s3")).toMatchObject({ superata: true, tipo: "lipe" });
    expect(v.some((x) => x.id === "s4")).toBe(false);
  });
  it("filtra per persona, stato e parole; raggruppa i clienti sulla stessa scadenza", () => {
    const v = unisci([riga({ id: "s1", company_id: "b", chiave: "iva:2026-12-16", stato: "non_dovuto" })], [cliente("a", { responsabile: "io" }), cliente("b")]);
    const f = { cerca: "", cliente: "", chi: "", tipo: "", stato: "", io: "io" };
    expect(raggruppaScadenze(v).map((g) => g.voci.length)).toEqual([2]);
    expect(filtraScadenze(v, f).map((x) => x.company_id)).toEqual(["a"]);
    expect(filtraScadenze(v, { ...f, stato: "chiuse" }).every((x) => !eAperta(x))).toBe(true);
    expect(filtraScadenze(v, { ...f, stato: "tutte", chi: "nessuno" }).map((x) => x.company_id)).toEqual(["b"]);
    expect(filtraScadenze(v, { ...f, stato: "tutte", chi: "io" }).map((x) => x.company_id)).toEqual(["a"]);
    expect(filtraScadenze(v, { ...f, cerca: "novembre impresa" })).toHaveLength(1);
    expect(perServer(v[0])).toEqual({ azienda: "a", chiave: "iva:2026-11", titolo: "IVA di novembre", scadenza: "2026-12-16" });
    expect(perServer(v[1])).toEqual({ id: "s1" });
  });
  it("finché non si sa chi guarda, «solo i miei» non mostra i clienti senza responsabile", () => {
    expect(seguitoDa(null, "io", undefined)).toBe(false);
    expect(contieneParole("forli edil", "Edil Nord", "Forlì")).toBe(true);
  });
});

describe("chiusura", () => {
  const t4 = periodoDaCodice("2026-T4", new Date(2027, 0, 5))!, nov = periodoDaCodice("2026-11", new Date(2026, 11, 16))!;
  it("legge mesi, trimestri e anni, anche a febbraio bisestile", () => {
    expect(nov).toMatchObject({ dal: "2026-11-01", al: "2026-11-30", finito: true, label: "Novembre 2026" });
    expect(t4).toMatchObject({ dal: "2026-10-01", al: "2026-12-31", finito: true });
    expect(periodoDaCodice("2028-02")).toMatchObject({ al: "2028-02-29" });
    expect(["2026-13", "2026-T5", "ieri", null].map((c) => periodoDaCodice(c))).toEqual([null, null, null, null]);
    expect(codiceUltimoMese(new Date(2027, 0, 5))).toBe("2026-12");
    expect(periodiChiusura(new Date(2027, 0, 5)).trimestri.slice(0, 2).map((p) => p.codice)).toEqual(["2027-T1", "2026-T4"]);
    expect(periodoDaCodice("2026-12", new Date(2026, 11, 31))!.finito).toBe(false);
  });
  it("è pronta solo con tutti i controlli; la LIPE conta nel trimestre di chi la deve", () => {
    expect(situazione(chiusura({ controlli: TUTTI }), nov)).toBe("pronta");
    expect(situazione(chiusura({ controlli: TUTTI }), t4)).toBe("da_lavorare");
    expect(situazione(chiusura({ controlli: TUTTI, lipe_confermate: 1 }), t4)).toBe("pronta");
    expect(statoLipe(chiusura({ iva_regime: "forfettario" }), t4)).toBeNull();
    expect(avanzamento(chiusura({ bozze: 2 }), nov)).toEqual({ fatti: 4, totale: 10 });
    expect(coseAperte(chiusura({ bozze: 2, scartate: 1 }))).toBe(3);
  });
  it("dice cosa è cambiato dopo la chiusura", () => {
    const r = chiusura({ stato: "chiusa", fotografia: { emesse: 2, ricevute: 4, bozze: 0 } });
    expect(cambiatoDopo(r)).toEqual(["emesse 2 → 3"]);
    expect(situazione(r, nov)).toBe("cambiata");
    expect(situazione({ ...r, emesse: 2 }, nov)).toBe("chiusa");
  });
});

describe("scheda", () => {
  const mesi = Array.from({ length: 24 }, (_, i): MeseCliente => ({ mese: `${i < 12 ? 2025 : 2026}-${String((i % 12) + 1).padStart(2, "0")}-01`, emesse: 1, emesse_imponibile: i < 12 ? 100 : 110, emesse_iva: 0, ricevute: 0, ricevute_imponibile: 0, ricevute_iva: 0, da_contabilizzare: 0, chiuso: false }));
  it("confronta solo i mesi finiti", () => {
    const a = annoCliente(mesi, 2026, new Date(2026, 11, 16));
    expect(a.totale("emesse_imponibile")).toBe(1320);
    expect(a.confronto("emesse_imponibile")).toBe("+10% sui primi 11 mesi del 2025");
    expect(a.confronto("ricevute_imponibile")).toBeNull();
    expect(annoCliente(mesi, 2026, new Date(2026, 0, 10)).confronto("emesse_imponibile")).toBeNull();
    expect(annoCliente(mesi, 2026, new Date(2027, 3, 1)).confronto("emesse_imponibile")).toBe("+10% sul 2025");
  });
});

it("gli errori scritti per le persone passano, quelli tecnici no", () => {
  expect(erroreStudio({ code: "PT409", message: "Un collega ha appena aggiornato" })).toContain("collega");
  expect(erroreStudio({ code: "42501", message: "permission denied for function x" })).not.toContain("permission");
  expect(erroreStudio({ code: "XX000", message: "boom" })).not.toContain("boom");
  expect(erroreStudio({ code: "PGRST202" })).toContain("non è ancora attiva");
});

describe("la delega che vale dentro l'azienda", () => {
  it("è quella dello studio da cui si lavora, mai la più ampia fra più studi", async () => {
    const { delegaDelloStudio } = await import("@/lib/commercialista/livelliAccesso");
    const righe = [{ firm_id: "A", access_mode: "read_only" }, { firm_id: "B", access_mode: "operational" }];
    expect(delegaDelloStudio(righe, "A")).toBe("read_only");
    expect(delegaDelloStudio(righe, "B")).toBe("operational");
    // Studio non noto, o senza delega su questa azienda: la più ristretta.
    expect(delegaDelloStudio(righe, null)).toBe("read_only");
    expect(delegaDelloStudio(righe, "C")).toBe("read_only");
    expect(delegaDelloStudio([], "A")).toBeNull();
    expect(delegaDelloStudio([{ firm_id: "A", access_mode: "boh" }], "A")).toBeNull();
  });

  it("«Torna allo studio» non porta fuori dall'app", async () => {
    const { rientroAlloStudio } = await import("@/lib/commercialistaImpersonation");
    expect(rientroAlloStudio("/commercialista/clienti?q=alfa")).toBe("/commercialista/clienti?q=alfa");
    for (const fuori of ["https://altro.example", "//altro.example", "/\\altro.example", "javascript:alert(1)", "", null])
      expect(rientroAlloStudio(fuori)).toBe("/commercialista");
  });
});

describe("cosa potrà fare lo studio", () => {
  it("dice per ogni livello quello che il codice concede, e niente dà utenti, pagamenti o firme", async () => {
    const { FACOLTA_STUDIO } = await import("@/lib/commercialista/livelliAccesso");
    const si = (m: "read_only" | "approval_required" | "operational") => FACOLTA_STUDIO.filter((f) => f.per[m] !== "No").map((f) => f.chiave);
    expect(si("read_only")).toEqual(["vede"]);
    expect(si("approval_required")).toEqual(["vede", "propone"]);
    expect(si("operational")).toEqual(["vede", "contabilita", "primanota", "banca", "ticket"]);
    expect(FACOLTA_STUDIO.find((f) => f.chiave === "riservato")!.per).toEqual({ read_only: "No", approval_required: "No", operational: "No" });
  });

  it("prima di salvare mostra solo ciò che cambia, e cosa toglie", async () => {
    const { differenzeLivello } = await import("@/lib/commercialista/livelliAccesso");
    expect(differenzeLivello("read_only", "read_only")).toEqual([]);
    const giu = differenzeLivello("operational", "approval_required");
    expect(giu.map((d) => [d.chiave, d.prima, d.dopo, d.toglie])).toEqual([
      ["propone", "No", "Propone", false], ["contabilita", "Sì", "No", true], ["primanota", "Sì", "No", true], ["banca", "Sì", "No", true], ["ticket", "Sì", "No", true],
    ]);
  });
});
