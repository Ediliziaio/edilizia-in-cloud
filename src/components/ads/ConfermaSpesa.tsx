/**
 * La conferma di tutto ciò che muove soldi nella Pubblicità (25/12/2026): avviare, fermare, approvare, creare la campagna su
 * Facebook. Dice sempre quanto può uscire dal conto e se la spesa parte adesso. Non calcola né invia budget: li mostra.
 */
import { Loader2 } from "lucide-react";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { spesaMassimaCent } from "@/lib/ads/numeriInserzioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { euroCent } from "./euroCent";

export type AzioneDiSpesa = "avvia" | "pausa" | "approva" | "crea";

export interface RichiestaSpesa {
  azione: AzioneDiSpesa;
  nome: string;
  budgetGiornoCent: number;
  /** Il conto da cui escono i soldi, se si sa. */
  conto?: string | null;
}

export function ConfermaSpesa({ richiesta, limiteMeseCent, inAttesa, onConferma, onChiudi }: {
  richiesta: RichiestaSpesa | null;
  limiteMeseCent?: number;
  inAttesa?: boolean;
  onConferma: () => void;
  onChiudi: () => void;
}) {
  const t = useT();
  if (!richiesta) return null;
  const { azione, nome, budgetGiornoCent, conto } = richiesta;
  const parole = {
    avvia: { titolo: t("Avviare «{nome}»?", { nome }), testo: t("Da questo momento Facebook mostra gli annunci e comincia a spendere."), si: t("Avvia e comincia a spendere") },
    pausa: { titolo: t("Mettere in pausa «{nome}»?", { nome }), testo: t("Gli annunci spariscono e la spesa si ferma. Puoi riavviarla quando vuoi."), si: t("Metti in pausa") },
    approva: { titolo: t("Approvare «{nome}»?", { nome }), testo: t("Dai l'ok a questo budget. La campagna non parte adesso: va ancora creata su Facebook e poi avviata."), si: t("Approva il budget") },
    crea: { titolo: t("Creare «{nome}» su Facebook?", { nome }), testo: t("La campagna nasce ferma: non spende niente finché non la avvii tu."), si: t("Crea, senza avviarla") },
  }[azione];
  const righe: [string, string][] = [];
  if (azione !== "pausa") {
    righe.push([t("Al giorno, in media"), budgetGiornoCent > 0 ? euroCent(budgetGiornoCent) : "—"]);
    righe.push([t("Al massimo in 30 giorni"), budgetGiornoCent > 0 ? euroCent(spesaMassimaCent(budgetGiornoCent)) : "—"]);
    if (limiteMeseCent) righe.push([t("Limite del mese per tutte le campagne"), euroCent(limiteMeseCent)]);
  }
  if (conto) righe.push([t("Conto pubblicitario"), conto]);
  return (
    <AlertDialog open onOpenChange={(si) => { if (!si && !inAttesa) onChiudi(); }}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{parole.titolo}</AlertDialogTitle>
          <AlertDialogDescription>{parole.testo}</AlertDialogDescription>
        </AlertDialogHeader>
        {righe.length > 0 && (
          <dl className="divide-y border-y text-sm">
            {righe.map(([nomeRiga, valore]) => (
              <div key={nomeRiga} className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-muted-foreground">{nomeRiga}</dt><dd className="text-right font-semibold tabular-nums">{valore}</dd>
              </div>
            ))}
          </dl>
        )}
        {azione !== "pausa" && budgetGiornoCent > 0 && (
          <p className="text-xs text-muted-foreground">{t("In un singolo giorno la spesa può superare la media; si compensa negli altri giorni. Le tasse sono a parte.")}</p>
        )}
        {azione !== "pausa" && budgetGiornoCent <= 0 && (
          <p className="text-xs font-semibold text-orange-800 dark:text-orange-300">{t("Il budget di questa campagna non si legge: controllalo prima di confermare.")}</p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={inAttesa}>{t("Annulla")}</AlertDialogCancel>
          {/* Un pulsante normale: quello del dialogo chiuderebbe prima dell'esito. */}
          <Button onClick={onConferma} disabled={inAttesa}>
            {inAttesa && <Loader2 aria-hidden="true" className="animate-spin" />}{parole.si}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
