import { describe, expect, it } from "vitest";
import { macroAreas } from "@/lib/sidebarConfig";
import {
  alternaPreferito, chiaveMenu, interpreta, MENU_VUOTO, paginaDelMenu, recentiInVista, schedaDaIndirizzo, segnaAperta,
  type MenuSalvato,
} from "@/lib/menu/menuPersonale";

const A = "/azienda/ordini/11111111-1111-4111-8111-111111111111";
const B = "/azienda/ordini/22222222-2222-4222-8222-222222222222";
const apri = (...voci: string[]) => voci.reduce<MenuSalvato>((s, k, i) => segnaAperta(s, k, 1000 + i), MENU_VUOTO);
const vista = (s: MenuSalvato, ammessa: (k: string) => boolean = () => true) => recentiInVista(s.recenti, ammessa);

describe("preferiti del menu", () => {
  it("si aggiungono in fondo e si tolgono senza muovere gli altri", () => {
    let s = ["/azienda/ordini", "/azienda/magazzino", "/azienda/clienti"].reduce(alternaPreferito, MENU_VUOTO);
    expect(s.preferiti).toEqual(["/azienda/ordini", "/azienda/magazzino", "/azienda/clienti"]);
    s = alternaPreferito(s, "/azienda/magazzino");
    expect(s.preferiti).toEqual(["/azienda/ordini", "/azienda/clienti"]);
  });
  it("ogni utente e ogni azienda hanno il loro elenco", () => {
    expect(new Set([chiaveMenu("u1", "a1"), chiaveMenu("u1", "a2"), chiaveMenu("u2", "a1")]).size).toBe(3);
  });
  it("un contenuto rovinato vale come vuoto e un indirizzo esterno non entra", () => {
    for (const x of [null, "", "{", "null", "[]", '{"preferiti":3,"recenti":[null]}']) expect(interpreta(x)).toEqual(MENU_VUOTO);
    expect(interpreta('{"preferiti":["https://altrove.test","/admin/aziende","/azienda/ordini","/azienda/ordini"]}').preferiti).toEqual(["/azienda/ordini"]);
  });
});

describe("aperti di recente", () => {
  it("riconosce le schede, anche da una loro pagina interna, e non le altre pagine", () => {
    expect(schedaDaIndirizzo(A + "/modifica")).toMatchObject({ k: A, tipo: "commessa", voce: "/azienda/ordini" });
    expect(schedaDaIndirizzo("/azienda/ordini/nuovo")).toBeNull();
    expect(schedaDaIndirizzo("/azienda/ordini")).toBeNull();
  });
  it("trova la voce del menu della pagina aperta", () => {
    const url = macroAreas.flatMap((a) => a.items.map((i) => i.url));
    expect(paginaDelMenu("/azienda/ordini", "?tab=programmazione", url)).toBe("/azienda/ordini?tab=programmazione");
    expect(paginaDelMenu("/azienda/ordini", "", url)).toBe("/azienda/ordini");
    expect(paginaDelMenu("/azienda/documenti/fatture-ricevute", "", url)).toBe("/azienda/documenti/fatture-ricevute");
    expect(paginaDelMenu("/azienda/impostazioni/listino", "", url)).toBeNull();
  });
  it("riaprire una voce già in vista non la sposta", () => {
    const s = apri("/azienda/magazzino", "/azienda/clienti", "/azienda/costi", "/azienda/magazzino");
    expect(vista(s)).toEqual(["/azienda/costi", "/azienda/clienti", "/azienda/magazzino"]);
  });
  it("esce la voce che non si apre da più tempo, non quella in fondo", () => {
    const s = apri("/azienda/magazzino", "/azienda/clienti", "/azienda/costi", "/azienda/tesoreria", "/azienda/magazzino", "/azienda/corsi");
    expect(vista(s)).toEqual(["/azienda/corsi", "/azienda/tesoreria", "/azienda/costi", "/azienda/magazzino"]);
  });
  it("l'elenco da cui si passa lascia il posto alla commessa aperta", () => {
    expect(vista(apri("/azienda/magazzino", "/azienda/ordini", A, "/azienda/ordini", B))).toEqual([B, A, "/azienda/magazzino"]);
  });
  it("una voce non ammessa non toglie il posto a quelle ammesse", () => {
    const s = apri("/azienda/magazzino", "/azienda/clienti", "/azienda/costi", "/azienda/tesoreria", "/azienda/corsi");
    expect(vista(s, (k) => k !== "/azienda/corsi")).toEqual(["/azienda/tesoreria", "/azienda/costi", "/azienda/clienti", "/azienda/magazzino"]);
  });
  it("stessa pagina, niente da riscrivere", () => {
    const s = apri("/azienda/magazzino");
    expect(segnaAperta(s, "/azienda/magazzino", 9999)).toBe(s);
  });
});
