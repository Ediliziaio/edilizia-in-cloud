import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ALL_SCOPE_IDS, type ApiKey } from "@/types/apiKeys";
import { generateApiKey, hashApiKey, getKeyPrefix, computeExpiresAt } from "@/lib/apiKeyUtils";
import type { ExpiryOption } from "@/lib/apiKeyUtils";
import { nomeSenzaRotazioni, scadenzaSostituta, type AutoreChiave, type ChiamataChiave } from "@/lib/apiKeyStato";

/** Un rifiuto spiegato in italiano, da mostrare com'è: gli altri errori passano da `userErrorMessage`. */
export class ErroreChiave extends Error {}

export function useApiKeys(companyId: string | undefined) {
  return useQuery({
    queryKey: ["api-keys", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("api_keys")
        .select("id, company_id, name, key_prefix, scopes, is_active, last_used_at, expires_at, created_by, created_at, updated_at, revoked_at, rate_limit_per_minute, rate_limit_per_day, sensitive_actions_per_day")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as unknown as ApiKey[];
    },
    enabled: !!companyId,
    staleTime: 30 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

export function useCreateApiKey(companyId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      name,
      scopes,
      expiryOption,
    }: {
      name: string;
      scopes: string[];
      expiryOption: ExpiryOption;
    }) => {
      if (!companyId) throw new Error("companyId richiesto");

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Non autenticato");

      const trimmedName = name.trim();
      const normalizedScopes = Array.from(new Set(scopes));
      if (trimmedName.length < 3 || trimmedName.length > 80) {
        throw new ErroreChiave("Il nome della chiave deve contenere tra 3 e 80 caratteri.");
      }
      if (normalizedScopes.length === 0 || normalizedScopes.some((scope) => !ALL_SCOPE_IDS.includes(scope))) {
        throw new ErroreChiave("Permessi API non validi.");
      }

      // Confronto qui e non con `ilike`: «%» e «_» in un nome sarebbero jolly.
      const { data: attive, error: duplicateError } = await supabase
        .from("api_keys")
        .select("name")
        .eq("company_id", companyId)
        .eq("is_active", true);
      if (duplicateError) throw duplicateError;
      if ((attive ?? []).some((k) => k.name.trim().toLowerCase() === trimmedName.toLowerCase())) {
        throw new ErroreChiave("Esiste già una chiave API attiva con questo nome.");
      }

      const rawKey = generateApiKey();
      const hash = await hashApiKey(rawKey);
      const prefix = getKeyPrefix(rawKey);
      const expiresAt = computeExpiresAt(expiryOption);

      const insertPayload = {
        company_id: companyId,
        name: trimmedName,
        key_prefix: prefix,
        key_hash: hash,
        scopes: normalizedScopes,
        expires_at: expiresAt?.toISOString() || null,
        created_by: user.id,
      };

      const { error } = await supabase.from("api_keys").insert(insertPayload as never);
      if (error) throw error;

      return rawKey;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-keys", companyId] }),
  });
}

export function useRevokeApiKey(companyId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (keyId: string) => {
      if (!companyId) throw new Error("companyId richiesto");
      // Senza permesso il database non dà errore: aggiorna zero righe. Senza rileggerla diremmo
      // «revocata» di una chiave che funziona ancora.
      const { data, error } = await supabase
        .from("api_keys")
        .update({ is_active: false, revoked_at: new Date().toISOString() } as never)
        .eq("id", keyId)
        .eq("company_id", companyId)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new ErroreChiave("La chiave non è stata revocata: non hai il permesso oppure non esiste più.");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-keys", companyId] }),
  });
}

export function useRotateApiKey(companyId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (key: ApiKey) => {
      if (!companyId) throw new Error("companyId richiesto");
      if (key.company_id !== companyId) throw new Error("Chiave API non appartenente all'azienda corrente.");
      if (!key.is_active || key.revoked_at) throw new ErroreChiave("Puoi sostituire solo chiavi attive.");

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Non autenticato");

      const rawKey = generateApiKey();
      const hash = await hashApiKey(rawKey);
      const prefix = getKeyPrefix(rawKey);
      const rotatedName = nomeSenzaRotazioni(key.name);

      const insertPayload = {
        company_id: companyId,
        name: rotatedName,
        key_prefix: prefix,
        key_hash: hash,
        scopes: key.scopes,
        expires_at: scadenzaSostituta(key),
        rate_limit_per_minute: key.rate_limit_per_minute,
        rate_limit_per_day: key.rate_limit_per_day,
        sensitive_actions_per_day: key.sensitive_actions_per_day,
        created_by: user.id,
      };

      const { error: insertError } = await supabase.from("api_keys").insert(insertPayload as never);
      if (insertError) throw insertError;

      const { data: revocata, error: revokeError } = await supabase
        .from("api_keys")
        .update({ is_active: false, revoked_at: new Date().toISOString() } as never)
        .eq("id", key.id)
        .eq("company_id", companyId)
        .select("id");

      // La chiave nuova esiste già e si vede solo adesso: va consegnata comunque, dicendo che la vecchia è rimasta attiva.
      return { rawKey, name: rotatedName, vecchiaAncoraAttiva: !!revokeError || !revocata?.length };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-keys", companyId] }),
  });
}

/** Chi ha creato le chiavi: se viene bloccato, il server smette di accettarle. */
export function useAutoriChiavi(companyId: string | undefined, ids: string[]) {
  const unici = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ["api-keys-autori", companyId, unici],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, first_name, last_name, is_blocked, deleted_at")
        .in("id", unici);
      if (error) throw error;
      return Object.fromEntries((data ?? []).map((p): [string, AutoreChiave] => [p.id, {
        id: p.id,
        nome: [p.first_name, p.last_name].filter(Boolean).join(" "),
        bloccato: !!p.is_blocked || !!p.deleted_at,
      }]));
    },
    enabled: !!companyId && unici.length > 0,
    staleTime: 5 * 60 * 1000,
  });
}

/** Righe per richiesta (il tetto di PostgREST) e massimo di pagine lette per il riepilogo. */
const RIGHE = 1000;
const PAGINE = 5;

/** Le chiamate vere delle chiavi, dal registro che il server scrive a ogni strumento usato. */
export function useUtilizzoChiavi(companyId: string | undefined, keyId: string | null, giorni: number) {
  return useQuery({
    queryKey: ["api-usage", companyId, keyId, giorni],
    queryFn: async () => {
      const da = new Date();
      da.setHours(0, 0, 0, 0);
      da.setDate(da.getDate() - (giorni - 1));
      const chiamate: ChiamataChiave[] = [];
      for (let pagina = 0; pagina < PAGINE; pagina++) {
        let q = supabase
          .from("api_usage_log")
          .select("id, api_key_id, endpoint, status_code, created_at")
          .eq("company_id", companyId!)
          .gte("created_at", da.toISOString());
        q = keyId ? q.eq("api_key_id", keyId) : q.not("api_key_id", "is", null);
        const { data, error } = await q
          .order("created_at", { ascending: false })
          .order("id")
          .range(pagina * RIGHE, (pagina + 1) * RIGHE - 1);
        if (error) throw error;
        chiamate.push(...(data ?? []));
        if ((data ?? []).length < RIGHE) return { chiamate, parziale: false };
      }
      return { chiamate, parziale: true };
    },
    enabled: !!companyId,
    staleTime: 30 * 1000,
  });
}
