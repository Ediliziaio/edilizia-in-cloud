import {useHrFestivita} from "@/hooks/useHrFestivita";
import { useCalendarioCommessa } from "@/hooks/useOrderWorkPhases";
import { useCalendarioCantiere } from "@/hooks/useCalendarioCantiere";
import { slittamentoExtra } from "@/lib/orders/extraOperativo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function PrevisioneExtra({azienda,ordine,fine,giorni,feriali,ultima}:{
  azienda:string;ordine:string;fine:string;giorni:number;feriali:boolean;ultima:string;
}){
  const t=useT();
  const piano=useCalendarioCommessa(ordine,azienda,feriali);
  const feste=useHrFestivita();
  const calendario=useCalendarioCantiere(Number(fine.slice(0,4)));
  if(feriali && (!piano.data||piano.isError||feste.isPending||feste.isError))return <p>{t(piano.isError||feste.isError?"Calendario non disponibile":"Carico il calendario…")}</p>;
  const data=slittamentoExtra(fine,giorni,feriali?piano.data!.giorni:[0,1,2,3,4,5,6],feriali?calendario.chiusure:new Set());
  const fmt=(s:string)=>s.split("-").reverse().join("/");
  if(!data || (feriali&&Number(data.slice(0,4))>Number(fine.slice(0,4))+2))return <p>{t("Verifica il periodo nel cronoprogramma.")}</p>;
  return <section className="rounded-lg border bg-muted/30 p-3 text-sm">
    <strong>{t("Fine ipotizzata")} · {fmt(fine)} → {fmt(data)}</strong>
    <p>{t("Fine delle fasi datate, senza spostare le altre attività")} · {fmt(ultima>data?ultima:data)}</p>
    <p className="text-xs text-muted-foreground">{feriali?t("Giorni di cantiere, escluse festività e chiusure."):t("Giorni di calendario.")} {t("Simulazione senza modifiche alle date.")}</p>
  </section>;
}
