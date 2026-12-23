/**
 * Adempimenti ricorrenti per un anno: lo studio sceglie i modelli (ritenute, CU, 770, INPS…) e i clienti, e trova le
 * scadenze nello scadenzario. Riapplicare non crea doppioni né tocca ciò che c'è già (chiave stabile per periodo).
 */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAzioneStudio, useScadenzarioStudio } from "@/hooks/accountant/useAreaStudio";
import type { ClienteStudio } from "@/lib/commercialista/clientiStudio";
import { MODELLI_ADEMPIMENTI, vociDaModelli } from "@/lib/commercialista/modelliAdempimenti";
import { ElencoClienti } from "./ElencoClienti";
import { Scelta } from "./comuni";

const BLOCCO = 500;

export function AdempimentiModello({ onChiudi, clienti, iniziali, oggi }: { onChiudi: () => void; clienti: ClienteStudio[]; iniziali: string[]; oggi: string }) {
  const annoOggi = Number(oggi.slice(0, 4));
  // A dicembre si prepara l'anno che arriva.
  const [anno, setAnno] = useState(oggi.slice(5, 7) === "12" ? annoOggi + 1 : annoOggi);
  const [modelli, setModelli] = useState<ReadonlySet<string>>(new Set());
  const [scelti, setScelti] = useState<ReadonlySet<string>>(new Set(iniziali));
  const [lavoro, setLavoro] = useState(false);
  const segna = useAzioneStudio("studio_segna_scadenze");
  // Ciò che lo studio ha già scritto quell'anno: non si rimanda, così stato, incaricato e note restano.
  const gia = useScadenzarioStudio(`${anno}-01-01`, `${anno}-12-31`);
  const esistenti = useMemo(() => new Set(gia.voci.filter((v) => v.id && v.chiave).map((v) => `${v.company_id}|${v.chiave}`)), [gia.voci]);
  const voci = useMemo(() => vociDaModelli([...scelti], [...modelli], anno, esistenti), [scelti, modelli, anno, esistenti]);
  const pronta = voci.length > 0 && !gia.isPending && !gia.isError && !lavoro;

  async function aggiungi() {
    setLavoro(true);
    let fatte = 0;
    try {
      for (let i = 0; i < voci.length; i += BLOCCO) {
        // `assegnata_a: null`: se ne occupa chi segue il cliente.
        await segna.mutateAsync({ p_voci: voci.slice(i, i + BLOCCO), p_cambi: { assegnata_a: null } });
        fatte += Math.min(BLOCCO, voci.length - i);
      }
      toast.success(fatte === 1 ? "Una scadenza aggiunta" : `${fatte} scadenze aggiunte`);
      onChiudi();
    } catch {
      if (fatte) toast.warning(`${fatte} scadenze aggiunte, le altre no: riprova, non si raddoppiano.`);
    } finally { setLavoro(false); }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !lavoro) onChiudi(); }}>
      <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Adempimenti dell’anno</DialogTitle>
          <DialogDescription>Scadenze dello studio, una per periodo e per cliente. Date ordinarie di legge spostate al primo giorno lavorativo: le proroghe si correggono sulla singola scadenza.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Cosa</legend>
            <label className="flex items-center gap-2 text-sm">Anno
              <Scelta aria-label="Anno degli adempimenti" value={anno} onChange={(e) => setAnno(Number(e.target.value))}>
                {[annoOggi - 1, annoOggi, annoOggi + 1].map((a) => <option key={a} value={a}>{a}</option>)}
              </Scelta>
            </label>
            {MODELLI_ADEMPIMENTI.map((m) => (
              <label key={m.codice} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={modelli.has(m.codice)}
                  onChange={(e) => setModelli((s) => { const n = new Set(s); if (e.target.checked) n.add(m.codice); else n.delete(m.codice); return n; })} />
                <span><span className="font-medium">{m.titolo}</span><span className="block text-xs text-muted-foreground">{m.descrizione}</span></span>
              </label>
            ))}
          </fieldset>
          <ElencoClienti clienti={clienti} scelti={scelti} onChange={setScelti} />
        </div>
        {gia.isError && <p role="alert" className="text-sm text-amber-800 dark:text-amber-300">Non riesco a leggere le scadenze già scritte: riprova tra poco per non toccarle.</p>}
        <DialogFooter className="gap-2">
          <Button variant="ghost" disabled={lavoro} onClick={onChiudi}>Annulla</Button>
          <Button disabled={!pronta} onClick={() => void aggiungi()}>
            {voci.length === 0 ? (modelli.size && scelti.size ? "Già tutte presenti" : "Aggiungi scadenze") : voci.length === 1 ? "Aggiungi una scadenza" : `Aggiungi ${voci.length} scadenze`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
