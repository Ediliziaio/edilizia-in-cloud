import { expect, it } from "vitest";
import { puoDisattivare } from "@/components/accountant/area/CaricoTeam";
import { eMio, seguitoDa, type CollegaStudio } from "@/lib/commercialista/clientiStudio";
import { nelFiltro, puoVerificare, type ControlloRevisione } from "@/lib/commercialista/revisioneMese";

const c = (user_id: string, ruolo: string, x: Partial<CollegaStudio> = {}): CollegaStudio => ({ user_id, nome: user_id, ruolo, sono_io: false, ...x });

it("«i miei» comprende i clienti di chi sostituisco oggi, e solo quelli", () => {
  expect(seguitoDa("marco", "io", ["luca", "marco"])).toBe(true);
  expect(seguitoDa("anna", "io", ["luca", "marco"])).toBe(false);
  expect(seguitoDa("luca", "io", "luca")).toBe(true);
  expect(seguitoDa(null, "io", ["luca"])).toBe(false);
  expect(seguitoDa("marco", "marco", ["luca"])).toBe(true);
  expect(eMio("marco", undefined)).toBe(false);
});

it("chi sostituisce un collega verifica i suoi clienti; un lettore mai", () => {
  expect(puoVerificare(c("luca", "collaborator", { sostituisce: ["marco"] }), "marco")).toBe(true);
  expect(puoVerificare(c("luca", "collaborator", { sostituisce: ["marco"] }), "anna")).toBe(false);
  expect(puoVerificare(c("luca", "collaborator", { sostituisce: ["marco"] }), null)).toBe(false);
  expect(puoVerificare(c("sara", "viewer", { sostituisce: ["marco"] }), "marco")).toBe(false);
});

it("il filtro «assegnati a me» conta anche i controlli di chi sostituisco", () => {
  const ctrl = (assegnato_a: string) => [{ stato: "in_lavorazione", riaperto: [], riga: { assegnato_a } } as unknown as ControlloRevisione];
  expect(nelFiltro("miei", ctrl("marco"), ["luca", "marco"])).toBe(true);
  expect(nelFiltro("miei", ctrl("anna"), ["luca", "marco"])).toBe(false);
});

it("nessuno disattiva sé stesso né il titolare; un amministratore non disattiva un altro amministratore", () => {
  const titolare = c("t", "owner", { sono_io: true }), admin = c("a", "admin", { sono_io: true });
  expect(puoDisattivare(titolare, c("a2", "admin"))).toBe(true);
  expect(puoDisattivare(titolare, c("t2", "owner"))).toBe(false);
  expect(puoDisattivare(admin, c("a2", "admin"))).toBe(false);
  expect(puoDisattivare(admin, c("x", "collaborator"))).toBe(true);
  expect(puoDisattivare(admin, admin)).toBe(false);
  expect(puoDisattivare(c("x", "collaborator", { sono_io: true }), c("y", "viewer"))).toBe(false);
});
