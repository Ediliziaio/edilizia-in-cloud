/**
 * I mezzi senza voce di listino, da sistemare tutti di fila (28/11/2026).
 *
 * Un mezzo senza `mezzi.tariffa_id` nei rendiconti nasce a prezzo zero: la riga esce «prezzo da
 * definire» e la conferma si blocca. Il legame si poteva fare solo dentro l'editor del rendiconto,
 * una riga alla volta, nel giorno che conteneva quel mezzo — e i mezzi scollegati erano 40 su 44
 * in Demo Azienda 2, 26 su 38 in Vulcano, 10 su 10 in Bonarrigo.
 *
 * Qui l'elenco arriva in una chiamata sola, con già accanto le voci che somigliano al nome del
 * mezzo; chi non trova la sua apre la tendina di tutte le voci di nolo. Si collega una volta e da
 * lì in avanti il prezzo arriva da sé, in ogni rendiconto e in ogni rapportino.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Tag } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { formatCurrency } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { mezziSenzaVoce, mezzoCollegaVoce, vociNoloAzienda } from "@/lib/rendiconti/rendicontiGiornalieri";

export function MezziSenzaVoceListino({ companyId, puoModificare }: { companyId: string; puoModificare: boolean }) {
  const tr = useT();
  const qc = useQueryClient();
  const [aperto, setAperto] = useState(false);
  const elenco = useQuery({
    queryKey: ["mezzi-senza-voce", companyId],
    staleTime: 60_000,
    enabled: !!companyId && puoModificare,
    queryFn: () => mezziSenzaVoce(companyId),
  });
  // Tutte le voci di nolo: si leggono solo quando il pannello è aperto.
  const tutte = useQuery({
    queryKey: ["voci-nolo-azienda", companyId],
    staleTime: 5 * 60_000,
    enabled: aperto && !!companyId,
    queryFn: () => vociNoloAzienda(companyId),
  });
  const collega = useMutation({
    mutationFn: ({ mezzo, voce }: { mezzo: string; voce: string; nome: string }) => mezzoCollegaVoce(mezzo, voce),
    onSuccess: (_d, v) => {
      toast.success(tr("{nome}: prezzo dal listino", { nome: v.nome }));
      void qc.invalidateQueries({ queryKey: ["mezzi-senza-voce", companyId] });
      void qc.invalidateQueries({ queryKey: ["mezzi"] });
    },
    onError: (e) => toast.error(messaggioErrore(e, tr("Mezzo non collegato"))),
  });

  const mezzi = elenco.data ?? [];
  if (!puoModificare || elenco.isLoading || mezzi.length === 0) return null;

  return (
    // Un bottone nella barra dei filtri, non una fascia sopra l'elenco (22/12/2026).
    <Dialog open={aperto} onOpenChange={setAperto}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs max-sm:h-9"
          title={tr("nei rendiconti nascono a prezzo zero")}>
          <Tag className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
          <span className="max-sm:sr-only">{tr("Senza prezzo")}</span>
          <span className="font-semibold tabular-nums text-orange-700">{mezzi.length}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {mezzi.length === 1
              ? tr("1 mezzo senza voce di listino")
              : tr("{n} mezzi senza voce di listino", { n: mezzi.length })}
          </DialogTitle>
          <DialogDescription>{tr("nei rendiconti nascono a prezzo zero")}</DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-lg border bg-white">
          {mezzi.map((m) => {
            const proposte = m.proposte ?? [];
            const viste = new Set(proposte.map((p) => p.listino_voce_id));
            const altre = (tutte.data ?? []).filter((v) => !viste.has(v.listino_voce_id));
            const etichetta = (d: string, prezzo: number | null, unita: string | null) =>
              `${d}${prezzo != null ? ` · ${formatCurrency(Number(prezzo))}/${unita ?? ""}` : ""}`;
            return (
              <li key={m.mezzo_id} className="flex flex-wrap items-center gap-2 px-2 py-1.5">
                <span className="min-w-[10rem] flex-1 truncate text-sm">
                  {m.nome}
                  {m.targa && <span className="ml-1.5 rounded border px-1 font-mono text-[11px] text-slate-600 dark:text-muted-foreground">{m.targa}</span>}
                </span>
                <OfficeSelect value="" label={tr("Voce di listino per {nome}", { nome: m.nome })}
                  className="h-8 min-w-[16rem] flex-1 text-xs"
                  placeholder={collega.isPending ? tr("Collego…") : tr("Scegli la voce del listino…")}
                  disabled={collega.isPending}
                  onValueChange={(voce) => { if (voce) collega.mutate({ mezzo: m.mezzo_id, voce, nome: m.nome }); }}
                  options={[
                    ...proposte.map((p) => ({
                      value: p.listino_voce_id,
                      label: etichetta(p.descrizione, p.prezzo, p.unita),
                      group: tr("Somigliano al nome"),
                    })),
                    ...altre.map((v) => ({
                      value: v.listino_voce_id,
                      label: etichetta(v.descrizione, v.prezzo, v.unita),
                      group: tr("Tutte le voci di nolo"),
                    })),
                  ]} />
                {proposte.length === 0 && !tutte.isLoading && altre.length === 0 && (
                  <span className="text-[11px] text-muted-foreground">{tr("Il listino non ha voci di nolo: creane una")}</span>
                )}
              </li>
            );
          })}
          {collega.isPending && <li className="px-2 py-1.5 text-xs text-muted-foreground"><Loader2 className="mr-1 inline h-3 w-3 animate-spin" />{tr("Collego…")}</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
