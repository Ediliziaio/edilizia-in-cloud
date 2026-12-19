import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useEntityCustomFields, useEntityFieldValues, useUpsertEntityFieldValues } from "./useEntityCustomFields";
import { regole, trova } from "@/lib/custom-fields/anagrafica";

export function useCampiProfilo(id: string, committente: boolean, contatto: string | undefined, cerca: string) {
  const { effectiveCompany, user, viewAsUserId, role } = useAuth();
  const p = usePermissions();
  const scope = JSON.stringify([user?.id, role, viewAsUserId, effectiveCompany?.id, p.isAdmin, p.onlyAssigned, p.solaLettura, p.canEditCustomers, p.canViewMarketingContacts]);
  const pronto = !!user?.id && !!effectiveCompany?.id && !p.loadError && !p.isLoading;
  const profilo = pronto && (p.isAdmin || p.canViewCustomers);
  const crm = profilo && !!contatto && (p.isAdmin || p.canViewMarketingContacts);
  const defs = useEntityCustomFields("customer", profilo, scope);
  const valori = useEntityFieldValues("customer", id, profilo && !!defs.data?.length, scope);
  const origine = useEntityCustomFields("contact", crm, scope);
  const lettura = useQuery({
    queryKey: ["marketing_contact_field_values", contatto, "profilo", scope, crm],
    enabled: crm && !!origine.data?.some(c => regole(c).mostraCRM),
    queryFn: async () => {
      const { data, error } = await supabase.from("marketing_contact_field_values")
        .select("field_id,value,marketing_contacts!inner(company_id)").eq("contact_id", contatto!)
        .eq("marketing_contacts.company_id", effectiveCompany!.id);
      if (error) throw error;
      return data;
    },
  });
  const scrivi = useUpsertEntityFieldValues();
  const carica = (dalCRM: boolean) => {
    const d = dalCRM ? origine : defs;
    const v = dalCRM ? lettura : valori;
    const abilitato = dalCRM ? crm : profilo;
    const errore = abilitato && (d.isError || v.isError);
    const campi = !abilitato || errore || v.isLoading ? [] : (d.data ?? []).flatMap(c => {
      const r = regole(c);
      if (dalCRM ? !r.mostraCRM : (r.soloAdmin && !p.isAdmin) || r.ambito === (committente ? "cliente" : "committente")) return [];
      const value = v.data?.find(x => x.field_id === c.id)?.value ?? "";
      return [{ ...c, value, gruppo: r.gruppo, visibile: trova(cerca, c.name, value, r.gruppo) }];
    });
    return { dalCRM, campi, errore, loading: abilitato && (d.isLoading || v.isLoading),
      riprova: () => { if (d.isError) void d.refetch(); if (v.isError) void v.refetch(); } };
  };
  return {
    scope, sezioni: [carica(false), carica(true)],
    salva: (field_id: string, value: string) => {
      if (!profilo || p.solaLettura || !(p.isAdmin || p.canEditCustomers)) throw new Error("Modifica non consentita");
      return scrivi.mutateAsync([{ entity_type: "customer", entity_id: id, field_id, value }]);
    },
  };
}
