/**
 * Le dashboard del Cruscotto come le ha volute chi le usa: quali riquadri, in che ordine.
 *
 * Si salvano nella tabella delle dashboard, una riga per scheda con `icon = "standard:<scheda>"`:
 * stesse regole di accesso di quelle create a mano (personale o di tutta l'azienda) e nessuna
 * tabella in più. Vince la scelta personale, poi quella dell'azienda, poi il registro.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import { ICONA_STANDARD, leggiRigheStandard, type RigaStandard, type RigheStandard, type SceltaPannelli } from "@/lib/cruscotto/pannelli";
import type { IdScheda } from "@/lib/cruscotto/pannelli";
import { saveDashboard } from "@/lib/dashboardBuilder/api";

type Ambito = "personal" | "company";

const chiave = (companyId: string | null | undefined, userId: string | undefined) => ["cruscotti-pannelli", companyId ?? null, userId ?? null] as const;
/** La copia di questo computer: la pagina si apre già come la si era lasciata, senza spostarsi dopo. */
const copia = (companyId?: string | null, userId?: string) => `cruscotti-pannelli:${companyId ?? ""}:${userId ?? ""}`;
function leggiCopia(nome: string): RigheStandard | undefined {
  try {
    const testo = localStorage.getItem(nome);
    return testo ? (JSON.parse(testo) as RigheStandard) : undefined;
  } catch { return undefined; }
}
function scriviCopia(nome: string, righe: RigheStandard) {
  try { localStorage.setItem(nome, JSON.stringify(righe)); } catch { /* spazio pieno o vietato: si rilegge dal server */ }
}

export function usePannelliSalvati() {
  const { user } = useAuth();
  const companyId = useEffectiveCompanyId();
  const nome = copia(companyId, user?.id);
  return useQuery({
    queryKey: chiave(companyId, user?.id),
    enabled: !!companyId && !!user?.id,
    staleTime: 5 * 60 * 1000,
    placeholderData: () => leggiCopia(nome),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("dashboards" as never)
        .select("id, icon, scope, owner_id, updated_at, dashboard_versions(layout, is_current)")
        .eq("company_id", companyId!)
        .like("icon", `${ICONA_STANDARD}%`)
        .eq("dashboard_versions.is_current", true);
      if (error) throw error;
      const righe = leggiRigheStandard((data ?? []) as unknown as RigaStandard[], user!.id);
      scriviCopia(nome, righe);
      return righe;
    },
  });
}

/** La scelta che vale adesso per una scheda. */
export function useSceltaPannelli(scheda: IdScheda): SceltaPannelli | null {
  const { data } = usePannelliSalvati();
  return data?.[scheda]?.scelta ?? null;
}

/** Salva, o ripristina, la disposizione di una scheda. */
export function useSalvaPannelli(scheda: IdScheda, nomeScheda: string) {
  const { user } = useAuth();
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  const { data } = usePannelliSalvati();
  const riga = data?.[scheda];

  const rileggi = () => qc.invalidateQueries({ queryKey: chiave(companyId, user?.id) });
  const elimina = async (id: string) => {
    const { error } = await supabase.from("dashboards" as never).delete().eq("id", id);
    if (error) throw error;
  };

  const salva = useMutation({
    mutationFn: async ({ scelta, ambito }: { scelta: SceltaPannelli; ambito: Ambito }) => {
      await saveDashboard({
        dashboardId: (ambito === "personal" ? riga?.personale : riga?.azienda) ?? null,
        name: nomeScheda,
        scope: ambito,
        icon: `${ICONA_STANDARD}${scheda}`,
        layout: { widgets: [], globalFilters: { pannelli: scelta } } as never,
      });
      // La scelta per tutti deve valere anche per chi la fa: la sua personale lascia il posto.
      if (ambito === "company" && riga?.personale) await elimina(riga.personale);
    },
    onSuccess: rileggi,
  });

  const ripristina = useMutation({
    mutationFn: async (ambito: Ambito) => {
      if (riga?.personale) await elimina(riga.personale);
      if (ambito === "company" && riga?.azienda) await elimina(riga.azienda);
    },
    onSuccess: rileggi,
  });

  return { salva, ripristina, riga };
}
