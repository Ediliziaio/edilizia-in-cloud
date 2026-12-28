import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { creaRicerca, leggi, type EsitoRicerca, type GuidaIndicizzata } from "@/lib/guide/ricerca";
import { filtroPermessi } from "@/lib/guide/archivio";
import fatturazione from "../fixtures/guideFatturazione.json";
import lavoro from "../fixtures/guideLavoro.json";
import domandeLavoro from "../fixtures/guideDomandeLavoro.json";
import domande from "../fixtures/guideDomandeFatturazione.json";

// Si cerca nell'archivio pubblicato, come nell'app. Le copie di prova servono solo per le guide non ancora pubblicate.
const pubblicate = (JSON.parse(readFileSync("public/guide/indice.json", "utf8")) as { guide: GuidaIndicizzata[] }).guide;
const online = new Set(pubblicate.map(g => g.id));
const { cerca } = creaRicerca([...[...fatturazione, ...lavoro].filter(f => !online.has(f.id)), ...pubblicate]);
const mostrate = (e: EsitoRicerca) => e.tipo === "trovata" ? [e.guida] : e.tipo === "nessuna" ? e.vicine : e.guide;

describe("domande vere sulla fatturazione", () => {
  it.each(domande as [string, string][])("«%s» → %s", (domanda, attesa) => {
    expect(mostrate(cerca(domanda)).map(g => g.id)).toContain(attesa);
  });
  it("quasi sempre la guida giusta è la prima", () => {
    const prime = (domande as [string, string][]).filter(([d, attesa]) => mostrate(cerca(d))[0]?.id === attesa).length;
    expect(prime / domande.length).toBeGreaterThanOrEqual(0.9);
  });
  it("quando afferma una risposta sola, è quella giusta", () => {
    const sbagliate = (domande as [string, string][]).filter(([d, attesa]) => { const e = cerca(d); return e.tipo === "trovata" && e.guida.id !== attesa; });
    expect(sbagliate).toEqual([]);
  });
});

it.each(domandeLavoro as [string, string][])("lavoro di ogni giorno: «%s» → %s", (domanda, attesa) => {
  expect(mostrate(cerca(domanda)).map(g => g.id)).toContain(attesa);
});
it("«mi deve confermare» non è un debito", () => {
  expect(leggi("il cliente mi deve confermare la data").concetti.has("#dacredito")).toBe(false);
  expect(leggi("il cliente mi deve dei soldi").concetti.has("#dacredito")).toBe(true);
});

it("con un argomento solo chiede cosa succede, partendo dai bisogni comuni", () => {
  for (const d of ["ho un problema con la fatturazione", "problema con le fatture"]) {
    const e = cerca(d);
    expect(e.tipo).toBe("generica");
    expect(mostrate(e).every(g => g.principale)).toBe(true);
  }
});
it("capisce i refusi", () => expect(mostrate(cerca("fatura scartata"))[0].id).toBe("fatt-scartata-sdi"));
it("se non c'entra niente lo dice", () => {
  for (const d of ["che tempo fa domani", "ricetta della carbonara", "???", ""]) expect(cerca(d).tipo).toBe("nessuna");
});
it("non propone di eliminare a chi non vuole eliminare", () => {
  const conti = creaRicerca([
    { id: "togli", titolo: "Come tolgo un conto alternativo lasciando quello principale?", percorso: "/x" },
    { id: "aggiungi", titolo: "Come aggiungo un secondo conto per gli incassi?", percorso: "/x" },
  ]);
  expect(mostrate(conti.cerca("senza cancellare il conto alternativo")).map(g => g.id)).not.toContain("togli");
  expect(mostrate(conti.cerca("eliminare il conto alternativo"))[0].id).toBe("togli");
});

it("mostra una guida solo a chi può aprire la sua pagina", () => {
  const menu = ["/azienda", "/azienda/ordini", "/azienda/documenti", "/azienda/documenti/fatture-ricevute", "/azienda/marketing/preventivi"];
  const operaio = filtroPermessi({ menu, ammesse: ["/azienda/ordini?vista=mie"], impostazioni: ["/azienda/impostazioni/mio-profilo?tab=foto"], isAdmin: false });
  expect(operaio("/azienda/ordini/:id")).toBe(true);
  expect(operaio("/azienda/documenti?tab=sdi")).toBe(false);
  expect(operaio("/azienda/impostazioni/mio-profilo")).toBe(true);
  expect(operaio("/azienda/impostazioni/persone")).toBe(false);
  expect(operaio("/azienda/fuori-menu")).toBe(false);
  const ufficio = filtroPermessi({ menu, ammesse: ["/azienda/documenti", "/azienda/marketing/preventivi"], impostazioni: [], isAdmin: false });
  // La voce più precisa vince: avere «Fatturazione» non apre le fatture ricevute.
  expect(ufficio("/azienda/documenti/fatture-ricevute")).toBe(false);
  expect(ufficio("/azienda/marketing/fotovoltaico")).toBe(true);
  expect(filtroPermessi({ menu, ammesse: [], impostazioni: [], isAdmin: true })("/azienda/fuori-menu")).toBe(true);
});
