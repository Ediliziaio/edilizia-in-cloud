/** /agenzia — la panoramica di tutti i clienti: lead, vendite, spesa e cosa guardare prima. */
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LayoutDashboard, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AVVISO, Attesa, ConVariazione, Errore, Fascia, Esporta, FILTRO, GRAVE, Periodo, Riquadro, Testata, Vuoto } from "@/components/agenzia/comuni";
import { Elenco, type Colonna } from "@/components/agenzia/Elenco";
import { LogoCliente } from "@/components/agenzia/LogoCliente";
import { LeadAlGiorno } from "@/components/piu-aziende/LeadAlGiorno";
import { OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useClientiAgenzia } from "@/hooks/agenzia/useAgenzia";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useAttivitaAgenzia, usePersoneAgenzia, useSchedeClienti } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { avanzamento, passoMese, type SchedaCliente } from "@/lib/agenzia/lavoro";
import { avvisiCliente, costoLeadTotale, indici, leadDiTutti, totali, type AvvisoAgenzia, type ClienteAgenzia } from "@/lib/agenzia/riepilogo";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { creaCsv, giornoIso, intervalloPeriodo, leggiPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const euro = (v: number | null) => (v === null ? "—" : formatCurrency(v));
const ORDINI = [
  { value: "attenzione", label: "Prima chi ha bisogno" }, { value: "lead", label: "Più lead" },
  { value: "spesa", label: "Più spesa" }, { value: "valore", label: "Più venduto" }, { value: "nome", label: "Nome" },
] as const;

export default function AgenziaClienti() {
  useSEO({ title: "Area agenzia", noindex: true });
  const [params, setParams] = useSearchParams();
  const periodo = leggiPeriodo(params.get("periodo"));
  const cerca = params.get("q") ?? "";
  const ordine = ORDINI.find((o) => o.value === params.get("ordine"))?.value ?? "attenzione";
  const { dal, al } = intervalloPeriodo(periodo);
  const { data, error, isPending, refetch } = useClientiAgenzia(dal, al);
  const { apri, inApertura } = useApriCliente();
  const cambia = (chiave: string, valore: string) => setParams((prima) => {
    const p = new URLSearchParams(prima);
    if (valore) p.set(chiave, valore); else p.delete(chiave);
    return p;
  }, { replace: true });

  const schede = useSchedeClienti(al), persone = usePersoneAgenzia(), attivita = useAttivitaAgenzia();
  const io = persone.data?.find((p) => p.io)?.id ?? "";
  const miei = params.get("seguiti") === "io" && io !== "";
  const oggi = giornoIso(new Date());
  const scadute = (attivita.data ?? []).filter((a) => a.scadenza !== null && a.scadenza <= oggi);
  const tot = useMemo(() => totali(data ?? []), [data]);
  const ix = indici(tot);
  const clienti = useMemo(() => {
    const peso = { attenzione: (c: Riga) => c.avvisi.reduce((t, a) => t + (a.grave ? 10 : 1), 0), lead: (c: Riga) => c.lead, spesa: (c: Riga) => c.ix.spesa, valore: (c: Riga) => c.valore_vendite, nome: () => 0 }[ordine];
    const perCliente = new Map((schede.data ?? []).map((s) => [s.company_id, s]));
    return (data ?? []).map((c) => {
      const scheda = perCliente.get(c.company_id);
      // Gli obiettivi sono mensili: su un trimestre non c'è niente da giudicare.
      const fuori = scheda && passoMese(dal, al) && c.livello === "completo" ? avanzamento(c, scheda, dal, al).filter((m) => m.esito === "fuori" || m.esito === "attenzione") : [];
      const avvisi = [...avvisiCliente(c), ...fuori.map((m) => ({ testo: `${m.titolo}: ${m.testo.charAt(0).toLowerCase()}${m.testo.slice(1)}`, grave: m.esito === "fuori", pagina: `/agenzia/obiettivi${periodo === "mese-scorso" ? "?mese=scorso" : ""}` }))];
      return { ...c, scheda, avvisi, ix: indici(c) };
    })
      .filter((c) => (!miei || c.scheda?.referente_id === io) && `${c.nome} ${c.citta ?? ""}`.toLowerCase().includes(cerca.trim().toLowerCase()))
      .sort((a, b) => peso(b) - peso(a) || a.nome.localeCompare(b.nome, "it"));
  }, [data, schede.data, cerca, ordine, miei, io, dal, al, periodo]);

  function esporta() {
    scaricaCsv(`clienti-agenzia-${dal}-${al}.csv`, creaCsv(
      ["Cliente", "Lead", "Lead periodo prima", "Appuntamenti", "Vendite", "Valore vendite", "Spesa Meta", "Spesa Google", "Altri costi", "Costo per lead", "Costo per vendita", "Lead senza risposta", "Ore al primo contatto"],
      clienti.filter((c) => c.livello === "completo").map((c) => [c.nome, c.lead, c.lead_prec, c.appuntamenti, c.vendite, c.valore_vendite, c.spesa_meta, c.spesa_google, c.spesa_altro,
        c.ix.cpl === null ? null : Math.round(c.ix.cpl * 100) / 100, c.ix.costoVendita === null ? null : Math.round(c.ix.costoVendita * 100) / 100, c.ferme, c.ore_primo_contatto]),
    ));
  }

  const visibili = clienti.filter((c) => c.livello === "completo"), chiusi = clienti.filter((c) => c.livello !== "completo");
  const daFare = clienti.flatMap((c) => c.avvisi.map((a) => ({ c, a }))).sort((x, y) => Number(y.a.grave) - Number(x.a.grave));
  const serie = useMemo(() => leadDiTutti(data ?? []), [data]);
  const avviso = (c: Riga, a: AvvisoAgenzia, testo: string, stile: string) => a.pagina.startsWith("/agenzia")
    ? <Link key={a.testo} className={stile} to={a.pagina.startsWith("/agenzia/lead") ? `${a.pagina}&periodo=${periodo}` : a.pagina}>{testo}</Link>
    : <button type="button" key={a.testo} disabled={inApertura !== null} onClick={() => void apri(c.company_id, a.pagina)} className={stile}>{testo}</button>;

  const colonne: Colonna<Riga>[] = [
    { titolo: "Cliente", posto: "testa", classe: "min-w-52", ordina: (c) => c.nome, cella: (c) => (
      <div className="flex items-start gap-2.5"><LogoCliente nome={c.nome} logo={c.logo_url} /><div className="min-w-0">
        <Link to={`/agenzia/clienti/${c.company_id}?periodo=${periodo}`} aria-label={`Report di ${c.nome}`} className="break-words font-semibold underline-offset-2 hover:underline">{c.nome}</Link>
        <p className="text-xs text-muted-foreground">{[c.propria ? "la tua azienda" : null, c.citta, c.scheda?.referente ? `lo segue ${c.scheda.referente}` : null].filter(Boolean).join(" · ")}</p>
      </div></div>) },
    { titolo: "Lead", numero: true, ordina: (c) => c.lead, cella: (c) => <ConVariazione valore={formatCount(c.lead)} adesso={c.lead} prima={c.lead_prec} /> },
    { titolo: "Appuntamenti", numero: true, ordina: (c) => c.appuntamenti, cella: (c) => formatCount(c.appuntamenti) },
    { titolo: "Vendite", numero: true, ordina: (c) => c.vendite, cella: (c) => formatCount(c.vendite) },
    { titolo: "Venduto", numero: true, ordina: (c) => c.valore_vendite, cella: (c) => (c.valore_vendite > 0 ? formatCurrency(c.valore_vendite) : "—") },
    { titolo: "Spesa", numero: true, ordina: (c) => c.ix.spesa || null, cella: (c) => (c.ix.spesa > 0 ? formatCurrency(c.ix.spesa) : "—") },
    { titolo: "Costo per lead", numero: true, ordina: (c) => c.ix.cpl, cella: (c) => euro(c.ix.cpl) },
    { titolo: "Primo contatto", numero: true, ordina: (c) => c.ore_primo_contatto, cella: (c) => (c.ore_primo_contatto === null ? "—" : `${String(c.ore_primo_contatto).replace(".", ",")} ore`) },
    { titolo: "Azioni", posto: "azioni", cella: (c) => <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs max-lg:h-10 max-lg:text-sm" disabled={inApertura !== null} aria-label={`Apri il marketing di ${c.nome}`} onClick={() => void apri(c.company_id, "/azienda/marketing")}>{inApertura === c.company_id ? "Apertura…" : "Entra"}</Button> },
  ];

  return (
    <div className="space-y-3 lg:space-y-4">
      <Testata titolo="Panoramica" azioni={<Esporta disabled={visibili.length === 0} onClick={esporta} />} />
      <div className="flex flex-wrap items-center gap-2">
        <Periodo periodo={periodo} dal={dal} al={al} onChange={(p) => cambia("periodo", p)} />
        {io && (schede.data ?? []).some((s) => s.referente_id) && <label className="flex h-8 items-center gap-2 text-xs max-lg:h-10 max-lg:text-sm"><input type="checkbox" className="size-4" checked={miei} onChange={(e) => cambia("seguiti", e.target.checked ? "io" : "")} /> Solo i clienti che seguo</label>}
      </div>

      {error ? <Errore errore={error} riprova={refetch} /> : isPending ? <Attesa>Caricamento dei clienti…</Attesa> : data.length === 0 ? (
        <div className="rounded-xl border bg-card p-5 text-sm">
          <p className="font-medium">Nessun cliente collegato</p>
          <p className="mt-1 text-muted-foreground">Il cliente ti collega da Impostazioni → Persone → Da altre aziende, con la tua email, e ti dà i permessi di Marketing.</p>
        </div>
      ) : <>
        <Fascia label="Numeri di tutti i clienti" title={tot.clienti === 1 ? "1 cliente" : `${formatCount(tot.clienti)} clienti`} icon={LayoutDashboard}>
          <OperationalSummaryMetric label="Lead" value={<ConVariazione suScuro valore={formatCount(tot.lead)} adesso={tot.lead} prima={tot.lead_prec} />} />
          <OperationalSummaryMetric label="Appuntamenti" value={formatCount(tot.appuntamenti)} />
          <OperationalSummaryMetric label="Vendite" value={<ConVariazione suScuro valore={formatCount(tot.vendite)} adesso={tot.vendite} prima={tot.vendite_prec} />} />
          <OperationalSummaryMetric label="Venduto" value={<ConVariazione suScuro valore={tot.valore_vendite > 0 ? formatCurrency(tot.valore_vendite) : "—"} adesso={tot.valore_vendite} prima={tot.valore_vendite_prec} />} />
          <OperationalSummaryMetric label="Spesa pubblicitaria" value={ix.spesa > 0 ? formatCurrency(ix.spesa) : "—"} />
          <OperationalSummaryMetric label="Costo per lead" value={euro(costoLeadTotale(data))} hint="Solo i clienti con spesa registrata" />
          <OperationalSummaryMetric label="Ritorno sulla spesa" value={tot.ritorno === null ? "—" : `${tot.ritorno.toFixed(1).replace(".", ",")}×`} hint="Tutto il venduto diviso spesa" />
          <OperationalSummaryMetric label="Lead senza risposta" value={formatCount(tot.ferme)} tone={tot.ferme > 0 ? "amber" : undefined} />
        </Fascia>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-4">
          <LeadAlGiorno serie={serie} />
          <Riquadro titolo="Da guardare" conto={daFare.length ? String(daFare.length) : undefined} destra={scadute.length > 0 && <Link to="/agenzia/attivita" className={cn("py-1 text-xs font-medium underline-offset-2 hover:underline", GRAVE)}>{scadute.length === 1 ? "1 attività da fare oggi o in ritardo" : `${formatCount(scadute.length)} attività da fare oggi o in ritardo`}</Link>}>
            {daFare.length === 0 ? <Vuoto>Niente da sistemare adesso.</Vuoto> : <ul className="max-h-48 divide-y overflow-y-auto">{daFare.map(({ c, a }) => (
              <li key={`${c.company_id}-${a.testo}`} className="flex items-start gap-2.5 px-3 py-2 sm:px-4"><span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 rounded-full", a.grave ? "bg-red-600" : "bg-amber-500")} />
                <div className="min-w-0 text-left text-[13px]">{avviso(c, a, `${a.grave ? "Urgente: " : ""}${a.testo}`, cn("text-left font-medium underline-offset-2 hover:underline", a.grave ? GRAVE : AVVISO))}<p className="truncate text-xs text-muted-foreground">{c.nome}</p></div></li>
            ))}</ul>}
          </Riquadro>
        </div>

        <Riquadro titolo="Clienti" conto={`${visibili.length} di ${data.length}`} destra={<div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <select aria-label="Ordina per" value={ordine} onChange={(e) => cambia("ordine", e.target.value)} className={FILTRO}>{ORDINI.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          <div className="relative w-full sm:w-56"><Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Cerca cliente" placeholder="Cerca cliente" className="h-8 pl-8 text-xs max-lg:h-10 max-lg:text-sm" value={cerca} onChange={(e) => cambia("q", e.target.value)} /></div></div>}>
          {visibili.length === 0 ? <Vuoto>{miei && !cerca ? "Nessun cliente è affidato a te." : "Nessun cliente con questi filtri."}</Vuoto> : <Elenco etichetta="Clienti" righe={visibili} colonne={colonne} chiave={(c) => c.company_id} />}
        </Riquadro>
        {chiusi.length > 0 && <Riquadro titolo="Clienti senza numeri" conto={String(chiusi.length)}><ul className="divide-y">{chiusi.map((c) => (
          <li key={c.company_id} className="flex flex-wrap items-center gap-2.5 p-3 sm:px-4"><LogoCliente nome={c.nome} logo={c.logo_url} /><div className="min-w-0 flex-1 basis-56"><p className="break-words text-[13px] font-semibold">{c.nome}</p>
            <p className="text-xs text-muted-foreground">{c.livello === "limitato" ? "Il cliente ti ha aperto solo una parte del CRM: i totali non sono visibili, i tuoi lead li trovi dentro l’azienda." : "I numeri non sono visibili: chiedi al cliente il permesso «Dashboard marketing» o «Report marketing»."}</p></div>
            {c.livello === "limitato" && <Button size="sm" variant="outline" disabled={inApertura !== null} aria-label={`Apri il marketing di ${c.nome}`} onClick={() => void apri(c.company_id, "/azienda/marketing")}>{inApertura === c.company_id ? "Apertura…" : "Entra"}</Button>}</li>
        ))}</ul></Riquadro>}
      </>}
    </div>
  );
}

type Riga = ClienteAgenzia & { scheda?: SchedaCliente; avvisi: ReturnType<typeof avvisiCliente>; ix: ReturnType<typeof indici> };
