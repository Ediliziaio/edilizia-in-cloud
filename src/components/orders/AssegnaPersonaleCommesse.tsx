/**
 * «Assegna personale» dalle righe scelte in Commesse (29/12/2026). Prima si poteva solo da
 * Programmazione → Incarichi: chi aveva già le commesse davanti non sapeva dove andare.
 *
 * L'elenco dei cantieri aperti lo dà il server: è lui a sapere quali commesse sono aperte e accessibili,
 * e rifiuta tutto se ne riceve una chiusa. Le scelte che non ci sono restano fuori, e lo si dice.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PannelloIncarichi } from "@/components/programmazione/PannelloIncarichi";
import { erroreIncarichi, leggiTuttiICantieri, useAssegnazioniCantieri } from "@/hooks/useAssegnazioniCantieri";
import { FILTRI_CANTIERI, type CantiereOperativo } from "@/lib/programmazione/assegnazioni";

export default function AssegnaPersonaleCommesse({ commesse, onChiudi }: { commesse: string[]; onChiudi: () => void }) {
  const { companyId, esegui } = useAssegnazioniCantieri(FILTRI_CANTIERI, 0, false);
  const cantieri = useQuery({
    queryKey: ["programmazione-incarichi", companyId, "tutti-aperti"],
    enabled: !!companyId,
    queryFn: ({ signal }) => leggiTuttiICantieri(companyId!, FILTRI_CANTIERI, signal),
    // Niente riletture a finestra aperta: chi sta scegliendo non deve perdere le scelte. L'anteprima la rifà il server.
    staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const [scelti, setScelti] = useState<CantiereOperativo[] | null>(null);
  const [cercaVuoti, setCercaVuoti] = useState(false);
  const senzaPersonale = async () => {
    if (!companyId || cercaVuoti) return;
    setCercaVuoti(true);
    try { setScelti((await leggiTuttiICantieri(companyId, { ...FILTRI_CANTIERI, solo: "senza_personale" })).cantieri); }
    catch (e) { toast.error(erroreIncarichi(e)); }
    finally { setCercaVuoti(false); }
  };
  if (!cantieri.data) {
    return (
      <Dialog open onOpenChange={(v) => { if (!v) onChiudi(); }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>Assegna personale</DialogTitle><DialogDescription>Seleziona i cantieri e le persone. Prima di salvare vedrai le modifiche previste.</DialogDescription></DialogHeader>
          {cantieri.isError
            ? <div role="alert" className="text-sm"><p>{erroreIncarichi(cantieri.error)}</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void cantieri.refetch()}>Riprova</Button></div>
            : <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Caricamento cantieri…</p>}
        </DialogContent>
      </Dialog>
    );
  }
  const richieste = new Set(commesse);
  const aperte = cantieri.data.cantieri.filter((c) => richieste.has(c.id));
  const fuori = richieste.size - aperte.length;
  return (
    <PannelloIncarichi
      elenco={cantieri.data}
      cantieri={scelti ?? aperte}
      altriCantieri
      onSenzaPersonale={() => void senzaPersonale()}
      avviso={fuori === 0 ? null : fuori === 1
        ? "1 commessa scelta è chiusa o non accessibile: resta fuori."
        : `${fuori} commesse scelte sono chiuse o non accessibili: restano fuori.`}
      onSeleziona={setScelti}
      esegui={esegui.mutateAsync}
      occupato={esegui.isPending || cercaVuoti}
      onChiudi={onChiudi}
      onFatto={onChiudi}
    />
  );
}
