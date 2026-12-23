/** Un'attività scritta dallo studio, per uno o più clienti, anche ripetuta. */
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAzioneStudio } from "@/hooks/accountant/useAreaStudio";
import type { ClienteStudio, CollegaStudio } from "@/lib/commercialista/clientiStudio";
import { ElencoClienti } from "./ElencoClienti";
import { Scelta } from "./comuni";

const RIPETI = [{ v: 1, t: "ogni mese" }, { v: 2, t: "ogni due mesi" }, { v: 3, t: "ogni tre mesi" }, { v: 6, t: "ogni sei mesi" }, { v: 12, t: "ogni anno" }];

export function NuovaAttivita({ onChiudi, clienti, colleghi, iniziali, data }: { onChiudi: () => void; clienti: ClienteStudio[]; colleghi: CollegaStudio[]; iniziali: string[]; data: string }) {
  const crea = useAzioneStudio("studio_crea_attivita");
  const [f, setF] = useState({ titolo: "", scadenza: data, assegnata: "", nota: "", ogni: 1, volte: 1 });
  const [scelti, setScelti] = useState<ReadonlySet<string>>(new Set(iniziali));
  const metti = (c: Partial<typeof f>) => setF((v) => ({ ...v, ...c }));
  const volte = Math.min(12, Math.max(1, Math.round(f.volte) || 1));
  const pronta = f.titolo.trim().length >= 2 && !!f.scadenza && scelti.size > 0;
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !crea.isPending) onChiudi(); }}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle>Nuova attività</DialogTitle><DialogDescription>Un lavoro dello studio con una data. I clienti non la vedono.</DialogDescription></DialogHeader>
        <form id="nuova-attivita" className="grid grid-cols-2 gap-3" onSubmit={(e) => {
          e.preventDefault();
          if (!pronta) return;
          crea.mutate({ p_aziende: [...scelti], p_titolo: f.titolo, p_scadenza: f.scadenza, p_assegnata_a: f.assegnata || null, p_nota: f.nota, p_ogni_mesi: f.ogni, p_volte: volte },
            { onSuccess: (n) => { toast.success(Number(n) === 1 ? "Attività aggiunta" : `${n} attività aggiunte`); onChiudi(); } });
        }}>
          <div className="col-span-2 space-y-1"><Label htmlFor="att-titolo">Cosa fare</Label><Input id="att-titolo" maxLength={200} value={f.titolo} onChange={(e) => metti({ titolo: e.target.value })} placeholder="Chiedere gli estratti conto" /></div>
          <div className="space-y-1"><Label htmlFor="att-data">Entro il</Label><Input id="att-data" type="date" value={f.scadenza} onChange={(e) => metti({ scadenza: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="att-chi">Se ne occupa</Label><Scelta id="att-chi" className="h-10 w-full" value={f.assegnata} onChange={(e) => metti({ assegnata: e.target.value })}><option value="">Chi segue il cliente</option>{colleghi.map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}</option>)}</Scelta></div>
          <div className="space-y-1"><Label htmlFor="att-volte">Quante volte</Label><Input id="att-volte" type="number" min={1} max={12} value={f.volte} onChange={(e) => metti({ volte: Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label htmlFor="att-ogni">Si ripete</Label><Scelta id="att-ogni" className="h-10 w-full" disabled={volte < 2} value={f.ogni} onChange={(e) => metti({ ogni: Number(e.target.value) })}>{RIPETI.map((r) => <option key={r.v} value={r.v}>{r.t}</option>)}</Scelta></div>
          <div className="col-span-2 space-y-1"><Label htmlFor="att-nota">Nota, se serve</Label><Input id="att-nota" maxLength={2000} value={f.nota} onChange={(e) => metti({ nota: e.target.value })} /></div>
          <div className="col-span-2"><ElencoClienti clienti={clienti} scelti={scelti} onChange={setScelti} /></div>
        </form>
        <DialogFooter className="gap-2">
          <Button variant="ghost" disabled={crea.isPending} onClick={onChiudi}>Annulla</Button>
          <Button type="submit" form="nuova-attivita" disabled={!pronta || crea.isPending}>{scelti.size * volte > 1 ? `Aggiungi ${scelti.size * volte} attività` : "Aggiungi attività"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
