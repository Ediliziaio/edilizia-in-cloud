import type { ModuloCommessa } from "@/lib/moduli/convertiInCommessa";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { pagineArchivio } from "@/lib/computo/pagineArchivio";
import { MenuStatoCommerciale } from "@/components/moduli/MenuStatoCommerciale";
import { situazioneCommerciale, type Fase } from "@/lib/preventivi/faseCommerciale";

type Riga = { company_id: string; documento_id: string; computo_id: string | null; quote_id: string | null; fase: Fase };
type Db = { public: { Tables: { preventivi_fasi: {
  Row: Riga; Insert: Omit<Riga,"documento_id"> & Partial<Record<`${ModuloCommessa}_id`, string>>; Update: { fase: Fase }; Relationships: [];
} }; Views: Record<never, never>; Functions: Record<never, never> } };
const tabella = () => (supabase as unknown as SupabaseClient<Db>).from("preventivi_fasi");

export function useFasiCommerciali(companyId?: string | null, id?: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["preventivi-fasi", companyId, user?.id, id],
    enabled: !!companyId && !!user?.id,
    retry: false,
    queryFn: async () => {
      const righe = await pagineArchivio<Pick<Riga,"documento_id"|"fase">>((da,a) => {
        const q = tabella().select("documento_id,fase").eq("company_id",companyId!);
        if (id) q.eq("documento_id",id);
        return q.order("documento_id").range(da,a);
      });
      return new Map(righe.map(r => [r.documento_id,r.fase]));
    },
  });
}

/** Salva la fase scelta a mano (o torna all'automatico). La usano il menu dell'elenco e la testata del preventivatore. */
export function useSalvaFaseCommerciale({ companyId, id, computo = false, modulo, silenzioso = false }: {
  companyId: string; id: string; computo?: boolean; modulo?: ModuloCommessa;
  /** Chi salva dice da sé com'è andata: qui si avvisa solo dell'errore. */
  silenzioso?: boolean;
}) {
  const t = useT();
  const client = useQueryClient();
  const query = useFasiCommerciali(companyId,id);
  const corrente = query.data?.get(id);
  return useMutation({
    mutationFn: async (fase: Fase) => {
      const richiesta = corrente
        ? tabella().update({ fase }).eq("company_id",companyId).eq("documento_id",id).eq("fase",corrente)
        : tabella().insert({ company_id: companyId, computo_id: computo ? id : null, quote_id: computo || modulo ? null : id, ...(modulo ? { [modulo + "_id"]: id } : {}), fase });
      const { error } = await richiesta.select("fase").single();
      if (error) throw error;
    },
    onSettled: async (_,error) => {
      await client.invalidateQueries({queryKey:["preventivi-fasi",companyId]});
      if (error) toast.error(t("Stato non salvato. Controlla che il preventivo sia salvato e riprova."));
      else if (!silenzioso) toast.success(t("Stato commerciale aggiornato"));
    },
  });
}

export function FaseCommerciale({ companyId, id, computo = false, modulo, status, disabilitato, compatto }: {
  companyId: string; id: string; computo?: boolean; modulo?: ModuloCommessa; status: string; disabilitato?: boolean;
  /** Solo il menu, per la testata: senza riquadro né spiegazione. */
  compatto?: boolean;
}) {
  const t = useT();
  const query = useFasiCommerciali(companyId,id);
  const salva = useSalvaFaseCommerciale({ companyId, id, computo, modulo });
  const stato = situazioneCommerciale(status).stato_unif;
  if (!["bozza","in_corso"].includes(stato)) return null;
  const scelta = query.isError ? <button type="button" className="text-sm underline" onClick={() => void query.refetch()}>{t("Stato non disponibile. Riprova")}</button> :
      <MenuStatoCommerciale stato={stato} statoDocumento={status} fase={query.data?.get(id)} caricamento={!query.data || disabilitato}
        occupato={salva.isPending} onFase={(f) => salva.mutate(f)} className={compatto ? "max-md:hidden" : "max-md:h-11"} />;
  if (compatto) return scelta;
  return <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
    <div><h3 className="text-sm font-semibold">{t("Stato commerciale")}</h3>
      <p className="text-xs text-muted-foreground">{t("Registra anche le consegne a mano o via WhatsApp. Il cambio di stato non invia nulla al cliente.")}</p>
    </div>
    {scelta}
  </section>;
}
