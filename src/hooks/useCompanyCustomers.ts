import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { logger } from "@/utils/logger";
import { testoGrezzoErrore } from "@/lib/messaggioErrore";

export interface CompanyCustomer {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email?: string | null;
  /** Da clienti_per_scelta: assenti se si è ripiegato su get_company_customers. */
  business_name?: string | null;
  is_business?: boolean | null;
  /** B2C, B2B o PA, dall'anagrafica fiscale collegata. */
  tipo_cliente?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  province?: string | null;
  site_address?: string | null;
  site_city?: string | null;
  vat_number?: string | null;
  fiscal_code?: string | null;
  created_at?: string | null;
}

/** Ordine alfabetico «naturale»: «Condominio 2» prima di «Condominio 10». */
const ordinatore = new Intl.Collator("it", { numeric: true, sensitivity: "base" });
const nomeOrdinamento = (c: CompanyCustomer) =>
  c.business_name?.trim() || `${c.last_name ?? ""} ${c.first_name ?? ""}`.trim() || c.email || "";
function ordinaClienti(clienti: CompanyCustomer[]): CompanyCustomer[] {
  return [...clienti].sort((a, b) => ordinatore.compare(nomeOrdinamento(a), nomeOrdinamento(b)));
}

type RpcResult = {
  data: unknown;
  error: { message?: string; code?: string } | null;
};

export const companyCustomersKeys = {
  byCompany: (companyId: string | null | undefined) =>
    ["company-customers", companyId] as const,
};

const RIGHE_PER_RISPOSTA = 1000;

/**
 * Lista clienti aziendali risolta lato database.
 *
 * 🛠️ v2 (2026-05-10): bug fix "non vedo i clienti nella creazione commessa"
 *
 *   Prima: chiamavamo SOLO la RPC `get_company_customers`. Se la migration
 *   `20261229002000_company_people_directory.sql` non era applicata su remote
 *   (caso reale di alcune produzioni), la query falliva e il dropdown restava
 *   vuoto senza fallback → impossibile selezionare clienti esistenti, nemmeno
 *   creare nuovi (perché il newly-created non appariva subito).
 *
 *   Ora: SOLO strategie che filtrano DAVVERO per ruolo 'customer' —
 *   1) RPC `get_company_customers` (canonica, SECURITY DEFINER, role='customer')
 *   2) Fallback: `profiles` + `user_roles!inner(role='customer')` (quando la RLS
 *      permette la join). Ritorna anche VUOTO: "0 clienti" è una risposta valida.
 *   3) Se tutto fallisce: lista vuota (l'utente crea col pulsante "+").
 *
 *   ⚠️ 2026-07-16 (bug "vedo operai/dipendenti come clienti nella Nuova Commessa"):
 *   RIMOSSA la vecchia strategia "profiles-only senza filtro ruolo", che dumpava
 *   TUTTI i profili dell'azienda → staff/operai/collaboratori comparivano come
 *   clienti. Non esiste una colonna su `profiles` che distingua cliente da staff
 *   (portal_disabled=false anche per lo staff), quindi il filtro ruolo DEVE
 *   passare da RPC / user_roles. Meglio picker vuoto (+ crea) che dati sbagliati.
 */
export function useCompanyCustomers(companyId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: companyCustomersKeys.byCompany(companyId),
    enabled: !!companyId && enabled,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    queryFn: async (): Promise<CompanyCustomer[]> => {
      if (!companyId) return [];

      // ── Strategia 1: RPC canonica server-side (con 1 retry) ───────────
      // Retry perché dopo una migration la cache schema di PostgREST può essere
      // momentaneamente stantia su una delle istanze (PGRST202) → un secondo
      // tentativo colpisce spesso un'istanza già ricaricata.
      // ── Strategia 0: stessi clienti con telefono, indirizzo e dati fiscali (15/11/2026),
      // per riconoscerli e cercarli nella tendina. Se la funzione non risponde, si torna a
      // get_company_customers (solo nome ed email).
      try {
        const { data, error } = await (supabase as unknown as {
          rpc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;
        }).rpc("clienti_per_scelta", { p_company_id: companyId });
        if (!error && Array.isArray(data)) {
          // PostgREST taglia a mille righe senza dirlo: oltre, si leggono le pagine successive (la funzione ordina per id).
          const clienti = data as CompanyCustomer[];
          for (let da = RIGHE_PER_RISPOSTA; clienti.length === da; da += RIGHE_PER_RISPOSTA) {
            const pagina = await supabase.rpc("clienti_per_scelta" as never, { p_company_id: companyId } as never).range(da, da + RIGHE_PER_RISPOSTA - 1);
            if (pagina.error) throw pagina.error;
            clienti.push(...((pagina.data ?? []) as unknown as CompanyCustomer[]));
          }
          return ordinaClienti(clienti);
        }
        logger.warn(`[useCompanyCustomers] RPC clienti_per_scelta failed: ${error?.message ?? "rpc_unknown_error"}`);
      } catch (e) {
        logger.warn("[useCompanyCustomers] RPC clienti_per_scelta threw:", e);
      }

      let rpcErrMsg = "";
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          // IMPORTANTE: chiamare `supabase.rpc(...)` DIRETTAMENTE (bound al client).
          // NON estrarlo in `const rpc = supabase.rpc` e poi chiamarlo: così si
          // perde il `this` e dentro supabase-js fallisce con
          // "Cannot read properties of undefined (reading 'rest')" → la RPC non
          // parte mai e si cade nel fallback (che per un superadmin in
          // impersonation è bloccato dalla RLS → lista clienti vuota).
          const { data, error } = await (supabase as unknown as {
            rpc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;
          }).rpc("get_company_customers", { p_company_id: companyId });

          if (!error && Array.isArray(data)) {
             
            console.info(`[EIC picker] clienti azienda ${companyId}: ${data.length} (via RPC)`);
            return data as CompanyCustomer[];
          }
          rpcErrMsg = error?.message ?? "rpc_unknown_error";
          logger.warn(`[useCompanyCustomers] RPC get_company_customers failed (tentativo ${attempt + 1}): ${rpcErrMsg}`);
        } catch (rpcErr) {
          rpcErrMsg = testoGrezzoErrore(rpcErr);
          logger.warn(`[useCompanyCustomers] RPC get_company_customers threw (tentativo ${attempt + 1}):`, rpcErr);
        }
      }

      // ── Strategia 2: profiles + user_roles in due passi (se RLS permette) ──
      // user_roles.user_id punta ad auth.users, non a profiles: l'embed
      // `user_roles!inner(role)` da profiles rispondeva SEMPRE 400 PGRST200,
      // quindi questo fallback non era mai scattato. Ora: profili dell'azienda,
      // poi i ruoli di quegli id (a blocchi, per non gonfiare l'URL), e si
      // tengono SOLO i 'customer'. Funziona quando il chiamante può leggere
      // user_roles (tipicamente company_admin per la propria company).
      try {
        const { data: profs, error: profErr } = await supabase
          .from("profiles")
          .select("id, first_name, last_name, email")
          .eq("company_id", companyId)
          .order("last_name", { ascending: true, nullsFirst: false })
          .order("first_name", { ascending: true, nullsFirst: false })
          .limit(500);
        if (profErr) throw profErr;
        const profili = (profs ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>;
        const clienti = new Set<string>();
        let ruoliLeggibili = true;
        for (let i = 0; i < profili.length; i += 100) {
          const blocco = profili.slice(i, i + 100).map((p) => p.id);
          const { data: ruoli, error: ruoliErr } = await supabase
            .from("user_roles")
            .select("user_id")
            .eq("role", "customer")
            .in("user_id", blocco);
          if (ruoliErr) { ruoliLeggibili = false; logger.warn("[useCompanyCustomers] user_roles non leggibile:", ruoliErr); break; }
          for (const r of ruoli ?? []) clienti.add(r.user_id);
        }

        // Ritorna il risultato role-filtered ANCHE se VUOTO: "0 clienti" è una
        // risposta valida. NON si deve mai ricadere su un dump di tutti i profili
        // (mostrerebbe operai/dipendenti/collaboratori come "clienti" — bug reale
        // nella Nuova Commessa: es. commessa intestata a un dipendente).
        if (ruoliLeggibili) {
          const filtrati = profili.filter((p) => clienti.has(p.id));
           
          console.info(`[EIC picker] clienti azienda ${companyId}: ${filtrati.length} (via fallback profiles+user_roles). RPC aveva fallito: ${rpcErrMsg || "n/d"}`);
          return filtrati.map((p) => ({ id: p.id, first_name: p.first_name, last_name: p.last_name, email: p.email }));
        }
      } catch (joinErr) {
        logger.warn("[useCompanyCustomers] fallback profiles+user_roles threw:", joinErr);
      }

      // ── Strategia 3: lista vuota (graceful) ────────────────────────────
      // Non lanciamo errore: l'utente vede dropdown vuoto MA può sempre
      // cliccare "+" per crearne uno nuovo. Più resiliente del throw originale.
       
      console.warn(`[EIC picker] NESSUN cliente mostrato per azienda ${companyId}. Sia la RPC sia il fallback hanno fallito. Ultimo errore RPC: ${rpcErrMsg || "n/d"}`);
      return [];
    },
  });
}
