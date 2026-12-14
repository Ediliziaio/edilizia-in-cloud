import { expect, it, vi } from "vitest";
import { materialeDaTesto } from "@/lib/campo/listinoRapportino";
import { buildRapportinoMaterials, restoreRapportinoMaterials } from "@/lib/campo/rapportinoMaterials";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const prodotti = [
  { id: "a", nome: "Malta", codice: "A", unit_of_measure: "kg" },
  { id: "b", nome: "Malta", codice: "B", unit_of_measure: "sacco" },
];
it("un omonimo è una riga libera finché non viene scelto un codice univoco", () => {
  expect(materialeDaTesto("Malta", prodotti)).toEqual({ nome: "Malta", unita: "" });
  expect(materialeDaTesto("Malta · B", prodotti)).toEqual({ nome: "Malta", unita: "sacco", article_family_id: "b" });
});
it("una correzione conserva identificativo, provenienza e fornitore senza aggiungere uno scarico", () => {
  const m = { nome: "Malta", quantita: 15, unita: "kg", article_family_id: "a", provenienza: "acquistato", fornitore: "Edil Test" };
  expect(buildRapportinoMaterials(restoreRapportinoMaterials([m]))).toEqual([{ ...m, da_furgone: false }]);
});
