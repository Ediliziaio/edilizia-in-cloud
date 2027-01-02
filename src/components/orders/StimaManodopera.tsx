import { useAffidabilitaConto } from "@/hooks/useAffidabilitaConto";
import { margineDaVerificare } from "./margineDaVerificare";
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
  baseContratto?: boolean; sal: number | null; registrati: number | null; chiusa: boolean; verificato: boolean;
};

export function ManodoperaConto({merce, ...props}: Props & {merce: Parameters<typeof margineDaVerificare>[0]}) {
  const controlli = useAffidabilitaConto(props.ordine);
  return <StimaManodopera {...props} verificato={props.verificato && !margineDaVerificare(merce, controlli)}
    budget={controlli.esito?.controlli.some(c => c.codice === "lavorazioni_senza_previsto") ? null : props.budget} />;
}

export function StimaManodopera({ordine,piano,ricavo,costi,budget,impegniExtra,sal,baseContratto,registrati,chiusa,verificato}: Props) {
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
  const coperte = confronto?.oreCoperte ?? 0;
  const scoperte = confronto?.oreScoperte ?? r.fatte;
  if (chiusa && !coperte && !dati.isError) return null;
  const effetto = -differenza;
  const segno = (n: number) => (n > 0 ? "+" : "") + euro(n || 0);
  const mese = new Intl.DateTimeFormat(intlCampo(), {month:"long",year:"numeric",timeZone:"UTC"});
  const valori: [string,string][] = [];
  if (coperte) {
    valori.push([t("Costo registrato"),euro(registrato)], [t("Manodopera maturata"),euro(s.maturato)]);
    if (margineSal != null) valori.push([baseContratto ? t("Margine stimato")+" · "+t("Contratto fatturato") : t("Margine sul SAL con cedolini"),euro(margineSal)]);
  }
  if (!chiusa && !r.incompleto && r.residue > 0) {
    valori.push([t("Ore residue stimate"),ore(r.residue)], [t("Costo residuo"),euro(r.costoResiduo)]);
    if (s.aFine != null) valori.push([t("Manodopera a fine lavori"),euro(s.aFine)]);
  }
  return <section aria-label={t("Cedolini")} className="mb-3 rounded-lg border bg-background p-3 text-left text-xs tabular-nums">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>{coperte ? <>{t("Cedolini")} · {ore(coperte)}</> : t("Manodopera")}</strong>
      {coperte > 0 && <strong className={effetto < 0 ? "text-destructive" : effetto > 0 ? "text-emerald-700 dark:text-emerald-400" : ""}>
        {t("Effetto sul margine")} {segno(effetto)}
      </strong>}
    </div>
    {scoperte > 0 && <p className="mt-1 text-muted-foreground">{ore(scoperte)} {t("alla tariffa registrata")}</p>}
    {dati.isError && <p role="alert">{t("Cedolini non disponibili. Restano i costi registrati.")} <button type="button" className="underline" onClick={()=>void dati.refetch()}>{t("Riprova")}</button></p>}
    {valori.length > 0 && <dl className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2">
      {valori.map(([k,v])=><div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="text-sm font-semibold">{v}</dd></div>)}
    </dl>}
    {!chiusa && <div className="mt-2 flex flex-wrap gap-2">
      {s.delta != null && s.delta > 0 && <strong className="text-destructive">{t("Oltre budget di {importo}",{importo:euro(s.delta)})}</strong>}
      {s.margine != null ? <strong>{t("Margine stimato a fine lavori")} {euro(s.margine)} · {(100*s.margine/ricavo).toLocaleString(intlCampo(),{maximumFractionDigits:2})}%</strong>
        : <span className="text-muted-foreground">{t("Stima parziale")} · {t("Verifica ore, budget e costi delle lavorazioni prima di usare la stima finale.")}</span>}
    </div>}
    {coperte > 0 && mesi.size > 0 && <details className="mt-2">
      <summary className="cursor-pointer text-primary">{t("Rapportini mese per mese")}</summary>
      <div className="overflow-x-auto">
        <table className="mt-2 w-full whitespace-nowrap text-right">
          <thead><tr><th className="text-left">{t("Mese")}</th><th>{t("Ore")}</th><th>{t("Costo registrato")}</th><th>{t("Manodopera maturata")}</th><th>{t("Rettifica")}</th></tr></thead>
          <tbody>{[...mesi].sort(([a],[b])=>a.localeCompare(b)).map(([m,v])=><tr key={m} className="border-t">
            <th className="py-1 text-left font-medium">{/^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? mese.format(new Date(m+"-01T00:00:00Z")) : m}</th>
            <td>{ore(v.ore)}</td><td>{euro(v.costo-v.delta)}</td><td>{euro(v.costo)}</td><td>{segno(v.delta)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>}
  </section>;
}
