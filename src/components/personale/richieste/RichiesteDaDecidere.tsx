import { useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useUpdateRichiestaStato } from "@/hooks/useRichieste";
import { useRichiesteDaDecidere, type RichiestaDaDecidere } from "@/hooks/useRichiesteEstese";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { eAssenza, nomeTipoRichiesta, siPropongonoAltreDate } from "@/lib/personale/tipiRichiesta";
import type { RichiestaStato } from "@/types/hr";
import { ProponiDate, StatoProposta } from "./AltreDate";
import { ChiManca } from "./ChiManca";
import { durataRichiesta, orariRettifica, periodoRichiesta } from "./testiRichiesta";

function DaDecidere({ richiesta: r }: { richiesta: RichiestaDaDecidere }) {
  const t = useT();
  const update = useUpdateRichiestaStato();
  const [nota, setNota] = useState("");
  const [altreDate, setAltreDate] = useState(false);
  const orari = orariRettifica(r, t);
  const decidi = (stato: RichiestaStato) => update.mutate({ id: r.id, stato, note_risposta: nota.trim() || undefined });
  return (
    <li className="space-y-3 py-4 text-sm first:pt-0 last:pb-0">
      <div>
        <p className="font-semibold">{r.nome}</p>
        <p>{t(nomeTipoRichiesta(r.tipo))} · {periodoRichiesta(r)}{r.tipo !== "rettifica_timbratura" && ` · ${durataRichiesta(r, t)}`}</p>
        {orari && <p className="font-medium">{orari}</p>}
        {r.riservato && <p className="text-xs text-muted-foreground">{t("Il motivo lo vede solo l'ufficio.")}</p>}
      </div>
      {r.motivo && <blockquote dir="auto" className="whitespace-pre-line break-words rounded-lg bg-muted px-3 py-2">{r.motivo}</blockquote>}
      {eAssenza(r.tipo) && <ChiManca dal={r.data_inizio} al={r.data_fine} assenti={r.assenti} />}
      {orari && <p className="text-xs text-muted-foreground">{t("Approvando, la timbratura si corregge da sola.")}</p>}
      <StatoProposta richiesta={r} />
      {altreDate ? <ProponiDate richiesta={r} onChiudi={() => setAltreDate(false)} onInviata={() => setAltreDate(false)} /> : (
        <>
          <Input className="h-11" aria-label={t("Risposta (facoltativa)")} placeholder={t("Risposta (facoltativa)")} value={nota} onChange={(e) => setNota(e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="min-h-11 text-red-700" disabled={update.isPending} onClick={() => decidi("rifiutata")}><XCircle className="mr-1.5 size-4" />{t("Rifiuta")}</Button>
            <Button className="min-h-11" disabled={update.isPending} onClick={() => decidi("approvata")}><CheckCircle2 className="mr-1.5 size-4" />{t("Approva")}</Button>
          </div>
          {siPropongonoAltreDate(r.tipo) && <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setAltreDate(true)}>{t("Proponi altre date")}</Button>}
        </>
      )}
    </li>
  );
}

/** Le richieste della propria squadra o del proprio ufficio, se l'azienda ha scelto che decide il responsabile. */
export function RichiesteDaDecidere({ companyId }: { companyId: string | null | undefined }) {
  const t = useT();
  const { data = [] } = useRichiesteDaDecidere(companyId);
  if (!data?.length) return null;
  return (
    <Card className="border-amber-200">
      <CardHeader className="pb-3"><CardTitle className="text-base">{t("Da decidere")} · {data.length}</CardTitle></CardHeader>
      <CardContent><ul className="divide-y">{data.map((r) => <DaDecidere key={r.id} richiesta={r} />)}</ul></CardContent>
    </Card>
  );
}
