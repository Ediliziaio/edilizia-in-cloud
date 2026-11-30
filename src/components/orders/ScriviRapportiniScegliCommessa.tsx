/**
 * «Scrivi rapportini» dalla scheda Commesse → Rapportini (25/11/2026, richiesta di Florin).
 *
 * Dentro la commessa il bottone c'era già (RapportiniUfficio); dall'elenco di tutti i rapportini no,
 * e per scriverne uno bisognava aprire la commessa. Qui si sceglie prima la commessa, poi si apre la
 * stessa finestra della commessa: il rapportino finisce lì, entra da approvare e compare nell'elenco
 * (RapportiniUfficio invalida le liste dei rapportini al salvataggio).
 */
import { useState } from "react";
import { Hammer, NotebookPen, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { CommessaCombobox } from "@/components/orders/CommessaCombobox";
import { RapportiniUfficio } from "@/components/orders/RapportiniUfficio";
import type { TipoRapportinoUfficio } from "@/lib/campo/rapportiniUfficio";
import { usePermissions } from "@/hooks/usePermissions";
import { PILLOLA, PILLOLA_ATTIVA, PILLOLA_SPENTA, RIGA_PILLOLE } from "@/lib/ui/pillole";
import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function ScriviRapportiniScegliCommessa({ className }: { className?: string }) {
  const t = useT();
  const { canViewCosts } = usePermissions();
  const [scelta, setScelta] = useState(false);
  /** La scelta che decide tutto sta per prima, come nel rendiconto: lavori o solo trasporti. */
  const [tipo, setTipo] = useState<TipoRapportinoUfficio>("lavori");
  const [commessa, setCommessa] = useState<string | null>(null);
  const [scrivi, setScrivi] = useState(false);

  const apri = () => { setCommessa(null); setTipo("lavori"); setScelta(true); };
  const continua = () => {
    if (!commessa) return;
    setScelta(false);
    setScrivi(true);
  };

  return (
    <>
      <Button size="sm" className={cn(BOTTONE_NUOVO, className)} onClick={apri}>
        <NotebookPen className="h-3.5 w-3.5" />{t("Scrivi rapportini")}
      </Button>
      <Dialog open={scelta} onOpenChange={setScelta}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Scrivi rapportini")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>{t("Che cosa scrivi")}</Label>
            <div role="radiogroup" aria-label={t("Tipo di rapportino")} className={RIGA_PILLOLE}>
              {([
                { v: "lavori" as const, icona: Hammer, etichetta: t("Lavori"), nome: t("Rapportino lavori"), sotto: t("Lavori, ore, mezzi e materiali della giornata") },
                { v: "trasporti" as const, icona: Truck, etichetta: t("Solo trasporti"), nome: t("Rapportino trasporti"),
                  sotto: canViewCosts ? t("Ogni giorno un viaggio: carico, scarico, mezzo, DDT, km") : t("Serve il permesso Costi o Acquisti") },
              ]).map(({ v, icona: Icona, etichetta, nome, sotto }) => (
                <button key={v} type="button" role="radio" aria-checked={tipo === v} aria-label={nome} title={sotto}
                  disabled={v === "trasporti" && !canViewCosts} onClick={() => setTipo(v)}
                  className={cn(PILLOLA, "disabled:cursor-not-allowed disabled:opacity-60", tipo === v ? PILLOLA_ATTIVA : PILLOLA_SPENTA)}>
                  <Icona className="mr-1 inline h-3 w-3" />{etichetta}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {tipo === "trasporti"
                ? t("Ogni giorno un viaggio: carico, scarico, mezzo, DDT, km")
                : t("Lavori, ore, mezzi e materiali della giornata")}
              {!canViewCosts && tipo !== "trasporti" && <span className="ml-1 text-amber-700">{t("I trasporti servono il permesso Costi o Acquisti.")}</span>}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>{t("Commessa")}</Label>
            <CommessaCombobox value={commessa} onChange={setCommessa} nessunaLabel={t("Scegli la commessa")} ariaLabel={t("Scegli la commessa")} className="w-full" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setScelta(false)}>{t("Annulla")}</Button>
            <Button disabled={!commessa} onClick={continua}>{t("Continua")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* La finestra della commessa, col suo bottone nascosto: si apre da qui. */}
      {commessa && (
        <RapportiniUfficio
          key={`${commessa}-${tipo}`}
          orderId={commessa}
          tipo={tipo}
          nascondiScelta
          className="hidden"
          aperta={scrivi}
          onApertaChange={(v) => { setScrivi(v); if (!v) setCommessa(null); }}
        />
      )}
    </>
  );
}
