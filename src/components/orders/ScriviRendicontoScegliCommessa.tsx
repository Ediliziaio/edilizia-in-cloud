/**
 * «Scrivi rendiconto» dalla scheda Commesse → Rapportini → Rendiconti (29/11/2026, richiesta di Florin).
 *
 * Come «Scrivi rapportini»: si sceglie la commessa, poi il giorno (lo stesso giorno apre sempre lo stesso
 * rendiconto: se ci sono rapportini ne prende le voci), poi si apre lo stesso editor della commessa.
 * «Crea dai rapportini» passa da qui con la stessa prova della commessa; si apre dal menu «⋯» della testata.
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, NotebookPen, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CommessaCombobox } from "@/components/orders/CommessaCombobox";
import { RendicontoGiornalieroEditor } from "@/components/orders/RendicontoGiornalieroEditor";
import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { PILLOLA, PILLOLA_ATTIVA, PILLOLA_SPENTA, RIGA_PILLOLE } from "@/lib/ui/pillole";
import { usePermissions } from "@/hooks/usePermissions";
import { campoWorkDay } from "@/lib/campo/workDay";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { cn } from "@/lib/utils";
import { rendicontiDaRapportini, rendicontoDelGiorno, type EsitoDaRapportini } from "@/lib/rendiconti/rendicontiGiornalieri";

type Fase = "commessa" | "giorno" | null;

export function ScriviRendicontoScegliCommessa({ className, daRapportini, onDaRapportiniChange }: {
  className?: string;
  /** «Crea dai rapportini» aperto dal menu «⋯» della testata. */
  daRapportini: boolean;
  onDaRapportiniChange: (v: boolean) => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const { canEditOrders } = usePermissions();
  const [fase, setFase] = useState<Fase>(null);
  const [commessa, setCommessa] = useState<string | null>(null);
  const [giorno, setGiorno] = useState(() => campoWorkDay());
  const [aperto, setAperto] = useState<{ id: string; orderId: string; trasporti: boolean } | null>(null);
  /** Lavori o solo trasporti, come nella commessa: il foglio dei trasporti nasce con un viaggio pronto. */
  const [trasporti, setTrasporti] = useState(false);
  const [prova, setProva] = useState<{ orderId: string; esito: EsitoDaRapportini } | null>(null);

  const aggiorna = () => {
    void qc.invalidateQueries({ queryKey: ["rendiconti-azienda"] });
    void qc.invalidateQueries({ queryKey: ["rendiconti-giornalieri"] });
  };

  const apriGiorno = useMutation({
    mutationFn: () => rendicontoDelGiorno(commessa!, giorno).then((r) => ({ r, orderId: commessa! })),
    onSuccess: ({ r, orderId }) => {
      setFase(null);
      if (r.aggiunti > 0) toast.success(t("Prese le voci di {n} rapportini", { n: r.rapportini }));
      aggiorna();
      setAperto({ id: r.id, orderId, trasporti });
    },
    onError: (e) => toast.error(messaggioErrore(e, t("Rendiconto non aperto"))),
  });
  const calcola = useMutation({
    mutationFn: () => rendicontiDaRapportini(commessa!, true).then((esito) => ({ esito, orderId: commessa! })),
    onSuccess: ({ esito, orderId }) => { onDaRapportiniChange(false); setProva({ orderId, esito }); },
    onError: (e) => toast.error(messaggioErrore(e, t("Controllo non riuscito"))),
  });
  const crea = useMutation({
    mutationFn: () => rendicontiDaRapportini(prova!.orderId, false),
    onSuccess: (r) => {
      setProva(null);
      setCommessa(null);
      toast.success(r.creati.length === 1 ? t("1 rendiconto creato in bozza") : t("{n} rendiconti creati in bozza", { n: r.creati.length }));
      if (r.errori?.length) toast.error(t("{n} giorni non trasformati: {motivo}", { n: r.errori.length, motivo: r.errori[0].errore }));
      aggiorna();
    },
    onError: (e) => toast.error(messaggioErrore(e, t("Rendiconti non creati"))),
  });

  if (!canEditOrders) return null;
  const esito = prova?.esito;
  /** La scelta che decide tutto sta per prima: un foglio di soli trasporti è un altro documento. */
  const tipo = (
    <div className="space-y-1.5">
      <Label>{t("Che cosa scrivi")}</Label>
      <div role="group" aria-label={t("Che cosa scrivi")} className={RIGA_PILLOLE}>
        {([[false, t("Lavori")], [true, t("Solo trasporti")]] as const).map(([v, etichetta]) => (
          <button key={String(v)} type="button" aria-pressed={trasporti === v} onClick={() => setTrasporti(v)}
            className={cn(PILLOLA, trasporti === v ? PILLOLA_ATTIVA : PILLOLA_SPENTA)}>
            {v && <Truck className="mr-1 inline h-3 w-3" />}{etichetta}
          </button>
        ))}
      </div>
    </div>
  );
  const scelta = (
    <div className="space-y-1.5">
      <Label>{t("Commessa")}</Label>
      <CommessaCombobox value={commessa} onChange={setCommessa} nessunaLabel={t("Scegli la commessa")} ariaLabel={t("Scegli la commessa")} className="w-full" />
    </div>
  );

  return (
    <>
      <Button size="sm" className={cn(BOTTONE_NUOVO, className)} onClick={() => { setCommessa(null); setGiorno(campoWorkDay()); setTrasporti(false); setFase("commessa"); }}>
        <NotebookPen className="h-3.5 w-3.5" />{t("Scrivi rendiconto")}
      </Button>

      <Dialog open={fase !== null} onOpenChange={(o) => { if (!o) setFase(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{trasporti ? t("Scrivi rendiconto trasporti") : t("Scrivi rendiconto")}</DialogTitle>
            {fase === "giorno" && <DialogDescription>{trasporti
              ? t("Il foglio nasce con un viaggio da compilare. Se quel giorno ci sono rapportini, prende anche le loro voci.")
              : t("Se quel giorno ci sono rapportini, il rendiconto prende le loro voci.")}</DialogDescription>}
          </DialogHeader>
          {fase === "commessa" ? <div className="space-y-3">{tipo}{scelta}</div> : (
            <label className="grid gap-1 text-xs text-muted-foreground">{t("Giorno")}
              <Input type="date" aria-label={t("Giorno")} className="h-9 w-40" value={giorno} onChange={(e) => setGiorno(e.target.value)} />
            </label>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setFase(null)}>{t("Annulla")}</Button>
            {fase === "commessa"
              ? <Button disabled={!commessa} onClick={() => setFase("giorno")}>{t("Continua")}</Button>
              : <Button disabled={!giorno || apriGiorno.isPending} onClick={() => apriGiorno.mutate()}>
                {apriGiorno.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{t("Apri")}
              </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={daRapportini} onOpenChange={(o) => { if (!o) onDaRapportiniChange(false); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Crea dai rapportini")}</DialogTitle>
            <DialogDescription>{t("Scegli la commessa: prima ti dico cosa verrebbe creato, poi decidi.")}</DialogDescription>
          </DialogHeader>
          {scelta}
          <DialogFooter>
            <Button variant="outline" onClick={() => onDaRapportiniChange(false)}>{t("Annulla")}</Button>
            <Button disabled={!commessa || calcola.isPending} onClick={() => calcola.mutate()}>
              {calcola.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{t("Continua")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!prova} onOpenChange={(o) => { if (!o) setProva(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Crea dai rapportini")}</DialogTitle>
            <DialogDescription>
              {esito && (esito.da_creare > 0 || esito.da_aggiornare > 0)
                ? [
                    esito.da_creare === 1 ? t("Creo 1 rendiconto") : t("Creo {n} rendiconti, uno per giorno", { n: esito.da_creare }),
                    esito.da_aggiornare === 1 ? t("aggiorno 1 bozza.") : t("aggiorno {m} bozze.", { m: esito.da_aggiornare }),
                  ].join("; ")
                : t("Non c'è niente da creare.")}
            </DialogDescription>
          </DialogHeader>
          {esito && (
            <ul className="space-y-0.5 text-sm text-muted-foreground">
              <li>{t("Giorni con rapportini: {n}", { n: esito.giorni })}</li>
              <li>{t("Da creare: {n}", { n: esito.da_creare })}</li>
              <li>{t("Da aggiornare: {n}", { n: esito.da_aggiornare })}</li>
              <li>{t("Già fatti: {n}", { n: esito.gia_fatti })}</li>
            </ul>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => setProva(null)}>{t("Chiudi")}</Button>
            <Button type="button" size="sm" disabled={!esito || (esito.da_creare === 0 && esito.da_aggiornare === 0) || crea.isPending} onClick={() => crea.mutate()}>
              {crea.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{t("Crea")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {aperto && (
        <RendicontoGiornalieroEditor key={aperto.id} orderId={aperto.orderId} rendicontoId={aperto.id} puoModificare={canEditOrders}
          partiDaTrasporti={aperto.trasporti}
          onClose={() => { setAperto(null); aggiorna(); }} />
      )}
    </>
  );
}
