import { useId, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { attivitaGuidaPresentePos, INTERVENTI_GUIDA_POS, schedeInterventoPos, type InterventoGuidaPos } from "@/lib/sicurezza/posAttivitaGuidate";
import { SCHEDE_STANDARD_POS } from "../../../../supabase/functions/_shared/posSchedeStandard";
import type { Lavorazione } from "../../../../supabase/functions/_shared/posModello";

export function AttivitaGuidatePos({lavorazioni,selezionate,onCambia}: {
  lavorazioni:Lavorazione[]; selezionate:readonly string[]; onCambia:(ids:string[])=>void;
}) {
  const t = useT(), id = useId();
  const [intervento,setIntervento] = useState<InterventoGuidaPos | "">("");
  const aggiungibili = selezionate.filter(s => !attivitaGuidaPresentePos(lavorazioni,s));
  return <section className="space-y-3" aria-label={t("Attività previste dall’impresa")}>
    <div><h3 className="text-sm font-semibold">{t("Quali attività svolgerà l’impresa?")}</h3>
      <p className="text-xs text-muted-foreground">{t("Scegli il tipo di intervento e seleziona soltanto le attività effettivamente previste. Nessuna attività è selezionata automaticamente.")}</p></div>
    <Label htmlFor={id}>{t("Tipo di intervento")}</Label>
    <UniformSelect id={id} value={intervento} onChange={e => setIntervento(e.target.value as InterventoGuidaPos)} className="w-full rounded-md border bg-background p-2 text-sm">
      <option value="">{t("Scegli da dove partire")}</option>
      {INTERVENTI_GUIDA_POS.map(i => <option key={i.id} value={i.id}>{t(i.titolo)}</option>)}
      <option value="tutti">{t("Altri interventi / tutte le attività")}</option>
    </UniformSelect>
    {intervento && <ul className="grid gap-2 sm:grid-cols-2">{schedeInterventoPos(intervento).map(s => {
      const presente = attivitaGuidaPresentePos(lavorazioni,s.id);
      return <li key={s.id} className="rounded-md border p-3">
        <label className="flex cursor-pointer items-start gap-2 text-sm"><Checkbox checked={aggiungibili.includes(s.id)} disabled={presente}
          onCheckedChange={v => onCambia(v === true ? [...new Set([...selezionate,s.id])] : selezionate.filter(x => x !== s.id))} aria-label={t(s.titolo)} />
          <span>{t(s.titolo)}{presente && <span className="block text-xs text-muted-foreground">{t("Già presente nel POS")}</span>}</span></label>
        {!presente && aggiungibili.includes(s.id) && <details className="mt-2 text-xs text-muted-foreground"><summary className="cursor-pointer">{t("Cosa dovrai chiarire nella scheda")}</summary>
          <ul className="mt-2 list-disc space-y-1 pl-4">{s.quesiti.map(q => <li key={q}>{t(q)}</li>)}</ul></details>}
      </li>;
    })}</ul>}
    {!!aggiungibili.length && <div role="status" className="rounded-md bg-muted/40 p-2 text-xs">
      <p className="font-medium">{t(aggiungibili.length === 1 ? "1 attività selezionata, anche negli altri tipi di intervento" : "{n} attività selezionate, anche negli altri tipi di intervento",{n:aggiungibili.length})}</p>
      <p>{aggiungibili.map(s => SCHEDE_STANDARD_POS.find(x => x.id === s)?.titolo).filter(Boolean).map(s => t(s!)).join(" · ")}</p>
    </div>}
    <p className="text-xs text-muted-foreground">{t("Questa scelta orienta la compilazione: non esclude altri rischi o sezioni del POS. Le schede inserite e i loro quesiti restano da verificare.")}</p>
  </section>;
}
