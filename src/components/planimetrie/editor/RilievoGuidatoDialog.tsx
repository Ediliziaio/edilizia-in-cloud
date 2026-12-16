import { UniformSelect } from "@/components/ui/uniform-select";
import { useMemo, useState } from "react";
import type { Planimetria } from "../../../../shared/planimetrie/modello";
import { distanza } from "../../../../shared/planimetrie/geometria";
import { calibraDaRilievo } from "@/lib/planimetrie/calibrazioneTavola";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function RilievoGuidatoDialog({ documento, livelloId, onChiudi, onApplica }: {
  documento: Planimetria; livelloId: string; onChiudi: () => void; onApplica: (doc: Planimetria) => void;
}) {
  const t = useT();
  const livello = documento.livelli.find(l => l.id === livelloId)!;
  const muri = livello.fatto.muri.filter(m => m.stato !== "da_demolire");
  const [righe, setRighe] = useState(() => muri.slice(0, 2).map(m => ({ muroId: m.id, metri: "" })));
  const [errore, setErrore] = useState("");
  const risultato = useMemo(() => {
    if (righe.some(r => !r.metri.trim())) return null;
    try {
      return calibraDaRilievo(documento, livelloId, righe.map(r => ({ muroId: r.muroId, distanzaCm: Number(r.metri.replace(",", ".")) * 100 })));
    } catch (e) { return { errore: e instanceof Error ? e.message : "Misure non valide." }; }
  }, [documento, livelloId, righe]);
  const numero = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
  return <Dialog open onOpenChange={aperto => { if (!aperto) onChiudi(); }}><DialogContent className="max-w-xl">
    <DialogHeader><DialogTitle>{t("Rilievo guidato")}</DialogTitle>
      <DialogDescription>{t("Confronta due o tre lunghezze fra gli estremi delle pareti dello stato di fatto. La prima misura imposta la scala. Le altre la controllano, con uno scarto ammesso del 2% o di 1 cm.")}</DialogDescription>
    </DialogHeader>
    <div className="max-h-[65dvh] space-y-3 overflow-auto">
      {righe.map((r, i) => <fieldset className="grid grid-cols-[1fr_8rem] gap-2 rounded border p-2" key={i}>
        <legend className="px-1 text-sm font-medium">{t("Misura")} {i + 1}</legend>
        <label className="text-xs">{t("Parete misurata")}
          <UniformSelect className="mt-1 h-10 w-full rounded border bg-background px-2" value={r.muroId}
            onChange={e => setRighe(v => v.map((x,j) => j === i ? { ...x, muroId: e.target.value } : x))}>
            {muri.map((m,j) => <option value={m.id} key={m.id}>{t("Parete")} {j+1} · {numero(distanza(m.p1,m.p2)/100)} m</option>)}
          </UniformSelect>
        </label>
        <label className="text-xs">{t("Rilevata (m)")}<Input className="mt-1" aria-label={t("Misura rilevata {n}",{n:i+1})} inputMode="decimal" value={r.metri}
          onChange={e => setRighe(v => v.map((x,j) => j === i ? { ...x, metri: e.target.value } : x))}/></label>
      </fieldset>)}
      {righe.length < 3 && muri.length >= 3 && <Button size="sm" variant="outline" onClick={() => setRighe(v => [...v, { muroId: muri.find(m => !v.some(r => r.muroId === m.id))!.id, metri: "" }])}>{t("Aggiungi terza misura")}</Button>}
      {righe.length === 3 && <Button size="sm" variant="ghost" onClick={() => setRighe(v => v.slice(0, 2))}>{t("Rimuovi terza misura")}</Button>}
      {risultato && ("errore" in risultato ? <p role="alert" className="text-sm text-destructive">{t(risultato.errore)}</p> : <div className="space-y-2 rounded border p-3 text-sm" role="status">
        <p>{t("Fattore di scala")} × {numero(risultato.fattore)}</p>
        {risultato.confronti.map((c,i) => <p key={c.muroId} className={c.coerente ? "" : "font-medium text-amber-800"}>
          {t("Misura")} {i+1} · {numero(c.previstaCm/100)} m · {t("scarto")} {numero(c.scartoCm)} cm
        </p>)}
        {!risultato.documento && <p>{t("Le misure non concordano. Controlla i riferimenti o la deformazione della foto prima di applicare una scala unica.")}</p>}
        {risultato.documento && <p>{t("Si aggiornano il piano, le sue varianti e la tavola di riferimento. Le potenze degli impianti e i prodotti di catalogo richiedono le proprie verifiche.")}</p>}
      </div>)}
      {errore && <p role="alert">{errore}</p>}
    </div>
    <Button disabled={!risultato || "errore" in risultato || !risultato.documento} onClick={() => {
      if (risultato && !("errore" in risultato) && risultato.documento) {
        try { onApplica(risultato.documento); onChiudi(); } catch (e) { setErrore(e instanceof Error ? e.message : t("Applicazione non riuscita.")); }
      }
    }}>{t("Applica scala verificata")}</Button>
  </DialogContent></Dialog>;
}
