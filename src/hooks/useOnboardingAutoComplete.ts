/**
 * useOnboardingAutoComplete — v8.6.86
 *
 * Auto-completion degli step di onboarding basata su condizioni REALI nel DB
 * (count clienti, ordini, profilo, ecc.) invece che toggle manuale.
 *
 * Si attiva quando OnboardingChecklist è montato: legge quali step sono
 * soddisfatti e li scrive in `company_onboarding_completions`.
 *
 * Mappatura auto_check_key → query:
 *   has_company_profile   → companies.vat_number NOT NULL AND name NOT NULL
 *   has_first_customer    → COUNT(customers) > 0        (alias: has_customers)
 *   has_first_order       → COUNT(orders) > 0           (alias: has_orders)
 *   has_team_member       → un dipendente attivo o un altro utente con permessi (alias: has_staff). Mai COUNT(profiles):
 *                           lì ci sono anche i clienti, e il primo cliente segnava «hai invitato il team».
 *   has_first_report      → COUNT(campo_rapportini) > 0
 *   has_first_quote       → COUNT(quotes) > 0            (alias: has_quote)
 *   has_billing_config    → companies.billing_mode_set_at NOT NULL
 *   has_logo              → companies.logo_url NOT NULL
 *   has_subscription      → companies.status = 'active'
 *   has_payment_method    → companies.stripe_customer_id NOT NULL
 *   has_invoice           → COUNT(invoices) > 0
 *   has_supplier          → COUNT(suppliers) > 0
 *   has_appointment       → COUNT(appointments) > 0
 *
 * BUGFIX storici: (1) la select usava `companies.piva` che NON esiste
 * (colonna reale: vat_number) → l'intera query falliva e profilo/fatturazione
 * non si auto-completavano mai; (2) le chiavi del catalogo admin
 * (has_customers, has_orders, …) non erano riconosciute dal motore → gli step
 * "auto" configurati dall'admin restavano manuali per sempre. Ora ogni chiave
 * del catalogo ha un check reale, e le chiavi legacy sono alias.
 *
 * NB: un check positivo NON viene revertito se la condizione diventa falsa
 * in futuro (es. utente elimina tutti i clienti). Lo step resta completato
 * come "milestone raggiunta storicamente".
 */
import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

interface OnboardingStepLite {
  id: string;
  auto_check_key: string | null;
}

interface CheckResults {
  has_company_profile: boolean;
  has_first_customer: boolean;
  has_first_order: boolean;
  has_team_member: boolean;
  has_first_quote: boolean;
  has_billing_config: boolean;
  has_logo: boolean;
  has_subscription: boolean;
  has_payment_method: boolean;
  has_invoice: boolean;
  has_supplier: boolean;
  has_appointment: boolean;
  has_first_report: boolean;
}

// Chiavi legacy del catalogo admin → chiave canonica del motore.
const KEY_ALIASES: Record<string, keyof CheckResults> = {
  has_customers: "has_first_customer",
  has_orders: "has_first_order",
  has_staff: "has_team_member",
  has_quote: "has_first_quote",
};

export function resolveAutoCheckKey(raw: string): keyof CheckResults | null {
  const key = (KEY_ALIASES[raw] ?? raw) as keyof CheckResults;
  const KNOWN: ReadonlySet<string> = new Set([
    "has_company_profile", "has_first_customer", "has_first_order", "has_team_member",
    "has_first_quote", "has_billing_config", "has_logo", "has_subscription",
    "has_payment_method", "has_invoice", "has_supplier", "has_appointment", "has_first_report",
  ]);
  return KNOWN.has(key) ? key : null;
}

const AZIENDA: Partial<Record<keyof CheckResults, (a: { vat_number: string | null; name: string | null; billing_mode_set_at: string | null; logo_url: string | null; status: string | null; stripe_customer_id: string | null }) => boolean>> = {
  has_company_profile: (a) => !!(a.vat_number && a.name),
  has_billing_config: (a) => !!a.billing_mode_set_at,
  has_logo: (a) => !!a.logo_url,
  has_subscription: (a) => a.status === "active",
  has_payment_method: (a) => !!a.stripe_customer_id,
};

const TABELLE = {
  has_first_order: "orders", has_first_quote: "quotes", has_invoice: "invoices", has_supplier: "suppliers",
  has_appointment: "appointments", has_first_report: "campo_rapportini",
} as const;

/** Una lettura fallita non dà risposta: la chiave manca e il passo resta com'era, mai «fatto» o «da fare» per sbaglio. */
async function leggiControlli(companyId: string, userId: string | undefined, chiavi: readonly (keyof CheckResults)[]): Promise<Partial<CheckResults>> {
  const esito: Partial<CheckResults> = {};
  const conta = async (chiave: keyof typeof TABELLE) => {
    const { count, error } = await supabase.from(TABELLE[chiave]).select("id", { count: "exact", head: true }).eq("company_id", companyId);
    if (!error) esito[chiave] = (count ?? 0) > 0;
  };
  const azienda = async () => {
    const { data, error } = await supabase.from("companies")
      .select("vat_number, name, billing_mode_set_at, logo_url, status, stripe_customer_id").eq("id", companyId).maybeSingle();
    if (error || !data) return;
    for (const k of chiavi) { const regola = AZIENDA[k]; if (regola) esito[k] = regola(data); }
  };
  const clienti = async () => {
    // I clienti sono profili col ruolo «customer»: il conteggio buono è in get_customer_stats, la tabella «customers» non esiste.
    const { data, error } = await supabase.rpc("get_customer_stats" as never, { p_company_id: companyId } as never);
    if (!error) esito.has_first_customer = ((data as { total?: number } | null)?.total ?? 0) > 0;
  };
  const persone = async () => {
    const [dipendenti, utenti] = await Promise.all([
      supabase.from("employees").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("is_active", true),
      supabase.from("staff_permissions").select("user_id").eq("company_id", companyId).limit(2),
    ]);
    const altri = (dipendenti.count ?? 0) > 0 || (utenti.data ?? []).some((u) => u.user_id !== userId);
    if (altri || (!dipendenti.error && !utenti.error)) esito.has_team_member = altri;
  };
  await Promise.all([
    chiavi.some((k) => AZIENDA[k]) && azienda(),
    chiavi.includes("has_first_customer") && clienti(),
    chiavi.includes("has_team_member") && persone(),
    ...(Object.keys(TABELLE) as (keyof typeof TABELLE)[]).filter((k) => chiavi.includes(k)).map(conta),
  ]);
  return esito;
}

export function useOnboardingAutoComplete(
  steps: OnboardingStepLite[],
  completedIds: Set<string>,
  { attivo = true, chiavi = [] }: { attivo?: boolean; /** Controlli chiesti dalla guida anche se il modello non li ha. */ chiavi?: readonly string[] } = {},
): { controlli: Partial<CheckResults>; inLettura: boolean } {
  const { user, effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  // Si legge solo ciò che manca: un passo già segnato non si ricontrolla, e quando non manca niente non parte niente.
  const segnate = new Set(steps.filter((s) => completedIds.has(s.id) && s.auto_check_key).map((s) => resolveAutoCheckKey(s.auto_check_key!)));
  const servono = [...new Set([...chiavi, ...steps.flatMap((s) => (s.auto_check_key ? [s.auto_check_key] : []))].map(resolveAutoCheckKey))]
    .filter((k): k is keyof CheckResults => k !== null && !segnate.has(k)).sort();

  const { data: checks, isLoading: inLettura } = useQuery({
    queryKey: ["onboarding-auto-checks", companyId, servono.join(",")],
    enabled: attivo && !!companyId && servono.length > 0,
    // Si torna qui dopo aver creato il primo cliente o la prima commessa: il passo deve risultare fatto subito.
    staleTime: 0,
    placeholderData: (prima: Partial<CheckResults> | undefined) => prima,
    queryFn: () => leggiControlli(companyId!, user?.id, servono),
  });

  // v8.6.93 — Stabilizziamo le deps dell'effect:
  //   - completedKey: stringa join degli id completati (cambia solo se la SET cambia)
  //   - stepsKey:     stringa di step ids+autoCheck (cambia solo a content change)
  // Senza, il Set viene ricostruito ad ogni render → effect rifire all'infinito.
  const completedKey = useMemo(
    () => Array.from(completedIds).sort().join(","),
    [completedIds],
  );
  const stepsKey = useMemo(
    () => steps.map((s) => `${s.id}:${s.auto_check_key ?? ""}`).join("|"),
    [steps],
  );

  useEffect(() => {
    if (!checks || !companyId || !user) return;

    const toInsert: { company_id: string; step_id: string; completed_by: string }[] = [];

    for (const step of steps) {
      if (!step.auto_check_key) continue;
      if (completedIds.has(step.id)) continue;
      const key = resolveAutoCheckKey(step.auto_check_key);
      if (key && checks[key] === true) {
        toInsert.push({ company_id: companyId, step_id: step.id, completed_by: user.id });
      }
    }

    if (toInsert.length === 0) return;

    void supabase
      .from("company_onboarding_completions")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .upsert(toInsert as any, { onConflict: "company_id,step_id", ignoreDuplicates: true })
      .then(({ error }) => {
        if (!error) {
          queryClient.invalidateQueries({ queryKey: ["onboarding-completions", companyId] });
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checks, stepsKey, completedKey, companyId, user?.id, queryClient]);

  return { controlli: checks ?? {}, inLettura };
}
