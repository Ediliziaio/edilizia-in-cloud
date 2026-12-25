/** Popup di una provincia: i quattro costi insieme, con la media italiana accanto. */
import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/formatters";
import { useEliminaManodopera, useSalvaManodopera } from "@/lib/prezzario/manodopera";
import { ANNO_MIN, annoMassimo, conId, COSTO_MAX, manodoperaPerProvincia, mediaCosto, QUALIFICHE } from "@/lib/prezzario/manodoperaPerProvincia";
import type { ManodoperaTariffa } from "@/lib/prezzario/tipi";
import { parseItalianNumber } from "@/lib/tariffe/prezziarioImport";

interface Props {
  tariffe: ManodoperaTariffa[];
  /** Vuota = si sceglie la provincia nel popup. */
  chiave: string;
  anno: number;
  onChiudi: () => void;
}

export function SchedaManodopera({ tariffe, chiave: chiaveIniziale, anno: annoIniziale, onChiudi }: Props) {
  const nuova = chiaveIniziale === "";
  const [chiave, setChiave] = useState(chiaveIniziale);
  const [annoTesto, setAnnoTesto] = useState(String(annoIniziale));
  const [scritti, setScritti] = useState<Record<string, string>>({});
  const [fonteScritta, setFonteScritta] = useState<string | null>(null);
  const [confermaElimina, setConfermaElimina] = useState(false);
  const salva = useSalvaManodopera();
  const elimina = useEliminaManodopera();

  const anno = Number(annoTesto);
  const righe = manodoperaPerProvincia(tariffe, anno);
  const riga = righe.find((r) => r.chiave === chiave);
  const esiste = !!riga && riga.tariffe.length > 0;
  const regioni = [...new Set(righe.map((r) => r.regione))];
  const fonte = fonteScritta ?? riga?.fonte ?? "";
  const occupato = salva.isPending || elimina.isPending;
  const errore = (titolo: string) => (e: Error) => toast.error(titolo, { description: e.message });

  function conferma() {
    if (!riga) return toast.error("Scegli la provincia.");
    if (!Number.isInteger(anno) || anno < ANNO_MIN || anno > annoMassimo()) return toast.error(`L'anno va da ${ANNO_MIN} a ${annoMassimo()}.`);
    if (!fonte.trim()) return toast.error("Scrivi da dove arrivano i costi.");
    const nuove = [];
    for (const q of QUALIFICHE) {
      const testo = scritti[q.id] ?? (riga.costi[q.id] == null ? "" : String(riga.costi[q.id]).replace(".", ","));
      const costo = parseItalianNumber(testo);
      if (costo === null || costo <= 0 || costo > COSTO_MAX) return toast.error(`${q.nome}: scrivi un costo tra 0 e ${COSTO_MAX} €, per esempio 32,50.`);
      nuove.push({ regione: riga.regione, provincia: riga.sigla, anno, qualifica: q.id, costo_orario: costo, fonte: fonte.trim() });
    }
    salva.mutate(conId(nuove, tariffe), {
      onSuccess: () => { toast.success(`${riga.nome}: costi ${anno} salvati`); onChiudi(); },
      onError: errore("Costi non salvati"),
    });
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !occupato) onChiudi(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader className="text-left">
          <DialogTitle>{nuova ? "Aggiungi costi" : riga?.nome}</DialogTitle>
          <DialogDescription>{nuova ? "Un costo orario per ogni qualifica, preso da una tabella ufficiale." : `${riga?.regione} · costi orari ${anno}`}</DialogDescription>
        </DialogHeader>
        <form id="costi-manodopera" className="space-y-5" onSubmit={(e) => { e.preventDefault(); conferma(); }}>
          {nuova && (
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
              <div className="space-y-1.5">
                <Label htmlFor="md-provincia">Provincia</Label>
                <select id="md-provincia" value={chiave} onChange={(e) => { setChiave(e.target.value); setScritti({}); setFonteScritta(null); }} className="h-10 w-full rounded-md border bg-background px-2 text-sm">
                  <option value="" disabled>Scegli la provincia</option>
                  {regioni.map((reg) => (
                    <optgroup key={reg} label={reg}>
                      {righe.filter((r) => r.regione === reg).map((r) => <option key={r.chiave} value={r.chiave}>{r.nome}</option>)}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="md-anno">Anno</Label>
                <Input id="md-anno" inputMode="numeric" value={annoTesto} onChange={(e) => setAnnoTesto(e.target.value)} />
              </div>
              {esiste && <p className="text-sm text-orange-800 dark:text-orange-300 sm:col-span-2">{riga.nome} ha già i costi {anno}: salvando li aggiorni.</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {QUALIFICHE.map((q) => {
              const media = mediaCosto(righe, q.id);
              return (
                <div key={q.id} className="space-y-1.5">
                  <Label htmlFor={`md-${q.id}`}>{q.breve}</Label>
                  <div className="relative">
                    <Input id={`md-${q.id}`} inputMode="decimal" className="pr-10 text-right font-semibold tabular-nums"
                      value={scritti[q.id] ?? (riga?.costi[q.id] == null ? "" : riga.costi[q.id]!.toFixed(2).replace(".", ","))}
                      onChange={(e) => setScritti((p) => ({ ...p, [q.id]: e.target.value }))} />
                    <span aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">€/h</span>
                  </div>
                  {media !== null && <p className="text-right text-xs tabular-nums text-muted-foreground">Italia {formatCurrency(media)}</p>}
                </div>
              );
            })}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="md-fonte">Fonte</Label>
            <Input id="md-fonte" value={fonte} onChange={(e) => setFonteScritta(e.target.value)} placeholder="Per esempio: Ministero del Lavoro, decreto e data" />
          </div>
        </form>
        <DialogFooter>
          {!nuova && esiste && (
            <Button type="button" variant="ghost" className="text-destructive hover:text-destructive sm:mr-auto" disabled={occupato} onClick={() => setConfermaElimina(true)}>
              <Trash2 className="mr-1.5 h-4 w-4" /> Elimina
            </Button>
          )}
          <Button type="button" variant="outline" disabled={occupato} onClick={onChiudi}>Annulla</Button>
          <Button type="submit" form="costi-manodopera" disabled={occupato}>
            {salva.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Salva
          </Button>
        </DialogFooter>

        <AlertDialog open={confermaElimina} onOpenChange={setConfermaElimina}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Eliminare i costi {anno} di {riga?.nome}?</AlertDialogTitle>
              <AlertDialogDescription>Spariscono tutte le qualifiche di quell'anno. Per riaverle vanno riscritte o reimportate.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Annulla</AlertDialogCancel>
              <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => elimina.mutate(riga?.tariffe.map((t) => t.id) ?? [], {
                  onSuccess: () => { toast.success(`${riga?.nome}: costi ${anno} eliminati`); onChiudi(); },
                  onError: errore("Costi non eliminati"),
                })}>
                Elimina
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
