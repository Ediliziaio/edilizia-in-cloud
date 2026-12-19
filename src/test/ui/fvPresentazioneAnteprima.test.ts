import { expect, it } from "vitest";
import { fvPreviewTarget } from "@/components/fotovoltaico/fvSemanticPreview";

it("segue Chi siamo anche quando la pagina dedicata è dopo le garanzie", () => {
  const doc = document.implementation.createHTMLDocument();
  doc.body.innerHTML = '<div class="page" id="g"><header data-fv-section="garanzie"></header></div><div class="page" id="p"><header data-fv-section="chi_siamo"></header></div>';
  expect(fvPreviewTarget(doc, "page_chi_siamo")?.id).toBe("p");
  doc.getElementById("p")!.remove();
  expect(fvPreviewTarget(doc, "page_chi_siamo")?.id).toBe("g");
  doc.getElementById("g")!.remove();
  expect(fvPreviewTarget(doc, "page_chi_siamo")).toBeNull();
});
