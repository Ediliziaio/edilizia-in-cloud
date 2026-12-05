import { readFileSync } from "node:fs";
import native from "./authorization-ledger-commands-native.json";
import { authorizationLedgerCommandsFixture } from "./authorizationLedgerCommands";
import { authorizationLedgerSourceReadsFixture } from "./authorizationLedgerSourceReads";
import sources from "./authorization-ledger-sources-native.json";
function fromHistory(path: string, name: string) {
  const history = readFileSync(`supabase/migrations/${path}`, "utf8");
  const start = history.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const end = history.indexOf("$function$;", history.indexOf("AS $function$", start)) + "$function$;".length;
  return history.slice(start, end);
}
export function canonicalLedgerSplitDefinition() {
  const history = readFileSync("supabase/migrations/20290524160000_prima_nota_f24.sql", "utf8");
  const start = history.indexOf("CREATE OR REPLACE FUNCTION public.prima_nota_registra_divisa(");
  const end = history.indexOf("$function$;", history.indexOf("AS $function$", start)) + "$function$;".length;
  return history.slice(start, end).replace("public.prima_nota_registra_divisa(", "private.prima_nota_divisa_scrivi(")
    .replaceAll("public.registra_incasso_atomico(", "private.registra_incasso_atomico(");
}
export function authorizationLedgerCanonicalNativeFixture() {
  const live = native.functions.find(f => f.signature === "private.prima_nota_divisa_scrivi(uuid,jsonb,jsonb)")!;
  const fixture = authorizationLedgerCommandsFixture();
  if (!fixture.includes(live.definition)) throw Error("Pinned split source missing");
  return replaceGroup(fixture.replace(live.definition, canonicalLedgerSplitDefinition()));
}
export const canonicalLedgerGroupDefinition = () => fromHistory("20290524160000_prima_nota_f24.sql", "prima_nota_annulla_gruppo");
export const canonicalLedgerDocumentsDefinition = () => fromHistory("20290524170000_prima_nota_documenti_aperti_veloce.sql", "prima_nota_documenti_aperti");
export const canonicalLedgerEmployeesDefinition = () => fromHistory("20290524120000_prima_nota_stipendi.sql", "prima_nota_dipendenti");
function replaceGroup(input: string) {
  for (const spec of native.functions.filter(f => /private\.commercial_(raw|rls)_rpc_1405593/.test(f.signature))) {
    const name = spec.signature.split("(")[0];
    let definition = canonicalLedgerGroupDefinition().replace("public.prima_nota_annulla_gruppo", name);
    if (!spec.prosecdef) definition = definition.replace("SECURITY DEFINER", "SECURITY INVOKER");
    input = input.replace(spec.definition, definition);
  }
  return input;
}
export function authorizationLedgerCanonicalSourcesFixture() {
  let fixture = replaceGroup(authorizationLedgerSourceReadsFixture());
  const split = native.functions.find(f => f.signature === "private.prima_nota_divisa_scrivi(uuid,jsonb,jsonb)")!;
  fixture = fixture.replace(split.definition, canonicalLedgerSplitDefinition());
  for (const spec of sources) {
    const employee = spec.signature.includes("1405430");
    const original = employee ? canonicalLedgerEmployeesDefinition() : canonicalLedgerDocumentsDefinition();
    const name = spec.signature.split("(")[0];
    let definition = original.replace(employee ? "public.prima_nota_dipendenti" : "public.prima_nota_documenti_aperti", name);
    if (!spec.prosecdef) definition = definition.replace("SECURITY DEFINER", "SECURITY INVOKER");
    fixture = fixture.replace(spec.definition, definition);
  }
  return fixture;
}
