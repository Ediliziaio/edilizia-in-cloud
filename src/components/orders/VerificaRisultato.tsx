import { useState } from "react";
import { useAffidabilitaConto } from "@/hooks/useAffidabilitaConto";
import type { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import type { PrevisioneAFinire } from "@/lib/orders/previsioneAFinire";
import { risultatoCantiere, type CriterioQuota } from "@/lib/orders/risultatoCantiere";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { useConfrontoPaghe } from "@/hooks/useConfrontoPaghe";
import { OfficeSelect } from "./OfficeSelect";
import { margineDaVerificare } from "./margineDaVerificare";

export type FontiRisultato = {
  ordine: string;
  piano: ReturnType<typeof useCostoPrevistoCommessa>;
  merce: Parameters<typeof margineDaVerificare>[0];
  mesi: number | null;
  registrati: number | null;
  sal: number | null;
  anomalie: string[];
};

export function VerificaRisultato({fonti, p, chiusa, apri, bozze}: {
  fonti: FontiRisultato; p: PrevisioneAFinire; chiusa: boolean;
  apri: (key:string)=>void; bozze: boolean;
}) {
  const t = useT();
  const {ordine,piano,merce,mesi,registrati,sal,anomalie} = fonti;
  const verifiche = useAffidabilitaConto(ordine);
  const {r,dati,confronto} = useConfrontoPaghe(ordine,piano,chiusa);
  const [paghe, scegliPaghe] = useState(false);
  const [criterio, scegli] = useState<CriterioQuota>("storico");
  const [valore, scrivi] = useState("");
  const mancanti = p.voci.filter(v=>v.libero == null);
  const aperti = p.voci.filter(v=>v.coperto > 0 || (chiusa && (v.libero ?? 0)>0));
  const riconciliato = registrati != null && p.costiDiretti.consuntivo != null &&
    Math.round(100*registrati) === Math.round(100*p.costiDiretti.consuntivo);
  const personale = p.voci.find(v=>v.key==="manodopera")?.consuntivo ?? 0;
  const costoPersone = r.persone.reduce((a,b)=>a+(b.costo ?? 0),0);
  const coperto = !!confronto?.oreCoperte && costoPersone <= personale + 0.005 && riconciliato;
  const conPaghe = paghe && coperto;
  const delta = conPaghe ? confronto?.differenza ?? 0 : 0;
  const calcola = (periodo:"consuntivo"|"finale") => risultatoCantiere({
    ricavi:p.ricavi[periodo], costi:p.costiDiretti[periodo], struttura:p.struttura[periodo],
    rettifica:delta, criterio, valore, ore:periodo==="consuntivo" || chiusa ? r.fatte : r.incompleto ? null : r.fatte+r.residue,
    mesi:chiusa ? mesi : null,
  });
  const mostraFine = !chiusa || aperti.length > 0;
  const oggi = calcola("consuntivo");
  const fine = calcola("finale");
  const controlli = verifiche.esito?.controlli.filter(c=>c.gravita==="margine" || c.codice==="oda_ricevuti_senza_fattura") ?? [];
  const note = new Set(anomalie);
  if (!chiusa && r.incompleto && r.fatte > 0) note.add(t("Verifica ore, budget e costi delle lavorazioni prima di usare la stima finale."));
  if (!riconciliato || sal == null || (chiusa && Math.round(sal*100) !== Math.round((p.ricavi.finale ?? 0)*100))) note.add(t("Verifica SAL e costi"));
  if (margineDaVerificare(merce,verifiche)) {
    if (!merce || merce.bolle || merce.bolleFuori || merce.righeSenzaValore) note.add(t("Verifica consegne e fatture"));
    if (!verifiche.esito || verifiche.isError || verifiche.parziale || verifiche.isLoading || verifiche.esito.nonControllati.length)
      note.add(t("Dati parziali"));
    for (const c of controlli) note.add(t(c.frase,c.parametri));
  }
  if (r.fatte && dati.isError) note.add(t("Cedolini non disponibili. Restano i costi registrati."));
  else if (r.fatte && dati.isPending) note.add(t("Verifica dei cedolini…"));
  else if (r.fatte && (!coperto || confronto?.oreScoperte))
    note.add((coperto ? confronto?.oreScoperte : r.fatte)+" h "+t("alla tariffa registrata"));
  if (p.struttura.consuntivo == null) note.add(t("Quota struttura")+" · "+t("Da calcolare"));
  if (bozze) note.add(t("Stima parziale"));
  const opzioni = [
    {value:"storico",label:t("Quota struttura")},
    {value:"ricavi",label:t("Ricavi")+" (%)"},
    {value:"costi",label:t("Costi diretti")+" (%)"},
    ...(r.fatte > 0 ? [{value:"ore",label:t("Ore registrate")+" (€/h)"}] : []),
    ...(chiusa && mesi && mesi>0 ? [{value:"mesi",label:t("Quota mensile")+" (€)"}] : []),
    {value:"importo",label:t("Importo")+" (€)"},
  ];
  const euro = (n?:number|null)=>n == null ? "—" : formatCurrency(n);
  const risultato = (v:typeof oggi) => v?.dopo == null ? "—" :
    euro(v.dopo)+" · "+v.pct?.toLocaleString(intlCampo(),{maximumFractionDigits:2})+"%";
  const righe = [
    [t("Ricavi"),euro(p.ricavi.consuntivo),euro(p.ricavi.finale)],
    [t("Costi diretti"),euro(oggi?.costi),euro(fine?.costi)],
    [t("Margine diretto"),euro(oggi?.diretto),euro(fine?.diretto)],
    [t("Quota struttura"),euro(oggi?.quota),euro(fine?.quota)],
    [t("Margine dopo struttura"),risultato(oggi),risultato(fine)],
  ];
  return <div className="mt-2 grid gap-3 rounded-lg border bg-muted/20 p-3 text-xs lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
    <div className="space-y-2">
      <strong>{t("Controlli")}</strong>
      {Array.from(note).map(n=><p key={n} className="text-orange-800 dark:text-orange-300">{n}</p>)}
      {!note.size && !mancanti.length && !aperti.length && <p>{t("Nessuna anomalia rilevata")}</p>}
      {mancanti.length>0 && <p className="hidden sm:block">{t("Apri ogni voce e inserisci 0 solo se non restano spese.")}</p>}
      {p.voci.filter(v=>mancanti.includes(v)||aperti.includes(v)).map(v=>
        <button type="button" className="block min-h-9 text-left text-primary hover:underline sm:min-h-7" key={v.key} onClick={()=>apri(v.key)}>
          {t(v.label)} · {v.libero==null ? t("da stimare") : euro(v.aFinire)} →
        </button>)}
    </div>
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <strong>{t("Simulazione temporanea")}</strong>
        <span className="text-muted-foreground">{t("Senza IVA")}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {coperto && <OfficeSelect label={t("Manodopera")} value={conPaghe?"paghe":"registro"}
          options={[{value:"registro",label:t("Costi registrati")},{value:"paghe",label:t("Cedolini")}]}
          onValueChange={v=>scegliPaghe(v==="paghe")} className="h-8 w-auto max-w-full text-xs" />}
        <OfficeSelect label={t("Quota struttura")} value={criterio} options={opzioni} className="h-8 w-auto text-xs"
          onValueChange={v=>{scegli(v as CriterioQuota);scrivi("");}}/>
        {criterio!=="storico" && <input className="h-8 w-24 rounded-md border bg-background px-2 text-right" inputMode="decimal"
          aria-label={opzioni.find(v=>v.value===criterio)?.label} placeholder="0,00" value={valore}
          aria-invalid={!!valore && oggi?.quota==null} onChange={e=>scrivi(e.target.value)}/>}
      </div>
      {(criterio==="ore" || criterio==="mesi" || conPaghe) && <p className="text-muted-foreground">{t("Ad oggi")}
        {conPaghe && <> · {t("Rettifica da cedolini")} {euro(delta)}</>}
        {criterio==="ore" && <> · {r.fatte} h {t("Ore registrate")}</>}
        {criterio==="mesi" && <> · {mesi} {t("mesi")}</>}
      </p>}
      <div className="overflow-x-auto" aria-live="polite">
        <table className="w-full text-right tabular-nums"><thead><tr><th className="text-left">{t("Voce")}</th>
          <th>{t("Ad oggi")}</th>{mostraFine && <th>{t("Fine lavori")}</th>}</tr></thead>
          <tbody>{righe.map(([nome,a,b])=><tr key={nome} className="border-t last:font-semibold">
            <th className="py-1 text-left font-medium">{nome}</th><td className={a.startsWith("-") ? "pl-2 text-destructive" : "pl-2"}>{a}</td>{mostraFine && <td className={b.startsWith("-") ? "pl-2 text-destructive" : "pl-2"}>{b}</td>}
          </tr>)}</tbody>
        </table>
      </div>
    </div>
  </div>;
}
