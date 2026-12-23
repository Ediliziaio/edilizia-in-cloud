import { expect, it, vi } from "vitest";
import { linkDallaScheda, linkFotovoltaico, linkPreventivo, linkRigaQuotes } from "@/lib/preventivi/linkPreventivo";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const id = "11111111-2222-4333-8444-555555555555";

it("fotovoltaico: si va alla modifica solo finché si può lavorare, e solo con il permesso", () => {
  expect(linkFotovoltaico("f", "bozza", true)).toBe("/azienda/marketing/fotovoltaico/f/modifica");
  expect(linkFotovoltaico("f", "configurato", true)).toBe("/azienda/marketing/fotovoltaico/f/modifica");
  for (const stato of ["emesso", "firmato", "annullato", null]) expect(linkFotovoltaico("f", stato, true)).toBe("/azienda/marketing/fotovoltaico/f");
  expect(linkFotovoltaico("f", "bozza", false)).toBe("/azienda/marketing/fotovoltaico/f");
});

it("la copia di firma di un modulo apre il preventivo vero, non la copia", () => {
  expect(linkRigaQuotes({ id: "q", status: "inviata", source: `modulo:bagni:${id}` }, true)).toBe(`/azienda/bagni/${id}/modifica`);
  expect(linkRigaQuotes({ id: "q", status: "bozza", source: `modulo:computo:${id}` }, true)).toContain(`computo?bozza=${id}`);
  expect(linkRigaQuotes({ id: "q", status: "bozza", source: `modulo:bagni:${id}` }, false)).toBe("/azienda/marketing/preventivi/q");
});

it("una bozza generica va alla modifica, una inviata alla sua pagina", () => {
  expect(linkRigaQuotes({ id: "q", status: "bozza" }, true)).toBe("/azienda/marketing/preventivi/q/modifica");
  expect(linkRigaQuotes({ id: "q", status: "inviata" }, true)).toBe("/azienda/marketing/preventivi/q");
  expect(linkPreventivo("classico", "q")).toBe("/azienda/marketing/preventivi/q");
});

it("dalla scheda cliente ogni modello apre la sua pagina", () => {
  expect(linkDallaScheda({ id: "x", title: "tetti", status: "bozza" }, true)).toBe("/azienda/tetti/x/modifica");
  expect(linkDallaScheda({ id: "x", title: "fotovoltaico", status: "bozza" }, true)).toBe("/azienda/marketing/fotovoltaico/x");
  expect(linkDallaScheda({ id: "x", title: "Tetto di via Roma", status: "inviata" }, true)).toBe("/azienda/marketing/preventivi/x");
});
