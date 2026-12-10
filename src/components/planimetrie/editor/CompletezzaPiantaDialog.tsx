import { useMemo, useState } from "react";
import type { Planimetria } from "../../../../shared/planimetrie/modello";
import { completezzaProgetto, type ControlloDotazione } from "@/lib/planimetrie/completezzaProgetto";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const NOMI = { presente: "Presente", da_completare: "Da completare", da_verificare: "Da verificare", opzionale: "Se previsto" };
export function CompletezzaPiantaDialog({ documento, livelloId, propostaId, solaLettura, onChiudi, onVai }: {
  documento: Planimetria; livelloId: string; propostaId?: string; solaLettura: boolean; onChiudi: () => void;
  onVai: (r: ControlloDotazione) => void;
}) {
  const t = useT();
  const [opzionali, setOpzionali] = useState(false);
  const [soloAperti, setSoloAperti] = useState(true);
  const righe = useMemo(() => completezzaProgetto(documento, livelloId, propostaId), [documento, livelloId, propostaId]);
  const visibili = righe.filter(r => (opzionali || r.stato !== "opzionale") && (!soloAperti || r.stato !== "presente"));
  const ambienti = [...new Set(visibili.map(r => r.ambiente))];
  return <Dialog open onOpenChange={aperto => { if (!aperto) onChiudi(); }}><DialogContent className="max-w-2xl">
    <DialogHeader><DialogTitle>{t("Completezza del progetto")}</DialogTitle>
      <DialogDescription>{t("Controlli sulle dotazioni disegnate. Le scelte opzionali dipendono dal progetto e le verifiche tecniche richiedono i dati di rilievo.")}</DialogDescription>
    </DialogHeader>
    <div className="flex flex-wrap gap-4 text-sm">
      <label className="flex gap-2"><input type="checkbox" checked={soloAperti} onChange={e => setSoloAperti(e.target.checked)}/>{t("Solo controlli aperti")}</label>
      <label className="flex gap-2"><input type="checkbox" checked={opzionali} onChange={e => setOpzionali(e.target.checked)}/>{t("Mostra dotazioni opzionali")}</label>
    </div>
    <div className="max-h-[65dvh] space-y-4 overflow-auto">
      {!visibili.length && <p role="status">{t("Nessun controllo aperto nel filtro selezionato.")}</p>}
      {ambienti.map(ambiente => <section key={ambiente} className="space-y-2">
        <h3 className="font-semibold">{ambiente}</h3>
        {visibili.filter(r => r.ambiente === ambiente).map(r => <div className="flex items-start gap-3 rounded border p-3" key={r.id}>
          <div className="min-w-0 flex-1"><p className="text-sm font-medium">{t(r.nome)} · {t(NOMI[r.stato])}</p><p className="text-xs text-muted-foreground">{t(r.dettaglio)}</p></div>
          {r.azione && <Button size="sm" variant="outline" disabled={solaLettura} onClick={() => { onVai(r); onChiudi(); }}>{t(r.azione === "calcoli" ? "Apri calcoli" : r.azione === "rilievo" ? "Verifica misure" : r.azione === "impianti" ? "Apri impianti" : "Vai alla stanza")}</Button>}
        </div>)}
      </section>)}
    </div>
  </DialogContent></Dialog>;
}
