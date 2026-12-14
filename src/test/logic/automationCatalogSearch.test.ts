import { expect, it } from "vitest";
import { matchesCatalog } from "../../components/flow-builder/catalog/catalogSearch";

it("cerca termini in ordine libero anche nella categoria e nelle traduzioni", () => {
  expect(matchesCatalog("  vinta CRM opportunita ", "Opportunità vinta", "CRM & Vendite")).toBe(true);
  expect(matchesCatalog("won deal", "Opportunità vinta", "Deal won")).toBe(true);
  expect(matchesCatalog("vinta preventivo", "Opportunità vinta", "CRM & Vendite")).toBe(false);
  expect(matchesCatalog("tag added", "tag_added")).toBe(true);
});
