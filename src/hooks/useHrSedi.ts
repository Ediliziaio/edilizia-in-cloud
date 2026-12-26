import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import type { HrSede } from "@/types/hr";
import { toast } from "sonner";
import { validateSedeGps } from "@/lib/personale/organizzazione";
import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { useAuth } from "@/contexts/AuthContext";
import {
  executeHrSiteCommand,
  fetchHrSitePeople,
  assignHrSitePeople,
} from "@/lib/authorization/api";

export function useHrSiteAuthorization() {
  const permissions = usePermissions();
  const companyId = useEffectiveCompanyId();
  const { profile } = useAuth();
  const { decide } = useActionPermissions();
  const scoped =
    !!permissions.actionPolicyInvalid ||
    Object.entries(permissions.actionPolicy?.actions ?? {}).some(
      ([id, rule]) =>
        id.startsWith("trasversale.2.") && rule.decision !== "inherit",
    );
  const nativeEdit =
    !!companyId &&
    !permissions.isLoading &&
    !permissions.solaLettura &&
    (permissions.isAdmin || permissions.canEditPersone);
  // A secondary company is not admitted by the primary-company SELECT policy.
  // Preserve readonly HR lookups; native RLS remains authoritative for them.
  const nativeRead =
    !!companyId &&
    (permissions.isAdmin ||
      profile?.company_id === companyId ||
      permissions.canEditPersone ||
      (permissions.solaLettura && permissions.canViewPersone));
  const allowed = (id: string, legacy = nativeEdit) =>
    !permissions.isLoading &&
    (id === "trasversale.2.1" || !permissions.solaLettura) &&
    decide(id, legacy).allowed;
  return {
    scoped,
    loading: permissions.isLoading,
    revision: permissions.actionPermissionsRevision ?? 0,
    // HR site names/GPS already have native company-member read policies;
    // the HR module flag must not invent a new denial for those lookups.
    view: allowed("trasversale.2.1", nativeRead),
    gps: allowed("trasversale.2.2"),
    assign: allowed("trasversale.2.3"),
    people:
      permissions.isAdmin ||
      permissions.canViewPersone ||
      allowed("trasversale.2.3"),
    import: allowed("trasversale.2.4"),
    create: allowed("trasversale.2.5"),
    edit: allowed("trasversale.2.6"),
    delete: allowed("trasversale.2.7"),
  };
}
const siteFields = [
  "nome",
  "indirizzo",
  "citta",
  "provincia",
  "cap",
  "lat",
  "lng",
  "raggio_mt",
  "attiva",
] as const;
function sitePayload(data: Partial<HrSede>) {
  return Object.fromEntries(
    siteFields.filter((k) => data[k] !== undefined).map((k) => [k, data[k]!]),
  ) as Record<string, string | number | boolean | null>;
}

export interface HrSedePersona {
  id: string;
  nome: string;
  cognome: string;
  mansione: string | null;
  sede_id: string | null;
  attivo: boolean;
}

/** Only organizational fields; never fetch payroll or private profile details for site cards. */
export function useHrSedePeople() {
  const companyId = useEffectiveCompanyId();
  const access = useHrSiteAuthorization();
  const { user } = useAuth();
  return useQuery({
    queryKey: [
      "hr-sedi-persone",
      companyId,
      user?.id,
      access.revision,
      access.scoped,
    ],
    enabled: !!companyId && access.people,
    queryFn: async ({ signal }) => {
      if (access.scoped)
        return (await fetchHrSitePeople(companyId!, signal)).map((p) => ({
          ...p,
          attivo: p.attivo === true,
        }));
      const people: HrSedePersona[] = [];
      for (let from = 0; ; from += 500) {
        const { data, error } = await supabase
          .from("hr_profili")
          .select("id, nome, cognome, mansione, sede_id, attivo")
          .eq("company_id", companyId!)
          .order("cognome")
          .order("id")
          .range(from, from + 499)
          .abortSignal(signal);
        if (error) throw error;
        people.push(...(data || []));
        if (!data || data.length < 500) break;
      }
      return people;
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

function assertGps(data: Partial<HrSede>) {
  const error = validateSedeGps(
    data.lat?.toString() || "",
    data.lng?.toString() || "",
    String(data.raggio_mt ?? 200),
  );
  if (error) throw new Error(error);
}

export function useHrSedi() {
  const companyId = useEffectiveCompanyId();
  const { user } = useAuth();
  const access = useHrSiteAuthorization();

  return useQuery({
    queryKey: ["hr-sedi", companyId, user?.id, access.revision],
    enabled: !!companyId && access.view,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("hr_sedi")
        .select("*")
        .eq("company_id", companyId!)
        .order("nome")
        .abortSignal(signal);
      if (error) throw error;
      return (data || []) as HrSede[];
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

export function useCreateHrSede() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  const access = useHrSiteAuthorization();

  return useMutation({
    mutationFn: async (data: Partial<HrSede>) => {
      if (!companyId) throw new Error("companyId required");
      assertGps(data);
      if (access.scoped) {
        await executeHrSiteCommand(companyId, "crea", null, sitePayload(data));
        return;
      }
      const { error } = await supabase.from("hr_sedi").insert({
        company_id: companyId,
        nome: data.nome || "",
        indirizzo: data.indirizzo ?? null,
        citta: data.citta ?? null,
        provincia: data.provincia ?? null,
        cap: data.cap ?? null,
        lat: data.lat ?? null,
        lng: data.lng ?? null,
        raggio_mt: data.raggio_mt ?? 200,
        attiva: data.attiva ?? true,
      } as any);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hr-sedi"] });
      qc.invalidateQueries({ queryKey: ["hr-site-references"] });
      qc.invalidateQueries({ queryKey: ["hr-regia-sedi"] });
      toast.success("Sede creata con successo");
    },
    onError: (e: any) => toast.error("Errore: " + e.message),
  });
}

export function useUpdateHrSede() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  const access = useHrSiteAuthorization();

  return useMutation({
    mutationFn: async ({ id, ...data }: Partial<HrSede> & { id: string }) => {
      if (!companyId) throw new Error("companyId required");
      // Other callers may update only the name/status. Validate GPS only when supplied.
      if ("lat" in data || "lng" in data || "raggio_mt" in data)
        assertGps(data);
      if (access.scoped) {
        await executeHrSiteCommand(
          companyId,
          "aggiorna",
          id,
          sitePayload(data),
        );
        return;
      }
      const { error } = await supabase
        .from("hr_sedi")
        .update({
          nome: data.nome,
          indirizzo: data.indirizzo,
          citta: data.citta,
          provincia: data.provincia,
          cap: data.cap,
          lat: data.lat,
          lng: data.lng,
          raggio_mt: data.raggio_mt,
          attiva: data.attiva,
        } as any)
        .eq("id", id)
        .eq("company_id", companyId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hr-sedi"] });
      qc.invalidateQueries({ queryKey: ["hr-site-references"] });
      qc.invalidateQueries({ queryKey: ["hr-regia-sedi"] });
      toast.success("Sede aggiornata");
    },
    onError: (e: any) => toast.error("Errore: " + e.message),
  });
}

export function useDeleteHrSede() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  const access = useHrSiteAuthorization();

  return useMutation({
    mutationFn: async (id: string) => {
      if (!companyId) throw new Error("companyId required");
      if (access.scoped) {
        await executeHrSiteCommand(companyId, "elimina", id);
        return;
      }

      const { count, error: countError } = await supabase
        .from("hr_profili")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("sede_id", id);

      if (countError) throw countError;
      if ((count ?? 0) > 0) {
        throw new Error(
          "Non puoi eliminare una sede assegnata a profili HR. Disattivala o sposta prima i profili.",
        );
      }

      const { error } = await supabase
        .from("hr_sedi")
        .delete()
        .eq("id", id)
        .eq("company_id", companyId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hr-sedi"] });
      qc.invalidateQueries({ queryKey: ["hr-site-references"] });
      qc.invalidateQueries({ queryKey: ["hr-regia-sedi"] });
      toast.success("Sede eliminata");
    },
    onError: (e: any) => toast.error("Errore: " + e.message),
  });
}

/**
 * Importa in hr_sedi le "Sedi aziendali" (tabella `sedi`, quella di
 * Impostazioni/commesse/marketing) che l'HR non vede: DUE anagrafiche
 * parallele, e chi creava la sede "di là" si sentiva dire dall'HR che
 * non esistevano sedi. Copia solo quelle attive non ancora presenti
 * (match per nome), raggio GPS default 200 m.
 */
export function useImportaSediAziendali() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  const access = useHrSiteAuthorization();

  return useMutation({
    mutationFn: async () => {
      if (!companyId) throw new Error("companyId required");
      if (access.scoped)
        return (await executeHrSiteCommand(companyId, "importa", null))
          .imported!;
      const [{ data: aziendali, error: e1 }, { data: esistenti, error: e2 }] =
        await Promise.all([
          supabase
            .from("sedi")
            .select("nome, indirizzo, citta, provincia, cap, lat, lng")
            .eq("company_id", companyId)
            .eq("attiva", true),
          supabase.from("hr_sedi").select("nome").eq("company_id", companyId),
        ]);
      if (e1) throw e1;
      if (e2) throw e2;

      const nomiEsistenti = new Set(
        (esistenti || []).map((s) => (s.nome || "").trim().toLowerCase()),
      );
      const daImportare = (aziendali || []).filter(
        (s) => s.nome && !nomiEsistenti.has(s.nome.trim().toLowerCase()),
      );
      if (daImportare.length === 0) return 0;

      const { error: insErr } = await supabase.from("hr_sedi").insert(
        daImportare.map((s) => ({
          company_id: companyId,
          nome: s.nome,
          indirizzo: s.indirizzo ?? null,
          citta: s.citta ?? null,
          provincia: s.provincia ?? null,
          cap: s.cap ?? null,
          lat: s.lat ?? null,
          lng: s.lng ?? null,
          raggio_mt: 200,
          attiva: true,
        })) as any,
      );
      if (insErr) throw insErr;
      return daImportare.length;
    },
    onSuccess: (n) => {
      qc.invalidateQueries({ queryKey: ["hr-sedi"] });
      qc.invalidateQueries({ queryKey: ["hr-site-references"] });
      qc.invalidateQueries({ queryKey: ["hr-regia-sedi"] });
      toast.success(
        n === 0
          ? "Nessuna sede nuova da importare"
          : `${n} sed${n === 1 ? "e importata" : "i importate"} dalle Sedi aziendali`,
      );
    },
    onError: (e: any) => toast.error("Errore import sedi: " + e.message),
  });
}

export function useAssignHrSitePeople() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      siteId,
      people,
    }: {
      siteId: string | null;
      people: HrSedePersona[];
    }) => {
      if (!companyId) throw new Error("companyId required");
      return assignHrSitePeople(
        companyId,
        siteId,
        people.map((p) => ({ id: p.id, previous_sede_id: p.sede_id })),
      );
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hr-sedi-persone"] });
      qc.invalidateQueries({ queryKey: ["hr-organigramma"] });
      toast.success("Assegnazione sede aggiornata");
    },
    onError: (e: Error) =>
      toast.error("Assegnazione non salvata", { description: e.message }),
  });
}
