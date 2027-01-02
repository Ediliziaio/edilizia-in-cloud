import { useQuery } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { riepilogoDisponibilita, type DisponibilitaCantiere } from "@/lib/orders/disponibilitaCantiere";

const data = (g: string) => g.split("-").reverse().slice(0, 2).join("/");

export function DisponibilitaOperai({ chiave, leggi, persone, nomi, giorni, dal, al, ore, eccezioni }: {
  chiave: readonly unknown[];
  leggi: (dati: { persone: string[]; dal: string; al: string }) => Promise<DisponibilitaCantiere>;
  persone: string[];
  nomi: ReadonlyMap<string, string>;
  giorni: string[];
  dal: string;
  al: string;
  ore: number;
  eccezioni?: import("@/lib/orders/oreMensili").Eccezioni;
}) {
  const t = useT();
  const fmt = new Intl.NumberFormat(intlCampo(), { maximumFractionDigits: 2 });
  const ids = [...persone].sort();
  const ricerca = useQuery({
    queryKey: [...chiave, dal, al, ids],
    queryFn: () => leggi({ persone: ids, dal, al }),
    enabled: ids.length > 0 && giorni.length > 0,
    retry: false,
    staleTime: 10_000,
  });
  return (
    <section className="space-y-2 border-t pt-2.5" aria-label={t("Disponibilità negli altri cantieri")}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-[13px] font-semibold"><CalendarClock className="size-4 text-muted-foreground" />{t("Disponibilità negli altri cantieri")}</h4>
        {ricerca.isSuccess && <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => void ricerca.refetch()}>{t("Aggiorna")}</Button>}
      </div>
      {ricerca.isPending ? <p role="status" className="text-sm text-muted-foreground">{t("Controllo gli impegni nel periodo…")}</p>
        : ricerca.isError ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <span>{ricerca.error.message}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void ricerca.refetch()}>{t("Riprova")}</Button>
        </div> : <>
          <p className="text-xs text-muted-foreground">{t("Considera le commesse e le assenze approvate visibili al tuo profilo. Usa l’orario della scheda personale oppure 8 h/giorno come riferimento.")}</p>
          {!!ricerca.data.senzaProfiloAttivo?.length && <p className="text-xs text-muted-foreground">
            {t("Verifica il collegamento al profilo attivo in Personale e HR per {nomi}.", {nomi: ricerca.data.senzaProfiloAttivo.map(id => nomi.get(id) ?? t("Operaio")).join(", ")})}
          </p>}
          {ricerca.data.assenzeVerificate !== true && <p role="status" className="text-xs font-medium text-orange-800 dark:text-orange-300">{t("Verifica delle assenze incompleta. Controlla il calendario del personale.")}</p>}
          {!ricerca.data.assegnazioniVerificate && <p role="status" className="text-xs font-medium text-orange-800 dark:text-orange-300">{t("La lettura delle assegnazioni è parziale. Verifica gli impegni prima di confermare.")}</p>}
          <div className="divide-y rounded-lg border">
            {riepilogoDisponibilita(ricerca.data, persone, giorni, ore, eccezioni).map(({ persona, capienza, date }) => {
              if (!date.length) return null;
              const impegni = date.filter((g) => g.cantieri.length || g.assenza !== undefined || g.eccedenza > 0);
              const eccedenza = date.filter((g) => g.eccedenza > 0).length;
              const daVerificare = date.filter((g) => g.daVerificare).length;
              const residuo = Math.min(...date.map((g) => g.residuo));
              const codici = [...new Set(impegni.flatMap((g) => g.cantieri.map((i) => i.codice)))];
              return <details key={persona} className="px-2.5 py-2">
                <summary className="cursor-pointer text-[13px]">
                  <span className="font-medium">{nomi.get(persona) ?? t("Operaio")}</span>
                  <span className="ml-2 text-xs text-muted-foreground">{t("{ore} h/giorno", { ore: fmt.format(capienza) })}</span>
                  <span className="ml-2 text-xs">
                    {eccedenza ? <strong className="text-rose-700">{t(eccedenza === 1 ? "{n} giorno oltre orario" : "{n} giorni oltre orario", { n: eccedenza })}</strong>
                      : daVerificare || ricerca.data.assenzeVerificate !== true || !ricerca.data.assegnazioniVerificate ? <strong className="font-medium text-orange-800 dark:text-orange-300">{t("Disponibilità da verificare")}</strong>
                      : impegni.length ? t("Da {ore} h libere", { ore: fmt.format(residuo) }) : t("Nessun impegno nel periodo")}
                    {codici.length === 1 && <span className="text-muted-foreground"> · {codici[0]}</span>}
                    {codici.length > 1 && <span className="text-muted-foreground"> · {t("{n} cantieri", { n: codici.length })}</span>}
                  </span>
                </summary>
                {impegni.length > 0 ? <ul className="mt-1 space-y-1.5 border-t pt-2 text-xs">
                  {impegni.map((g) => <li key={g.giorno} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <strong className="w-12">{data(g.giorno)}</strong>
                    <span>{g.daVerificare || ricerca.data.assenzeVerificate !== true || !ricerca.data.assegnazioniVerificate ? t("Ore libere da verificare") : t("{ore} h libere", { ore: fmt.format(g.residuo) })}</span>
                    {g.eccedenza > 0 && <strong className="text-rose-700">{t("+{ore} h oltre orario", { ore: fmt.format(g.eccedenza) })}</strong>}
                    {g.assenza !== undefined && <span className="rounded bg-muted px-1.5 py-0.5">
                      {g.assenza === null ? t("Indisponibilità da verificare") : t("Indisponibile per {ore} h", { ore: fmt.format(g.assenza) })}
                    </span>}
                    {g.cantieri.map((i) => <span key={i.commessa} className="rounded bg-muted px-1.5 py-0.5">
                      <a className="font-medium text-primary underline-offset-2 hover:underline" href={`/azienda/ordini/${i.commessa}?tab=cantiere&vista_cantiere=lavorazioni`} target="_blank" rel="noreferrer">{i.codice}</a>
                      {" · "}{i.ore === null ? t("assegnato, ore da verificare") : t("{ore} h", { ore: fmt.format(i.ore) })}
                    </span>)}
                  </li>)}
                </ul> : <p className="mt-1 text-xs text-muted-foreground">{ricerca.data.assegnazioniVerificate && ricerca.data.assenzeVerificate === true ? t("Nessun impegno trovato per queste date.") : t("Verifica il calendario dei cantieri assegnati.")}</p>}
              </details>;
            })}
          </div>
        </>}
    </section>
  );
}
