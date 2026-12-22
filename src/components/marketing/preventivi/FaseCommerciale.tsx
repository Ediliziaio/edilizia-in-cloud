import type { ModuloCommessa } from "@/lib/moduli/convertiInCommessa";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { pagineArchivio } from "@/lib/computo/pagineArchivio";
import { fasi, situazioneCommerciale, type Fase } from "@/lib/preventivi/faseCommerciale";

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
export function useSalvaFaseCommerciale({ companyId, id, computo = false, modulo }: { companyId: string; id: string; computo?: boolean; modulo?: ModuloCommessa }) {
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
      else toast.success(t("Stato commerciale aggiornato"));
    },
  });
}

export function FaseCommerciale({ companyId, id, computo = false, modulo, status, disabilitato, compatto = false }: {
  companyId: string; id: string; computo?: boolean; modulo?: ModuloCommessa; status: string; disabilitato?: boolean;
  /** Dentro un riquadro che ha già bordo e titolo (il popup dell'elenco). */
  compatto?: boolean;
}) {
  const t = useT();
  const query = useFasiCommerciali(companyId,id);
  const corrente = query.data?.get(id);
  const salva = useSalvaFaseCommerciale({ companyId, id, computo, modulo });
  const automatico = situazioneCommerciale(status);
  if (!["bozza","in_corso"].includes(automatico.stato_unif)) return null;
  const scelta = query.isError ? <button type="button" className="text-sm underline" onClick={() => void query.refetch()}>{t("Stato non disponibile. Riprova")}</button> :
      <select aria-label={t("Stato commerciale")} title={compatto ? t("Registra anche le consegne a mano o via WhatsApp. Il cambio di stato non invia nulla al cliente.") : undefined}
        className={compatto ? "h-9 max-w-full rounded-md border bg-background px-2 text-sm" : "min-h-11 max-w-full rounded-md border bg-background px-3 text-sm"}
        disabled={!query.data || salva.isPending || disabilitato}
        value={(corrente === "pronto" || corrente === "inviato") && automatico.fase ? "automatico" : corrente ?? "automatico"}
        onChange={e => salva.mutate(e.target.value as Fase)}>
        <option value="automatico">{t(automatico.fase ? "Inviato al cliente (automatico)" : "Bozza (automatico)")}</option>
        {Object.entries(fasi).map(([k,label]) => automatico.fase && (k==="pronto" || k==="inviato") ? null :
          <option key={k} value={k}>{t(label)}</option>)}
      </select>;
  // Nel popup dell'elenco: una riga sola, la spiegazione sta nel suggerimento del menu.
  if (compatto) return <label className="flex min-w-0 items-center gap-2 text-sm"><span className="shrink-0 text-muted-foreground">{t("Fase commerciale")}</span>{scelta}</label>;
  return <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
    <div><h3 className="text-sm font-semibold">{t("Stato commerciale")}</h3>
      <p className="text-xs text-muted-foreground">{t("Registra anche le consegne a mano o via WhatsApp. Il cambio di stato non invia nulla al cliente.")}</p>
    </div>
    {scelta}
  </section>;
}
