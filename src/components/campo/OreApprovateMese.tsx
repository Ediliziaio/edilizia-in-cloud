/**
 * «Le mie ore del mese» (26/11/2026, piano campo completo, punto 1.3).
 *
 * Le stesse ore che vede l'ufficio (RPC campo_mie_ore, stesse regole di lib/orders/dailyHours.ts), giorno per
 * giorno con lo stato: approvate, da approvare, respinte. Serve a confrontare il cedolino senza discussioni.
 * I conteggi delle timbrature restano sopra, nel calendario: questo è il registro, non la presenza.
 */
import type { useMieOre } from "@/hooks/useMieOre";
import { format, parseISO } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { CHIP } from "@/lib/campo/stileCampo";
import { oreBrevi } from "@/lib/campo/numeriItaliani";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { scaricaProspettoMensile } from "@/lib/personale/hrMensileExport";

export function OreApprovateMese({ mese, registro: q, giornoAttivo }: { giornoAttivo: string | null; mese: Date; registro: ReturnType<typeof useMieOre> }) {
  const t = useT();
  const periodo = format(mese, "yyyy-MM");
  const scarica = () => {
    if (!q.data?.giorni.length || q.data.mese !== periodo) return;
    scaricaProspettoMensile("dipendente", {
      mese: periodo,
      stato: q.data.stato_periodo === "chiuso" ? "Chiuso" : q.data.stato_periodo === "aperto" ? "Aperto" : "Indisponibile",
      revisione: q.data.revisione ?? null,
    }, q.data.giorni.map(g => ({
      giorno: g.giorno,
      cantieri: g.cantieri.join(", "),
      approvate: String(g.approvate).replace(".", ","),
      attesa: String(g.da_approvare).replace(".", ","),
      respinte: String(g.respinte).replace(".", ","),
      attivita: g.attivita?.join(" · ") ?? "",
      anomalie: g.anomalie?.join(" · ") ?? "",
      correzioni: g.correzioni?.join(" · ") ?? "",
    })), [
      { key: "giorno", label: "Data" }, { key: "cantieri", label: "Cantieri" },
      { key: "approvate", label: "Ore approvate" }, { key: "attesa", label: "Ore da approvare" },
      { key: "respinte", label: "Ore respinte" },
      { key: "attivita", label: "Attività" }, { key: "anomalie", label: "Anomalie" },
      { key: "correzioni", label: "Richieste di correzione" },
    ]);
  };
  return (
    <Card className="min-w-0 rounded-lg shadow-none">
      <CardHeader className="border-b px-4 py-3.5">
        <CardTitle className="text-base">{t("Le mie ore del mese")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-3 sm:p-4">
        {q.isError ? (
          <p role="alert" className="text-sm text-destructive">{t("Non riesco a leggere le ore. Riprova tra poco.")}</p>
        ) : q.isPending ? (
          <p className="text-sm text-muted-foreground">{t("Carico le ore…")}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-md border bg-emerald-50 p-3">
                <p className="text-xs text-emerald-900">{t("Approvate")}</p>
                <p className="text-2xl font-bold tabular-nums text-emerald-700">{oreBrevi(q.data!.totale_approvate)}</p>
              </div>
              <div className="rounded-md border bg-amber-50 p-3">
                <p className="text-xs text-amber-900">{t("Da approvare")}</p>
                <p className="text-2xl font-bold tabular-nums text-amber-700">{oreBrevi(q.data!.totale_da_approvare)}</p>
              </div>
            </div>
            {q.data!.giorni.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("Nessuna ora registrata in questo mese.")}</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {q.data!.giorni.map(g => (
                  <li key={g.giorno} aria-current={g.giorno === giornoAttivo ? "date" : undefined} className="space-y-1 px-3 py-2.5 text-sm aria-[current=date]:bg-blue-50">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-14 shrink-0 capitalize">{format(parseISO(g.giorno), "EEE d", { locale: dateFnsCampo() })}</span>
                      <span dir="auto" className="min-w-[6rem] flex-1 break-words text-xs text-muted-foreground">{g.cantieri.join(", ")}</span>
                      {g.approvate > 0 && <span className={cn(CHIP, "bg-emerald-100 text-emerald-800")}>{oreBrevi(g.approvate)} {t("approvate")}</span>}
                      {g.da_approvare > 0 && <span className={cn(CHIP, "bg-amber-100 text-amber-900")}>{oreBrevi(g.da_approvare)} {t("da approvare")}</span>}
                      {g.respinte > 0 && <span className={cn(CHIP, "bg-red-100 text-red-800")}>{oreBrevi(g.respinte)} {t("respinte")}</span>}
                    </div>
                    {!!g.attivita?.length && <p className="text-xs text-muted-foreground">{g.attivita.join(" · ")}</p>}
                    {!!g.anomalie?.length && <p className="text-xs text-amber-800">{g.anomalie.join(" · ")}</p>}
                    {!!g.correzioni?.length && <p className="text-xs text-muted-foreground">{g.correzioni.join(" · ")}</p>}
                  </li>
                ))}
              </ul>
            )}
            {!!q.data!.giorni.length && <Button variant="outline" size="sm" disabled={q.data!.mese !== periodo} onClick={scarica}>
              {t("Scarica le mie ore CSV")}
            </Button>}
          </>
        )}
      </CardContent>
    </Card>
  );
}
