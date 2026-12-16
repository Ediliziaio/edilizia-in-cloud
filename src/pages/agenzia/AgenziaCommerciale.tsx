/** /agenzia/commerciale — opportunità, appuntamenti, conversione e venditori di tutti i clienti. Stessi conti di Reportistica → Venditori del cliente. */
import { BriefcaseBusiness, Download } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { AVVISO, Attesa, CAMPO, Errore, NessunCliente } from "@/components/agenzia/comuni";
import { FasiAperte, MotiviPerdita, TabellaVenditori } from "@/components/agenzia/Commerciale";
import { BarraPeriodo } from "@/components/piu-aziende/BarraPeriodo";
import { Numero } from "@/components/piu-aziende/Numero";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useFiltriUrl } from "@/hooks/agenzia/useFiltriUrl";
import { useCommerciale } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { pct, perCliente, segnaliCommerciale, somma, sommaPrima, tassi, type Prima } from "@/lib/agenzia/commerciale";
import { linkAttivita } from "@/lib/agenzia/lavoro";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { creaCsv, intervalloPeriodo, leggiPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const euro = (v: number | null) => (v === null || v === 0 ? "—" : formatCurrency(v));
const perc = (q: number | null) => (q === null ? null : Math.round(q * 100));

export default function AgenziaCommerciale() {
  useSEO({ title: "Commerciale dei clienti", noindex: true });
  const { leggi, cambia } = useFiltriUrl();
  const periodo = leggiPeriodo(leggi("periodo"));
  const { dal, al } = intervalloPeriodo(periodo);
  const { data, error, isPending, refetch } = useCommerciale(dal, al);
  const { apri, inApertura } = useApriCliente();
  const cliente = leggi("cliente");
  const clienti = data?.venditori ? perCliente(data) : [];
  const scelti = cliente ? clienti.filter((c) => c.company_id === cliente) : clienti;
  const venditori = (data?.venditori ?? []).filter((v) => !cliente || v.company_id === cliente);
  const tot = somma(scelti), prima = sommaPrima(scelti.map((c) => c.prima).filter((p): p is Prima => p !== null)), t = tassi(tot);
  const chiusuraPrima = prima.vinte + prima.perse > 0 ? prima.vinte / (prima.vinte + prima.perse) : null;

  return (
    <div className="space-y-4">
      <StudioPageHeader title="Commerciale" icon={BriefcaseBusiness} description="Come i clienti trasformano i lead in appuntamenti e vendite, venditore per venditore." action={
        <Button variant="outline" className="gap-1.5" disabled={venditori.length === 0} onClick={() => scaricaCsv(`commerciale-agenzia-${dal}-${al}.csv`, creaCsv(
          ["Cliente", "Venditore", "Nuove opportunità", "Già vinte", "Conversione %", "Appuntamenti", "Effettuati", "Non presentati", "Senza esito", "Vinte", "Perse", "Chiusura %", "Venduto", "Aperte", "Ferme", "In trattativa"],
          venditori.map((v) => { const x = tassi(v); return [v.azienda, v.nome ?? "Senza venditore", v.nuove, v.convertite, perc(x.conversione), v.appuntamenti, v.effettuati, v.non_presentati, v.senza_esito, v.vinte, v.perse, perc(x.chiusura), v.venduto, v.aperte, v.ferme, v.in_trattativa]; })))}>
          <Download aria-hidden="true" className="size-4" /> Esporta per Excel</Button>
      } />
      <div className="flex flex-wrap items-center gap-2">
        <BarraPeriodo periodo={periodo} dal={dal} al={al} onChange={(p) => cambia({ periodo: p })} />
        <select aria-label="Cliente" className={cn(CAMPO, "w-full sm:w-auto sm:max-w-64")} value={cliente} onChange={(e) => cambia({ cliente: e.target.value })}><option value="">Tutti i clienti</option>{clienti.map((c) => <option key={c.company_id} value={c.company_id}>{c.azienda}</option>)}</select>
        {cliente && scelti.length > 0 && <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" className="h-10" disabled={inApertura !== null} onClick={() => void apri(cliente, "/azienda/marketing/opportunita")}>Opportunità</Button>
          <Button size="sm" variant="outline" className="h-10" disabled={inApertura !== null} onClick={() => void apri(cliente, "/azienda/marketing/calendario")}>Appuntamenti</Button>
          <Button asChild size="sm" variant="outline" className="h-10"><Link to={linkAttivita(cliente, "Parlare col titolare del commerciale")}>Crea attività</Link></Button>
        </div>}
      </div>
      {error ? <Errore errore={error} riprova={refetch} /> : isPending ? <Attesa>Caricamento del commerciale…</Attesa> : clienti.length === 0 ? <NessunCliente /> : scelti.length === 0 ? (
        <p className="rounded-xl border bg-card p-5 text-sm">Questo cliente non ha opportunità né appuntamenti nel periodo.</p>
      ) : <>
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          <Numero titolo="Opportunità nuove" valore={formatCount(tot.nuove)} adesso={tot.nuove} prima={prima.nuove} />
          <Numero titolo="Appuntamenti" valore={formatCount(tot.appuntamenti)} adesso={tot.appuntamenti} prima={prima.appuntamenti} />
          <Numero titolo="Vendite" valore={formatCount(tot.vinte)} adesso={tot.vinte} prima={prima.vinte} />
          <Numero titolo="Venduto" valore={euro(tot.venduto)} nota={[t.medio ? `${formatCurrency(t.medio)} in media` : "", prima.venduto > 0 ? `prima ${formatCurrency(prima.venduto)}` : ""].filter(Boolean).join(", ") || undefined} />
          <Numero titolo="Tasso di conversione" valore={pct(t.conversione)} nota={`${formatCount(tot.convertite)} già vinte su ${formatCount(tot.nuove)} nuove`} />
          <Numero titolo="Tasso di chiusura" valore={pct(t.chiusura)} nota={chiusuraPrima !== null ? `prima ${pct(chiusuraPrima)}` : `${formatCount(tot.vinte)} vinte, ${formatCount(tot.perse)} perse`} />
          <Numero titolo="Si presentano" valore={pct(t.presenza)} nota={tot.senza_esito > 0 ? `${formatCount(tot.senza_esito)} appuntamenti senza esito` : undefined} />
          <Numero titolo="In trattativa" valore={euro(tot.in_trattativa)} nota={`${formatCount(tot.aperte)} aperte, ${formatCount(tot.ferme)} ferme`} />
        </div>

        {!cliente && <section aria-labelledby="commerciale-clienti" className="rounded-xl border bg-card">
          <h2 id="commerciale-clienti" className="border-b p-3 text-sm font-semibold sm:px-4">Cliente per cliente</h2>
          <ul className="divide-y">{clienti.map((c) => { const x = tassi(c); return (
            <li key={c.company_id}><button type="button" onClick={() => cambia({ cliente: c.company_id })} className="grid w-full gap-x-4 gap-y-2 p-3 text-left hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-center">
              <span className="min-w-0"><span className="block break-words text-sm font-medium">{c.azienda}</span>
                <span className="block text-xs text-muted-foreground">{c.inCarico === 1 ? "1 venditore" : `${formatCount(c.inCarico)} venditori`}</span>
                {segnaliCommerciale(c).map((s) => <span key={s} className={cn("mt-0.5 block text-xs font-medium", AVVISO)}>{s}</span>)}</span>
              <span className="grid grid-cols-3 gap-x-3 gap-y-1.5 text-xs tabular-nums sm:grid-cols-6">
                {[["Nuove", formatCount(c.nuove)], ["Appunt.", formatCount(c.appuntamenti)], ["Vinte", formatCount(c.vinte)], ["Conversione", pct(x.conversione)], ["Chiusura", pct(x.chiusura)], ["Venduto", euro(c.venduto)]].map(([n, v]) => <span key={n} className="min-w-0"><span className="text-muted-foreground">{n}</span><span className="block break-words text-sm font-medium">{v}</span></span>)}
              </span>
            </button></li>); })}</ul>
        </section>}
        {cliente && segnaliCommerciale(scelti[0]).length > 0 && <ul className={cn("space-y-0.5 text-sm font-medium", AVVISO)}>{segnaliCommerciale(scelti[0]).map((s) => <li key={s}>{s}</li>)}</ul>}

        <section aria-labelledby="commerciale-venditori" className="rounded-xl border bg-card">
          <h2 id="commerciale-venditori" className="border-b p-3 text-sm font-semibold sm:px-4">Venditori</h2>
          <TabellaVenditori righe={venditori} conAzienda={!cliente} />
        </section>
        {cliente && <div className="grid grid-cols-1 gap-4 lg:grid-cols-2"><FasiAperte fasi={(data.fasi ?? []).filter((f) => f.company_id === cliente)} /><MotiviPerdita motivi={(data.motivi ?? []).filter((m) => m.company_id === cliente)} /></div>}
        <p className="text-xs text-muted-foreground">Conversione: quante opportunità nate nel periodo sono già vendite, quindi sale col tempo. Chiusura: vinte su vinte più perse nel periodo, senza le scartate. Appuntamenti: quelli dei calendari di vendita, senza annullati e riprogrammati. Ferma: aperta e senza movimento oltre il limite della sua fase. Sono gli stessi conti di Reportistica → Venditori del cliente.</p>
      </>}
    </div>
  );
}
