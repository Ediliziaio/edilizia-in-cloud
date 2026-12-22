// src/components/orders/CommessaInternaDialog.tsx
// Crea o modifica una commessa interna: un nome e, se vuoi, quanto pensi di spendere.
import { useId, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSalvaInterna } from "@/hooks/useCommessaInterna";
import { messaggioGenerale } from "@/hooks/useCommesseGenerali";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { leggiImporto } from "@/lib/controlloGestione/formatCG";

export function CommessaInternaDialog({ commessa, onClose, onSalvata }: {
  /** Senza: se ne crea una nuova. `budget` undefined: non si è riusciti a leggerlo, quindi non si tocca. */
  commessa?: { id: string; nome: string; budget: number | null | undefined; indirizzo: string };
  onClose: () => void;
  onSalvata?: (id: string) => void;
}) {
  const t = useT();
  const id = useId();
  const { canViewCosts } = usePermissions();
  const conBudget = canViewCosts && !(commessa && commessa.budget === undefined);
  const salva = useSalvaInterna();
  const [nome, setNome] = useState(commessa?.nome ?? "");
  const [testo, setTesto] = useState(commessa?.budget == null ? "" : String(commessa.budget).replace(".", ","));
  const [indirizzo, setIndirizzo] = useState(commessa?.indirizzo ?? "");
  const budget = testo.trim() === "" ? null : leggiImporto(testo);
  const sbagliato = testo.trim() !== "" && (budget === null || budget < 0);

  const invia = (e: FormEvent) => {
    e.preventDefault();
    if (!nome.trim() || sbagliato || salva.isPending) return;
    salva.mutate({ id: commessa?.id, nome, budget: conBudget ? budget : undefined, indirizzo: commessa ? indirizzo : undefined }, {
      onSuccess: (creata) => { toast.success(commessa ? t("Modifiche salvate") : t("Commessa interna creata")); onSalvata?.(creata); onClose(); },
      onError: (err) => toast.error(messaggioGenerale(err, "la commessa")),
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !salva.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={invia} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{commessa ? t("Modifica commessa interna") : t("Nuova commessa interna")}</DialogTitle>
            <DialogDescription>{t("Un lavoro per te: segui spese, ore e materiali. Resta fuori da venduto e margini dei clienti.")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-nome`}>{t("Nome del lavoro")}</Label>
            <Input id={`${id}-nome`} autoFocus maxLength={300} value={nome} onChange={(e) => setNome(e.target.value)} placeholder={t("Es. Rifacimento capannone")} />
          </div>
          {conBudget && (
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-budget`}>{t("Quanto pensi di spendere")} <span className="font-normal text-muted-foreground">{t("(facoltativo)")}</span></Label>
              <Input id={`${id}-budget`} inputMode="decimal" value={testo} onChange={(e) => setTesto(e.target.value)} aria-invalid={sbagliato} aria-describedby={sbagliato ? `${id}-errore` : undefined} placeholder="€" />
              {sbagliato && <p id={`${id}-errore`} role="alert" className="text-xs text-destructive">{t("Scrivi un importo valido.")}</p>}
            </div>
          )}
          {/* Alla creazione bastano nome e budget: il posto si scrive dopo, dalla scheda. */}
          {commessa && (
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-indirizzo`}>{t("Indirizzo del lavoro")} <span className="font-normal text-muted-foreground">{t("(facoltativo)")}</span></Label>
              <Input id={`${id}-indirizzo`} maxLength={300} value={indirizzo} onChange={(e) => setIndirizzo(e.target.value)} />
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={salva.isPending}>{t("Annulla")}</Button>
            <Button type="submit" disabled={!nome.trim() || sbagliato || salva.isPending}>
              {salva.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              {commessa ? t("Salva") : t("Crea commessa")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
