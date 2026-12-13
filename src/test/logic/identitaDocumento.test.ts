// @vitest-environment node
import { expect, it } from "vitest";
import { sceltaCoerente, separaPdfDuplicati, profiloUnivoco } from "@/lib/paghe/identitaDocumento";
import { carattereControlloCF } from "../../../supabase/functions/_shared/italianFiscalValidation";

const cf = "TSTNNA90A41H501" + carattereControlloCF("TSTNNA90A41H501");
const titolare = { id: "a", codice_fiscale: cf };
const altro = { id: "b", codice_fiscale: null as string | null };

it("non riassegna un codice già presente e rifiuta codici non validi", () => {
  expect(sceltaCoerente(cf, altro, [titolare, altro])).toBe(false);
  expect(sceltaCoerente(cf, undefined, [titolare])).toBe(false);
  expect(sceltaCoerente(null, altro, [altro])).toBe(true);
  expect(sceltaCoerente(cf, titolare, [titolare])).toBe(true);
  expect(profiloUnivoco("0000000000000000", [{ id: "a", codice_fiscale: "0000000000000000" }])).toBeNull();
  expect(profiloUnivoco(cf.toLowerCase(), [titolare])).toBe(titolare);
});
it("riconosce copie rinominate e distingue file diversi di uguale dimensione e nome", async () => {
  const a = { nome: "a.pdf", byte: new Uint8Array([1, 2]) };
  const b = { ...a, byte: new Uint8Array([2, 1]) };
  const r = await separaPdfDuplicati([a, { ...a, nome: "c.pdf" }, b], []);
  expect(r.daLeggere).toEqual([a, b]);
  expect(r.doppi).toHaveLength(1);
  expect((await separaPdfDuplicati([b], r.firme)).daLeggere).toEqual([]);
});
