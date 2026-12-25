import { beforeEach, describe, expect, it } from "vitest";
import { aziendaNuova, leggiScelta, PASSI, ricordaScelta, statoGuida, type PassoModello } from "@/lib/onboarding/primiPassi";

/** «Primi passi»: i passi si riconoscono dai dati, e ne viene proposto uno solo alla volta. */
const ovunque = () => true;
const modello: PassoModello[] = [
  { id: "m-cliente", title: "Crea il primo cliente", auto_check_key: "has_customers", action_url: "/azienda/clienti" },
  { id: "m-preventivo", title: "Primo preventivo", auto_check_key: "has_quote", action_url: "/azienda/marketing/preventivi" },
  { id: "m-senza-pagina", title: "Guarda il video", auto_check_key: null, action_url: null },
];

describe("statoGuida", () => {
  it("azienda vuota: niente è fatto e si comincia dai dati dell'azienda", () => {
    const s = statoGuida([], new Set(), {}, ovunque);
    expect(s.passi.map((p) => p.chiave)).toEqual(["dati", "cliente", "commessa", "collaboratore", "rapportino"]);
    expect([s.fatti, s.prossimo?.chiave]).toEqual([0, "dati"]);
  });

  it("riconosce ciò che è già stato fatto, in qualunque ordine", () => {
    const s = statoGuida([], new Set(), { has_company_profile: true, has_first_order: true }, ovunque);
    expect([s.fatti, s.prossimo?.chiave]).toEqual([2, "cliente"]);
  });

  it("un passo raggiunto resta fatto anche se il dato è stato cancellato, col nome vecchio della chiave", () => {
    const s = statoGuida(modello, new Set(["m-cliente"]), { has_first_customer: false }, ovunque);
    expect(s.passi.find((p) => p.chiave === "cliente")?.fatto).toBe(true);
  });

  it("una lettura non riuscita non segna il passo come fatto", () => {
    expect(statoGuida([], new Set(), { has_first_customer: undefined }, ovunque).fatti).toBe(0);
  });

  it("non propone ciò che il piano non comprende", () => {
    const s = statoGuida(modello, new Set(), {}, (to) => !to.includes("/ordini") && !to.includes("preventiv"));
    expect(s.passi.map((p) => p.chiave)).toEqual(["dati", "cliente", "collaboratore"]);
    expect(s.altri).toEqual([]);
  });

  it("sotto «Quando vuoi» solo i passi in più del modello, ancora da fare e con una pagina", () => {
    expect(statoGuida(modello, new Set(), {}, ovunque).altri.map((a) => a.id)).toEqual(["m-preventivo"]);
    expect(statoGuida(modello, new Set(), { has_first_quote: true }, ovunque).altri).toEqual([]);
  });

  it("tutto fatto: non resta niente da proporre", () => {
    const s = statoGuida([], new Set(), Object.fromEntries(PASSI.map((p) => [p.controllo, true])), ovunque);
    expect([s.fatti, s.prossimo]).toEqual([5, null]);
  });
});

describe("quando si mostra", () => {
  beforeEach(() => localStorage.clear());
  it("da sola nei primi due mesi", () => {
    const oggi = Date.parse("2026-12-25T10:00:00Z");
    expect(aziendaNuova("2026-12-24T10:00:00Z", oggi)).toBe(true);
    expect(aziendaNuova("2026-10-01T10:00:00Z", oggi)).toBe(false);
    expect(aziendaNuova(null, oggi)).toBe(false);
  });
  it("chi l'aveva chiusa prima la ritrova chiusa, per la sua azienda sola", () => {
    localStorage.setItem("eic-onboarding-dismissed-a", "1");
    expect([leggiScelta("a"), leggiScelta("b")]).toEqual(["chiusa", null]);
    ricordaScelta("a", "aperta");
    expect(leggiScelta("a")).toBe("aperta");
  });
});
