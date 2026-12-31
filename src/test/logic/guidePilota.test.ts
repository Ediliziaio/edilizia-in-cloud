import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { creaRicerca } from "@/lib/guide/ricerca";
import { percorsiPerRuolo } from "@/lib/guide/percorsi";
import type { Archivio } from "@/lib/guide/archivio";

const { guide } = JSON.parse(readFileSync("public/guide/indice.json", "utf8")) as Archivio;
const { cerca } = creaRicerca(guide);
it("con due fatture da 120 € e beneficiario incerto non suggerisce un incasso o la cancellazione", () => {
  for (const q of ["Ho abbinato un bonifico alla fattura sbagliata. Come annullo solo l’abbinamento?", "Come annullare un abbinamento errato e ripristinare il residuo?", "bonifico agganciato alla fattra sbagliata, come lo stacco?", "abbinamento sbagliato, lo disfo e la rata torna aperta"]) {
    expect(cerca(q), q).toMatchObject({ tipo: "nessuna", vicine: [{ id: "guida-406" }], chiedi: expect.stringMatching(/Fermati.*beneficiario/) });
  }
  // Qui non si sa nemmeno se si parla di banca: nessuna guida, solo la domanda.
  expect(cerca("ha preso la fattura sbagliata come la tolgo")).toMatchObject({ tipo: "nessuna", vicine: [], chiedi: expect.stringMatching(/Fermati.*beneficiario/) });
});
it("distingue la fattura ricevuta da quella da emettere", () => {
  expect(cerca("come collego una fattura a due cantieri")).toMatchObject({ tipo: "nessuna", vicine: [{ id: "fatt-fornitore-su-commessa" }, { id: "fatt-due-commesse" }] });
});
it("usa il percorso corretto anche con pochi termini", () => {
  for (const [q, id] of [["raportino ore da cel", "cant-rapportino"], ["come creo un utente", "acc-nuovo-utente"], ["aprire una commessa da preventivo", "VEN-1830"]]) {
    expect(cerca(q)).toMatchObject({ tipo: "trovata", guida: { id } });
    expect(creaRicerca([]).cerca(q)).toMatchObject({ tipo: "nessuna", vicine: [] });
  }
});
it("non mostra lezioni o alternative escluse", () => {
  expect(percorsiPerRuolo(guide)).toHaveLength(5);
  const ridotte = guide.filter(g => g.id === "fatt-due-commesse");
  expect(percorsiPerRuolo(ridotte)).toEqual([]);
  expect(creaRicerca(ridotte).cerca("una fattura per due cantieri")).toMatchObject({ vicine: [{ id: "fatt-due-commesse" }] });
});

it("non apre da sola una guida di scarico se si chiede di inserire prodotti", () => {
  expect(cerca("Come inserire articoli e prodotti nella commessa?")).toMatchObject({ tipo: "scegli" });
});
it("per le ditte esterne propone la verifica della ditta e non la scadenza aziendale", () => {
  expect(cerca("Come controllare il DURC dei subappaltatori?")).toMatchObject({ tipo: "scegli", guide: [{id:"1382"},{id:"1367"}] });
});
it("il filtro dei rapportini non manda ai filtri generali della commessa", () => {
  expect(cerca("Perché il cantiere è sparito dal filtro dei rapportini?")).toMatchObject({ tipo: "nessuna", chiedi: expect.stringContaining("Da approvare"), vicine: [] });
});
