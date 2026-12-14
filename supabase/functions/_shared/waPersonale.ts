import type { ResolvedIdentity } from "../whatsapp-ai-processor/identity.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
export type Modo = "ruolo" | "lettura" | "sospeso";
export function applicaModo(i: ResolvedIdentity, modo: Modo): ResolvedIdentity {
  if (modo === "sospeso") {
    return {
      ...i,
      negata: true,
      matched: false,
      role_grants: [],
      solaLettura: true,
    };
  }
  if (modo !== "lettura") return i;
  return {
    ...i,
    solaLettura: true,
    role_grants: i.role_grants.filter((g) =>
      !/\.write$|\.assegna$|^preventivi\./.test(g)
    ),
  };
}
export async function modoPersona(
  db: SupabaseClient,
  company: string,
  employee: string | null,
  user: string | null,
): Promise<Modo> {
  const chiavi = new Set<string>();
  if (employee) chiavi.add("e:" + employee);
  if (user) {
    chiavi.add("u:" + user);
    const { data, error } = await db.from("employees").select("id,is_active")
      .eq("company_id", company).eq("user_id", user);
    if (error) throw new Error("employee_lookup");
    for (const e of data ?? []) {
      if (e.is_active === false) return "sospeso";
      chiavi.add("e:" + e.id);
    }
  }
  if (!chiavi.size) return "sospeso";
  const { data, error } = await db.from("wa_personale_accessi").select("modo")
    .eq("company_id", company).in("soggetto", [...chiavi]);
  if (error) throw new Error("policy_lookup");
  return data?.some((r) => r.modo === "sospeso")
    ? "sospeso"
    : data?.some((r) => r.modo === "lettura")
    ? "lettura"
    : "ruolo";
}
export function benvenuto(linea: string, grants: string[]) {
  const cose = [
    ["ddt.write", "foto dei DDT"],
    ["rapportino.write", "rapportini con ore e lavori svolti"],
    ["foto.write", "foto del cantiere"],
    ["segnalazione.write", "segnalazioni"],
  ]
    .filter(([g]) => grants.includes(g)).map(([, label]) => label).join(", ");
  return "Ciao! Salva +" + linea + " come Silvio · Cantieri. " +
    (cose
      ? "Scrivi qui per inviare " + cose +
        ". Indica sempre il cantiere e la data. Controlla il riepilogo prima di confermare."
      : "Puoi consultare le informazioni consentite dal tuo ruolo. Indica il cantiere nella domanda.");
}
