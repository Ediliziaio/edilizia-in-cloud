import { existsSync, readdirSync, readFileSync } from "node:fs";

/** La migrazione di «Vedi come», finché è proposta e quando sarà fra quelle applicate. */
export const visitaProposta = (): string => {
  for (const cartella of ["supabase/migrations", "docs/migrazioni-proposte"]) {
    const nome = existsSync(cartella) && readdirSync(cartella).find((f) => f.endsWith("_vedi_come_persona.sql"));
    if (nome) return readFileSync(`${cartella}/${nome}`, "utf8");
  }
  throw new Error("Migrazione vedi_come_persona non trovata");
};
