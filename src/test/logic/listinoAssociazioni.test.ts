import { it, expect } from "vitest";
import { articoloEsempio } from "@/lib/listino/esempiListino";
import {
  legamiListino,
  modificaLegame,
  type DatiLegami,
} from "@/lib/listino/associazioni";
function dati() {
  return {
    prodotti: [
      articoloEsempio("a", "Modulo", {
        macrocategoria_id: "tipo",
        categoria_id: "c",
        manodopera_modalita: "tariffa",
        posa_tariffa_default_id: "t",
        posa_quantita_default: 2,
      }),
    ],
    tipi: [
      {
        id: "tipo",
        attivo: true,
        verticali_abilitati: ["fotovoltaico", "termoidraulico"],
      },
    ],
    linee: [{ id: "c", macrocategoria_id: "tipo" }],
    kit: [
      {
        id: "k",
        attivo: true,
        voci: [{ family_id: "a" }, { family_id: "a" }, { tariffa_id: "t" }],
      },
      { id: "legacy", voci: [{ prodotto_id: "a" }] },
    ],
    tariffe: [{ id: "t", nome: "Installazione" }],
  } as unknown as DatiLegami;
}
it("conta ogni kit una volta e segnala la posa già in distinta", () => {
  const [r] = legamiListino(dati());
  expect(r.collegati.map((b) => b.id)).toEqual(["k"]);
  expect(r.aree).toHaveLength(2);
  expect(r.posa).toBe("2 × Installazione");
  expect(r.problemi).toEqual(["Verifica posa nel kit"]);
});
it("non considera una vecchia tariffa quando la posa è manuale", () => {
  const d = dati();
  d.prodotti[0].manodopera_modalita = "manuale";
  expect(legamiListino(d)[0].problemi).toEqual([]);
});
it("distingue tariffa mancante e dati indisponibili", () => {
  const d = dati();
  d.tariffe = undefined;
  expect(legamiListino(d)[0].problemi).not.toContain("Verifica tariffa");
  d.tariffe = [];
  d.linee = [];
  expect(legamiListino(d)[0].problemi).toContain("Verifica tariffa");
  expect(legamiListino(d)[0].problemi).toContain("Linea da verificare");
});
it("valida la posa e mantiene separata la visibilità", () => {
  expect(modificaLegame("posa", "t", "1,5")?.posa_quantita_default).toBe(1.5);
  for (const q of ["0", "-1", "Infinity", ""])
    expect(modificaLegame("posa", "t", q)).toBeNull();
  expect(modificaLegame("nascondi", "", "")).toEqual({
    mostra_preventivo: false,
  });
});
it("distingue la tariffa indipendente da una posa disattivata",()=>{
 const d=dati();
 Object.assign(d.prodotti[0],{posa_linked:false});
 expect(legamiListino(d)[0].posa).toContain("Installazione · indipendente");
 expect(legamiListino(d)[0].problemi).toContain("Verifica posa nel kit");
});
