import { useState } from "react";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useProponiDate, useRispondiProposta } from "@/hooks/useRichiesteEstese";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { HrRichiesta } from "@/types/hr";
import { periodoRichiesta } from "./testiRichiesta";

type ConProposta = Pick<HrRichiesta, "id" | "data_inizio" | "data_fine" | "ore_richieste" | "proposta_stato" | "proposta_inizio" | "proposta_fine">;

/** Chi decide propone altri giorni: il dipendente risponde con un tocco. */
export function ProponiDate({ richiesta: r, onChiudi, onInviata }: { richiesta: ConProposta; onChiudi: () => void; onInviata: () => void }) {
  const t = useT();
  const proponi = useProponiDate();
  const [dal, setDal] = useState("");
  const [al, setAl] = useState("");
  const [nota, setNota] = useState("");
  const oggi = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
  const unGiorno = !!r.ore_richieste;
  const fine = unGiorno ? dal : al;
  const uguali = dal === r.data_inizio && fine === r.data_fine;
  const valide = !!dal && !!fine && dal >= oggi && fine >= dal && !uguali;
  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
      <p className="font-medium">{t("Proponi altre date")}</p>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`pd-dal-${r.id}`}>{unGiorno ? t("Giorno") : t("Dal")}</Label>
          <Input id={`pd-dal-${r.id}`} type="date" min={oggi} value={dal} onChange={(e) => { const v = e.target.value; setDal(v); if (!al || al < v || al === dal) setAl(v); }} />
        </div>
        {!unGiorno && <div className="space-y-1.5">
          <Label htmlFor={`pd-al-${r.id}`}>{t("Al")}</Label>
          <Input id={`pd-al-${r.id}`} type="date" min={dal || oggi} value={al} onChange={(e) => setAl(e.target.value)} />
        </div>}
      </div>
      {uguali && !!dal && <p className="text-xs text-amber-800">{t("Sono le stesse date della richiesta")}</p>}
      <div className="space-y-1.5">
        <Label htmlFor={`pd-nota-${r.id}`}>{t("Perché (facoltativo)")}</Label>
        <Textarea id={`pd-nota-${r.id}`} rows={2} maxLength={500} value={nota} onChange={(e) => setNota(e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={onChiudi}>{t("Annulla")}</Button>
        <Button disabled={!valide || proponi.isPending} onClick={() => proponi.mutate({ id: r.id, dal, al: fine, nota }, { onSuccess: onInviata })}>{t("Invia proposta")}</Button>
      </div>
    </div>
  );
}

/** Per chi decide: a che punto è la proposta già fatta. */
export function StatoProposta({ richiesta: r }: { richiesta: ConProposta }) {
  const t = useT();
  if (!r.proposta_stato || !r.proposta_inizio || !r.proposta_fine || r.proposta_stato === "accettata") return null;
  const date = periodoRichiesta({ data_inizio: r.proposta_inizio, data_fine: r.proposta_fine });
  return (
    <p className="flex gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sky-900">
      <CalendarClock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{r.proposta_stato === "in_attesa"
        ? t("Proposte altre date: {date}. In attesa di risposta. Se approvi adesso valgono le date chieste all'inizio.", { date })
        : t("Non può nelle date proposte ({date}): decidi su quelle chieste.", { date })}</span>
    </p>
  );
}

/** Per chi ha fatto la richiesta. */
export function RispondiProposta({ richiesta: r }: { richiesta: ConProposta & Pick<HrRichiesta, "stato" | "proposta_nota"> }) {
  const t = useT();
  const rispondi = useRispondiProposta();
  if (r.stato !== "in_attesa" || r.proposta_stato !== "in_attesa" || !r.proposta_inizio || !r.proposta_fine) return null;
  const dal = r.proposta_inizio, al = r.proposta_fine;
  const manda = (accetta: boolean) => rispondi.mutate({ id: r.id, accetta, dal, al });
  return (
    <div className="basis-full space-y-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
      <p>{t("Ti propongono altre date:")} <span className="font-semibold">{periodoRichiesta({ data_inizio: dal, data_fine: al })}</span></p>
      {r.proposta_nota && <p dir="auto" className="break-words text-xs">{r.proposta_nota}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" className="min-h-10" disabled={rispondi.isPending} onClick={() => manda(true)}>{t("Accetta")}</Button>
        <Button size="sm" variant="outline" className="min-h-10 bg-white" disabled={rispondi.isPending} onClick={() => manda(false)}>{t("Non posso")}</Button>
      </div>
    </div>
  );
}
