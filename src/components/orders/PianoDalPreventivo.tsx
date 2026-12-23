/**
 * «Tempi dal preventivo firmato» nella scheda delle fasi della commessa (31/10/2026).
 *
 * Il preventivo da cui nasce la commessa ha il suo cronoprogramma (fasi e durate): qui si sceglie
 * il giorno in cui partono i lavori e le fasi della commessa prendono le date, in giorni lavorativi.
 * Le fasi già pianificate a mano non si toccano; quelle del cronoprogramma che mancano si aggiungono.
 * Il riquadro sparisce quando ogni fase del cronoprogramma ha le sue date nella commessa.
 */
import { useCalendarioCantiere } from "@/hooks/useCalendarioCantiere";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, ChevronDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CLASSE_AVVISO_IN_RIGA } from "./classiAvviso";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { cn } from "@/lib/utils";
import {
  datePerFasi, giorniDelPiano, leggiPianoDellaCommessa, pianificaFasiDellaCommessa, primoGiornoLavorativo,
} from "@/lib/orders/pianoDalCronoprogramma";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const chiave = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const oggi = () => new Date().toLocaleDateString("en-CA");
const dataIt = (iso: string | null | undefined) => iso ? new Date(`${iso}T12:00:00`).toLocaleDateString(intlCampo(), { day: "numeric", month: "long", year: "numeric" }) : "";

export function PianoDalPreventivo({ orderId, fasi, apri, calendario }: {
  calendario?: ReturnType<typeof useCalendarioCantiere>;
  apri?: () => void;
  orderId: string;
  fasi: ReadonlyArray<{ name: string; start_date: string | null; end_date: string | null }>;
}) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  const [chiuso, setChiuso] = useState(true);

  const [inizio, setInizio] = useState<string | null>(null);
  const { data: piano } = useQuery({
    queryKey: ["commessa-piano-dal-preventivo", orderId],
    queryFn: () => leggiPianoDellaCommessa(orderId),
    staleTime: 60_000,
  });
  const [durate, setDurate] = useState<Record<number, string>>({});
  const [partenze, setPartenze] = useState<Record<number, string>>({});
  const [confermato, conferma] = useState<string|false>(false);
  const base = inizio ?? piano?.inizioSuggerito ?? oggi();
  const locale = useCalendarioCantiere(Number(base.slice(0, 4)));
  const { lavorativo } = calendario ?? locale;
  const proposta = (piano?.piano ?? []).map((f,i) => ({...f, giornoInizio: Number(partenze[i] ?? f.giornoInizio), giorni: Number(durate[i] ?? f.giorni)}));
  const valida = proposta.every(f => Number.isInteger(f.giornoInizio) && f.giornoInizio >= 1 && f.giornoInizio <= 3650 && Number.isInteger(f.giorni) && f.giorni > 0 && f.giorni <= 3650);
  const applica = useMutation({
    mutationFn: (giorno: string) => pianificaFasiDellaCommessa(orderId, proposta, giorno, false, lavorativo),
    onSuccess: (esito) => {
      refreshWorkQueries(qc, orderId, companyId);
      void qc.invalidateQueries({ queryKey: ["order", orderId] });
      const parti = [esito.datate && t(esito.datate === 1 ? "{n} fase pianificata" : "{n} fasi pianificate", { n: esito.datate }),
        esito.aggiunte && t(esito.aggiunte === 1 ? "{n} aggiunta" : "{n} aggiunte", { n: esito.aggiunte }),
        esito.saltate && t("{n} già con le sue date, lasciate com'erano", { n: esito.saltate })].filter(Boolean).join(", ");
      toast.success(t("{esito}. Fine lavori prevista: {data}.", { esito: parti || t("Nessuna fase da pianificare"), data: dataIt(esito.fine) }));
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!piano) return null;
  const perNome = new Map(fasi.map(f => [chiave(f.name), f]));
  const daPianificare = piano.piano.filter(f => { const c = perNome.get(chiave(f.nome)); return !c || (!c.start_date && !c.end_date); });
  if (!daPianificare.length) {
    // Dalle Lavorazioni non c'è niente da fare: il cronoprogramma ha già la sua scheda lì sopra.
    if (apri) return null;
    return <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium">{t("Piano dal computo · Verifica date assegnate")}</summary>
      {piano.piano.map(({nome},i) => {
        const f = perNome.get(chiave(nome));
        return <div key={i} className="flex flex-wrap justify-between gap-2 border-t py-2">
          <span>{nome}</span><span>{f?.start_date ? dataIt(f.start_date) : t("Inizio mancante")} → {f?.end_date ? dataIt(f.end_date) : t("Fine mancante")}</span>
        </div>;
      })}
    </details>;
  }

  if (apri) return <Button type="button" variant="link" size="sm" className={CLASSE_AVVISO_IN_RIGA} title={t("Pianifica nel cronoprogramma")} onClick={apri}>
    {t(daPianificare.length === 1 ? "{n} fase da pianificare" : "{n} fasi da pianificare", { n: daPianificare.length })}
  </Button>;
  const giorno = primoGiornoLavorativo(base, lavorativo);
  const date = datePerFasi(valida ? proposta : piano.piano, giorno, lavorativo).map(d => {
    const f = perNome.get(chiave(d.nome));
    return f?.start_date || f?.end_date ? {...d, inizio: f.start_date ?? "", fine: f.end_date ?? "", salvata:true} : {...d, salvata:false};
  });
  const fine = date.reduce((max, d) => (d.fine > max ? d.fine : max), date[0]?.fine ?? giorno);
  const giorni = giorniDelPiano(valida ? proposta : piano.piano);
  const fonte = piano.origine.startsWith("computo") ? "computo" : piano.origine;
  const idDate = `date-dal-documento-${orderId}`;
  // `fonte` arriva dalla lib: «computo», «preventivo», «preventivo di …».
  const titolo = fonte === "computo" ? t("Pianifica le fasi del computo")
    : fonte === "preventivo" ? t("Tempi dal preventivo")
    : fonte.startsWith("preventivo di ") ? t("Tempi dal preventivo di {nome}", { nome: fonte.slice("preventivo di ".length) })
    : t("Tempi dal {fonte}", { fonte });

  return (
    <section aria-label={titolo} className="relative rounded-xl border border-sky-200/80 bg-sky-50/60 px-3 py-2 text-sm dark:border-sky-900 dark:bg-sky-950/30">
      <button type="button" className="flex w-full flex-wrap items-center gap-3 text-left" aria-expanded={!chiuso} aria-controls={idDate} onClick={()=>setChiuso(!chiuso)}>
        <div className="flex min-w-0 flex-1 basis-52 items-start gap-2.5">
          <div className="grid size-7 shrink-0 place-items-center rounded-lg bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200">
            <CalendarClock className="size-4" aria-hidden="true" />
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3">
            <strong>{titolo}</strong>
            <p className="text-xs text-muted-foreground">
              {t(daPianificare.length === 1 ? "{n} fase da pianificare" : "{n} fasi da pianificare", { n: daPianificare.length })} · {t(giorni === 1 ? "{n} giorno lavorativo stimato" : "{n} giorni lavorativi stimati", { n: giorni })}
            </p>
          </div>
        </div>
        <span className="flex items-center gap-1 font-medium text-sky-800">{chiuso ? t("Apri pianificazione") : t("Riduci")} <ChevronDown className={cn("size-4", !chiuso && "rotate-180")} /></span>
      </button>
      <div hidden={chiuso} id={idDate}>
        <p className="my-3 text-xs">{t("Le durate sono proposte. Controlla le righe prima di salvare le date sul grafico.")}</p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor={`inizio-lavori-${orderId}`} className="text-xs">{t("Inizio lavori")}</Label>
            <Input id={`inizio-lavori-${orderId}`} type="date" className="h-9 min-w-0 w-36 bg-background" value={base} onChange={e => {setInizio(e.target.value || null);conferma(false);}} />
          </div>
          <p className="py-2 text-sm">{t("Fine prevista")} <b>{valida ? dataIt(fine) : "—"}</b></p>
        </div>
        {giorno !== base && <p role="status">{t("Primo giorno utile")} · {dataIt(giorno)}</p>}
      <p className="mb-2 text-xs text-muted-foreground">{t("Il giorno 1 è il primo giorno lavorativo. Cambia la partenza per far lavorare più squadre in parallelo o in sequenza.")}</p>
      <div className="max-h-80 divide-y overflow-auto rounded-lg border bg-background px-3">
        {date.map((d,i)=><div key={i} className="flex flex-wrap items-center gap-3 py-2">
          <span className="min-w-40 flex-1 font-medium">{d.nome} {d.salvata ? t("· date mantenute") : piano.senzaDurata.includes(d.nome) && durate[i] === undefined ? <small className="text-amber-700">{t("Durata da verificare")}</small> : null}</span>
          {!d.salvata && <label className="flex items-center gap-2">{t("Dal giorno")}<Input type="number" min={1} max={3650} className="h-8 w-20" aria-label={t("Dal giorno")+" "+d.nome} value={partenze[i] ?? proposta[i].giornoInizio} onChange={e=>{setPartenze({...partenze,[i]:e.target.value});conferma(false);}} /></label>}
          {!d.salvata && <label className="flex items-center gap-2"><Input type="number" min={1} max={3650} className="h-8 w-20" aria-label={t("Giorni")+" "+d.nome} value={durate[i] ?? proposta[i].giorni} onChange={e=>{setDurate({...durate,[i]:e.target.value});conferma(false);}} />{t("giorni")}</label>}
          <span className="text-xs tabular-nums">{dataIt(d.inizio)||"—"} → {dataIt(d.fine)||"—"}</span>
        </div>)}
      </div>
      {!valida && <p role="alert">{t("Inserisci da 1 a 3650 giorni interi per fase.")}</p>}
      {date.some((d,i)=>d.inizio && d.fine && date.some((x,j)=>j<i && x.inizio && x.fine && x.inizio<=d.fine && x.fine>=d.inizio)) && <p className="mt-2 text-xs text-amber-800">{t("Alcune fasi si sovrappongono. Verifica la disponibilità delle squadre.")}</p>}
      <label className="mt-3 flex gap-2"><input type="checkbox" checked={confermato===JSON.stringify(date)} onChange={e=>conferma(e.target.checked?JSON.stringify(date):false)} />{t("Confermo le date e le sovrapposizioni delle fasi. Le date già salvate restano invariate.")}</label>
      <Button className="mt-3" size="sm" disabled={applica.isPending || !valida || confermato!==JSON.stringify(date)} onClick={() => applica.mutate(giorno)}>
        {applica.isPending && <Loader2 className="size-4 animate-spin" />}
        {t("Salva date nel cronoprogramma")}
      </Button>
      </div>
    </section>
  );
}
