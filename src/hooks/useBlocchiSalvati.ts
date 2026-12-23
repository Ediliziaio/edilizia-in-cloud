/**
 * Le quattro dashboard del Cruscotto come le ha volute chi le usa.
 *
 * Si salvano nella tabella delle dashboard, una riga per scheda con `icon = "standard:<scheda>"`:
 * stesse regole di accesso di quelle create (personale o di tutta l'azienda) e nessuna tabella in
 * più. Vince la mia, poi quella dell'azienda, poi quella di partenza.
 */
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import { blocchiStandard, disegnoStandard, ICONA_STANDARD, leggiRigheStandard, type Blocco, type RigaStandard } from "@/lib/cruscotto/blocchi";
import type { IdScheda } from "@/lib/cruscotto/pannelli";
import { SCHEDE } from "@/lib/cruscotto/schede";
import { saveDashboard } from "@/lib/dashboardBuilder/api";
import type { DashboardLayout } from "@/lib/dashboardBuilder/types";

export type AmbitoScheda = "personal" | "company";

/**
 * La copia di questo computer: la pagina si apre già come la si era lasciata, senza spostarsi dopo.
 * Si tengono le righe così come arrivano e si rileggono ogni volta: un riquadro che non esiste più
 * sparisce anche dalla copia.
 */
const copia = (companyId?: string | null, userId?: string) => `cruscotti-blocchi:${companyId ?? ""}:${userId ?? ""}`;
function leggiCopia(nome: string): RigaStandard[] | undefined {
  try {
    const righe: unknown = JSON.parse(localStorage.getItem(nome) ?? "null");
    return Array.isArray(righe) ? (righe as RigaStandard[]) : undefined;
  } catch { return undefined; }
}
function scriviCopia(nome: string, righe: RigaStandard[]) {
  try { localStorage.setItem(nome, JSON.stringify(righe)); } catch { /* spazio pieno o vietato: si rilegge dal server */ }
}

function useRigheStandard() {
  const { user } = useAuth();
  const companyId = useEffectiveCompanyId();
  const userId = user?.id;
  const chiave = useMemo(() => ["cruscotti-blocchi", companyId ?? null, userId ?? null] as const, [companyId, userId]);
  const { data } = useQuery({
    queryKey: chiave,
    enabled: !!companyId && !!userId,
    staleTime: 5 * 60 * 1000,
    placeholderData: () => leggiCopia(copia(companyId, userId)),
    queryFn: async () => {
      const { data: lette, error } = await supabase
        .from("dashboards" as never)
        .select("id, icon, scope, owner_id, updated_at, dashboard_versions(layout, is_current)")
        .eq("company_id", companyId!)
        .like("icon", `${ICONA_STANDARD}%`)
        .eq("dashboard_versions.is_current", true);
      if (error) throw error;
      const righe = (lette ?? []) as unknown as RigaStandard[];
      scriviCopia(copia(companyId, userId), righe);
      return righe;
    },
  });
  const righe = useMemo(() => leggiRigheStandard(data ?? [], userId ?? ""), [data, userId]);
  return { righe, chiave };
}

/** I blocchi di una scheda come valgono adesso. */
export function useBlocchiSalvati(scheda: IdScheda): Blocco[] {
  const { righe } = useRigheStandard();
  const salvati = righe[scheda]?.blocchi;
  return useMemo(() => salvati ?? blocchiStandard(scheda), [salvati, scheda]);
}

/** Salva, o riporta com'era, la disposizione di una scheda. */
export function useSalvaScheda(scheda: IdScheda) {
  const { righe, chiave } = useRigheStandard();
  const qc = useQueryClient();
  const riga = righe[scheda];
  const rileggi = () => qc.invalidateQueries({ queryKey: chiave });
  const elimina = async (id: string) => {
    const { error } = await supabase.from("dashboards" as never).delete().eq("id", id);
    if (error) throw error;
  };

  const salva = useMutation({
    mutationFn: async ({ blocchi, ambito }: { blocchi: readonly Blocco[]; ambito: AmbitoScheda }) => {
      await saveDashboard({
        dashboardId: (ambito === "personal" ? riga?.personale : riga?.azienda) ?? null,
        name: SCHEDE.find((s) => s.id === scheda)!.label,
        scope: ambito,
        icon: `${ICONA_STANDARD}${scheda}`,
        layout: disegnoStandard(scheda, blocchi) as unknown as DashboardLayout,
      });
      // Quella per tutti deve valere anche per chi la fa: la sua personale lascia il posto.
      if (ambito === "company" && riga?.personale) await elimina(riga.personale);
    },
    onSuccess: rileggi,
  });

  const ripristina = useMutation({
    mutationFn: async (ambito: AmbitoScheda) => {
      if (riga?.personale) await elimina(riga.personale);
      if (ambito === "company" && riga?.azienda) await elimina(riga.azienda);
    },
    onSuccess: rileggi,
  });

  return { salva, ripristina, riga };
}
