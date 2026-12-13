import { useEntityCustomFields } from "./useEntityCustomFields";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import { usePermissions } from "@/hooks/usePermissions";
import { refreshCrmContacts } from "@/lib/refreshCrmContacts";

function getErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    return String(error.message);
  }
  return "Errore durante il salvataggio";
}

export function useContactCustomFields(allowed = true, scope = "") {
  return useEntityCustomFields("contact", allowed, scope);
}

export function useOpportunityCustomFields() {
  return useEntityCustomFields("opportunity");
}

export function useContactFieldValues(contactId: string | null) {
  const {effectiveCompany, user, role, viewAsUserId} = useAuth();
  return useQuery({
    queryKey: [...queryKeys.customFields.contactValues(contactId), effectiveCompany?.id, user?.id, role, viewAsUserId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_contact_field_values")
        .select("*")
        .eq("contact_id", contactId!);
      if (error) throw error;
      return data;
    },
    enabled: !!effectiveCompany?.id && !!contactId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

export function useOpportunityFieldValues(opportunityId: string | null) {
  const {effectiveCompany, user, role, viewAsUserId} = useAuth();
  return useQuery({
    queryKey: [...queryKeys.customFields.opportunityValues(opportunityId), effectiveCompany?.id, user?.id, role, viewAsUserId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_opportunity_field_values")
        .select("*")
        .eq("opportunity_id", opportunityId!);
      if (error) throw error;
      return data;
    },
    enabled: !!effectiveCompany?.id && !!opportunityId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

export function useUpdateContact() {
  const queryClient = useQueryClient();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();

  return useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Record<string, unknown>) => {
      if (!companyId) throw new Error("Azienda non selezionata");
      if (permissions.isLoading || permissions.loadError || permissions.solaLettura || !permissions.canEditMarketingContacts) {
        throw new Error("Non hai i permessi per modificare contatti");
      }
      const { data: riga, error } = await supabase
        .from("marketing_contacts")
        .update({ ...data, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("company_id", companyId).select("id").single();
      if (error) throw error;
      if (!riga) throw new Error("Modifica del contatto non confermata.");
    },
    onSuccess: (_, { id }) => refreshCrmContacts(queryClient, companyId, id),
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  });
}

export function useUpsertContactFieldValues() {
  const queryClient = useQueryClient();
  const { effectiveCompany } = useAuth();

  return useMutation({
    mutationFn: async (values: { contact_id: string; field_id: string; value: string | null }[]) => {
      if (!values.length) return;

      // Batch: fetch all existing values in one query
      const contactId = values[0].contact_id;
      const fieldIds = values.map(v => v.field_id);
      const { data: existingRows } = await supabase
        .from("marketing_contact_field_values")
        .select("id, field_id")
        .eq("contact_id", contactId)
        .in("field_id", fieldIds);

      const existingMap = new Map((existingRows || []).map(r => [r.field_id, r.id]));

      const toUpdate = values.filter(v => existingMap.has(v.field_id));
      const toInsert = values.filter(v => !existingMap.has(v.field_id));

      // Batch update existing values
      const updatePromises = toUpdate.map(v =>
        supabase
          .from("marketing_contact_field_values")
          .update({ value: v.value })
          .eq("id", existingMap.get(v.field_id)!)
      );

      // Batch insert new values
      const insertPromise = toInsert.length > 0
        ? supabase.from("marketing_contact_field_values").insert(toInsert)
        : null;

      const results = await Promise.all([
        ...updatePromises,
        ...(insertPromise ? [insertPromise] : []),
      ]);

      for (const result of results) {
        if (result.error) throw result.error;
      }
    },
    onSuccess: (_, values) => refreshCrmContacts(queryClient, effectiveCompany?.id, values[0]?.contact_id),
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  });
}

export function useUpsertOpportunityFieldValues() {
  const queryClient = useQueryClient();
  const p = usePermissions();
  return useMutation({
    mutationFn: async (values: { opportunity_id: string; field_id: string; value: string | null }[]) => {
      if (!values.length) return;
      if (p.solaLettura || p.isLoading || p.loadError || !p.canEditMarketingOpportunities)
        throw new Error("Modifica dei campi non consentita");
      const {data, error} = await supabase.from("marketing_opportunity_field_values")
        .upsert(values, {onConflict:"opportunity_id,field_id"}).select("field_id");
      if (error) throw error;
      if (data?.length !== values.length) throw new Error("Salvataggio dei campi non confermato.");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.customFields.all });
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  });
}
