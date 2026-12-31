/** «Oggi» del cruscotto: quali aziende chiedono attenzione, perché, e da dove si comincia. */
import { CalendarClock, Files, Landmark, MessageSquare, RefreshCw, Send } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { contieneParole } from "@/lib/commercialista/clientiStudio";
import { CercaStudio, riquadro } from "@/components/accountant/area/comuni";
import { CATEGORIE_OGGI, contaOggi, indirizzoMotivo, tonoOggi, type AziendaOggi, type CategoriaOggi, type MotivoOggi } from "@/lib/commercialista/oggiStudio";
import { cn } from "@/lib/utils";

const icone = { scadute: CalendarClock, documenti: Files, banca: Landmark, riaperta: RefreshCw, messaggi: MessageSquare, attesa: Send } satisfies Record<CategoriaOggi, typeof Files>;
const PRIMA = 12;
const tanti = (n: number, uno: string, piu: string) => `${n} ${n === 1 ? uno : piu}`;

/** Una lettura per categoria: se non risponde, il suo numero è «—» e l'elenco lo dice. */
type Lettura = { isPending: boolean; isError: boolean; refetch: () => unknown; assente?: boolean };

interface Props {
  righe: AziendaOggi[];
  letture: Record<CategoriaOggi, Lettura>;
  ricerca: string;
  onRicerca: (testo: string) => void;
  categoria: string;
  onCategoria: (c: string) => void;
  returnTo: string;
}

export function OggiStudio({ righe, letture, categoria, onCategoria, ricerca, onRicerca, returnTo }: Props) {
  const [tutte, setTutte] = useState(false);
  // Una lettura «assente» (funzione non ancora sul database) toglie la sua categoria, senza allarmi.
  const caricamento = Object.values(letture).some((l) => l.isPending && !l.isError);
  const mancano = CATEGORIE_OGGI.filter((c) => letture[c.value].isError && !letture[c.value].assente);
  const conti = contaOggi(righe).filter((c) => !letture[c.value].assente);
  const scelta = conti.find((c) => c.value === categoria);
  const filtrate = scelta ? righe.filter((r) => r.motivi.some((m) => m.categoria === scelta.value)) : righe;
  const elenco = ricerca.trim() ? filtrate.filter(r => contieneParole(ricerca, r.nome, ...r.motivi.map(m => m.testo))) : filtrate;
  const visibili = tutte ? elenco : elenco.slice(0, PRIMA);
  const href = (r: AziendaOggi, m: MotivoOggi) => indirizzoMotivo(r, m, returnTo);
  // Con una categoria scelta, il suo motivo viene prima: è quello che si sta lavorando.
  const motivi = (r: AziendaOggi) => scelta ? [...r.motivi].sort((a, b) => Number(b.categoria === scelta.value) - Number(a.categoria === scelta.value)) : r.motivi;

  return (
    <section aria-labelledby="oggi-titolo" className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="oggi-titolo" className="titolo-pannello text-base font-semibold">Oggi</h2>
        <p className="text-xs text-muted-foreground">{caricamento ? "Sto leggendo i clienti…" : `${tanti(righe.length, "azienda chiede", "aziende chiedono")} attenzione · ${tanti(righe.reduce((s, r) => s + r.operazioni, 0), "operazione", "operazioni")}${mancano.length ? " (incompleto)" : ""}`}</p>
      </div>
      <div role="group" aria-label="Perché sono qui" className={cn("grid grid-cols-2 gap-2 sm:gap-3", conti.length > 5 ? "md:grid-cols-3 xl:grid-cols-6" : conti.length > 4 ? "md:grid-cols-3 xl:grid-cols-5" : "xl:grid-cols-4")}>
        {conti.map((c) => {
          const Icona = icone[c.value];
          const attivo = categoria === c.value, l = letture[c.value], ignoto = l.isError || l.isPending;
          return (
            <button key={c.value} type="button" aria-pressed={attivo} onClick={() => { onCategoria(attivo ? "" : c.value); setTutte(false); }}
              className="studio-priorita flex min-w-0 flex-col gap-1 rounded-xl border bg-card px-3 py-2 text-left shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:py-3">
              <span className="flex w-full items-center justify-between gap-1">
                <span className={cn("block shrink-0 text-lg font-semibold leading-tight tabular-nums sm:text-2xl", c.grave && c.aziende > 0 && "text-red-700 dark:text-red-300")}>{ignoto ? "—" : c.aziende}<span className="ml-1 text-sm font-normal text-muted-foreground">{c.aziende === 1 ? "azienda" : "aziende"}</span></span>
                <span className="studio-simbolo"><Icona aria-hidden="true" className="size-4" /></span>
              </span>
              <span className="block min-w-0 text-xs text-muted-foreground">{c.label}{l.isError ? " · non letto" : !ignoto && c.operazioni > 0 && ` · ${tanti(c.operazioni, "operazione", "operazioni")}`}</span>
            </button>
          );
        })}
      </div>

      {mancano.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 sm:px-4">
          <span className="min-w-0 flex-1">Non riesco a leggere {mancano.map((c) => `«${c.label}»`).join(", ")}: l’elenco qui sotto è senza.</span>
          <Button size="sm" variant="outline" onClick={() => mancano.forEach((c) => void letture[c.value].refetch())}>Riprova</Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <CercaStudio etichetta="Cerca azienda o attività" valore={ricerca}
          onChange={v => { onRicerca(v); setTutte(false); }} />
        <span role="status" className="text-xs text-muted-foreground">{!caricamento && tanti(elenco.length, "azienda", "aziende")}</span>
        {ricerca && <Button variant="outline" size="sm" onClick={() => onRicerca("")}>Cancella ricerca</Button>}
        {scelta && <Button variant="outline" size="sm" onClick={() => onCategoria("")}>Tutte le categorie</Button>}
      </div>
      <div className={riquadro}>
        {caricamento ? <p className="p-3 text-sm text-muted-foreground sm:px-4">Sto leggendo i clienti…</p>
          : elenco.length === 0 ? <p className="p-3 text-sm text-muted-foreground sm:px-4">{ricerca.trim() ? "Nessun risultato tra le priorità. Prova con un altro nome o controlla i filtri." : mancano.length ? "Nessuna priorità tra i dati disponibili." : scelta ? `Nessuna azienda in «${scelta.label}».` : "Nessuna azienda chiede attenzione oggi."}</p> : (
          <>
            <div className="hidden overflow-x-auto rounded-xl md:block print:overflow-visible">
            <table className="w-full text-sm">
              <caption className="sr-only">{scelta ? `Aziende: ${scelta.label}` : "Aziende che chiedono attenzione oggi"}</caption>
              <thead className="border-b text-left text-xs text-muted-foreground">
                <tr><th scope="col" className="px-4 py-2 font-medium">Azienda</th><th scope="col" className="px-2 py-2 font-medium">Stato</th><th scope="col" className="px-2 py-2 font-medium">Perché è qui</th><th scope="col" className="px-4 py-2 font-medium">Prossima azione</th></tr>
              </thead>
              <tbody className="divide-y">
                {visibili.map((r) => { const m = motivi(r); return (
                  <tr key={r.company_id} className="align-top hover:bg-muted/40">
                    <th scope="row" className="px-4 py-2 text-left font-medium"><Link className="hover:underline" to={`/commercialista/clienti/${r.company_id}`}>{r.nome}</Link></th>
                    <td className="px-2 py-2"><span className={cn("inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs ring-1", tonoOggi[r.stato])}>{r.stato}</span></td>
                    <td className="whitespace-normal px-2 py-2"><ul className="space-y-0.5">{m.map((x) => <li key={x.categoria} className={cn(x.grave && "text-red-800 dark:text-red-300")}><Link to={href(r, x)} aria-label={`${x.testo} · ${x.azione} · ${r.nome}`} className="inline-block py-1 underline decoration-dotted underline-offset-4 hover:decoration-solid">{x.testo}</Link></li>)}</ul></td>
                    <td className="px-4 py-2"><Link className="font-medium text-blue-700 hover:underline dark:text-blue-300" to={href(r, m[0])}>{m[0].azione}</Link></td>
                  </tr>
                ); })}
              </tbody>
            </table>
            </div>
            <ul aria-label={scelta ? `Aziende: ${scelta.label}` : "Aziende che chiedono attenzione oggi"} className="divide-y md:hidden">
              {visibili.map((r) => { const m = motivi(r); return (
                <li key={r.company_id} className="space-y-1 px-3 py-2.5 text-sm">
                  <p className="flex items-start justify-between gap-2"><Link className="min-w-0 break-words font-medium hover:underline" to={`/commercialista/clienti/${r.company_id}`}>{r.nome}</Link><span className={cn("shrink-0 rounded px-1.5 py-0.5 text-xs ring-1", tonoOggi[r.stato])}>{r.stato}</span></p>
                  <ul className="space-y-0.5 text-xs">{m.map((x) => <li key={x.categoria} className={cn(x.grave ? "text-red-800 dark:text-red-300" : "text-muted-foreground")}><Link to={href(r, x)} aria-label={`${x.testo} · ${x.azione} · ${r.nome}`} className="inline-block py-1 underline decoration-dotted underline-offset-4 hover:decoration-solid">{x.testo}</Link></li>)}</ul>
                  <Link className="inline-block text-sm font-medium text-blue-700 hover:underline dark:text-blue-300" to={href(r, m[0])}>{m[0].azione}</Link>
                </li>
              ); })}
            </ul>
            {elenco.length > PRIMA && <div className="border-t px-3 py-2 text-xs sm:px-4">
              <button type="button" className="font-medium text-blue-700 hover:underline dark:text-blue-300" onClick={() => setTutte((v) => !v)}>{tutte ? "Mostra le prime" : `Mostra tutte (${elenco.length})`}</button>
            </div>}
          </>
        )}
      </div>
    </section>
  );
}
