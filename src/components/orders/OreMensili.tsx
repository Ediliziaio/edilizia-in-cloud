import { useState, useEffect } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { distribuisciOre, giorniPersona, oreData, type Eccezioni } from "@/lib/orders/oreMensili";
import { formatCurrency } from "@/lib/formatters";
import { plannedLaborCost } from "@/lib/orders/laborEconomics";

type Props = {
  giorni: string[]; persone: string[]; nomi: ReadonlyMap<string,string>; base: number;
  segnala: (v: boolean) => void; valori: Eccezioni; cambia: (v: Eccezioni) => void; tariffe?: ReadonlyMap<string,number | null>;
};
export function OreMensili(props: Props) {
  const t = useT();
  const [unita, scegli] = useState<"ore" | "giorni">("ore");
  const [errore, setErrore] = useState("");
  const { segnala } = props;
  useEffect(() => {
    segnala(!!errore);
    return () => segnala(false);
  }, [errore, segnala]);
  const [mese, seleziona] = useState("");
  const mesi = [...new Set(props.giorni.map(g => g.slice(0,7)))];
  const attivo = mesi.includes(mese) ? mese : mesi[0];
  const fmt = new Intl.NumberFormat(intlCampo(), { maximumFractionDigits: 6, useGrouping: false });
  const giorni = props.giorni.filter(g => g.startsWith(attivo));
  const { base, valori, cambia } = props;
  const totale = props.persone.reduce((s,id) => s + giorniPersona(giorni,base,valori,id),0);
  return <details className="min-w-0 rounded-lg border bg-background text-[13px]">
    <summary className="cursor-pointer px-3 py-2 font-semibold text-primary">{t("Pianifica per mese e persona")} · {t("{n} mesi", { n: mesi.length })}</summary>
    <div className="space-y-2 border-t p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("Mese di lavoro")} className="flex w-full gap-1 overflow-x-auto pb-1">
          {mesi.map(m => {
            const date = props.giorni.filter(g => g.startsWith(m));
            const somma = props.persone.reduce((n,id) => n + giorniPersona(date,base,valori,id),0);
            const nome = new Date(m+"-01T12:00").toLocaleDateString(intlCampo(),{ month:"long",year:"numeric" });
            return <button key={m} type="button" aria-label={nome} aria-pressed={attivo===m} onClick={() => seleziona(m)}
              className="shrink-0 rounded-lg border px-3 py-1 text-left text-xs capitalize aria-pressed:border-primary/40 aria-pressed:bg-primary/10">
              {nome}<strong className="block text-sm normal-case tabular-nums">{fmt.format(somma/1e6)} h</strong>
            </button>;
          })}
        </div>
        <div className="flex rounded-lg bg-muted p-1">{(["ore","giorni"] as const).map(u => <button key={u} type="button" aria-pressed={unita===u} onClick={() => scegli(u)}
          className="rounded-md px-3 py-1 aria-pressed:bg-background aria-pressed:font-semibold aria-pressed:shadow-sm">{u==="ore" ? t("Ore") : t("Giornate")}</button>)}</div>
        <strong className="ml-auto tabular-nums">{fmt.format(totale/1e6)} h</strong>
      </div>
      <p className="text-xs text-muted-foreground">{t("Indica il totale del mese. Le ore occupano i primi giorni lavorativi. Apri il nome per scegliere le date.")}</p>
      {errore && <p role="alert" className="text-xs text-destructive">{errore} <button type="button" className="underline" onClick={()=>setErrore("")}>{t("Usa il valore precedente")}</button></p>}
      {props.persone.map(id => {
        const nome = props.nomi.get(id) ?? t("Operaio");
        const ore = giorniPersona(giorni,base,valori,id);
        const costo = plannedLaborCost(ore/1e6, props.tariffe?.get(id));
        const assegna = (date: Record<string,number>) => cambia({...valori,[id]:{...valori[id],...date}});
        const scala = unita === "ore" ? 1e6 : base;
        const valore = fmt.format(ore/scala);
        return <div key={id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_6rem] items-start gap-2 border-t pt-2">
          <details className="group min-w-0">
            <summary className="cursor-pointer break-words font-medium">{nome}
              <span className="block text-xs font-normal tabular-nums text-muted-foreground">{fmt.format(ore/1e6)} h {costo != null && " · "+formatCurrency(costo)}</span>
            </summary>
            <div className="my-2 flex flex-wrap gap-1">
              {giorni.map(g => {
                const micro = oreData(base,valori,id,g);
                const label = new Date(g+"T12:00").toLocaleDateString(intlCampo(),{weekday:"short",day:"numeric"});
                return <button key={g} type="button" aria-pressed={micro>0} onClick={() => assegna({[g]:micro ? 0 : base})}
                  className="min-h-10 rounded-md border px-2 text-xs aria-pressed:border-primary/40 aria-pressed:bg-primary/10">{label}<span className="block">{fmt.format(micro/1e6)} h</span></button>;
              })}
            </div>
          </details>
          <Input key={attivo+unita+ore+base} aria-label={nome+" · "+attivo+" · "+unita} inputMode="decimal" className="h-9 text-right tabular-nums" defaultValue={valore}
            onFocus={e => e.currentTarget.select()} onKeyDown={e => { if(e.key==="Enter"){e.preventDefault();e.currentTarget.blur();} }}
            onBlur={e => {
              const campo = e.currentTarget;
              if(campo.value===valore) return;
              const testo = campo.value.trim();
              const date = /^\d+(?:[.,]\d{1,6})?$/.test(testo) && distribuisciOre(giorni,base,Math.round(Number(testo.replace(",","."))*scala));
              if(!date) {
                campo.value=valore;
                setErrore(t("Valore non valido per {nome}. Massimo {ore} h nel mese.", {nome, ore: fmt.format(base*giorni.length/1e6)}));
                return;
              }
              setErrore("");
              assegna(date);
            }}/>
        </div>;
      })}
      <Button type="button" size="sm" variant="outline" onClick={() => cambia(Object.fromEntries(props.persone.map(id => [id, Object.fromEntries(Object.entries(valori[id] ?? {}).filter(([g]) => !g.startsWith(attivo)))])))}>{t("Ripristina il mese")}</Button>
    </div>
  </details>;
}
