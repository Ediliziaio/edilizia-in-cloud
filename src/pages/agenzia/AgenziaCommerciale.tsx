/** /agenzia/commerciale — opportunità, appuntamenti, conversione e venditori di tutti i clienti. Stessi conti di Reportistica → Venditori del cliente. */
import { BriefcaseBusiness } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { AVVISO, Attesa, ConVariazione, Errore, Fascia, Esporta, NessunCliente, Periodo, Riquadro, Testata, Vuoto } from "@/components/agenzia/comuni";
import { Elenco, type Colonna } from "@/components/agenzia/Elenco";
import { LogoCliente } from "@/components/agenzia/LogoCliente";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { FasiAperte, MotiviPerdita, TabellaVenditori } from "@/components/agenzia/Commerciale";
import { OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useFiltriUrl } from "@/hooks/agenzia/useFiltriUrl";
import { useCommerciale } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { pct, perCliente, segnaliCommerciale, somma, sommaPrima, tassi, type ClienteCommerciale, type Prima } from "@/lib/agenzia/commerciale";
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

  const colonne: Colonna<ClienteCommerciale>[] = [
    { titolo: "Cliente", posto: "testa", classe: "min-w-60", ordina: (c) => c.azienda, cella: (c) => <div className="flex items-start gap-2.5"><LogoCliente nome={c.azienda} /><div className="min-w-0">
      <button type="button" onClick={() => cambia({ cliente: c.company_id })} className="break-words text-left font-semibold underline-offset-2 hover:underline">{c.azienda}</button>
      <p className="text-xs text-muted-foreground">{c.inCarico === 1 ? "1 venditore" : `${formatCount(c.inCarico)} venditori`}</p>
      {segnaliCommerciale(c).map((s) => <p key={s} className={cn("mt-0.5 text-xs font-medium", AVVISO)}>{s}</p>)}</div></div> },
    { titolo: "Nuove", numero: true, ordina: (c) => c.nuove, cella: (c) => <ConVariazione valore={formatCount(c.nuove)} adesso={c.nuove} prima={c.prima?.nuove ?? 0} /> },
    { titolo: "Appuntamenti", numero: true, ordina: (c) => c.appuntamenti, cella: (c) => formatCount(c.appuntamenti) },
    { titolo: "Vinte", numero: true, ordina: (c) => c.vinte, cella: (c) => formatCount(c.vinte) },
    { titolo: "Perse", numero: true, ordina: (c) => c.perse, cella: (c) => formatCount(c.perse) },
    { titolo: "Conversione", numero: true, ordina: (c) => tassi(c).conversione, cella: (c) => pct(tassi(c).conversione) },
    { titolo: "Chiusura", numero: true, ordina: (c) => tassi(c).chiusura, cella: (c) => pct(tassi(c).chiusura) },
    { titolo: "Venduto", numero: true, ordina: (c) => c.venduto || null, cella: (c) => <ConVariazione valore={euro(c.venduto)} adesso={c.venduto} prima={c.prima?.venduto ?? 0} /> },
    { titolo: "In trattativa", numero: true, ordina: (c) => c.in_trattativa || null, cella: (c) => euro(c.in_trattativa) },
  ];

  return (
    <div className="space-y-3 lg:space-y-4">
      <Testata titolo="Commerciale" azioni={<>
        {cliente && scelti.length > 0 && <>
          <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={inApertura !== null} onClick={() => void apri(cliente, "/azienda/marketing/opportunita")}>Opportunità</Button>
          <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={inApertura !== null} onClick={() => void apri(cliente, "/azienda/marketing/calendario")}>Appuntamenti</Button>
          <Button asChild size="sm" variant="outline" className={BOTTONE_SECONDARIO}><Link to={linkAttivita(cliente, "Parlare col titolare del commerciale", cliente)}>Crea attività</Link></Button>
        </>}
        <Esporta disabled={venditori.length === 0} onClick={() => scaricaCsv(`commerciale-agenzia-${dal}-${al}.csv`, creaCsv(
          ["Cliente", "Venditore", "Nuove opportunità", "Già vinte", "Conversione %", "Appuntamenti", "Effettuati", "Non presentati", "Senza esito", "Vinte", "Perse", "Chiusura %", "Venduto", "Aperte", "Ferme", "In trattativa"],
          venditori.map((v) => { const x = tassi(v); return [v.azienda, v.nome ?? "Senza venditore", v.nuove, v.convertite, perc(x.conversione), v.appuntamenti, v.effettuati, v.non_presentati, v.senza_esito, v.vinte, v.perse, perc(x.chiusura), v.venduto, v.aperte, v.ferme, v.in_trattativa]; })))} /></>} />
      <div className="flex flex-wrap items-center gap-2"><Periodo periodo={periodo} dal={dal} al={al} onChange={(p) => cambia({ periodo: p })} /></div>
      {error ? <Errore errore={error} riprova={refetch} /> : isPending ? <Attesa>Caricamento del commerciale…</Attesa> : clienti.length === 0 ? <NessunCliente /> : scelti.length === 0 ? (
        <div className="rounded-xl border bg-card"><Vuoto>Questo cliente non ha opportunità né appuntamenti nel periodo, oppure non ti ha aperto i suoi numeri.</Vuoto></div>
      ) : <>
        <Fascia label="Numeri del commerciale" title={cliente ? scelti[0].azienda : "Dalle opportunità alle vendite"} icon={BriefcaseBusiness}>
          <OperationalSummaryMetric label="Opportunità nuove" value={<ConVariazione suScuro valore={formatCount(tot.nuove)} adesso={tot.nuove} prima={prima.nuove} />} />
          <OperationalSummaryMetric label="Appuntamenti" value={<ConVariazione suScuro valore={formatCount(tot.appuntamenti)} adesso={tot.appuntamenti} prima={prima.appuntamenti} />} />
          <OperationalSummaryMetric label="Vendite" value={<ConVariazione suScuro valore={formatCount(tot.vinte)} adesso={tot.vinte} prima={prima.vinte} />} />
          <OperationalSummaryMetric label="Venduto" value={<ConVariazione suScuro valore={euro(tot.venduto)} adesso={tot.venduto} prima={prima.venduto} />} hint={t.medio ? `${formatCurrency(t.medio)} in media` : undefined} />
          <OperationalSummaryMetric label="Tasso di conversione" value={pct(t.conversione)} hint={`${formatCount(tot.convertite)} già vinte su ${formatCount(tot.nuove)} nuove`} />
          <OperationalSummaryMetric label="Tasso di chiusura" value={pct(t.chiusura)} hint={`${formatCount(tot.vinte)} vinte, ${formatCount(tot.perse)} perse${chiusuraPrima !== null ? `, prima ${pct(chiusuraPrima)}` : ""}`} />
          <OperationalSummaryMetric label="Si presentano" value={pct(t.presenza)} hint={tot.senza_esito > 0 ? `${formatCount(tot.senza_esito)} appuntamenti senza esito` : undefined} />
          <OperationalSummaryMetric label="In trattativa" value={euro(tot.in_trattativa)} hint={`${formatCount(tot.aperte)} aperte, ${formatCount(tot.ferme)} ferme`} />
        </Fascia>

        {cliente && segnaliCommerciale(scelti[0]).length > 0 && <ul className={cn("space-y-0.5 text-sm font-medium", AVVISO)}>{segnaliCommerciale(scelti[0]).map((s) => <li key={s}>{s}</li>)}</ul>}
        {!cliente && <Riquadro titolo="Clienti" conto={String(clienti.length)}><Elenco etichetta="Commerciale cliente per cliente" righe={clienti} colonne={colonne} chiave={(c) => c.company_id} /></Riquadro>}
        <Riquadro titolo="Venditori" conto={String(venditori.filter((v) => v.venditore_id).length)}><TabellaVenditori righe={venditori} conAzienda={!cliente} /></Riquadro>
        {cliente && <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:gap-4"><FasiAperte fasi={(data.fasi ?? []).filter((f) => f.company_id === cliente)} /><MotiviPerdita motivi={(data.motivi ?? []).filter((m) => m.company_id === cliente)} /></div>}
        <p className="text-xs text-muted-foreground">Conversione: quante opportunità nate nel periodo sono già vendite, quindi sale col tempo. Chiusura: vinte su vinte più perse nel periodo, senza le scartate. Appuntamenti: quelli dei calendari di vendita, senza annullati e riprogrammati. Ferma: aperta e senza movimento oltre il limite della sua fase. Sono gli stessi conti di Reportistica → Venditori del cliente.</p>
      </>}
    </div>
  );
}
