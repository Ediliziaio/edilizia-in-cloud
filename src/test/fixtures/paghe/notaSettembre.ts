import { readFileSync } from "node:fs";
import { leggiPrimaNota } from "@/lib/paghe/primaNotaConsulente";

/** La prima nota di settembre letta dallo STPRIM anonimizzato. */
export function nota() {
  const pagine = JSON.parse(
    readFileSync("src/test/fixtures/paghe/stprim-settembre-anonimo.json", "utf8"),
  ) as string[][];
  return leggiPrimaNota(pagine, "00000000000", 2026, 9);
}
