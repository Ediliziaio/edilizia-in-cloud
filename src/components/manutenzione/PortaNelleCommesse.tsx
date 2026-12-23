// src/components/manutenzione/PortaNelleCommesse.tsx
// In Assistenza → Manutenzioni, solo col tipo «Manutenzioni» acceso: le manutenzioni già registrate entrano
// nelle commesse. Prima si vedono i gruppi, fatti dal database con la stessa funzione che poi li crea.
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FolderInput, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { messaggioGenerale } from "@/hooks/useCommesseGenerali";
import { portaNelleCommesse, useAggiornaManutenzioniCommesse, useManutenzioniDaPortare } from "@/hooks/useManutenzioniNelleCommesse";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function PortaNelleCommesse({ attivo }: { attivo: boolean }) {
  const t = useT();
  const { data: ids = [] } = useManutenzioniDaPortare(attivo);
  const [aperto, setAperto] = useState(false);
  if (!attivo || (ids.length === 0 && !aperto)) return null;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2 text-sm">
        <span>{ids.length === 1 ? t("1 manutenzione non è ancora nelle commesse.") : t("{n} manutenzioni non sono ancora nelle commesse.", { n: ids.length })}</span>
        <Button size="sm" variant="outline" onClick={() => setAperto(true)}><FolderInput className="mr-1.5 h-4 w-4" aria-hidden="true" />{t("Porta nelle commesse")}</Button>
      </div>
      {aperto && <Anteprima ids={ids} onClose={() => setAperto(false)} />}
    </>
  );
}

function Anteprima({ ids: iniziali, onClose }: { ids: string[]; onClose: () => void }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany!.id;
  const aggiorna = useAggiornaManutenzioniCommesse();
  // Quelle viste all'apertura: una rilettura dell'elenco non deve cambiare ciò che si sta per confermare.
  const [ids] = useState(iniziali);
  const prova = useQuery({
    queryKey: ["porta-nelle-commesse-prova", companyId, ids],
    queryFn: () => portaNelleCommesse(companyId, ids, { prova: true }),
    staleTime: 0, gcTime: 0, retry: false,
    meta: { silent: true },
  });
  const porta = useMutation({
    mutationFn: () => portaNelleCommesse(companyId, ids),
    onSuccess: () => { aggiorna(); toast.success(t("Manutenzioni portate nelle commesse")); onClose(); },
    onError: (e) => toast.error(messaggioGenerale(e, "questa modifica")),
  });
  const gruppi = prova.data ?? [];

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !porta.isPending) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Porta nelle commesse")}</DialogTitle>
          <DialogDescription>{t("Ecco come verranno raccolte. Contratti, scadenze e interventi restano come sono, e ai clienti non parte nessun messaggio.")} {t("Nei costi entrano gli interventi ancora aperti e quelli nuovi.")}</DialogDescription>
        </DialogHeader>
        {prova.isPending ? (
          <div aria-busy="true" className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
        ) : prova.isError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
            {t(messaggioGenerale(prova.error, "questa modifica"))}
            <Button size="sm" variant="outline" onClick={() => void prova.refetch()}>{t("Riprova")}</Button>
          </div>
        ) : gruppi.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("Sono già tutte nelle commesse.")}</p>
        ) : (
          <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-lg border">
            {gruppi.map((g) => (
              <li key={g.macro_id} className="px-3 py-2">
                <p className="text-sm font-medium">{g.nome}{!g.nuova && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{t("c'è già")}</span>}</p>
                <ul className="mt-0.5 text-xs text-muted-foreground">
                  {g.cose.map((c) => <li key={c.impianto_id}>{[c.codice, c.nome, !g.cliente && c.cliente].filter(Boolean).join(" · ")}</li>)}
                </ul>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={porta.isPending} onClick={onClose}>{t("Annulla")}</Button>
          <Button disabled={porta.isPending || !gruppi.length} onClick={() => porta.mutate()}>
            {porta.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}{t("Porta dentro")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
