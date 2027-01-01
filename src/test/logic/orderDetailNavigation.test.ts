import { describe, expect, it } from "vitest";
import {
  ORDER_DETAIL_TABS,
  CANTIERE_VIEWS,
  orderDetailLocation,
  resolveOrderDetailDestination,
  resolveCantiereView,
  resolveSezioneDiario,
  resolveEconomiaView,
  resolveMaterialiView,
  resolveCostiView,
  COSTI_VIEWS,
  ECONOMIA_VIEWS,
  MATERIALI_VIEWS,
} from "@/lib/orders/detailNavigation";

describe("Navigazione unica della commessa", () => {
  it("i vecchi link alle assegnazioni montano Lavorazioni, non il riepilogo", () => {
    for (const section of ["section-squadra", "section-mezzi"]) {
      expect(resolveCantiereView("?vista_cantiere=squadra", section)).toBe("lavorazioni");
      expect(resolveOrderDetailDestination("?tab=panoramica", `#${section}`).tab).toBe("cantiere");
    }
    expect(resolveCantiereView("?vista_cantiere=squadra")).toBe("squadra");
    expect(resolveCantiereView("?vista_cantiere=lavorazioni", "section-statistiche")).toBe("squadra");
  });
  it("recupera le sezioni nei vecchi link di controllo e le elimina cambiando vista", () => {
    expect(resolveOrderDetailDestination("?tab=finanza&section=section-rapportini")).toEqual({ tab: "cantiere", section: "section-rapportini" });
    // Date e appuntamenti stanno in Panoramica; le attività operative non ci sono più (31/10/2026).
    expect(resolveOrderDetailDestination("?tab=cantiere&section=section-pianificazione")).toEqual({ tab: "panoramica", section: "section-pianificazione" });
    expect(resolveOrderDetailDestination("?tab=cantiere&section=section-attivita").tab).toBe("panoramica");
    expect(resolveOrderDetailDestination("?section=section-attivita", "#section-pagamenti")).toEqual({ tab: "finanza", section: "section-pagamenti" });
    const next = orderDetailLocation("?tab=cantiere&section=section-attivita&source=agenda", { tab: "finanza", economiaView: "pagamenti" });
    expect(new URLSearchParams(next.search).has("section")).toBe(false);
    expect(resolveOrderDetailDestination(next.search, next.hash)).toEqual({ tab: "finanza" });
  });
  it.each([
    ["section-pagamenti", "pagamenti"], ["section-ritenute", "margini"], ["section-iva-commessa", "margini"], ["esposizione-commessa", "margini"],
    ["section-sal", "sal"], ["section-varianti", "varianti"], ["section-fatturazione", "pagamenti"], ["section-conto-economico", "margini"],
  ])("l'ancora economica %s monta la vista corretta", (section, view) => {
    expect(resolveEconomiaView("?vista_economia=altra", section)).toBe(view);
    expect(resolveOrderDetailDestination("?tab=panoramica", `#${section}`).tab).toBe("finanza");
  });
  it.each([["section-materiali", "articoli"], ["section-acquisti", "acquisti"], ["section-magazzino", "magazzino"]])("l'ancora materiali %s monta la vista corretta", (section, view) => {
    expect(resolveMaterialiView("?vista_materiali=altra", section)).toBe(view);
    expect(resolveOrderDetailDestination("?tab=panoramica", `#${section}`).tab).toBe("articoli");
  });
  describe("Fatture e costi: tutto quello che esce, in un posto solo", () => {
    it("sta fra Materiali ed Economia", () => {
      expect(ORDER_DETAIL_TABS.map((t) => t.value)).toEqual(["panoramica", "cantiere", "articoli", "costi", "finanza"]);
      expect(COSTI_VIEWS.map((v) => v.value)).toEqual(["tutte", "fornitori", "subappaltatori", "manodopera", "altri"]);
    });
    it("toglie le fatture da Materiali e la manodopera da Economia", () => {
      expect(MATERIALI_VIEWS.map((v) => v.value)).not.toContain("fatture");
      expect(ECONOMIA_VIEWS.map((v) => v.value)).not.toContain("manodopera");
    });
    it("distingue i SAL e le fatture del cliente da quelli dei subappaltatori", () => {
      const etichetta = (valore: string) => ECONOMIA_VIEWS.find((v) => v.value === valore)?.label;
      expect(etichetta("sal")).toBe("SAL al cliente");
      expect(etichetta("documenti")).toBeUndefined();
      expect(resolveEconomiaView("?vista_economia=documenti")).toBe("pagamenti");
      expect(etichetta("pagamenti")).toBe("Fatture e Incassi");
    });
    it.each([
      ["section-uscite", "tutte"], ["section-fatture-fornitori", "fornitori"], ["section-subappaltatori", "subappaltatori"],
      ["section-manodopera-costi", "manodopera"], ["section-altri-costi", "altri"],
    ])("l'ancora %s monta la vista %s", (section, view) => {
      expect(resolveCostiView("?vista_costi=altra", section)).toBe(view);
      expect(resolveOrderDetailDestination("?tab=panoramica", `#${section}`).tab).toBe("costi");
    });
    it("i vecchi indirizzi arrivano alla vista nuova", () => {
      expect(resolveOrderDetailDestination("?tab=articoli&vista_materiali=fatture")).toEqual({ tab: "costi", section: "section-fatture-fornitori" });
      expect(resolveOrderDetailDestination("?tab=finanza&vista_economia=manodopera")).toEqual({ tab: "costi", section: "section-manodopera-costi" });
    });
    it("i mezzi hanno già il loro posto: il link alla vista tolta porta in Cantiere", () => {
      expect(resolveOrderDetailDestination("?tab=costi&vista_costi=noleggi")).toEqual({ tab: "cantiere", section: "section-mezzi" });
      const costi = orderDetailLocation("?tab=costi&vista_costi=noleggi", { tab: "costi" });
      expect(resolveOrderDetailDestination(costi.search, costi.hash)).toEqual({ tab: "costi" });
    });
    it("dal vecchio indirizzo si può tornare su Economia e Materiali", () => {
      const economia = orderDetailLocation("?tab=finanza&vista_economia=manodopera", { tab: "finanza" });
      expect(resolveOrderDetailDestination(economia.search, economia.hash)).toEqual({ tab: "finanza" });
      const materiali = orderDetailLocation("?tab=articoli&vista_materiali=fatture", { tab: "articoli" });
      expect(resolveOrderDetailDestination(materiali.search, materiali.hash)).toEqual({ tab: "articoli" });
    });
    it("ricorda la vista e parte da Tutte", () => {
      expect(orderDetailLocation("?source=agenda", { tab: "costi", costiView: "altri" })).toEqual({ search: "?source=agenda&tab=costi&vista_costi=altri", hash: "" });
      expect(resolveCostiView("")).toBe("tutte");
      expect(resolveCostiView("?vista_costi=__proto__")).toBe("tutte");
    });
  });
  it("conserva le viste in URL senza perdere i parametri estranei", () => {
    expect(orderDetailLocation("?source=agenda", { tab: "finanza", economiaView: "pagamenti" })).toEqual({ search: "?source=agenda&tab=finanza&vista_economia=pagamenti", hash: "" });
    expect(orderDetailLocation("?source=agenda", { tab: "articoli", materialiView: "acquisti" })).toEqual({ search: "?source=agenda&tab=articoli&vista_materiali=acquisti", hash: "" });
    expect(resolveEconomiaView("?vista_economia=__proto__")).toBe("margini");
    expect(resolveMaterialiView("?vista_materiali=constructor")).toBe("articoli");
  });
  it.each(ORDER_DETAIL_TABS)(
    "mantiene il valore storico $value",
    ({ value }) => {
      expect(resolveOrderDetailDestination(`?tab=${value}`)).toEqual({
        tab: value,
      });
    },
  );
  it.each([
    ["stato", "panoramica", "section-stato"],
    ["campo", "cantiere", "section-rapportini"],
    ["sal", "finanza", "section-sal"],
    ["assistenza", "cantiere", "section-assistenza"],
    ["altro", "panoramica", "section-note"],
    ["ritenute", "finanza", "section-ritenute"],
    ["manodopera", "cantiere", "section-lavorazioni"],
    ["documenti", "panoramica", "section-documenti"],
  ])("recupera il link legacy %s", (legacy, tab, section) => {
    expect(resolveOrderDetailDestination(`?tab=${legacy}`)).toEqual({
      tab,
      section,
    });
  });
  it("dà priorità all'ancora nota per montare il pannello corretto", () => {
    expect(
      resolveOrderDetailDestination("?tab=panoramica", "#section-pagamenti"),
    ).toEqual({ tab: "finanza", section: "section-pagamenti" });
  });
  it.each(["", "?tab=sconosciuto", "?tab=__proto__", "?tab=constructor"])(
    "gestisce input inattesi: %s",
    (search) => {
      expect(resolveOrderDetailDestination(search, "#non-esiste")).toEqual({
        tab: "panoramica",
      });
    },
  );
  it("conserva i parametri estranei e rimuove l'ancora della tab precedente", () => {
    expect(
      orderDetailLocation("?source=notifica&tab=campo", { tab: "articoli" }),
    ).toEqual({ search: "?source=notifica&tab=articoli", hash: "" });
  });
  it("non permette una destinazione incoerente con l'ancora", () => {
    expect(
      orderDetailLocation("", { tab: "panoramica", section: "section-sal" }),
    ).toEqual({ search: "?tab=finanza", hash: "#section-sal" });
  });
  it("il link diretto prevale sulla vista ricordata", () => {
    expect(resolveCantiereView("?vista_cantiere=squadra", "section-rapportini")).toBe("diario");
    expect(resolveCantiereView("?vista_cantiere=diario", "section-lavorazioni")).toBe("lavorazioni");
    expect(resolveCantiereView("?vista_cantiere=__proto__")).toBe("lavorazioni");
    expect(resolveCantiereView("?vista_cantiere=collaudo")).toBe("collaudo");
    expect(resolveCantiereView("?vista_cantiere=squadra", "section-assistenza")).toBe("collaudo");
    expect(resolveCantiereView("?vista_cantiere=diario", "section-sopralluoghi")).toBe("sopralluoghi");
    expect(resolveOrderDetailDestination("?tab=panoramica", "#section-assistenza")).toEqual({tab: "cantiere", section: "section-assistenza"});
  });
  it("apre il giornale dentro Rapportini e lascia la pagina quando si cambia sezione", () => {
    const vecchio = "?tab=cantiere&vista_cantiere=giornale&pagina=g1";
    expect(resolveCantiereView(vecchio)).toBe("diario");
    expect(resolveSezioneDiario(vecchio)).toBe("giornale");
    const { search } = orderDetailLocation("", { tab: "cantiere", cantiereView: "diario", sezioneDiario: "giornale" });
    expect(search).toBe("?tab=cantiere&vista_cantiere=diario&sezione=giornale");
    expect(resolveSezioneDiario(search)).toBe("giornale");
    expect(resolveSezioneDiario(search, "section-rapportini")).toBe("rapportini");
    expect(resolveSezioneDiario(vecchio, "section-foto")).toBe("rapportini");
    expect(orderDetailLocation(vecchio, { tab: "cantiere", cantiereView: "diario" }).search).toBe("?tab=cantiere&vista_cantiere=diario");
  });
  it("i Rendiconti non sono una scheda: stanno dentro Rapportini, e i vecchi link ci arrivano", () => {
    expect(CANTIERE_VIEWS.map(v => v.value)).not.toContain("rendiconti");
    expect(resolveCantiereView("?vista_cantiere=rendiconti")).toBe("diario");
    expect(resolveSezioneDiario("?vista_cantiere=rendiconti")).toBe("rendiconti");
    expect(resolveSezioneDiario("?vista_cantiere=diario&sezione=rendiconti")).toBe("rendiconti");
    expect(resolveSezioneDiario("?vista_cantiere=diario")).toBe("rapportini");
    expect(orderDetailLocation("?tab=cantiere", {tab:"cantiere",cantiereView:"diario",sezioneDiario:"rendiconti"}))
      .toEqual({search:"?tab=cantiere&vista_cantiere=diario&sezione=rendiconti",hash:""});
    // Tornando ai Rapportini, o cambiando vista, la sezione non resta appesa.
    expect(orderDetailLocation("?tab=cantiere&vista_cantiere=diario&sezione=rendiconti", {tab:"cantiere",cantiereView:"diario"}))
      .toEqual({search:"?tab=cantiere&vista_cantiere=diario",hash:""});
    expect(orderDetailLocation("?tab=cantiere&vista_cantiere=rendiconti", {tab:"cantiere",cantiereView:"diario"}))
      .toEqual({search:"?tab=cantiere&vista_cantiere=diario",hash:""});
  });
  it("colloca Rilievi e sopralluoghi subito dopo Cronoprogramma e conserva le ancore", () => {
    const index = CANTIERE_VIEWS.findIndex(view => view.value === "cronoprogramma");
    expect(CANTIERE_VIEWS[index + 1].value).toBe("sopralluoghi");
    expect(resolveCantiereView("?vista_cantiere=sopralluoghi")).toBe("sopralluoghi");
    expect(resolveOrderDetailDestination("?tab=panoramica#ignored", "#section-sopralluoghi")).toEqual({tab: "cantiere", section: "section-sopralluoghi"});
    expect(resolveOrderDetailDestination("?tab=panoramica&section=section-figure-responsabilita")).toEqual({tab:"cantiere",section:"section-figure-responsabilita"});
    expect(resolveCantiereView("?vista_cantiere=sopralluoghi", "section-figure-responsabilita")).toBe("lavorazioni");
  });
  it("cambia vista eliminando l'ancora precedente senza perdere i parametri estranei", () => {
    expect(orderDetailLocation("?tab=cantiere&source=agenda", {tab:"cantiere",cantiereView:"diario"})).toEqual({search:"?tab=cantiere&source=agenda&vista_cantiere=diario",hash:""});
  });
});
