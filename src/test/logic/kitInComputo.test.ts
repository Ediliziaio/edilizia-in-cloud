import { describe, expect, it } from "vitest";
import { kitInComputo } from "@/lib/listino/kitInComputo";
import type { Bundle } from "@/hooks/useBundles";

type Voce = NonNullable<Bundle["voci"]>[number];
const base: Omit<Voce, "quantita" | "sort_order"> = { id: "v", bundle_id: "b", prodotto_id: null, tariffa_id: null, family_id: null, axis_selections: {}, larghezza_mm_default: null, altezza_mm_default: null, vano_label: null, immagine_url: null };
const voce = (p: Partial<Voce>, sort_order: number): Voce => ({ ...base, quantita: 1, sort_order, ...p }) as Voce;

describe("Kit nel computo", () => {
  const kit = {
    sconto_bundle_pct: 10,
    voci: [
      voce({ prodotto_id: "a1", quantita: 2, article_templates: { name: "Piatto doccia", prezzo_vendita: 300, prezzo_acquisto_netto: 180, unit_of_measure: "pz" } }, 1),
      voce({ tariffa_id: "t1", quantita: 1, vano_label: "Bagno", tariffe_aziendali: { nome: "Posa sanitari", prezzo_vendita: 240, unita: "fisso", unita_fatturazione: null, costo_interno: 150 } }, 0),
      voce({ family_id: "f1", larghezza_mm_default: 800, altezza_mm_default: 2000, article_families: { nome: "Box doccia", modalita_prezzo_base: "griglia" } }, 2),
      voce({ tariffa_id: "cancellata" }, 3),
    ],
  };

  it("ogni voce diventa una riga, nell'ordine del kit, coi prezzi e i costi del listino", () => {
    const r = kitInComputo(kit);
    expect(r.voci.map((v) => v.descrizione)).toEqual(["Posa sanitari — Bagno", "Piatto doccia", "Box doccia (800×2000 mm)"]);
    expect(r.voci[0]).toMatchObject({ prezzo_unitario: 240, costo_manodopera: 150, unita_misura: "a corpo", quantita: 1 });
    expect(r.voci[1]).toMatchObject({ prezzo_unitario: 300, costo_materiali: 180, quantita: 2 });
  });

  it("il prodotto su misura entra da prezzare; la voce sparita dal listino si salta e si conta", () => {
    const r = kitInComputo(kit);
    expect(r.voci[2]).toMatchObject({ prezzo_unitario: 0, famiglia_id: "f1" });
    expect(r.saltate).toBe(1);
  });

  it("il totale è la somma delle voci con prezzo, meno lo sconto del kit", () => {
    expect(kitInComputo(kit).totale).toBe(756); // (240 + 2×300) × 0,9
  });
});
