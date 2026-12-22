/**
 * «Crea fattura» quando l'azienda fattura con un altro programma (22/12/2026). Prima il pulsante
 * spariva e al suo posto c'era una scritta: chi lo cercava non capiva perché non ci fosse.
 */
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function FatturazioneSpentaDialog({ open, onOpenChange, puoAttivare }: {
  open: boolean; onOpenChange: (aperto: boolean) => void;
  /** Solo un amministratore cambia il modo di fatturare dell'azienda. */
  puoAttivare: boolean;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("La fatturazione dal gestionale è spenta")}</DialogTitle>
          <DialogDescription>{t("L'azienda risulta fatturare con un altro programma. Per creare le fatture da qui, già compilate con rate e SAL, va attivata la fatturazione del gestionale.")}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{t("Le fatture già emesse si collegano alla rata da «Gestisci».")}{!puoAttivare && <> {t("Chiedi a un amministratore di attivarla.")}</>}</p>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("Chiudi")}</Button>
          {puoAttivare && <Button asChild><Link to="/azienda/impostazioni/fatturazione">{t("Attiva la fatturazione")}</Link></Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
