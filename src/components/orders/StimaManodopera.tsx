import { useMemo } from "react";
import { useCostoDaCedolini } from "@/hooks/useCostoDaCedolini";
import type { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { costoDaCedolini } from "@/lib/orders/costoDaCedolini";
import { residuoManodopera, stimaConPaghe } from "@/lib/orders/proiezioneManodopera";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";

type Props = {
  ordine: string; piano: ReturnType<typeof useCostoPrevistoCommessa>;
  ricavo: number; costi: number; budget: number | null; impegniExtra: number;
  sal: number | null; registrati: number | null; chiusa: boolean; verificato: boolean;
};

export function StimaManodopera({ordine,piano,ricavo,costi,budget,impegniExtra,sal,registrati,chiusa,verificato}: Props) {
  const t = useT();
  const {allAssignments,phases} = piano.fonti;
  const r = useMemo(() => residuoManodopera(allAssignments, phases, piano.pianiManodopera, chiusa),
    [allAssignments,phases,piano.pianiManodopera,chiusa]);
  const ids = r.persone.map(p => p.id);
  const dati = useCostoDaCedolini(ordine,ids,piano.riconciliaPaghe && r.fatte > 0);
  const confronto = useMemo(() => dati.data && !dati.isError && r.fatte > 0
    ? costoDaCedolini({persone:r.persone, ...dati.data}) : null,[dati.data,dati.isError,r]);
  if(!piano.riconciliaPaghe || (!r.previste && !r.fatte)) return null;
  if(r.fatte && dati.isPending) return <p role="status" className="text-xs">{t("Verifica dei cedolini…")}</p>;
  const differenza = confronto?.differenza ?? 0;
  const registrato = r.persone.reduce((s,p)=>s+(p.costo ?? 0),0);
  const s = stimaConPaghe({ricavo,costi,budget: verificato && !dati.isError ? budget : null,impegniExtra,
    budgetOperai:piano.previsto.manodopera,registrato,differenza,residuo:r});
  const ore = (n:number) => n.toLocaleString(intlCampo(),{maximumFractionDigits:2})+" h";
  const euro = (n:number|null) => n == null ? "—" : formatCurrency(n);
  const margineSal = verificato && sal != null && registrati != null && registrati >= registrato-0.005 && confronto?.oreCoperte
    ? sal-registrati-differenza : null;
  const mesi = new Map<string,{ore:number; costo:number; delta:number}>();
  for (const persona of confronto?.persone ?? []) for (const m of persona.mesi) {
    const tot = mesi.get(m.mese) ?? {ore:0,costo:0,delta:0};
    tot.ore += m.oreCommessa;
    const quota = m.coperto && m.costo != null ? m.costo : m.costoRegistrato;
    tot.costo += quota;
    tot.delta += quota - m.costoRegistrato;
    mesi.set(m.mese,tot);
  }
  const valori = [
    [t("Ore registrate"),ore(r.fatte)], [t("Ore residue stimate"),r.incompleto ? "—" : ore(r.residue)],
    [t("Manodopera maturata"),euro(s.maturato)], [t("Costo residuo"),r.incompleto ? "—" : euro(r.costoResiduo)],
    [t("Manodopera a fine lavori"),euro(s.aFine)], [t("Margine sul SAL con cedolini"),euro(margineSal)],
  ];
  return <details className="mt-1 rounded-lg border bg-background px-3 py-2 text-xs tabular-nums">
    <summary className="cursor-pointer font-medium">
      {t("Manodopera")} · {ore(confronto?.oreCoperte ?? 0)} {t("con cedolino")}
      {s.delta != null && s.delta > 0 && <strong className="ml-2 text-destructive">{t("Oltre budget di {importo}",{importo:euro(s.delta)})}</strong>}
      {s.margine != null ? <strong className="ml-2">{t("Margine stimato a fine lavori")} {euro(s.margine)} · {(100*s.margine/ricavo).toLocaleString(intlCampo(),{maximumFractionDigits:2})}%</strong>
        : <span className="ml-2 text-muted-foreground">{t("Stima parziale")}</span>}
    </summary>
    <dl className="my-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{valori.map(([k,v])=><div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="text-sm font-semibold">{v}</dd></div>)}</dl>
    {dati.isError && <p role="alert">{t("Cedolini non disponibili. Restano i costi registrati.")} <button type="button" className="underline" onClick={()=>void dati.refetch()}>{t("Riprova")}</button></p>}
    <p>{t("Costo registrato del personale")} {euro(registrato)} · {t("Rettifica da cedolini")} {euro(differenza)} · {ore(confronto?.oreScoperte ?? r.fatte)} {t("alla tariffa registrata")}</p>
    {confronto?.oreCoperte ? <p className="my-1 font-medium">{t("Costi e impegni con cedolini")} {euro(s.costiRiconciliati)} · {t("Effetto sul margine")} {euro(-differenza)}</p> : null}
    {mesi.size > 0 && <details className="my-2">
      <summary className="cursor-pointer text-primary">{t("Rapportini mese per mese")}</summary>
      <table className="mt-2 w-full text-right"><thead><tr><th className="text-left">{t("Mese")}</th><th>{t("Ore")}</th><th>{t("Costo")}</th><th>{t("Rettifica")}</th></tr></thead>
        <tbody>{[...mesi].sort(([a],[b])=>a.localeCompare(b)).map(([m,v])=><tr key={m} className="border-t"><th className="py-1 text-left">{m.split("-").reverse().join("/")}</th><td>{ore(v.ore)}</td><td>{euro(v.costo)}</td><td>{euro(v.delta)}</td></tr>)}</tbody>
      </table>
    </details>}
    <p className="mt-1 text-muted-foreground">{t("Le ore residue seguono il piano o il ritmo della lavorazione se superiore. Restano le tariffe pianificate. Per gli altri costi vale il maggiore tra budget e costi già sostenuti o impegnati. Importi senza IVA.")}</p>
    {s.margine == null && <p className="mt-1">{t("Verifica ore, budget e costi delle lavorazioni prima di usare la stima finale.")}</p>}
  </details>;
}
