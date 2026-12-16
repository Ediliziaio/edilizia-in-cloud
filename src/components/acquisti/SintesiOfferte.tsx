import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import type { RfqSupplier } from "@/hooks/useSupplierRfqs";
import type { confrontoOfferta, coperturaOfferta } from "@/lib/acquisti/confronto";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Props = {
  fornitori: Pick<RfqSupplier, "id" | "suppliers" | "status" | "giorni_consegna" | "aggancio_da_confermare" | "trasporto_tipo">[];
  confronti: Record<string, ReturnType<typeof confrontoOfferta>>;
  coperture: Record<string, ReturnType<typeof coperturaOfferta>>;
  numero: number;
  apri: (id:string)=>void;
};

export function SintesiOfferte({fornitori,confronti,coperture,numero,apri}:Props) {
  const t = useT();
  const [rapida, setRapida] = useState(false);
  const risposte = fornitori.filter(f=>f.status==="risposta");
  if (!risposte.length) return null;
  const valide = risposte.filter(f=>confronti[f.id].confrontabile);
  const minimo = Math.min(...valide.map(f=>confronti[f.id].totale!));
  const costo = (id:string)=>confronti[id].totale ?? Infinity;
  risposte.sort((a,b)=>{
    const priorita = Number(confronti[b.id].confrontabile)-Number(confronti[a.id].confrontabile);
    const giorni = (a.giorni_consegna ?? Infinity)-(b.giorni_consegna ?? Infinity);
    const prezzo = costo(a.id)-costo(b.id);
    return priorita || (rapida ? giorni || prezzo : prezzo || giorni) || 0;
  });
  return <section className="mb-4 overflow-hidden rounded-xl border" aria-label={t("Sintesi delle risposte")}>
    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-2 text-xs">
      <strong>{t("{n} su {tot} offerte confrontabili",{n:valide.length,tot:risposte.length})}</strong>
      {valide.length>1 && <UniformSelect aria-label={t("Ordina offerte")} className="rounded-md border bg-background px-2 py-1.5"
        value={rapida?"tempo":"costo"} onChange={e=>setRapida(e.target.value==="tempo")}>
        <option value="costo">{t("Prezzo più basso")}</option>
        <option value="tempo">{t("Consegna più rapida")}</option>
      </UniformSelect>}
    </div>
    <div className="divide-y">
      {risposte.map(f=>{
        const c = confronti[f.id], v = coperture[f.id];
        const note = [
          f.aggancio_da_confermare && t("Verifica abbinamento"),
          c.scaduta && t("Offerta scaduta"),
          !c.completa && t("{n} di {tot} voci quotate",{n:v.righeCoperte,tot:numero}),
          !c.trasportoNoto && t("Trasporto da definire"),
          !c.coerente && t("Controlla il totale"),
          c.totale!=null && c.totale<=0 && t("Importo da verificare"),
          !v.daRighe && c.totale!=null && t("Solo totale documento"),
          f.trasporto_tipo==="ritiro" && t("Ritiro a tuo carico"),
        ].filter(Boolean);
        return <button key={f.id} type="button" onClick={()=>apri(f.id)}
          className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-offset-[-3px]">
          <span className="break-words font-medium">{f.suppliers?.name || t("Fornitore")}</span>
          <span className="text-right font-semibold tabular-nums">{c.totale==null?"—":formatCurrency(c.totale)}</span>
          <span className="text-xs text-muted-foreground">{f.giorni_consegna==null?t("Consegna da definire"):
            f.giorni_consegna===0?t("Consegna in giornata"):
            f.giorni_consegna===1?t("Consegna in 1 giorno"):t("Consegna in {n} giorni",{n:f.giorni_consegna})}</span>
          <span className={"text-right text-xs "+(!c.confrontabile?"text-amber-800":c.totale===minimo?"text-emerald-800":"text-muted-foreground")}>
            {!c.confrontabile?t("Da verificare"):valide.length===1?t("Confrontabile"):
              c.totale===minimo?t("Prezzo minimo"):"+"+formatCurrency(c.totale!-minimo)}
          </span>
          {note.length>0 && <span className="col-span-2 mt-1 text-xs text-muted-foreground">{note.join(" · ")}</span>}
        </button>;
      })}
    </div>
  </section>;
}
