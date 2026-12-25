/** Variazione percentuale in blocco sulle tariffe che si stanno guardando. */
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/formatters";
import { useSalvaManodopera } from "@/lib/prezzario/manodopera";
import { adegua, type RigaProvincia } from "@/lib/prezzario/manodoperaPerProvincia";
import { parseItalianNumber } from "@/lib/tariffe/prezziarioImport";

export function AdeguaDialog({ righe, anno, onChiudi }: { righe: RigaProvincia[]; anno: number; onChiudi: () => void }) {
  const [testo, setTesto] = useState("");
  const salva = useSalvaManodopera();
  const percento = parseItalianNumber(testo);
  const valida = percento !== null && percento !== 0 && Math.abs(percento) <= 50;
  const tariffe = righe.flatMap((r) => r.tariffe).filter((t) => t.costo_orario != null);
  const esempio = tariffe[0];
  const quante = righe.length === 1 ? "1 provincia" : `${righe.length} province`;
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !salva.isPending) onChiudi(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle>Adegua i costi {anno}</DialogTitle>
          <DialogDescription>
            Cambia {quante}, quelle che vedi ora nell'elenco. Nella fonte resta scritto che non è più il costo ufficiale.
          </DialogDescription>
        </DialogHeader>
        <form id="adegua-manodopera" className="space-y-1.5" onSubmit={(e) => {
          e.preventDefault();
          if (!valida) return;
          salva.mutate(adegua(tariffe, percento), {
            onSuccess: () => { toast.success(`Costi adeguati in ${quante}`); onChiudi(); },
            onError: (err: Error) => toast.error("Costi non adeguati", { description: err.message }),
          });
        }}>
          <Label htmlFor="md-percento">Variazione in percentuale</Label>
          <Input id="md-percento" inputMode="decimal" value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="3,2 oppure -1,5" autoFocus />
          <p className="min-h-5 text-sm text-muted-foreground" aria-live="polite">
            {testo.trim() && !valida ? "Scrivi un numero tra -50 e 50, diverso da zero."
              : valida && esempio ? `Esempio: ${formatCurrency(Number(esempio.costo_orario))} diventa ${formatCurrency(adegua([esempio], percento)[0].costo_orario!)}` : ""}
          </p>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={salva.isPending} onClick={onChiudi}>Annulla</Button>
          <Button type="submit" form="adegua-manodopera" disabled={!valida || tariffe.length === 0 || salva.isPending}>
            {salva.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Adegua {quante}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
