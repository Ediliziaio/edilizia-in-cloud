// Le giornate dimenticate entrano nella bozza che c'è già, che tiene il suo numero (22/12/2026).
import { useMemo, useState, type ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { euro } from "@/lib/clienti/schedaCliente";
import { messaggioErrore } from "@/lib/messaggioErrore";

// Funzioni nuove, non ancora nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface Giornata { giorno: string; righe: number; importo: number; senza_prezzo: number; bozze: number; codici: string[] }
interface SalInBozza { id: string; numero: number; periodo_dal: string; periodo_al: string; order_id: string | null }

const dataIt = (d: string): string => d.slice(0, 10).split("-").reverse().join("/");
/** Dal primo giorno del mese di inizio all'ultimo del mese di fine: la giornata che manca spesso è appena fuori dal periodo. */
export function mesiInteri(dal: string, al: string): { dal: string; al: string } {
  const [anno, mese] = al.split("-").map(Number);
  return { dal: `${dal.slice(0, 7)}-01`, al: `${al.slice(0, 7)}-${String(new Date(anno, mese, 0).getDate()).padStart(2, "0")}` };
}

export function AggiungiGiornateDialog({ sal, onChiudi }: { sal: SalInBozza; onChiudi: () => void }): ReactElement {
  const t = useT();
  const qc = useQueryClient();
  const [periodo, setPeriodo] = useState(() => mesiInteri(sal.periodo_dal, sal.periodo_al));
  const [scelte, setScelte] = useState<ReadonlySet<string>>(new Set());
  const valido = !!periodo.dal && !!periodo.al && periodo.dal <= periodo.al;
  const giornate = useQuery({
    queryKey: ["appalto-rendiconto", "aggiungibili", sal.id, periodo.dal, periodo.al],
    enabled: valido,
    staleTime: 0,
    queryFn: async (): Promise<Giornata[]> => {
      const { data, error } = await db.rpc("appalto_sal_giornate_aggiungibili", { p_id: sal.id, p_dal: periodo.dal, p_al: periodo.al });
      if (error) throw error;
      return ((data ?? []) as Giornata[]).map((g) => ({ ...g, importo: Number(g.importo) }));
    },
  });
  const elenco = useMemo(() => (valido ? giornate.data ?? [] : []), [giornate.data, valido]);
  const pronta = (g: Giornata): boolean => g.righe > 0 && g.senza_prezzo === 0;
  const prese = elenco.filter((g) => pronta(g) && scelte.has(g.giorno));
  const righe = prese.reduce((n, g) => n + g.righe, 0);
  const importo = Math.round(prese.reduce((n, g) => n + g.importo, 0) * 100) / 100;
  const cambia = (giorno: string, si: boolean): void => setScelte((prima) => {
    const dopo = new Set(prima);
    if (si) dopo.add(giorno); else dopo.delete(giorno);
    return dopo;
  });
  const aggiungi = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("appalto_sal_aggiungi_giornate", { p_id: sal.id, p_giorni: prese.map((g) => g.giorno), p_righe: righe, p_importo: importo });
      if (error) throw error;
    },
    onSuccess: () => {
      for (const chiave of ["appalto-sal", "appalto-rendiconto", "hr-commessa-ore"]) void qc.invalidateQueries({ queryKey: [chiave] });
      toast.success(t("Giornate aggiunte al rendiconto n. {numero}", { numero: sal.numero }));
      onChiudi();
    },
    onError: (e: unknown) => { toast.error(messaggioErrore(e, t("Riprova"))); void giornate.refetch(); },
  });
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !aggiungi.isPending) onChiudi(); }}>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Aggiungi giornate al rendiconto n. {numero}", { numero: sal.numero })}</DialogTitle>
          <DialogDescription>{t("Le giornate confermate e non ancora in un rendiconto. Il numero resta lo stesso.")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          <div><Label htmlFor="giornate-dal">{t("Dal")}</Label><Input id="giornate-dal" type="date" value={periodo.dal} max={periodo.al || undefined} onChange={(e) => setPeriodo({ ...periodo, dal: e.target.value })} /></div>
          <div><Label htmlFor="giornate-al">{t("Al")}</Label><Input id="giornate-al" type="date" value={periodo.al} min={periodo.dal || undefined} onChange={(e) => setPeriodo({ ...periodo, al: e.target.value })} /></div>
        </div>
        <div className="max-h-[45vh] divide-y overflow-y-auto rounded-md border text-sm">
          {valido && giornate.isLoading && <p className="flex items-center gap-2 p-3 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Cerco le giornate…")}</p>}
          {valido && giornate.isError && <p role="alert" className="p-3 text-red-700">{messaggioErrore(giornate.error, t("Riprova"))}</p>}
          {(!valido || (giornate.isSuccess && elenco.length === 0)) && <p className="p-3 text-muted-foreground">{t("Nessuna giornata da aggiungere in questo periodo.")}</p>}
          {elenco.map((g) => (
            <label key={g.giorno} className={`flex items-center gap-2.5 px-3 py-2 ${pronta(g) ? "cursor-pointer hover:bg-slate-50" : "text-muted-foreground"}`}>
              <Checkbox aria-label={dataIt(g.giorno)} disabled={!pronta(g) || aggiungi.isPending} checked={pronta(g) && scelte.has(g.giorno)} onCheckedChange={(v) => cambia(g.giorno, v === true)} />
              <span className="min-w-0 flex-1">
                <span className="font-medium tabular-nums">{dataIt(g.giorno)}</span>
                {!sal.order_id && <span className="ml-2 text-xs">{g.codici.join(", ")}</span>}
                <span className="block text-xs text-muted-foreground">
                  {g.righe === 0 ? t("Ancora da confermare") : g.righe === 1 ? t("1 riga") : t("{n} righe", { n: g.righe })}
                  {g.senza_prezzo > 0 && ` · ${t("Completa i prezzi")}`}
                  {g.righe > 0 && g.bozze > 0 && ` · ${t("{n} da confermare restano fuori", { n: g.bozze })}`}
                </span>
              </span>
              <span className="tabular-nums">{euro(g.importo, true)}</span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={aggiungi.isPending} onClick={onChiudi}>{t("Lascia stare")}</Button>
          <Button disabled={prese.length === 0 || giornate.isFetching || aggiungi.isPending} onClick={() => aggiungi.mutate()}>
            {aggiungi.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            {prese.length === 0 ? t("Aggiungi") : t("Aggiungi {importo}", { importo: euro(importo, true) })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
