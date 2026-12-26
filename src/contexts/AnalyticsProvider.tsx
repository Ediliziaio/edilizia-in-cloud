/**
 * AnalyticsProvider — v8.6.89
 *
 * Provider React che:
 *  1. Carica la config PostHog da platform_settings (chiavi: posthog_api_key,
 *     posthog_host, analytics_enabled). Se mancanti → no-op.
 *  2. Inizializza PostHog client al primo render.
 *  3. Identifica l'utente quando l'auth si stabilizza.
 *  4. Tracks pageview ad ogni cambio rotta.
 *  5. Reset su logout.
 *
 * Zero impatto se PostHog non è configurato (le chiamate sono guard-protected).
 */
import { tracciaPagina } from "@/lib/analytics/siteTracker";
import { useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import {
  initAnalytics,
  identifyUser,
  resetAnalytics,
  trackPageview,
} from "@/lib/analytics/posthog";

interface AnalyticsConfig {
  apiKey: string;
  host: string;
  enabled: boolean;
}

/**
 * Aree applicative: non sono navigazione di marketing.
 *
 * Tenere allineato con `public.sito_percorso_applicativo()` (migrazione
 * 20280915300000): qui si evita la chiamata, lì si decide — la regola del
 * database vale anche per le schede aperte su una versione vecchia del bundle.
 * `/cliente` al singolare è l'area riservata dei clienti: per mesi qui c'era
 * solo `/clienti`, e le sue pagine finivano fra le «più viste» del sito.
 */
const AREE_APP = [
  "/azienda", "/admin", "/campo", "/tecnico", "/clienti", "/cliente", "/commercialista", "/agenzia",
  "/partner", "/referral", "/produttore", "/portale", "/appuntamento", "/prenota",
  "/dipendente", "/venditore", "/dev", "/widget",
];

/**
 * Pagine di servizio: sono la porta dell'app, non il sito. Le calpesta ogni
 * cliente già attivo che entra al mattino, e nell'attribuzione varrebbero come
 * "pagine viste dal visitatore" falsando ogni conteggio.
 *
 * Gli accessi con il trattino vanno elencati uno per uno: `/admin` esclude
 * `/admin/…` ma non `/admin-login`, che non ha la barra.
 */
const PAGINE_SERVIZIO = [
  // accessi, registrazione, password
  "/login", "/registrati", "/signup", "/register", "/reset-password", "/cambia-password",
  "/recupera-password", "/auth", "/logout", "/seleziona-azienda", "/2fa",
  "/admin-login", "/clienti-login", "/commercialista-login", "/lavori-login",
  "/produttore-login", "/referral-login",
  // pagine raggiunte da un link personale, non dal sito
  "/firma", "/firma-fea", "/firma-odv", "/firma-sal", "/giornale-dl", "/preventivo-ditta", "/preventivo", "/accetta-preventivo",
  "/entra", "/stima", "/candidatura", "/talent-profile", "/qr", "/review", "/feedback",
  // rientri da accessi esterni
  "/oauth-done", "/meta-oauth-done",
];

function percorsoDaNonTracciare(pathname: string): boolean {
  if (PAGINE_SERVIZIO.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true;
  return AREE_APP.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function AnalyticsProvider({ children }: { children: ReactNode }) {
  const { user, effectiveCompany, role } = useAuth();
  // v8.6.94 — usa currentPlan.slug (presente) invece di subscription_plan_id (uuid)
  const { currentPlan } = useSubscriptionLimits({ includeUsageCounts: false });
  const location = useLocation();

  // 1. Carica config (cache lunga).
  // v8.6.96 — enabled solo se utente autenticato: evita query inutili su
  // pagine pubbliche / SEO (landing, /blog, /prezzi) che causano 401 spam.
  const { data: config } = useQuery({
    queryKey: ["analytics-config"],
    enabled: !!user?.id,
    queryFn: async (): Promise<AnalyticsConfig | null> => {
      const { data, error } = await supabase
        .from("platform_settings")
        .select("key, value")
        .in("key", ["posthog_api_key", "posthog_host", "analytics_enabled"]);
      if (error) {
        return null;
      }
      const map = new Map((data ?? []).map((r) => [r.key, r.value]));
      const apiKey = map.get("posthog_api_key");
      if (!apiKey) return null;
      const enabled = (map.get("analytics_enabled") ?? "true") !== "false";
      return {
        apiKey,
        host: map.get("posthog_host") ?? "https://eu.i.posthog.com",
        enabled,
      };
    },
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: false,
  });

  // 2. Init PostHog quando arriva la config
  useEffect(() => {
    if (!config) return;
    initAnalytics(config);
  }, [config]);

  // 3. Identify quando user è stabile (su login + sul cambio company)
  useEffect(() => {
    if (!config) return;
    if (!user?.id) {
      resetAnalytics();
      return;
    }
    identifyUser({
      userId: user.id,
      email: user.email ?? undefined,
      companyId: effectiveCompany?.id,
      companyName: effectiveCompany?.name,
      role: role ?? undefined,
      planSlug: currentPlan?.slug ?? undefined,
    });
    // v8.6.103 — deps con primitivi soltanto (profile escluso: oggetto
    // ricreato spesso da AuthContext → identify spam PostHog inutile)
  }, [config, user?.id, user?.email, effectiveCompany?.id, effectiveCompany?.name, role, currentPlan?.slug]);

  // 4. Track pageview ad ogni cambio rotta
  useEffect(() => {
    if (!config) return;
    trackPageview(location.pathname + location.search);
  }, [config, location.pathname, location.search]);

  // 5. Percorso sul sito pubblico — indipendente da PostHog, che oggi è
  // spento (posthog_api_key vuota) e quindi non traccia nulla. Qui i dati
  // restano in casa e servono a rispondere alla domanda pratica: chi ha
  // mandato una richiesta, da dove era entrato e cosa aveva guardato prima.
  // Si escludono le aree applicative: lì il percorso non è marketing e
  // riempirebbe la tabella di rumore.
  useEffect(() => {
    if (percorsoDaNonTracciare(location.pathname)) return;
    // Si traccia il percorso SENZA query string: i parametri del simulatore
    // prezzi (billing, fatturato_medio, ore_settimana…) cambiano a ogni tocco
    // dello slider e ognuno risulterebbe una pagina diversa — un solo
    // visitatore genererebbe decine di righe e "/prezzi" sparirebbe dalle
    // classifiche, spezzata in mille varianti. Per lo stesso motivo l'effetto
    // non dipende più da location.search.
    //
    // Il titolo si legge un attimo dopo: al momento del cambio rotta il
    // <title> è ancora quello della pagina precedente.
    const t = window.setTimeout(() => tracciaPagina(location.pathname), 350);
    return () => window.clearTimeout(t);
  }, [location.pathname]);

  return <>{children}</>;
}
