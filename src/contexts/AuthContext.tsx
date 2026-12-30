import { dimenticaAccesso } from "@/lib/utenti/accessoAppenaCreato";
import { dimenticaSceltaPerLeSchede, ricordaSceltaPerLeSchede, sceltaDalleAltreSchede } from "@/lib/auth/sceltaAltreSchede";
import { bindQueryCacheIdentity, storedQueryCacheIdentity, removeIdentityQueryCache } from "@/lib/queryPersister";
import { pulisciAltriAttori } from "@/lib/primaNota/richiestaManualeInSospeso";
import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { cancellaSessioniSalvate, sessioneCondivisaRevocata, sessioneSalvataPresente } from "@/integrations/supabase/authStorage";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import type { AppRole, Profile, Company, AuthState, MultiCompanyAccess } from "@/types/auth";
import { logger } from "@/utils/logger";
import { toast } from "sonner";
import { captureVelocityError, setSentryUserContext } from "@/lib/velocity/sentry";
import { isSuperAdminEmailAllowed } from "@/config/superAdmin";
import { queryKeys } from "@/lib/queryKeys";
import { warmupCriticalEdgeFunctions } from "@/lib/utils/edgeWarmup";
import { accessoMultiAziendaValido, mergeProfileCompanyAccess, resolveMultiCompanySelection } from "@/lib/auth/multiCompany";
import { computeEffectiveRole } from "@/lib/roleHierarchy";
import { conRiprova } from "@/lib/auth/conRiprova";
import { idAccessoDalToken, sessioneDaRegistrare } from "@/lib/auth/accessoRevocato";
import { useLocation } from "react-router-dom";
import { areaDaPercorso, ruoloEffettivoPerArea, areeDisponibili as calcolaAree, haEntrambeLeAree } from "@/lib/auth/aree";
import type { AppArea } from "@/lib/auth/aree";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { quandoSiRiapre } from "@/lib/sicurezza/accessiBloccati";
import { credenzialiNonValide } from "@/lib/auth/erroriLogin";
import { erroreImpersonazione } from "@/lib/auth/erroreImpersonazione";
import { registraContattoSenzaAzienda, segnalaAccountSenzaAzienda } from "@/lib/auth/accountSenzaAzienda";
import { APERTURA_PAGINA_MS, aperturaSulServer, ripresoDaPrima } from "@/lib/aperturaPagina";
import { avvisaAltreSchede, sceltaFermaDaPrima } from "@/lib/auth/aziendaServer";
import { verificaSuEvento } from "@/lib/auth/verificaInSospeso";
import { avviaIntervalloVisibile } from "@/lib/intervalloVisibile";
import { isNative } from "@/lib/mobile/platform";
import { ambitoUscita } from "@/lib/auth/uscita";

// Sessione valida ma nessun ruolo (letto davvero, non in errore): è un account
// senza azienda, tipicamente nato da «Continua con Google». Si chiude la
// sessione e la pagina di accesso spiega perché, invece di rimandarlo al
// login in silenzio con la sessione ancora aperta (24/11/2026).
function chiudiAccountSenzaAzienda(email: string | null | undefined): void {
  segnalaAccountSenzaAzienda(email);
  // Prima il contatto per il commerciale (serve la sessione), poi l'uscita.
  void registraContattoSenzaAzienda(email)
    .finally(() => supabase.auth.signOut({ scope: "local" }).catch((): void => undefined));
}

/**
 * Velocity Protocol — V1/V2
 * Timeout sulla critical path di auth: una sessione salvata resta in verifica
 * finché Supabase ne conferma l'esito. ProtectedRoute offre «Riprova» dopo
 * 25 s: una risposta lenta non deve diventare un falso logout.
 */
// 2026-05-28 Velocity tuning: ridotti i timeout per dare feedback più rapido
// all'utente in caso di cold-start. Prima: 20s critical + 12s watchdog +
// 22s race (line 793) → worst-case ~22s di spinner prima del fallback.
// Ora: 12s critical + 8s watchdog + 12s race → -10s in caso di pod freddo.
// I cache localStorage (persistenti cross-session) coprono il 99% degli
// accessi successivi al primo login, quindi il rischio di "spinner false-
// negative" è basso. Rete pessima (4G ballerino in cantiere): comunque
// utente vede "non autenticato" e può fare retry — meglio di spinner 22s.
// Il laboratorio Servizi usa una VM condivisa che può impiegare più tempo al primo accesso.
const attesaLocale = import.meta.env.DEV && import.meta.env.VITE_SUPABASE_URL === "http://127.0.0.1:58980";
const AUTH_CRITICAL_FETCH_TIMEOUT_MS = attesaLocale ? 45_000 : 12_000;
const AUTH_INITIAL_SESSION_WATCHDOG_MS = attesaLocale ? 50_000 : 8_000;
/**
 * Attese fra un tentativo e l'altro quando profilo e ruoli non si riescono a
 * leggere (database lento, rete che cade): tre tentativi in tutto. Il
 * "fallback non autenticato" descritto qui sopra mandava al login anche chi
 * aveva una sessione valida — 14/09/2026, call center di BeMade.
 */
const ATTESE_RIPROVA_DATI_UTENTE_MS = [2_000, 5_000] as const;
const WARMUP_FETCH_TIMEOUT_MS = 6_000;

interface AuthContextType extends AuthState {
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  // Impersonation
  impersonatedCompanyId: string | null;
  impersonationToken: string | null;
  impersonatedCompany: Company | null;
  isImpersonating: boolean;
  /** True only after fetchUserData has confirmed the caller is super_admin.
   *  Prevents granting ALL_PERMISSIONS during the startup race where sessionStorage
   *  holds impersonation tokens but the role has not yet been fetched from DB. */
  isImpersonationReady: boolean;
  impersonateCompany: (companyId: string, permissions?: { can_manage_companies: boolean; allowed_company_ids: string[] | null }) => Promise<string | null>;
  exitImpersonation: () => Promise<void>;
  /** Il server torna sull'azienda di questa scheda. true se riuscito. */
  riportaServerSuAzienda: () => Promise<boolean>;
  /** Questa scheda passa all'azienda che il server sta già usando. true se riuscito. */
  passaAdAziendaDelServer: (companyId: string) => Promise<boolean>;
  // Effective company (real or impersonated)
  effectiveCompany: Company | null;
  // Multi-company
  multiCompanyAccesses: MultiCompanyAccess[];
  multiCompanyLoaded: boolean;
  refreshMultiCompanyAccesses: () => void;
  selectedMultiCompanyId: string | null;
  switchMultiCompany: (companyId: string) => void;
  /** TUTTI i ruoli dell'utente, non solo quello effettivo. */
  userRoles: AppRole[];
  /** Area in cui ci si trova adesso: la dice l'URL (/campo → campo). */
  areaCorrente: AppArea;
  /** Le aree in cui l'utente può entrare. Due = gli va mostrato lo switch. */
  areeDisponibili: AppArea[];
  /** Vero se porta entrambi i cappelli (ufficio + cantiere). */
  puoCambiareArea: boolean;
  // View-as (simula ruolo utente company senza cambio sessione)
  viewAsRole: AppRole | null;
  viewAsUserId: string | null;
  setViewAsRole: (role: AppRole | null, userId?: string | null) => void;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

// In sviluppo Vite/HMR puo mantenere in memoria due copie diverse del context
// dopo modifiche frequenti da piu terminali. Accettiamo l'update senza forzare
// reload: il reload automatico qui causava loop locali e boot bloccati su /admin.
if (import.meta.hot && typeof window !== "undefined") {
  import.meta.hot.accept();
}

// Impersonation persisted in sessionStorage (tab-scoped), validated server-side on restore
const SESSION_ID_KEY = "user_session_id";
// L'accesso (claim session_id del token) a cui appartiene la riga salvata qui sopra.
const SESSION_AUTH_KEY = "user_session_auth_id";
const IMP_COMPANY_KEY = "imp_company_id";
const IMP_TOKEN_KEY = "imp_token";
const MULTI_COMPANY_KEY = "multi_company_selected";
// Flag di sessione: settato quando l'utente sceglie ESPLICITAMENTE un'azienda
// (dal selettore d'ingresso o dallo switcher). Serve a mostrare il selettore
// /seleziona-azienda una sola volta per sessione ai multi-azienda, distinguendo
// la scelta esplicita dalla selezione auto-risolta al login.
export const COMPANY_CHOSEN_KEY = "company_choice_made";
const MULTI_COMPANY_ACCESS_CACHE_KEY = "multi_company_accesses_v1";
const MULTI_COMPANY_ACCESS_CACHE_TTL_MS = 15 * 60 * 1000;
// Timestamp (ms) of when the impersonation token was created — used to skip redundant
// remote validation for freshly-minted tokens (avoids an edge-function cold-start per load).
const IMP_TOKEN_TS_KEY = "imp_token_ts";

// Profile/role/company cache in localStorage (Velocity 2026-05-28: migrato da
// sessionStorage per persistere cross-tab/cross-session).
//
// Prima (sessionStorage): cache utile solo per refresh nella STESSA tab.
// Apertura nuova tab o chiusura+riapertura browser → cache miss → fetchUserData
// blocking → 5-15s di spinner percepito.
//
// Ora (localStorage): cache sopravvive cross-tab e cross-session. TTL 15min.
// Al boot: render IMMEDIATO con cache stale, re-validate in background.
// Cache invalidata automaticamente su logout o sign-in con user diverso.
//
// Sicurezza: contiene solo {profile, role, company} — nessun token. I token
// auth restano in Supabase auth.storage (gestito da supabase-js).
const AUTH_PROFILE_CACHE_KEY = "auth_profile_v2"; // bump per migrare via dal sessionStorage v1
const AUTH_PROFILE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

function readProfileCache(userId: string): { profile: Profile | null; role: AppRole | null; roles: AppRole[]; company: Company | null } | null {
  try {
    // Migrazione: rimuovi il vecchio v1 se presente (no-op se assente)
    sessionStorage.removeItem("auth_profile_v1");
    const raw = localStorage.getItem(AUTH_PROFILE_CACHE_KEY);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (entry.userId !== userId) return null;
    if (Date.now() - entry.cachedAt > AUTH_PROFILE_CACHE_TTL_MS) return null;
    return {
      profile: entry.profile,
      role: entry.role as AppRole | null,
      // Cache scritta prima dello switch d'area: nessun `roles` → si ripiega
      // sul solo ruolo effettivo, e al primo fetch la lista vera lo sostituisce.
      roles: Array.isArray(entry.roles) ? (entry.roles as AppRole[]) : (entry.role ? [entry.role as AppRole] : []),
      company: entry.company,
    };
  } catch {
    return null;
  }
}

function writeProfileCache(userId: string, profile: Profile | null, role: AppRole | null, company: Company | null, roles: AppRole[] = []) {
  try {
    localStorage.setItem(AUTH_PROFILE_CACHE_KEY, JSON.stringify({ userId, profile, role, roles, company, cachedAt: Date.now() }));
  } catch {
    // localStorage full or unavailable — skip silently
  }
}

function clearProfileCache() {
  try {
    localStorage.removeItem(AUTH_PROFILE_CACHE_KEY);
    sessionStorage.removeItem("auth_profile_v1"); // cleanup vecchia chiave
  } catch { /* storage non disponibile — silenzioso */ }
}

function readMultiCompanyAccessCache(): { userId: string | null; accesses: MultiCompanyAccess[] } | null {
  try {
    const raw = sessionStorage.getItem(MULTI_COMPANY_ACCESS_CACHE_KEY);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (Date.now() - Number(entry.cachedAt ?? 0) > MULTI_COMPANY_ACCESS_CACHE_TTL_MS) return null;
    if (!Array.isArray(entry.accesses)) return null;
    return {
      userId: typeof entry.userId === "string" ? entry.userId : null,
      // un accesso scaduto dopo il salvataggio non deve ricomparire all'avvio
      accesses: (entry.accesses as MultiCompanyAccess[]).filter((a) => accessoMultiAziendaValido(a)),
    };
  } catch {
    return null;
  }
}

function writeMultiCompanyAccessCache(userId: string, accesses: MultiCompanyAccess[]) {
  try {
    sessionStorage.setItem(
      MULTI_COMPANY_ACCESS_CACHE_KEY,
      JSON.stringify({ userId, accesses, cachedAt: Date.now() }),
    );
  } catch {
    // sessionStorage full or unavailable — skip silently
  }
}

const chiaveScelta = (userId: string | undefined, companyId: string | null) => `${userId ?? ""}:${companyId ?? ""}`;

/** L'azienda scelta com'è scritta sul server; `null` anche quando non si riesce a leggerla. */
async function leggiSceltaSulServer(userId: string) {
  try {
    const { data, error } = await supabase
      .from("active_company_selection")
      .select("company_id, updated_at")
      .eq("user_id", userId)
      .maybeSingle();
    return error ? null : data;
  } catch {
    return null;
  }
}

function clearMultiCompanySession() {
  try {
    sessionStorage.removeItem(MULTI_COMPANY_KEY);
    sessionStorage.removeItem(MULTI_COMPANY_ACCESS_CACHE_KEY);
  } catch {
    // storage non disponibile — silenzioso
  }
}

function errorText(error: unknown): string {
  if (!error) return "";
  if (error instanceof Error) return `${error.name} ${error.message}`;
  if (typeof error === "string") return error;
  try { return JSON.stringify(error); } catch { return String(error); }
}

function isAbortLikeError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: string; code?: string; message?: string };
  return (
    err.name === "AbortError" ||
    err.code === "20" ||
    (err.message?.toLowerCase().includes("abort") ?? false)
  );
}

async function leggiSessioneConScadenza() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      supabase.auth.getSession(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("getSession timeout")), 10_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Solo l'esito del rinnovo della sessione corrente è definitivo.
// Un JWT scaduto, un 403 di una risorsa o una rete lenta non bastano.
function rinnovoRifiutato(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "session_expired" || code === "session_not_found" ||
    code === "refresh_token_not_found" || code === "refresh_token_already_used" ||
    isInvalidRefreshTokenError(error);
}

function isInvalidRefreshTokenError(error: unknown): boolean {
  const text = errorText(error).toLowerCase();
  return (
    text.includes("invalid refresh token") ||
    text.includes("refresh token not found") ||
    text.includes("refresh_token_not_found")
  );
}

function clearStaleSupabaseAuthStorage() {
  _cachedAccessToken = null;
  _cachedRefreshToken = null;
  clearProfileCache();

  try {
    // Cookie compresi: la sessione non vive piu' solo nella memoria locale, e
    // pulire meta' posto significa ritrovarsi la stessa sessione rotta al
    // ricaricamento dopo.
    cancellaSessioniSalvate();
  } catch {
    // Storage non disponibile o bloccato: lo stato React viene comunque pulito.
  }
}

// Module-level cache for the latest Supabase access/refresh tokens.
// Updated by onAuthStateChange — lets other code read the current token WITHOUT
// calling supabase.auth.getSession() (which acquires the storage lock and can hang).
let _cachedAccessToken: string | null = null;
let _cachedRefreshToken: string | null = null;

/** Returns the last known access + refresh tokens without acquiring any lock. */
export function getCachedTokens() {
  return { accessToken: _cachedAccessToken, refreshToken: _cachedRefreshToken };
}

function getBrowserInfo() {
  const ua = navigator.userAgent;
  let browser = "Unknown";
  if (ua.includes("Chrome") && !ua.includes("Edg")) browser = "Chrome";
  else if (ua.includes("Firefox")) browser = "Firefox";
  else if (ua.includes("Safari") && !ua.includes("Chrome")) browser = "Safari";
  else if (ua.includes("Edg")) browser = "Edge";

  let os = "Unknown";
  if (ua.includes("Windows")) os = "Windows";
  else if (ua.includes("Mac")) os = "macOS";
  else if (ua.includes("Linux")) os = "Linux";
  else if (ua.includes("Android")) os = "Android";
  else if (ua.includes("iPhone") || ua.includes("iPad")) os = "iOS";

  const isMobile = /Mobi|Android/i.test(ua);
  return { browser, os, device_type: isMobile ? "mobile" : "desktop", user_agent: ua };
}

// accessToken is passed directly from the auth event — avoids calling getSession()
// which acquires the Supabase storage lock and can block for several seconds.
async function startSession(accessToken: string) {
  try {
    const info = getBrowserInfo();
    const { data } = await supabase.functions.invoke("track-user-session", {
      body: { action: "start", ...info },
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (data?.session_id) {
      sessionStorage.setItem(SESSION_ID_KEY, data.session_id);
      const accesso = idAccessoDalToken(accessToken);
      if (accesso) sessionStorage.setItem(SESSION_AUTH_KEY, accesso);
    }
  } catch {
    // Non-blocking
  }
}

async function endSession() {
  try {
    const sessionId = sessionStorage.getItem(SESSION_ID_KEY);
    if (sessionId) {
      await supabase.functions.invoke("track-user-session", {
        body: { action: "end", session_id: sessionId },
      });
      sessionStorage.removeItem(SESSION_ID_KEY);
      sessionStorage.removeItem(SESSION_AUTH_KEY);
    }
  } catch {
    // Non-blocking
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const queryIdentityRef = useRef<string|null>(storedQueryCacheIdentity());

  // SIGNED_IN può rendere disponibile il ruolo prima che setSession().then
  // abbia applicato azienda e token del relay. Le route devono attendere
  // entrambi: altrimenti vedono un superadmin non ancora impersonato e
  // lo rimandano ad Admin. Il relay non concede ruoli o permessi.
  const [impersonationRelayPending, setImpersonationRelayPending] = useState(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    return Boolean(params.get('_at') && params.get('_rt') && params.get('_it') && params.get('_ic'));
  });

  const [state, setState] = useState<AuthState>({
    user: null,
    profile: null,
    role: null,
    userRoles: [],
    company: null,
    isLoading: true,
  });

  const [impersonatedCompanyId, setImpersonatedCompanyId] = useState<string | null>(
    () => sessionStorage.getItem(IMP_COMPANY_KEY)
  );
  const [impersonatedCompany, setImpersonatedCompany] = useState<Company | null>(null);
  const [impersonationToken, setImpersonationToken] = useState<string | null>(
    () => sessionStorage.getItem(IMP_TOKEN_KEY)
  );
  // BUG 4: only true after fetchUserData confirms super_admin role
  const [isImpersonationReady, setIsImpersonationReady] = useState(false);

  // Generation counter: each SIGNED_IN/SIGNED_OUT increments this ref.
  // After fetchUserData resolves, we compare against the current value —
  // if it changed (e.g. a SIGNED_OUT arrived while fetching), we discard the result.
  const authGenRef = useRef(0);

  // Ref that always holds the latest resolved role — lets TOKEN_REFRESHED read the
  // current role synchronously without a stale closure or calling setState.
  const resolvedRoleRef = useRef<AppRole | null>(null);

  // View-as: simula l'esperienza di un ruolo company senza cambiare sessione
  const [viewAsRole, setViewAsRoleState] = useState<AppRole | null>(null);
  const [viewAsUserId, setViewAsUserId] = useState<string | null>(null);
  const setViewAsRole = useCallback((role: AppRole | null, userId: string | null = null) => {
    setViewAsRoleState(role);
    setViewAsUserId(userId);
  }, []);

  // Multi-company state (combined to reduce re-renders)
  const [multiCompanyState, setMultiCompanyState] = useState(() => {
    let selectedId = sessionStorage.getItem(MULTI_COMPANY_KEY);
    const dalleAltre = sessionStorage.getItem(COMPANY_CHOSEN_KEY) ? null : sceltaDalleAltreSchede();
    if (dalleAltre) {
      selectedId = dalleAltre;
      sessionStorage.setItem(MULTI_COMPANY_KEY, dalleAltre);
      sessionStorage.setItem(COMPANY_CHOSEN_KEY, "1");
    }
    const cachedAccesses = readMultiCompanyAccessCache()?.accesses ?? [];
    const selectedCompany = selectedId
      ? cachedAccesses.find((access) => access.company_id === selectedId)?.company ?? null
      : null;
    return {
      accesses: cachedAccesses,
      selectedId,
      selectedCompany,
    };
  });
  const multiCompanyAccesses = multiCompanyState.accesses;
  const selectedMultiCompanyId = multiCompanyState.selectedId;
  // true quando il fetch degli accessi multi-azienda è completato almeno una volta
  // (necessario a RoleBasedRedirect per decidere se mostrare il selettore d'ingresso).
  const [multiCompanyLoaded, setMultiCompanyLoaded] = useState(false);
  const [multiCompanyRevision, setMultiCompanyRevision] = useState(0);
  const refreshMultiCompanyAccesses = useCallback(() => {
    setMultiCompanyLoaded(false);
    setMultiCompanyRevision(revision => revision + 1);
  }, []);
  const multiCompanyObj = multiCompanyState.selectedCompany;
  // Per chi e su quale azienda questa scheda sa di avere il server allineato, e chi
  // ci sta lavorando adesso: l'allineamento dell'apertura o un cambio d'azienda. Chi
  // viene sostituito se ne accorge e si ferma, invece di riscrivere la scelta di
  // prima sopra quella nuova.
  const sceltaAllineataRef = useRef<string | null>(null);
  const sceltaInCorsoRef = useRef<{ chiave: string; cambio: boolean } | null>(null);

  const recoverInvalidAuthSession = useCallback((source: string, error?: unknown) => {
    logger.warn(`[auth] ${source}: sessione locale Supabase non valida, pulizia token stale`, error);
    captureVelocityError("auth.invalid_refresh_token_recovered", error ?? new Error(source), { source });

    clearStaleSupabaseAuthStorage();
    sessionStorage.removeItem(SESSION_ID_KEY);
    sessionStorage.removeItem(SESSION_AUTH_KEY);
    sessionStorage.removeItem(IMP_COMPANY_KEY);
    sessionStorage.removeItem(IMP_TOKEN_KEY);
    sessionStorage.removeItem(IMP_TOKEN_TS_KEY);
    clearMultiCompanySession();
    sessionStorage.removeItem("admin_session_token");

    authGenRef.current++;
    resolvedRoleRef.current = null;
    setImpersonatedCompanyId(null);
    setImpersonationToken(null);
    setImpersonatedCompany(null);
    setIsImpersonationReady(false);
    setState({
      user: null,
      profile: null,
      role: null,
      userRoles: [],
      company: null,
      isLoading: false,
    });

    // Best-effort: forza Supabase JS a dimenticare anche l'eventuale sessione in memoria.
    void supabase.auth.signOut({ scope: "local" }).catch((): void => undefined);
  }, []);

  // Sync impersonation state to sessionStorage
  useEffect(() => {
    if (impersonatedCompanyId) sessionStorage.setItem(IMP_COMPANY_KEY, impersonatedCompanyId);
    else sessionStorage.removeItem(IMP_COMPANY_KEY);
    if (impersonationToken) {
      // Always overwrite timestamp when a NEW token is stored — this ensures
      // validateImpersonation skips the remote call for fresh tokens.
      // We compare with what's already in sessionStorage: if the value changed
      // (new impersonation) we record a fresh timestamp; if it's the same token
      // (re-render) we only write the timestamp when it's missing (first hydration).
      const storedToken = sessionStorage.getItem(IMP_TOKEN_KEY);
      sessionStorage.setItem(IMP_TOKEN_KEY, impersonationToken);
      if (storedToken !== impersonationToken || !sessionStorage.getItem(IMP_TOKEN_TS_KEY)) {
        sessionStorage.setItem(IMP_TOKEN_TS_KEY, String(Date.now()));
      }
    } else {
      sessionStorage.removeItem(IMP_TOKEN_KEY);
      sessionStorage.removeItem(IMP_TOKEN_TS_KEY);
    }
  }, [impersonatedCompanyId, impersonationToken]);

  // Validate persisted impersonation token on mount
  useEffect(() => {
    let cancelled = false;

    async function validateImpersonation() {
      const savedToken = sessionStorage.getItem(IMP_TOKEN_KEY);
      const savedCompanyId = sessionStorage.getItem(IMP_COMPANY_KEY);

      if (!savedToken || !savedCompanyId) return;

      // Safety: if the resolved role is a non-admin role (role is set but not super_admin),
      // immediately clear the impersonation to prevent a leftover session from a previous
      // super_admin login persisting for a different user.
      if (state.role !== null && state.role !== "super_admin") {
        logger.info("Non-admin role detected with active impersonation session — clearing");
        if (cancelled) return;
        setImpersonatedCompanyId(null);
        setImpersonationToken(null);
        setImpersonatedCompany(null);
        sessionStorage.removeItem(IMP_TOKEN_TS_KEY);
        return;
      }

      // Only validate against the edge function once we know the user is a super_admin.
      if (state.role !== "super_admin") return;

      // Skip remote validation if the token was created less than 5 minutes ago —
      // it was just minted by impersonateCompany() and doesn't need re-checking.
      // This avoids an edge-function cold-start (1-3s) on every impersonated page load.
      const tokenTs = sessionStorage.getItem(IMP_TOKEN_TS_KEY);
      const tokenAgeMs = tokenTs ? Date.now() - parseInt(tokenTs, 10) : Infinity;
      if (tokenAgeMs < 5 * 60 * 1000) {
        logger.info("validateImpersonation: token is fresh, skipping remote validation");
        return;
      }

      try {
        const { data, error } = await supabase.functions.invoke("secure-impersonation", {
          body: { action: "validate", token: savedToken },
        });

        if (cancelled) return;
        if (!error && data?.valid === false) {
          // Only clear when the edge function explicitly says the token is invalid.
          // Network errors or edge-function failures are treated as "unknown" — keep
          // impersonation alive so a transient error doesn't log the superadmin out.
          logger.info("Impersonation token explicitly invalid, clearing");
          setImpersonatedCompanyId(null);
          setImpersonationToken(null);
          setImpersonatedCompany(null);
          sessionStorage.removeItem(IMP_TOKEN_TS_KEY);
        }
        // If valid (or any error/exception): keep impersonation active.
        // fetchImpersonatedCompany will load the company data via its own effect.
      } catch {
        // Network/edge-function error — keep impersonation alive.
        logger.warn("validateImpersonation: edge function unreachable, keeping impersonation active");
      }
    }

    validateImpersonation();
    return () => { cancelled = true; };
  }, [state.role, queryClient]);

  const fetchUserData = useCallback(async (userId: string, userEmail: string | null | undefined) => {
    // Il timeout interrompe una lettura lenta. Chi chiama distingue un dato
    // non leggibile (transient) da un ruolo assente e può riprovare senza
    // trasformare un problema di rete in un logout.
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), AUTH_CRITICAL_FETCH_TIMEOUT_MS);
    try {
      // Fetch profile (with company JOIN) and roles in PARALLEL — 2 DB round-trips total.
      // Previously: profiles → wait → companies (sequential, +300-600ms per load).
      // Now: profiles+companies join and user_roles fire simultaneously.
      const [profileResult, rolesResult] = await Promise.all([
        supabase
          .from("profiles")
          // Disambiguazione FK: PostgREST trova 2 relazioni profiles↔companies
          // (profiles_company_id_fkey + companies_sr_default_consulente_id_fkey).
          // Specifichiamo esplicitamente il vincolo per evitare PGRST201.
          .select("*, company:companies!profiles_company_id_fkey(*)")
          .eq("id", userId)
          .abortSignal(controller.signal)
          .maybeSingle(),
        supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", userId)
          .abortSignal(controller.signal),
      ]);

      const { data: rawProfile, error: profileError } = profileResult;
      const { data: rolesData, error: roleError } = rolesResult;

      // P2.4 fix — silenziare gli AbortError generati da navigazione veloce
      // (controller.abort()): non sono errori reali, sporcavano la console
      // con warning illeggibili "Error fetching profile: Object".
      const isAbortError = (err: unknown): boolean => {
        if (!err || typeof err !== "object") return false;
        const e = err as { name?: string; code?: string; message?: string };
        return e.name === "AbortError" || e.code === "20" || (e.message?.toLowerCase().includes("abort") ?? false);
      };
      if (profileError && !isAbortError(profileError)) {
        // Log but continue — roles are fetched independently so super_admin
        // role is not lost if the profile row is temporarily unreachable.
        logger.warn("Error fetching profile:", JSON.stringify(profileError));
      }

      if (roleError && !isAbortError(roleError)) {
        logger.warn("Error fetching roles:", JSON.stringify(roleError));
      }

      // Separate company from the joined profile row so the Profile type stays clean
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let company: Company | null = rawProfile ? ((rawProfile as any).company as Company | null) ?? null : null;
      const profileData: Profile | null = rawProfile
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ? (() => { const { company: _c, ...rest } = rawProfile as any; return rest as Profile; })()
        : null;

      // FALLBACK defensivo: se il JOIN su `companies` è null ma il profilo
      // ha un company_id valorizzato, riproviamo con fetch separata.
      // Caso reale osservato: alcuni livelli di caching di PostgREST possono
      // ritornare il join vuoto in sessioni appena create, mentre la query
      // diretta funziona regolarmente. Senza questa rete di salvataggio
      // l'utente vede "Nessuna azienda selezionata" pur avendo company_id
      // valido in profiles.
      if (!company && profileData?.company_id) {
        try {
          const { data: directCompany, error: ce } = await supabase
            .from("companies")
            .select("*")
            .eq("id", profileData.company_id)
            .abortSignal(controller.signal)
            .maybeSingle();
          if (!ce && directCompany) {
            company = directCompany as Company;
          } else if (ce && !isAbortError(ce)) {
            logger.warn("Fallback company fetch failed:", JSON.stringify(ce));
          }
        } catch (err) {
          if (!isAbortError(err)) {
            logger.warn("Fallback company fetch exception:", err);
          }
        }
      }

      // Ruolo effettivo: la classifica vive in @/lib/roleHierarchy, unica fonte
      // condivisa con i test (era duplicata e le copie erano gia' divergenti).
      let userRoles = (rolesData || []).map(r => r.role as AppRole);

      // 🛡️  Defense-in-depth: il ruolo super_admin viene rifiutato se l'email dell'utente
      // non è nella SUPER_ADMIN_EMAIL_ALLOWLIST. In caso di mismatch (es. riga spuria in
      // user_roles per demo@azienda.srl), scartiamo il ruolo prima di calcolare
      // effectiveRole → l'utente viene instradato come il suo ruolo legittimo successivo
      // (tipicamente company_admin) e non vede l'area superadmin.
      if (userRoles.includes("super_admin") && !isSuperAdminEmailAllowed(userEmail)) {
        logger.warn("[security] super_admin DB role rifiutato: email non in allowlist", {
          userId,
          email: userEmail ?? null,
        });
        captureVelocityError(
          "auth.superAdmin.refused",
          new Error("super_admin role rejected by allowlist"),
          { userId, email: userEmail ?? null },
        );
        userRoles = userRoles.filter(r => r !== "super_admin");
      }

      const effectiveRole = computeEffectiveRole(userRoles);

      return {
        profile: profileData,
        role: effectiveRole,
        company,
        // Ruoli che non si sono potuti LEGGERE (timeout, rete, database) non
        // sono ruoli che mancano: chi chiama riprova invece di mandare al login.
        transient: !!roleError || rolesData == null,
        // Servono interi: chi ha ufficio + cantiere sceglie il cappello in
        // base all'area, e `role` da solo perderebbe l'altro.
        //
        // Si chiama `userRoles` come nello stato, non `roles`: quando i due
        // nomi erano diversi, uno `setState({ ...userData })` sembrava
        // corretto e lasciava `userRoles` a undefined.
        userRoles,
      };
    } catch (error) {
      // Distinguiamo timeout (AbortError) dalle altre failure per triage:
      // - timeout → "DB cold/slow", non allarmante ma tracciabile
      // - altre → errori veri
      const isTimeout =
        controller.signal.aborted ||
        (error as Error | undefined)?.name === "AbortError";
      captureVelocityError(isTimeout ? "auth.fetchUserData.timeout" : "auth.fetchUserData", error, {
        userId,
        timeoutMs: AUTH_CRITICAL_FETCH_TIMEOUT_MS,
      });
      logger.error("Error in fetchUserData:", error);
      return { profile: null, role: null, company: null, userRoles: [], transient: true };
    } finally {
      clearTimeout(timeoutId);
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    // Claim a generation slot so we can detect if SIGNED_IN fires while we wait.
    const myGen = ++authGenRef.current;
    try {
      const sessionResult = await leggiSessioneConScadenza();

      // If a SIGNED_IN / TOKEN_REFRESHED event fired while we were waiting,
      // that handler already set the correct state — do not override it.
      if (myGen !== authGenRef.current) return;
      if (sessionResult.error) throw sessionResult.error;

      const user = sessionResult.data.session?.user ?? null;

      if (user) {
        // Database lento o rete che cade: un ruolo che non si riesce a leggere
        // non è un ruolo che manca. Si riprova, e se ancora non si legge si resta
        // in caricamento (dopo 25 s ProtectedRoute offre «Riprova») invece di
        // mandare al login chi ha una sessione valida. 14/09/2026: Venusia di
        // BeMade rimandata al login mentre il database cancellava query.
        const userData = await conRiprova(
          () => fetchUserData(user.id, user.email),
          (r) => myGen === authGenRef.current && r.role === null && r.transient,
          ATTESE_RIPROVA_DATI_UTENTE_MS,
        );
        if (myGen !== authGenRef.current) return;
        if (userData.role === null && userData.transient) {
          logger.warn("[auth] refreshAuth: ruoli non leggibili dopo i tentativi — resto in caricamento, nessun logout");
          setState({
            user,
            profile: null,
            role: null,
            userRoles: [],
            company: null,
            isLoading: true,
          });
          return;
        }
        if (userData.role === null) {
          clearProfileCache();
          resolvedRoleRef.current = null;
          chiudiAccountSenzaAzienda(user.email);
          setState({
            user: null,
            profile: null,
            role: null,
            userRoles: [],
            company: null,
            isLoading: false,
          });
          return;
        }
        resolvedRoleRef.current = userData.role;
        writeProfileCache(user.id, userData.profile, userData.role, userData.company, userData.userRoles);
        // Mappatura esplicita, NON `...userData`: fetchUserData restituisce la
        // lista dei ruoli come `roles`, mentre lo stato la chiama `userRoles`.
        // Lo spread quindi non la popolava e `state.userRoles` restava
        // undefined — stesso guasto dei percorsi da disconnesso, ma su un
        // utente AUTENTICATO: l'app non si rifiuta di aprirsi, esplode più
        // tardi, al rinnovo del token, mentre la si sta usando.
        setState({
          user,
          profile: userData.profile,
          role: userData.role,
          userRoles: userData.userRoles,
          company: userData.company,
          isLoading: false,
        });
      } else if (sessioneSalvataPresente()) {
        // Un rinnovo temporaneamente fallito può restituire session:null
        // lasciando il refresh token nello storage per il prossimo tentativo.
        // La presenza del token non autentica: si resta in verifica.
        setState(prev => prev.user !== null ? prev : { ...prev, isLoading: true });
      } else {
        setState({
          user: null,
          profile: null,
          role: null,
          userRoles: [],
          company: null,
          isLoading: false,
        });
      }
    } catch (err) {
      // Anche un errore può arrivare dopo un evento auth più recente.
      if (myGen !== authGenRef.current) return;
      if (rinnovoRifiutato(err)) {
        recoverInvalidAuthSession("refreshAuth", err);
        return;
      }

      // Un timeout non prova che l'accesso sia scaduto. Non si cancellano i
      // token e non si mostra il login finché c'è una sessione da verificare.
      // TOKEN_REFRESHED e SIGNED_OUT porteranno l'esito effettivo.
      logger.warn("refreshAuth timed out or failed:", err);
      authGenRef.current++;
      const sessioneDaVerificare = sessioneSalvataPresente();
      setState(prev => prev.user !== null ? prev : sessioneDaVerificare
        ? { ...prev, isLoading: true }
        : {
        user: null,
        profile: null,
        role: null,
        userRoles: [],
        company: null,
        isLoading: false,
      });
    }
  }, [fetchUserData, recoverInvalidAuthSession]);

  // Fetch impersonated company data when impersonatedCompanyId or the authenticated user changes.
  // We wait for state.user to be non-null so that the Supabase client has a valid session
  // (e.g. after setSession() completes from the cross-subdomain hash handoff) before querying.
  // On error we do NOT clear impersonatedCompanyId — that would permanently lose the
  // impersonation context if the query races with session setup. We just retry on next render.
  useEffect(() => {
    // Cancel flag: se l'SA cambia rapidamente azienda, la query vecchia può
    // risolvere DOPO quella nuova e sovrascrivere `impersonatedCompany` con
    // dati obsoleti. Il flag garantisce che solo la fetch più recente scriva.
    let cancelled = false;
    const controller = new AbortController();

    async function fetchImpersonatedCompany() {
      if (!impersonatedCompanyId) {
        if (!cancelled) setImpersonatedCompany(null);
        return;
      }
      // Wait for a valid authenticated session before querying
      if (!state.user) return;

      const { data, error } = await supabase
        .from("companies")
        .select("*")
        .eq("id", impersonatedCompanyId)
        .abortSignal(controller.signal)
        .maybeSingle();

      if (cancelled) return;

      if (error) {
        if (!isAbortLikeError(error)) {
          logger.error("Error fetching impersonated company:", error);
        }
        // Do NOT clear impersonatedCompanyId — keep it so we can retry on next auth change.
        setImpersonatedCompany(null);
      } else {
        setImpersonatedCompany(data as Company);
      }
    }

    fetchImpersonatedCompany();
    return () => {
      cancelled = true;
      controller.abort();
    };
  // impersonationToken is included so that clicking "Accedi" for the SAME company
  // a second time (when impersonatedCompanyId hasn't changed) still re-triggers
  // this effect and re-fetches the company data.
  }, [impersonatedCompanyId, impersonationToken, state.user]);

  useEffect(() => {
    const handleUnhandledAuthError = (event: PromiseRejectionEvent) => {
      if (!isInvalidRefreshTokenError(event.reason)) return;
      event.preventDefault();
      recoverInvalidAuthSession("unhandledrejection", event.reason);
    };

    window.addEventListener("unhandledrejection", handleUnhandledAuthError);

    // Hoist cross-subdomain flag BEFORE registering the listener so the
    // callback closure never observes it in TDZ. Supabase currently emits
    // INITIAL_SESSION asynchronously, but if that scheduling ever changes
    // to synchronous we'd get a ReferenceError; this hoist eliminates the
    // fragility with zero behavioral change.
    const hash = window.location.hash;
    const isCrossSubdomainHandoff = !!(hash && hash.includes('_at='));
    const handoffParams = isCrossSubdomainHandoff
      ? new URLSearchParams(hash.slice(1))
      : null;
    const handoffAccessToken = handoffParams?.get('_at') ?? null;
    const handoffRefreshToken = handoffParams?.get('_rt') ?? null;
    const hasValidCrossSubdomainHandoff = Boolean(handoffAccessToken && handoffRefreshToken);
    let authSettled = false;
    const authBootstrapWatchdog = window.setTimeout(() => {
      if (authSettled) return;
      const sessioneSalvata = sessioneSalvataPresente();
      if (sessioneSalvata || hasValidCrossSubdomainHandoff) {
        // Al rientro del mattino il token breve può essere scaduto: Supabase
        // rinnova l'accesso prima di INITIAL_SESSION, e la rete può impiegare
        // più di 8 s. Si resta in verifica, senza invalidare l'evento atteso.
        verificaIniziale();
        logger.warn("[auth] INITIAL_SESSION in ritardo: sessione ancora in verifica");
        captureVelocityError("auth.bootstrap_session_pending", new Error("Initial session verification timeout"), {
          timeoutMs: AUTH_INITIAL_SESSION_WATCHDOG_MS,
          hasSavedSession: sessioneSalvata,
          hasCrossSubdomainHandoff: hasValidCrossSubdomainHandoff,
        });
        return;
      }
      authGenRef.current++;
      logger.warn("[auth] INITIAL_SESSION watchdog: sblocco spinner e ritorno a stato non autenticato");
      setState(prev => prev.isLoading
        ? {
            user: null,
            profile: null,
            role: null,
            userRoles: [],
            company: null,
            isLoading: false,
          }
        : prev
      );
    }, AUTH_INITIAL_SESSION_WATCHDOG_MS);
    const settleAuthBootstrap = () => {
      authSettled = true;
      window.clearTimeout(authBootstrapWatchdog);
    };

    // Un solo ciclo extra dopo un errore temporaneo, anticipato al
    // ritorno della rete. refreshAuth rilegge la sessione corrente e
    // non programma altri cicli se il problema persiste.
    let annullaRipresa = () => {};
    const programmaRipresa = (generazione: number, verifica = refreshAuth) => {
      if (generazione !== authGenRef.current) return;
      annullaRipresa();
      const riprendi = () => {
        if (navigator.onLine === false) return;
        annullaRipresa();
        if (generazione === authGenRef.current) void verifica();
      };
      const timer = window.setTimeout(riprendi, 5_000);
      annullaRipresa = () => {
        window.clearTimeout(timer);
        window.removeEventListener("online", riprendi);
      };
      window.addEventListener("online", riprendi);
    };

    // Se il browser conserva una sessione ma il bootstrap non conclude,
    // prova una volta sola fuori dal lock. Un evento più recente prevale.
    let tentativoIniziale = false;
    const verificaIniziale = () => {
      if (tentativoIniziale || authSettled || hasValidCrossSubdomainHandoff) return;
      tentativoIniziale = true;
      const generazione = authGenRef.current;
      programmaRipresa(generazione, async () => {
        if (authSettled) return;
        try {
          const { data, error } = await leggiSessioneConScadenza();
          if (generazione !== authGenRef.current || authSettled) return;
          if (error) throw error;
          // Riusa lo stesso percorso di inizializzazione di identità, cache e ruoli.
          if (data.session?.user) gestisciEventoAuth("INITIAL_SESSION", data.session);
          else if (!sessioneSalvataPresente()) gestisciEventoAuth("SIGNED_OUT", null);
        } catch (error) {
          if (generazione !== authGenRef.current || authSettled) return;
          if (rinnovoRifiutato(error)) {
            settleAuthBootstrap();
            recoverInvalidAuthSession("initialSession", error);
          }
          // Per gli errori temporanei restano disponibili il rinnovo SDK e Riprova.
        }
      });
    };

    // Corpo dell'evento auth, eseguito FUORI dal lock interno di supabase-js.
    // supabase-js emette gli eventi TENENDO il lock auth: un callback async che
    // await-a query Supabase (fetchUserData) le accoda dietro lo stesso lock →
    // deadlock fino al race-timeout (14s) e nel frattempo TUTTE le query
    // dell'app restano in coda (pagine "lente", probe campo in falso timeout,
    // "fetchUserData failed" a ogni load). Fix ufficiale Supabase: il callback
    // ritorna subito, il lavoro parte al tick successivo.
    const processAuthEvent = async (event: AuthChangeEvent, session: Session | null) => {
        if ((event === "SIGNED_IN" || event === "INITIAL_SESSION") && session?.user) {
          settleAuthBootstrap();
          // Claim a generation slot. Any concurrent or previous fetch whose
          // generation no longer matches will be silently discarded.
          const myGen = ++authGenRef.current;

          // ── Fast path: serve cached profile/role/company from sessionStorage ──
          // On page refresh the user already has a valid session, but fetchUserData
          // must hit the DB (potentially cold, 10-15s on free tier).  If we have a
          // fresh cache entry for this user we render the UI immediately and let
          // the DB re-validation happen in the background.
          const cached = readProfileCache(session.user.id);
          // 🛡️  Defense-in-depth: se il cache contiene super_admin ma l'email non è
          // nell'allowlist (es. cache stale pre-fix o tampering), invalidiamo il cache
          // e costringiamo una re-fetch dal DB (che a sua volta scarta il ruolo).
          const cacheSuperAdminRejected =
            cached?.role === "super_admin" && !isSuperAdminEmailAllowed(session.user.email);
          if (cacheSuperAdminRejected) {
            logger.warn("[security] cache super_admin rifiutato: email non in allowlist — cache invalidata");
            clearProfileCache();
          }
          const usedCachedAuth = !!(cached && cached.role !== null && !cacheSuperAdminRejected);
          if (usedCachedAuth) {
            resolvedRoleRef.current = cached.role;
            setState({
              user: session.user,
              profile: cached.profile,
              role: cached.role,
              userRoles: cached.roles,
              company: cached.company,
              isLoading: false, // show UI immediately — background re-validation below
            });
          }

          // ── Background (or blocking) re-validation ──
          // Always re-fetch to keep data fresh. If the cache was used above this
          // runs silently; if not, it blocks until fetchUserData completes.
          let userData: { profile: Profile | null; role: AppRole | null; company: Company | null; userRoles: AppRole[]; transient: boolean };
          try {
            // Ogni tentativo ha il suo tetto di 14 s; fra un tentativo e l'altro
            // si aspetta (ATTESE_RIPROVA_DATI_UTENTE_MS). Un database lento non
            // deve più voler dire «non autenticato» (14/09/2026, BeMade).
            userData = await conRiprova(
              () => {
                // Memory-leak fix: il setTimeout NON veniva cancellato se
                // fetchUserData vinceva il race → timer pendente fino al firing.
                let raceTimerId: ReturnType<typeof setTimeout> | undefined;
                return Promise.race([
                  fetchUserData(session.user.id, session.user.email)
                    .finally(() => { if (raceTimerId) clearTimeout(raceTimerId); }),
                  new Promise<never>((_, reject) => {
                    // Allineato al critical timeout (12s) con 2s di slack per AbortController.
                    raceTimerId = setTimeout(() => reject(new Error("fetchUserData timeout")), attesaLocale ? 60_000 : 14_000);
                  }),
                ]);
              },
              (r) => myGen === authGenRef.current && r.role === null && r.transient,
              ATTESE_RIPROVA_DATI_UTENTE_MS,
            );
          } catch {
            // Background re-validation timed out or threw (DB cold-start / network error).
            // The JWT is still valid and the fast-path cache-hit above already committed
            // the correct role into state (if a cache entry existed).
            // Mirror the TOKEN_REFRESHED slow-path: do NOT wipe role/profile/company.
            // The next TOKEN_REFRESHED cycle will retry fetchUserData automatically.
            // Setting userData = { role: null } here was the root cause of the sidebar
            // blanking to only "Attività" after a 12 s DB timeout mid-session.
            logger.warn("[auth] SIGNED_IN/INITIAL_SESSION: background fetchUserData failed — keeping existing state");
            if (!usedCachedAuth && myGen === authGenRef.current) {
              // Sessione valida, dati non leggibili dopo i tentativi: si resta in
              // caricamento. Prima qui si azzerava l'utente e si finiva al login.
              programmaRipresa(myGen);
              setState({
                user: session.user,
                profile: null,
                role: null,
                userRoles: [],
                company: null,
                isLoading: true,
              });
            }
            return;
          }

          // Another auth event fired while we were fetching — bail out.
          if (myGen !== authGenRef.current) return;

          if (userData.role === null && userData.transient) {
            logger.warn("[auth] SIGNED_IN/INITIAL_SESSION: ruoli non leggibili dopo i tentativi — resto in caricamento, nessun logout", {
              usedCachedAuth,
            });
            if (!usedCachedAuth) {
              programmaRipresa(myGen);
              setState({
                user: session.user,
                profile: null,
                role: null,
                userRoles: [],
                company: null,
                isLoading: true,
              });
            }
            return;
          }

          if (userData.role === null) {
            logger.warn("[auth] SIGNED_IN/INITIAL_SESSION: ruolo non risolto, fail-closed per evitare permessi/spinner incoerenti", {
              usedCachedAuth,
            });
            clearProfileCache();
            resolvedRoleRef.current = null;
            chiudiAccountSenzaAzienda(session.user.email);
            setIsImpersonationReady(false);
            setState({
              user: null,
              profile: null,
              role: null,
              userRoles: [],
              company: null,
              isLoading: false,
            });
            return;
          }

          resolvedRoleRef.current = userData.role;

          // BUG 4: mark impersonation as ready once we've confirmed super_admin role
          if (userData.role === "super_admin") {
            setIsImpersonationReady(true);
          } else {
            setIsImpersonationReady(false);
          }

          // Persist to cache so the NEXT page refresh is also instant.
          if (userData.role !== null) {
            writeProfileCache(session.user.id, userData.profile, userData.role, userData.company, userData.userRoles);
          }

          setState({
            user: session.user,
            profile: userData.profile,
            role: userData.role,
            userRoles: userData.userRoles,
            company: userData.company,
            isLoading: false,
          });
          // Start session tracking (fire-and-forget, pass token directly to avoid
          // a redundant getSession() call that would compete for the storage lock).
          // Anche quando la riga salvata è di un altro accesso: la revoca chiude
          // l'accesso che la riga dichiara.
          if (sessioneDaRegistrare(
            session.access_token,
            sessionStorage.getItem(SESSION_ID_KEY),
            sessionStorage.getItem(SESSION_AUTH_KEY),
          )) {
            startSession(session.access_token);
          }
          // Riscalda edge function critiche per UX (manage-totp, maps-proxy, ecc).
          // Fire-and-forget, defer 500ms, idempotente per session — vedi
          // src/lib/utils/edgeWarmup.ts. Elimina lo spinner 10-30s al cold-start
          // di Force2FAGuard, calendario, mappe.
          warmupCriticalEdgeFunctions();
          // Track admin session for super_admin users (fire-and-forget)
          if (userData.role === "super_admin" && event === "SIGNED_IN") {
            const info = getBrowserInfo();
            supabase.functions.invoke("upsert-admin-session", {
              body: {
                device_hint: `${info.browser} su ${info.os}`,
              },
            }).then((res) => {
              if (res.data?.session_token) {
                sessionStorage.setItem("admin_session_token", res.data.session_token);
              }
            }).catch(() => {});
          }
        } else if (event === "TOKEN_REFRESHED" && session?.user) {
          settleAuthBootstrap();
          // Access token renewed in the background.
          // If the role was already resolved (happy path), just update the User object
          // to hold the fresh JWT — no DB queries needed (role/company don't change on refresh).
          // If role is still null (initial fetchUserData failed/timed-out), do a full retry.
          if (resolvedRoleRef.current !== null) {
            // Fast path — only update the user token, skip all DB queries
            setState(prev => ({ ...prev, user: session.user }));
          } else {
            // Slow path — role was never resolved; use TOKEN_REFRESHED as a retry opportunity
            // but never leave the app in the initial spinner if the retry fails.
            const cached = readProfileCache(session.user.id);
            const cacheSuperAdminRejected =
              cached?.role === "super_admin" && !isSuperAdminEmailAllowed(session.user.email);
            if (cacheSuperAdminRejected) {
              logger.warn("[security] cache super_admin rifiutato su TOKEN_REFRESHED: email non in allowlist — cache invalidata");
              clearProfileCache();
            }
            const usedCachedAuth = !!(cached && cached.role !== null && !cacheSuperAdminRejected);
            if (usedCachedAuth) {
              resolvedRoleRef.current = cached.role;
              setState({
                user: session.user,
                profile: cached.profile,
                role: cached.role,
                userRoles: cached.roles,
                company: cached.company,
                isLoading: false,
              });
            }

            const myGen = ++authGenRef.current;
            let userData: Awaited<ReturnType<typeof fetchUserData>>;
            // Memory-leak fix: cancella il timer se fetchUserData vince il race
            // (stesso pattern del ramo SIGNED_IN, riga ~705).
            let tokenRefreshRaceTimerId: ReturnType<typeof setTimeout> | undefined;
            try {
              userData = await Promise.race([
                fetchUserData(session.user.id, session.user.email)
                  .finally(() => { if (tokenRefreshRaceTimerId) clearTimeout(tokenRefreshRaceTimerId); }),
                new Promise<never>((_, reject) => {
                  tokenRefreshRaceTimerId = setTimeout(() => reject(new Error("fetchUserData timeout")), attesaLocale ? 60_000 : 22_000);
                }),
              ]);
            } catch {
              // Non azzerare la sessione se la lettura è scaduta.
              logger.warn("[auth] TOKEN_REFRESHED: lettura dei ruoli scaduta");
              if (!usedCachedAuth) programmaRipresa(myGen);
              return;
            }
            if (myGen !== authGenRef.current) return;
            if (userData.role === null && userData.transient) {
              if (!usedCachedAuth) programmaRipresa(myGen);
              return;
            }
            if (userData.role === null) {
              clearProfileCache();
              resolvedRoleRef.current = null;
              setIsImpersonationReady(false);
              setState({
                user: null,
                profile: null,
                role: null,
                userRoles: [],
                company: null,
                isLoading: false,
              });
              return;
            }
            resolvedRoleRef.current = userData.role;
            writeProfileCache(session.user.id, userData.profile, userData.role, userData.company, userData.userRoles);
            setState({
              user: session.user,
              profile: userData.profile,
              role: userData.role,
              userRoles: userData.userRoles,
              company: userData.company,
              isLoading: false,
            });
          }
        } else if (event === "SIGNED_OUT" || (event === "INITIAL_SESSION" && !session?.user)) {
          // When navigating via cross-subdomain handoff (hash contains _at=), INITIAL_SESSION
          // fires with session=null BEFORE setSession() completes.  If we set user:null here
          // ProtectedRoute would redirect to /login instantly (blank page flash).
          // Guard: keep isLoading:true and wait for the SIGNED_IN that setSession() will fire.
          if (event === "INITIAL_SESSION" && (hasValidCrossSubdomainHandoff || sessioneSalvataPresente())) {
            // Supabase può emettere INITIAL_SESSION:null dopo un errore di
            // rete senza rimuovere la sessione salvata. Si attende il rinnovo
            // o un SIGNED_OUT esplicito; lo storage non concede l'accesso.
            verificaIniziale();
            logger.info("INITIAL_SESSION null con sessione da ripristinare — accesso ancora in verifica");
            return;
          }
          settleAuthBootstrap();
          // INITIAL_SESSION with no user means no valid session in storage —
          // stop the spinner immediately instead of waiting for refreshAuth().
          // SIGNED_OUT invalidates any in-flight SIGNED_IN fetch.
          authGenRef.current++;
          resolvedRoleRef.current = null;

          setState({
            user: null,
            profile: null,
            role: null,
            userRoles: [],
            company: null,
            isLoading: false,
          });
          // Clear impersonation + profile cache on logout
          if (event === "SIGNED_OUT") {
            setImpersonatedCompanyId(null);
            setImpersonationToken(null);
            setImpersonatedCompany(null);
            setIsImpersonationReady(false);
            sessionStorage.removeItem(IMP_TOKEN_TS_KEY);
            clearProfileCache();
          }
        }
    };

    // Set up auth state listener BEFORE checking initial session.
    // NB: callback SINCRONO — vedi processAuthEvent sopra.
    const invalidaCaricamentiAuth = () => { authGenRef.current++; };
    const gestisciEventoAuth = (event: AuthChangeEvent, session: Session | null) => {
      if (session?.access_token && sessioneCondivisaRevocata(session.access_token)) {
        if (_cachedAccessToken && !sessioneCondivisaRevocata(_cachedAccessToken)) return;
        event = "SIGNED_OUT";
        session = null;
      }
      // Pagina ricaricata prima di dare il codice d'accesso: quella sessione non è mai entrata, si chiude.
      if (verificaSuEvento(event, session?.access_token)) {
        event = "SIGNED_OUT";
        session = null;
        // Fuori dal lock di supabase-js, che qui è ancora preso.
        setTimeout(() => { void supabase.auth.signOut({ scope: "local" }).catch(() => {}); }, 0);
      }
      const nextIdentity = session?.user?.id ?? null;
      if (event === "SIGNED_OUT" || (nextIdentity && nextIdentity !== queryIdentityRef.current)) {
        // La password di un utente appena creato non aspetta chi esce: resta solo in memoria, e qui finisce.
        dimenticaAccesso();
        try { pulisciAltriAttori(event === "SIGNED_OUT" ? null : nextIdentity); } catch { /* Il deposito non deve impedire logout o cambio identità. */ }
        const previousIdentity = queryIdentityRef.current;
        resolvedRoleRef.current = null;
        annullaRipresa();
        invalidaCaricamentiAuth();
        if (previousIdentity && nextIdentity && previousIdentity !== nextIdentity) {
          setState({ user: null, profile: null, role: null, userRoles: [], company: null, isLoading: true });
          setIsImpersonationReady(false);
          setImpersonatedCompanyId(null);
          setImpersonationToken(null);
          setImpersonatedCompany(null);
        }
        if (isNative && previousIdentity) {
          void import("@/lib/mobile/fileCache").then(({ svuotaCacheDocumenti }) => svuotaCacheDocumenti()).catch(() => {});
        }
        queryClient.clear();
        sceltaAllineataRef.current = null;
        bindQueryCacheIdentity(nextIdentity);
        queryIdentityRef.current = nextIdentity;
        if (event === "SIGNED_OUT") {
          void removeIdentityQueryCache(previousIdentity).catch(() => {});
        }
      }
      if (session?.access_token) {
        _cachedAccessToken = session.access_token;
        _cachedRefreshToken = session.refresh_token ?? null;
      } else if (event === "SIGNED_OUT") {
        _cachedAccessToken = null;
        _cachedRefreshToken = null;
      }
      setTimeout(() => {
        if (nextIdentity && nextIdentity !== queryIdentityRef.current) return;
        void processAuthEvent(event, session);
      }, 0);
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange(gestisciEventoAuth);

    // Il cookie è condiviso, mentre gli eventi di Supabase arrivano alla sola origine.
    const fermaLogoutCondiviso = avviaIntervalloVisibile(() => {
      if (sessioneCondivisaRevocata(_cachedAccessToken)) gestisciEventoAuth("SIGNED_OUT", null);
    }, 3_000);

    // ── Cross-subdomain impersonation handoff ──────────────────────────────────
    // When the super-admin clicks "Accedi" on admin.*, the page navigates to
    // app.* with tokens in the URL hash: #_at=&_rt=&_it=&_ic=[&_pr=]
    //
    // CRITICAL: on app.*, localStorage is empty (different origin). Supabase fires
    // INITIAL_SESSION with session=null BEFORE setSession() completes.  Without the
    // isCrossSubdomainHandoff guard below, the INITIAL_SESSION handler sets
    // user:null / isLoading:false → ProtectedRoute redirects to /login (blank page).
    //
    // Optional _pr field: base64url-encoded JSON of the SA profile/role/company.
    // Pre-populating the sessionStorage cache from it lets SIGNED_IN resolve
    // instantly (cache hit) instead of waiting for DB queries (up to 15s cold start).
    // (isCrossSubdomainHandoff + hash already derived above, before listener registration.)

    if (isCrossSubdomainHandoff) {
      const at = handoffAccessToken;
      const rt = handoffRefreshToken;
      const it = handoffParams?.get('_it');
      const ic = handoffParams?.get('_ic');
      const pr = handoffParams?.get('_pr'); // optional profile relay

      if (at && rt) {
        // Clear hash immediately — tokens must not linger in browser history
        window.history.replaceState(null, '', window.location.pathname + window.location.search);

        // ── DB warm-up: fire a lightweight query NOW using the AT from the hash ──
        // The Supabase project may be hibernated (free tier sleeps after ~5 min of
        // inactivity).  The warm-up wakes it up in parallel with setSession() so
        // that by the time SIGNED_IN fires and page hooks run, the DB is already
        // alive.  We use a raw fetch with the AT directly to avoid any session state.
        const supabaseUrl = import.meta.env?.VITE_SUPABASE_URL ?? "";
        const supabaseKey = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY ?? "";
        if (supabaseUrl && supabaseKey) {
          // Velocity — warm-up fire-and-forget con timeout 8s.
          // Senza timeout, una request bloccata (tipo DNS fallito sulla rete
          // del cantiere) potrebbe lasciare la connection aperta a tempo
          // indefinito consumando slot socket.
          fetch(`${supabaseUrl}/rest/v1/subscription_plans?select=id&limit=1`, {
            headers: {
              apikey: supabaseKey,
              Authorization: `Bearer ${at}`,
            },
            signal: AbortSignal.timeout(WARMUP_FETCH_TIMEOUT_MS),
          }).catch((err) => {
            // Warm-up è best-effort ma loggiamo per vedere se il cold-start è ricorrente.
            captureVelocityError("auth.warmup.handoff", err, { timeoutMs: WARMUP_FETCH_TIMEOUT_MS });
          });
          logger.info("DB warm-up query fired (cross-subdomain handoff)");
        }

        // Pre-populate profile cache from the relay so SIGNED_IN fires with cached data.
        // We decode the JWT payload (no signature check needed — setSession validates it)
        // to extract the user ID for the cache key.
        if (pr) {
          try {
            const relayData = JSON.parse(atob(pr.replace(/-/g, '+').replace(/_/g, '/')));
            // Decode user ID from JWT payload (base64url)
            const jwtPayload = JSON.parse(atob(at.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
            const userId = jwtPayload?.sub as string | undefined;
            if (userId && relayData?.role && relayData?.profile) {
              writeProfileCache(userId, relayData.profile, relayData.role as AppRole, relayData.company ?? null);
              logger.info("Cross-subdomain profile relay: cache pre-populated for instant render");
            }
          } catch {
            logger.warn("Cross-subdomain profile relay: could not decode _pr, will fall back to DB fetch");
          }
        }

        // setSession() will trigger onAuthStateChange(SIGNED_IN) which sets user state.
        // refreshAuth() is the fallback only on error — normal flow goes through SIGNED_IN.
        supabase.auth.setSession({ access_token: at, refresh_token: rt })
          .then(({ error }) => {
            if (error) {
              logger.error("Cross-subdomain session restore failed:", error);
              refreshAuth(); // Fallback
              return;
            }
            if (it && ic) {
              sessionStorage.setItem(IMP_TOKEN_KEY, it);
              sessionStorage.setItem(IMP_COMPANY_KEY, ic);
              setImpersonationToken(it);
              setImpersonatedCompanyId(ic);
            }
          })
          .catch(() => refreshAuth())
          .finally(() => setImpersonationRelayPending(false));

        return () => {
          window.clearTimeout(authBootstrapWatchdog);
          window.removeEventListener("unhandledrejection", handleUnhandledAuthError);
          invalidaCaricamentiAuth();
          annullaRipresa();
          fermaLogoutCondiviso();
          subscription.unsubscribe();
        };
      }
    }

    // Normal flow: the INITIAL_SESSION event from onAuthStateChange above fires
    // immediately with the current session (or null) without acquiring Supabase's
    // internal storage lock. We rely on it instead of calling getSession() directly,
    // which can hang for 10+ seconds when the lock is held by autoRefreshToken.
    // refreshAuth() is intentionally NOT called here — it is still available for
    // programmatic use (e.g. after a setSession fallback failure).

    return () => {
      // Invalidate any in-flight fetch so setState is never called after unmount.
      window.clearTimeout(authBootstrapWatchdog);
      window.removeEventListener("unhandledrejection", handleUnhandledAuthError);
      invalidaCaricamentiAuth();
      annullaRipresa();
      fermaLogoutCondiviso();
      subscription.unsubscribe();
    };
  }, [fetchUserData, refreshAuth, recoverInvalidAuthSession, queryClient]);

  // Sicurezza del login: blocco account dopo N tentativi falliti e allowlist
  // IP per azienda. La edge function esisteva già completa ma NON era invocata
  // da nessun punto dell'app: `login_attempts` era vuota e il blocco non è mai
  // scattato — una protezione dichiarata nelle impostazioni e mai applicata.
  //
  // Principio: un guasto della funzione non deve chiudere fuori tutti. Solo un
  // `allowed: false` esplicito blocca il tentativo; qualsiasi errore tecnico
  // lascia proseguire il login normale.
  const checkLoginSecurity = useCallback(async (email: string) => {
    try {
      const { data, error } = await supabase.functions.invoke("check-login-security", {
        body: { action: "check", email, user_agent: navigator.userAgent },
      });
      if (error) return null;
      return data as { allowed: boolean; reason?: string; locked_until?: string } | null;
    } catch {
      return null;
    }
  }, []);

  const recordLoginOutcome = useCallback((email: string, success: boolean) => {
    // Fire-and-forget: l'esito non deve rallentare né bloccare il login.
    supabase.functions
      .invoke("check-login-security", {
        body: {
          action: success ? "record_success" : "record_failure",
          email,
          user_agent: navigator.userAgent,
        },
      })
      .catch(() => {});
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    // Velocity — race su 25s (coerente con SUPABASE_REST_TIMEOUT_MS).
    // signInWithPassword fa un POST a /auth/v1/token, ma su Supabase free
    // tier in cold-start può prendere 10-20s. Prima race era 15s → scattava
    // PRIMA del timeout HTTP → utente vedeva "Email o password non validi"
    // anche con credenziali corrette. Al secondo click endpoint era caldo →
    // login OK in 200ms.
    // Inoltre: ritorniamo un errore tipizzato "Login timeout" così il
    // LoginForm può distinguerlo dal vero "Invalid credentials" e mostrare
    // un messaggio appropriato invece di accusare l'utente.
    let signInTimerId: ReturnType<typeof setTimeout> | undefined;
    try {
      // Blocco account / allowlist IP prima ancora di provare la password.
      const security = await checkLoginSecurity(email);
      if (security && security.allowed === false) {
        if (security.reason === "account_locked") {
          const fino = quandoSiRiapre(security.locked_until);
          const attesa = fino ? ` Il blocco scade il ${fino}.` : "";
          return {
            error: Object.assign(
              new Error(`Accesso temporaneamente bloccato da questa rete.${attesa} Se ti serve assistenza, contatta un amministratore della tua azienda.`),
              { code: "account_locked" },
            ),
          };
        }
        if (security.reason === "ip_not_allowed") {
          return {
            error: Object.assign(
              new Error("Accesso non consentito da questa rete. La tua azienda ha limitato l’accesso a indirizzi IP specifici."),
              { code: "ip_not_allowed" },
            ),
          };
        }
        // unknown_email: non lo riveliamo, prosegue e fallirà sulle credenziali.
      }

      const signInPromise = supabase.auth.signInWithPassword({ email, password });
      (signInPromise as unknown as Promise<unknown>).catch(() => {});
      // Memory-leak fix: cancella il timer di timeout quando signIn termina
      // (vinto o perso il race). Senza cleanup il setTimeout 25s continuava a
      // girare anche dopo login riuscito → timer pendenti accumulati nei
      // tentativi consecutivi.
      const { error } = await Promise.race([
        signInPromise.finally(() => { if (signInTimerId) clearTimeout(signInTimerId); }),
        new Promise<{ error: Error }>((_, reject) => {
          signInTimerId = setTimeout(() => {
            const timeoutErr = new Error("Login timeout — riprova");
            (timeoutErr as Error & { __isTimeout: boolean }).__isTimeout = true;
            reject(timeoutErr);
          }, 25_000);
        }),
      ]);
      // Il blocco per tentativi falliti conta i rifiuti delle credenziali, non i guasti del servizio.
      if (!error || credenzialiNonValide(error)) recordLoginOutcome(email, !error);
      return { error: error as Error | null };
    } catch (err) {
      if (signInTimerId) clearTimeout(signInTimerId);
      // Un timeout non è un tentativo fallito: non deve avvicinare al blocco.
      return { error: err as Error };
    }
  }, [checkLoginSecurity, recordLoginOutcome]);

  const utenteDaDisconnettere = state.user?.id;
  const signOut = useCallback(async () => {
    await endSession();
    if (isNative && utenteDaDisconnettere) {
      const { disattivaPushNativa } = await import("@/lib/mobile/native-push");
      await disattivaPushNativa(utenteDaDisconnettere, true).catch((): void => undefined);
    }
    const { error } = await supabase.auth.signOut({ scope: ambitoUscita() });
    if (error) {
      toast.error("Disconnessione non confermata", { description: "Controlla la connessione e premi «Esci» di nuovo." });
      return;
    }
    sessionStorage.removeItem("quick_login_original_email");
    sessionStorage.removeItem("quick_login_original_name");
    clearMultiCompanySession();
    // v8.6.99 — clear session_started_at marker per useSessionTimeout
    try { localStorage.removeItem("eic_session_started_at"); } catch { /* ignore */ }
    queryClient.clear();
    bindQueryCacheIdentity(null);
  }, [queryClient, utenteDaDisconnettere]);

  

  const avvioImpersonazioneInCorso = useRef(false);
  const impersonateCompany = useCallback(async (companyId: string, permissions?: { can_manage_companies: boolean; allowed_company_ids: string[] | null }): Promise<string | null> => {
    if (state.role !== "super_admin") {
      logger.error("Only super_admin can impersonate companies");
      return null;
    }

    if (permissions) {
      if (!permissions.can_manage_companies) {
        logger.error("Missing can_manage_companies permission for impersonation");
        toast.error("Permesso negato", { description: "Non hai il permesso di accedere alle aziende." });
        // .catch difensivo: su iOS WKWebView una reject di functions.invoke
        // (CORS/cold-start) diventa unhandled rejection → PAGEERROR → ErrorBoundary.
        // È fire-and-forget (solo audit log), quindi assorbiamo l'errore.
        supabase.functions.invoke("log-unauthorized", {
          body: { action: "impersonation", targetId: companyId, reason: "missing_can_manage_companies" },
        }).catch(() => {});
        return null;
      }

      if (permissions.allowed_company_ids && !permissions.allowed_company_ids.includes(companyId)) {
        logger.error("Company not in allowed_company_ids for impersonation");
        toast.error("Accesso negato", { description: "Questa azienda non è nella tua lista di aziende permesse." });
        // .catch difensivo (vedi sopra): evita unhandled rejection → crash iOS.
        supabase.functions.invoke("log-unauthorized", {
          body: { action: "impersonation", targetId: companyId, reason: "company_not_allowed" },
        }).catch(() => {});
        return null;
      }
    }

    if (avvioImpersonazioneInCorso.current) return null;
    avvioImpersonazioneInCorso.current = true;
    try {
      const { data, error } = await supabase.functions.invoke("secure-impersonation", {
        body: { action: "start", companyId },
      });

      if (error || !data?.token) {
        logger.error("Failed to start secure impersonation:", error);
        toast.error("Accesso aziendale non riuscito", { description: await erroreImpersonazione(error) });
        return null;
      }

      setImpersonationToken(data.token);
      setImpersonatedCompanyId(companyId);
      // Wipe the entire React Query cache so the new company's pages always
      // fetch fresh data instead of showing stale results from the previous context.
      if (companyId === impersonatedCompanyId) {
        // Il riallineamento lascia montati gli stessi osservatori.
        void queryClient.invalidateQueries();
      } else {
        queryClient.clear();
      }
      avvisaAltreSchede();
      return data.token;
    } catch (err) {
      logger.error("Impersonation error:", err);
      toast.error("Accesso aziendale non riuscito", { description: await erroreImpersonazione(err) });
      return null;
    } finally {
      avvioImpersonazioneInCorso.current = false;
    }
  }, [state.role, queryClient, impersonatedCompanyId]);

  const exitImpersonation = useCallback(async () => {
    try {
      await supabase.functions.invoke("secure-impersonation", {
        body: { action: "end" },
      });
    } catch {
      // Non-blocking
    }
    setImpersonationToken(null);
    setImpersonatedCompanyId(null);
    setImpersonatedCompany(null);
    sessionStorage.removeItem(IMP_TOKEN_TS_KEY);
    // Resetta anche il view-as quando si esce dall'impersonazione
    setViewAsRoleState(null);
    setViewAsUserId(null);
    // Clear the cache so the admin panel doesn't show the impersonated
    // company's stale data after returning to the admin view.
    queryClient.clear();
    avvisaAltreSchede();
  }, [queryClient]);

  // 15/09/2026: tolto il keepalive su subscription_plans (una SELECT ogni 4
  // minuti per scheda). Serviva a non far addormentare il database del piano
  // Free; ora il progetto è su un'istanza Medium a pagamento, che non va mai in
  // pausa, e quelle richieste erano solo traffico.

  // ── Velocity — Sentry user/tenant context ────────────────────────────────
  // Tagga ogni evento Sentry con user_id + role + tenant_id (company).
  // Serve a raggruppare error reports per tenant, per ruolo, e per capire
  // quale utente è impattato senza dover loggare PII nei singoli eventi.
  // No-op quando Sentry non è inizializzato (VITE_SENTRY_DSN vuota).
  useEffect(() => {
    if (!state.user) {
      setSentryUserContext(null);
      return;
    }
    const tenantId = multiCompanyState.selectedCompany?.id ?? state.company?.id ?? null;
    setSentryUserContext({
      id: state.user.id,
      role: state.role ?? null,
      tenantId,
      // Niente email di default: la decisione di sharare l'email con Sentry
      // è una scelta di policy (GDPR/privacy). Se vuoi attivarla, scommenta:
      // email: state.user.email,
    });
  }, [state.user, state.role, state.company?.id, multiCompanyState.selectedCompany?.id]);

  // ── Realtime: company_feature_overrides ──────────────────────────────────
  // Quando il SuperAdmin modifica un override (sblocca/blocca feature, cambia
  // limite o scadenza), il cambio deve riflettersi IMMEDIATAMENTE in Area
  // Azienda senza aspettare staleTime (60s in useFeatureAccess). Senza questo
  // listener, l'utente finale vedeva feature bloccate anche dopo che l'admin
  // le aveva sbloccate — fino a un refresh manuale o allo scadere del TTL.
  //
  // Sottoscriviamo un channel postgres_changes su company_feature_overrides
  // filtrato per company_id effettivo (reale, multi-company o impersonata),
  // e al trigger invalidiamo tutte le query che dipendono dal gating.
  //
  // La logica di derivazione di `effCompanyId` replica inline quella di
  // `effectiveCompany` (riga ~920) perché useEffect() si esegue PRIMA della
  // derivazione a fondo componente — non possiamo usare la variabile direttamente.
  useEffect(() => {
    const hasActiveImp = !!impersonatedCompanyId && !!impersonationToken;
    const isImp = (state.role === "super_admin" && !!impersonatedCompanyId) || hasActiveImp;
    const effCompanyId = isImp
      ? impersonatedCompanyId
      : multiCompanyState.selectedCompany && multiCompanyState.selectedId
        ? multiCompanyState.selectedId
        : state.company?.id ?? null;

    if (!effCompanyId || !state.user) return;

    // Topic UNIVOCO per istanza: le deps includono oggetti volatili
    // (state.user, multiCompanyState.selectedCompany, queryClient) che cambiano
    // senza cambiare effCompanyId → l'effect ri-gira e, con topic fisso, Supabase
    // riusava il canale già subscribed → ".on() after subscribe()" → crash app
    // globale. + try/catch: la realtime invalidation è best-effort.
    const chId = (typeof crypto !== "undefined" && "randomUUID" in crypto) ? crypto.randomUUID() : String(Math.random());
    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase
      .channel(`feature-overrides-${effCompanyId}-${chId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "company_feature_overrides",
          filter: `company_id=eq.${effCompanyId}`,
        },
        () => {
          // Invalida tutti i query-keys che consumano il gating per questa company.
          // Usiamo key prefix "feature-access" (non esposto via queryKeys factory,
          // ma definito inline in src/hooks/useFeatureAccess.ts) + i key del factory.
          queryClient.invalidateQueries({ queryKey: ["feature-access"] });
          queryClient.invalidateQueries({
            queryKey: queryKeys.featureFlags.companyResolved(effCompanyId),
          });
          queryClient.invalidateQueries({
            queryKey: queryKeys.featureFlags.companyOverrides(effCompanyId),
          });
          queryClient.invalidateQueries({
            queryKey: queryKeys.admin.companyFeatureOverrides(effCompanyId),
          });
          queryClient.invalidateQueries({
            queryKey: queryKeys.admin.featureOverrides,
          });
        },
      )
      .subscribe();
    } catch (e) {
      console.error("[AuthContext] realtime subscribe non riuscito (non-bloccante):", e);
    }

    return () => {
      if (channel) {
        try { void supabase.removeChannel(channel); } catch { /* canale già rimosso */ }
      }
    };
  }, [
    state.user?.id,
    state.role,
    state.company?.id,
    impersonatedCompanyId,
    impersonationToken,
    multiCompanyState.selectedId,
    multiCompanyState.selectedCompany,
    state.user,
    queryClient,
  ]);

  // ── Realtime: company_subscriptions ──────────────────────────────────────
  // Analogo al listener su company_feature_overrides: quando il SuperAdmin
  // cambia il piano di un'azienda (upgrade/downgrade/trial extension), la
  // risoluzione delle feature deve essere ri-eseguita subito. Senza questo
  // listener l'utente finale manteneva le feature del vecchio piano fino a
  // scadenza staleTime (60s) o refresh manuale.
  //
  // Il cambio di piano NON tocca la tabella company_feature_overrides (che è
  // il livello di priorità massima) — ma il plan_default della feature
  // dipende direttamente dal plan_id. Questo secondo channel copre quel caso.
  useEffect(() => {
    const hasActiveImp = !!impersonatedCompanyId && !!impersonationToken;
    const isImp = (state.role === "super_admin" && !!impersonatedCompanyId) || hasActiveImp;
    const effCompanyId = isImp
      ? impersonatedCompanyId
      : multiCompanyState.selectedCompany && multiCompanyState.selectedId
        ? multiCompanyState.selectedId
        : state.company?.id ?? null;

    if (!effCompanyId || !state.user) return;

    // Topic UNIVOCO per istanza (vedi nota sul channel feature-overrides sopra).
    const chId = (typeof crypto !== "undefined" && "randomUUID" in crypto) ? crypto.randomUUID() : String(Math.random());
    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase
      .channel(`company-subscriptions-${effCompanyId}-${chId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "company_subscriptions",
          filter: `company_id=eq.${effCompanyId}`,
        },
        () => {
          // Invalidation chain: feature-access dipende dal piano corrente via
          // plan_feature_defaults + platform_feature_flags.plans_included.
          // Invalidiamo anche le query di subscription/plan per riflettere il
          // nuovo piano in sidebar (module gate) e impostazioni abbonamento.
          queryClient.invalidateQueries({ queryKey: ["feature-access"] });
          queryClient.invalidateQueries({
            queryKey: queryKeys.featureFlags.companyResolved(effCompanyId),
          });
          queryClient.invalidateQueries({
            queryKey: queryKeys.featureFlags.companyOverrides(effCompanyId),
          });
          // 🛠️ 2026-05-10 cleanup: prima invalidavamo anche `["subscription-limits"]`
          // e `["current-plan"]` ma nessuna query nel codebase usa queste chiavi
          // (le subscription limits stanno in `["subscription-plan", planId]` e
          // `["order-count", companyId]` via queryKeys.subscriptionLimits).
          // Manteniamo `["company-subscription"]` come prefix-match: matcha tutte
          // le query `["company-subscription", *]` definite in
          // queryKeys.companySubscription.subscription(id).
          queryClient.invalidateQueries({ queryKey: ["company-subscription"] });
          queryClient.invalidateQueries({ queryKey: ["subscription-plan"] });
          queryClient.invalidateQueries({ queryKey: ["order-count", effCompanyId] });
          queryClient.invalidateQueries({ queryKey: ["user-count", effCompanyId] });
        },
      )
      .subscribe();
    } catch (e) {
      console.error("[AuthContext] realtime subscribe non riuscito (non-bloccante):", e);
    }

    return () => {
      if (channel) {
        try { void supabase.removeChannel(channel); } catch { /* canale già rimosso */ }
      }
    };
  }, [
    state.user?.id,
    state.role,
    state.company?.id,
    impersonatedCompanyId,
    impersonationToken,
    multiCompanyState.selectedId,
    multiCompanyState.selectedCompany,
    state.user,
    queryClient,
  ]);

  // Fetch multi-company accesses for any authenticated user. The table already
  // enforces user_id = auth.uid() via RLS, so a normal company_admin/staff with
  // multiple granted companies can switch tenants without needing a special
  // global role.
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function fetchMultiCompanyAccesses() {
      if (state.isLoading) {
        return;
      }

      if (!state.user) {
        if (!cancelled) {
          clearMultiCompanySession();
          sessionStorage.removeItem(COMPANY_CHOSEN_KEY);
          dimenticaSceltaPerLeSchede();
          setMultiCompanyState({ accesses: [], selectedId: null, selectedCompany: null });
          setMultiCompanyLoaded(false);
        }
        return;
      }

      const cachedAccesses = readMultiCompanyAccessCache();
      if (cachedAccesses?.userId && cachedAccesses.userId !== state.user.id) {
        clearMultiCompanySession();
        setMultiCompanyState({ accesses: [], selectedId: null, selectedCompany: null });
      }

      const { data, error } = await supabase
        .from("multi_company_access")
        .select("*, companies:company_id(*)")
        .eq("user_id", state.user.id)
        .abortSignal(controller.signal);

      if (cancelled) return;

      if (error) {
        if (!isAbortLikeError(error)) {
          logger.error("Error fetching multi-company accesses:", error);
          if (!cancelled) setMultiCompanyLoaded(true);
        }
        return;
      }

      type MultiCompanyAccessRow = MultiCompanyAccess & { companies?: Company | null };
      // Solo gli accessi attivi e non scaduti: gli altri non aprono più l'azienda
      // (policy e user_can_access_company), e comparirebbero senza nome.
      const fetchedAccesses = ((data || []) as MultiCompanyAccessRow[])
        .filter((a) => accessoMultiAziendaValido(a))
        .map((a) => ({
          ...a,
          company: a.companies ?? undefined,
        })) as MultiCompanyAccess[];

      // Fetch ANCHE le aziende delegate al commercialista (accountant_company_access)
      // così appaiono nel company switcher e effectiveCompany può essere settato a una di esse.
      // Approccio 2-step per evitare nested filter syntax fragile:
      //  (a) firm_ids dove l'utente è member attivo
      //  (b) accountant_company_access WHERE firm_id IN (firm_ids) AND status='active'
      //  (c) companies via select inline su access (visibili via RLS dedicata)
      // Narrowing locale: capturiamo state.user in const per evitare null-access
      // se lo stato cambia tra il primo check e il map.
      let accountantClientAccesses: MultiCompanyAccess[] = [];
      const currentUser = state.user;
      try {
        const { data: memberRows, error: memberError } = await supabase
          .from("accountant_firm_members")
          .select("firm_id")
          .eq("user_id", currentUser.id)
          .eq("status", "active")
          .abortSignal(controller.signal);

        if (cancelled) return;
        if (memberError && !isAbortLikeError(memberError)) {
          logger.warn("Error fetching accountant firm memberships:", memberError);
        } else if (memberRows && memberRows.length > 0) {
          const firmIds = memberRows
            .map((r: { firm_id: string | null }) => r.firm_id)
            .filter((id): id is string => !!id);
          if (firmIds.length > 0) {
            const { data: accData, error: accError } = await supabase
              .from("accountant_company_access")
              .select(`id, company_id, status, access_mode, created_at, companies:company_id(*)`)
              .in("firm_id", firmIds)
              .eq("status", "active")
              .abortSignal(controller.signal);

            if (cancelled) return;
            if (accError && !isAbortLikeError(accError)) {
              logger.warn("Error fetching accountant client accesses:", accError);
            } else if (accData) {
              accountantClientAccesses = (accData as Array<{
                id: string;
                company_id: string;
                created_at: string;
                companies: Company | null;
              }>).map<MultiCompanyAccess>((row) => ({
                id: `accountant-${row.id}`,
                user_id: currentUser.id,
                company_id: row.company_id,
                access_role: "accountant",
                granted_by: null,
                created_at: row.created_at,
                company: row.companies ?? undefined,
              }));
            }
          }
        }
      } catch (e) {
        if (!isAbortLikeError(e)) logger.warn("accountant_company_access fetch failed:", e);
      }

      const mergedFetched = [...fetchedAccesses, ...accountantClientAccesses];
      const accesses = mergeProfileCompanyAccess({
        accesses: mergedFetched,
        profileCompany: state.company,
        userId: state.user.id,
        globalRole: state.role,
        createdAt: state.profile?.created_at,
      });
      writeMultiCompanyAccessCache(state.user.id, accesses);

      setMultiCompanyState(prev => {
        const selected = resolveMultiCompanySelection({
          accesses,
          storedCompanyId: prev.selectedId,
          profileCompanyId: state.profile?.company_id,
        });

        if (selected.selectedId) {
          sessionStorage.setItem(MULTI_COMPANY_KEY, selected.selectedId);
        } else {
          sessionStorage.removeItem(MULTI_COMPANY_KEY);
        }

        return {
          accesses,
          selectedId: selected.selectedId,
          selectedCompany: selected.selectedCompany,
        };
      });
      if (!cancelled) setMultiCompanyLoaded(true);
    }

    fetchMultiCompanyAccesses();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [state.isLoading, state.role, state.user, state.profile?.company_id, state.profile?.created_at, state.company, multiCompanyRevision]);

  // Backstop di affidabilità: l'effect di fetch sopra si auto-aborta ad ogni cambio
  // di dipendenza durante l'inizializzazione auth, quindi il set di multiCompanyLoaded
  // può perdersi in una race a freddo. Qui garantiamo che, appena l'auth si è assestata
  // con un utente, il flag diventi true entro un breve timeout — così il selettore
  // d'ingresso non resta mai bloccato su "Caricamento".
  useEffect(() => {
    if (state.isLoading || !state.user) return;
    if (multiCompanyLoaded) return;
    const t = window.setTimeout(() => setMultiCompanyLoaded(true), 1200);
    return () => window.clearTimeout(t);
  }, [state.isLoading, state.user, multiCompanyLoaded]);

  const switchMultiCompany = useCallback(async (companyId: string) => {
    const found = multiCompanyAccesses.find(a => a.company_id === companyId);
    if (!found) {
      toast.error("Azienda non disponibile", {
        description: "Non risulta più tra gli accessi collegati al tuo account.",
      });
      return;
    }
    // Segna la scelta esplicita anche se si ri-seleziona la stessa azienda,
    // così il selettore d'ingresso non riappare.
    sessionStorage.setItem(COMPANY_CHOSEN_KEY, "1");
    if (companyId === selectedMultiCompanyId) { ricordaSceltaPerLeSchede(companyId); return; }

    sessionStorage.setItem(MULTI_COMPANY_KEY, companyId);
    if (state.user?.id) {
      writeMultiCompanyAccessCache(state.user.id, multiCompanyAccesses);
    }
    setViewAsRoleState(null);
    setViewAsUserId(null);
    const precedenteId = selectedMultiCompanyId ?? null;
    const precedenteAzienda: Company | null =
      multiCompanyAccesses.find(a => a.company_id === precedenteId)?.company ?? null;
    const cambio = { chiave: chiaveScelta(state.user?.id, companyId), cambio: true };
    sceltaInCorsoRef.current = cambio;
    setMultiCompanyState(prev => {
      return { ...prev, selectedId: companyId, selectedCompany: found?.company || null };
    });
    // Propaga la selezione al DB PRIMA di ripulire la cache: get_effective_company_id()
    // (usata nelle RLS) deve già puntare alla nuova azienda quando le query rifetchano,
    // altrimenti l'utente vedrebbe i dati dell'azienda precedente / schermate vuote.
    //
    // `supabase.rpc()` NON solleva: gli errori tornano in `error`. Con il solo
    // try/catch un fallimento passava inosservato e si finiva nel caso peggiore
    // per un gestionale multi-azienda — schermata e logo della nuova azienda,
    // dati della precedente, perché le policy leggono ancora la vecchia
    // selezione. Se la scrittura non riesce si torna indietro e si dice perché.
    let erroreCambio: unknown = null;
    try {
      const { error } = await supabase.rpc("set_active_company", { p_company_id: companyId });
      if (error) erroreCambio = error;
    } catch (e) {
      erroreCambio = e;
    }
    // Nel frattempo ha scelto un'altra azienda, o è uscito: questo cambio non conta più.
    if (sceltaInCorsoRef.current !== cambio) return;
    sceltaInCorsoRef.current = null;
    // Un tempo scaduto non dice se il server ha cambiato lo stesso: si ricontrolla.
    sceltaAllineataRef.current = erroreCambio ? null : cambio.chiave;

    if (erroreCambio) {
      console.error("[multi-company] set_active_company fallita", erroreCambio);
      if (precedenteId) sessionStorage.setItem(MULTI_COMPANY_KEY, precedenteId);
      else sessionStorage.removeItem(MULTI_COMPANY_KEY);
      setMultiCompanyState(prev => ({
        ...prev,
        selectedId: precedenteId,
        selectedCompany: precedenteAzienda,
      }));
      toast.error("Cambio azienda non riuscito", {
        description: userErrorMessage(erroreCambio),
      });
      return;
    }

    // reset e non clear: la pagina ha già cominciato a leggere mentre il server aveva
    // ancora l'azienda di prima, e clear non lo dice a chi è a schermo. Un riquadro che
    // non si ridisegna da solo restava coi dati dell'altra azienda.
    void queryClient.resetQueries();
    ricordaSceltaPerLeSchede(companyId);
    avvisaAltreSchede();
    toast.success("Azienda cambiata", {
      description: found.company?.name ?? "Il contesto aziendale è stato aggiornato.",
    });
  // `state.user` e non `state.user?.id`: con la proprietà il React Compiler
  // non riusciva a conservare la memoizzazione e saltava l'ottimizzazione di
  // TUTTO l'AuthContext ("Compilation Skipped"). L'oggetto cambia solo sugli
  // eventi auth, quindi il callback si ricrea con la stessa frequenza di prima.
  }, [multiCompanyAccesses, queryClient, selectedMultiCompanyId, state.user]);

  // Le due azioni dell'avviso «azienda diversa dal server». Per chi è entrato in
  // un'azienda, impersonateCompany fa tutte e due: riscrive la riga letta dal
  // server e dà a questa scheda un token valido (quello vecchio è stato revocato
  // da chi ha cambiato azienda). set_active_company(null) riporta sull'azienda
  // primaria; switchMultiCompany qui non serve perché non fa nulla se la scelta
  // della scheda non cambia, ed è proprio il caso da riallineare.
  const riportaServerSuAzienda = useCallback(async (): Promise<boolean> => {
    if (impersonatedCompanyId) {
      return (await impersonateCompany(impersonatedCompanyId)) !== null;
    }
    const { error } = await supabase.rpc("set_active_company", {
      p_company_id: selectedMultiCompanyId as string,
    });
    if (error) {
      toast.error("Riallineamento non riuscito", { description: userErrorMessage(error) });
      return false;
    }
    // invalidate e non clear: qui il contesto non cambia, e dopo un clear le query
    // già montate non si rileggerebbero.
    void queryClient.invalidateQueries();
    avvisaAltreSchede();
    return true;
  }, [impersonatedCompanyId, impersonateCompany, queryClient, selectedMultiCompanyId]);

  const passaAdAziendaDelServer = useCallback(async (companyId: string): Promise<boolean> => {
    if (impersonatedCompanyId) {
      return (await impersonateCompany(companyId)) !== null;
    }
    // Fra gli accessi c'è anche l'azienda del profilo. Se manca, switchMultiCompany
    // lo dice all'utente.
    await switchMultiCompany(companyId);
    return multiCompanyAccesses.some((a) => a.company_id === companyId);
  }, [impersonatedCompanyId, impersonateCompany, multiCompanyAccesses, switchMultiCompany]);

  // isImpersonating is true as soon as impersonatedCompanyId is set (not waiting for impersonatedCompany
  // to be fetched). This prevents the route guard from redirecting the superadmin to /admin
  // before fetchImpersonatedCompany has had a chance to load the company data.
  // We require the role to be confirmed as super_admin OR that both token+companyId are present
  // in session (the latter handles the transient window after setSession() where fetchUserData
  // may have failed and role is temporarily null).
  const hasActiveImpersonationSession = !!impersonatedCompanyId && !!impersonationToken;
  const isImpersonating = (state.role === "super_admin" && !!impersonatedCompanyId) || hasActiveImpersonationSession;

  // Effective company: impersonation > selected multi-company access > real company
  const effectiveCompany = isImpersonating
    ? impersonatedCompany
    : multiCompanyObj ?? state.company;

  // Allinea il server alla scelta di questa scheda (reload, nuova scheda): la scelta
  // vive in sessionStorage, ma get_effective_company_id(), usata nelle regole di
  // accesso, legge active_company_selection. Ci passano tutti, anche chi ha una sola
  // azienda: fra gli accessi c'è sempre quella del profilo.
  //
  // Fino al 24/12/2026 si scriveva e si rileggeva tutto a ogni apertura, e ogni
  // pagina si leggeva due volte. Adesso prima si guarda. Se il server era già su
  // quest'azienda da prima dell'apertura, le letture già partite sono buone: si
  // aggiornano solo i dati ripresi dalla memoria del browser, che dopo un F5 devono
  // essere freschi. Se la dice giusta ma è appena cambiata non si riscrive, perché
  // la farebbe sembrare appena cambiata anche alle altre schede; si rilegge e basta.
  useEffect(() => {
    const userId = state.user?.id;
    if (!userId || isImpersonating || multiCompanyAccesses.length === 0) {
      sceltaInCorsoRef.current = null; // un controllo a metà si ferma: lo rifà il giro dopo
      return;
    }
    const chiave = chiaveScelta(userId, selectedMultiCompanyId);
    const inCorso = sceltaInCorsoRef.current;
    if (inCorso?.cambio || inCorso?.chiave === chiave || sceltaAllineataRef.current === chiave) return;
    const questo = { chiave, cambio: false };
    sceltaInCorsoRef.current = questo;
    const superato = () => sceltaInCorsoRef.current !== questo;
    void (async () => {
      const riga = await leggiSceltaSulServer(userId);
      if (superato()) return;

      if (riga?.company_id !== selectedMultiCompanyId) {
        // Anche qui `supabase.rpc()` non solleva: senza guardare `error` un
        // fallimento restava muto e le policy continuavano a rispondere per
        // l'azienda del profilo mentre a schermo c'era l'altra.
        let erroreSync: unknown = null;
        try {
          const { error } = await supabase.rpc("set_active_company", { p_company_id: selectedMultiCompanyId ?? null });
          if (error) erroreSync = error;
        } catch (e) {
          erroreSync = e;
        }
        if (superato()) return;

        if (erroreSync) {
          console.error("[multi-company] sync selezione attiva fallita", erroreSync);
          // Si riprova al prossimo giro invece di restare disallineati per sempre.
          sceltaInCorsoRef.current = null;
          toast.error("Azienda attiva non allineata", {
            description: "Ricarica la pagina: i dati potrebbero essere quelli dell'altra azienda.",
          });
          return;
        }
      }

      sceltaInCorsoRef.current = null;
      sceltaAllineataRef.current = chiave;
      if (sceltaFermaDaPrima(riga, selectedMultiCompanyId, aperturaSulServer())) {
        void queryClient.invalidateQueries({ predicate: (query) => ripresoDaPrima(query.state, APERTURA_PAGINA_MS) });
      } else {
        // reset e non invalidate: quello che c'è a schermo può essere dell'altra
        // azienda. invalidate lo lascia lì finché non arriva la rilettura (per sempre,
        // se non riesce) e non rifà le prime letture ancora in corso.
        void queryClient.resetQueries();
      }
    })();
  }, [state.user?.id, isImpersonating, multiCompanyAccesses.length, selectedMultiCompanyId, queryClient]);

  // ── Area corrente: la dice l'URL ────────────────────────────────────────
  // Chi ha ufficio + cantiere sullo stesso account non deve avere due email.
  // Il ruolo che comanda l'interfaccia si calcola DENTRO l'area in cui si
  // trova: sotto /campo è operaio, altrove è staff. Senza questo, `employee`
  // vinceva sempre su `company_staff` (vedi ROLE_PRIORITY) e la persona
  // restava chiusa nel portale lavoratori.
  // Chi ha una sola area non se ne accorge: ruoliDellArea gli ridà i suoi.
  const { pathname } = useLocation();
  const areaCorrente = areaDaPercorso(pathname);
  // `state.userRoles` DEVE essere un array, ma useState sostituisce l'intero
  // oggetto: basta un setState che non lo ripassa e diventa undefined. Qui si
  // legge in ogni render, quindi una lettura non protetta schianta l'app intera
  // (successo il 03/09: sessione scaduta → reset senza userRoles → schermata
  // "Errore critico" per chiunque).
  const ruoliUtente = useMemo(() => state.userRoles ?? [], [state.userRoles]);
  const areeDisponibili = useMemo(() => calcolaAree(ruoliUtente), [ruoliUtente]);
  const puoCambiareArea = useMemo(() => haEntrambeLeAree(ruoliUtente), [ruoliUtente]);
  const ruoloArea = useMemo(
    () => (ruoliUtente.length > 0 ? ruoloEffettivoPerArea(ruoliUtente, areaCorrente) : state.role),
    [ruoliUtente, areaCorrente, state.role],
  );

  const contextValue = useMemo(
    () => ({
      ...state,
      isLoading: state.isLoading || impersonationRelayPending,
      role: ruoloArea,
      areaCorrente,
      areeDisponibili,
      puoCambiareArea,
      signIn,
      signOut,
      refreshAuth,
      impersonatedCompanyId,
      impersonationToken,
      impersonatedCompany,
      isImpersonating,
      isImpersonationReady,
      impersonateCompany,
      exitImpersonation,
      riportaServerSuAzienda,
      passaAdAziendaDelServer,
      effectiveCompany,
      multiCompanyAccesses,
      multiCompanyLoaded,
      refreshMultiCompanyAccesses,
      selectedMultiCompanyId,
      switchMultiCompany,
      viewAsRole,
      viewAsUserId,
      setViewAsRole,
    }),
    [state, impersonationRelayPending, ruoloArea, areaCorrente, areeDisponibili, puoCambiareArea, signIn, signOut, refreshAuth, impersonatedCompanyId, impersonationToken, impersonatedCompany, isImpersonating, isImpersonationReady, impersonateCompany, exitImpersonation, riportaServerSuAzienda, passaAdAziendaDelServer, effectiveCompany, multiCompanyAccesses, multiCompanyLoaded, refreshMultiCompanyAccesses, selectedMultiCompanyId, switchMultiCompany, viewAsRole, viewAsUserId, setViewAsRole]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

// Selector hook to prevent over-subscription
export function useAuthSelector<T>(selector: (ctx: AuthContextType) => T): T {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuthSelector must be used within AuthProvider");
  return selector(ctx);
}

// Common selectors
export const useAuthUser = () => useAuthSelector(c => ({ user: c.user, role: c.role, isLoading: c.isLoading }));
export const useAuthCompany = () => useAuthSelector(c => ({ company: c.company, effectiveCompany: c.effectiveCompany }));
export const useAuthImpersonation = () => useAuthSelector(c => ({ isImpersonating: c.isImpersonating, impersonatedCompany: c.impersonatedCompany, exitImpersonation: c.exitImpersonation }));
export const useAuthActions = () => useAuthSelector(c => ({ signIn: c.signIn, signOut: c.signOut, refreshAuth: c.refreshAuth }));
