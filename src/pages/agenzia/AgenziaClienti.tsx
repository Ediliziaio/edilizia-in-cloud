/** /agenzia — la panoramica di tutti i clienti: lead, vendite, spesa e cosa guardare prima. */
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LayoutDashboard, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Attesa, ConVariazione, Errore, Fascia, Esporta, FILTRO, GRAVE, Periodo, Pillole, Riquadro, Testata, Vuoto } from "@/components/agenzia/comuni";
import { DaVerificare } from "@/components/agenzia/DaVerificare";
import { SpiegaKpi } from "@/components/agenzia/SpiegaKpi";
import { ElencoClienti, type RigaCliente } from "@/components/agenzia/ElencoClienti";
import { LogoCliente } from "@/components/agenzia/LogoCliente";
import { LeadAlGiorno } from "@/components/piu-aziende/LeadAlGiorno";
import { OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useClientiAgenzia, useStoricoPortafoglio } from "@/hooks/agenzia/useAgenzia";
import { giorniFra, periodiPrecedenti, periodoIntero, solitoPortafoglio } from "@/lib/agenzia/storico";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useAttivitaAgenzia, usePersoneAgenzia, useSchedeClienti } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { avanzamento, passoMese } from "@/lib/agenzia/lavoro";
import { avvisiCliente, costoLeadTotale, indici, leadDiTutti, totali, type AvvisoAgenzia } from "@/lib/agenzia/riepilogo";
import { contestoDaSchede, datiInsufficienti, segnalazioniCliente, type Segnalazione } from "@/lib/agenzia/segnalazioni";
import { linkSeguito, ordinaPerSeguito, seguitoAperto } from "@/lib/agenzia/seguito";
import { VISTE, inVista, leggiVista } from "@/lib/agenzia/viste";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { creaCsv, dataBreve, giornoIso, intervalloPeriodo, leggiPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const euro = (v: number | null) => (v === null ? "—" : formatCurrency(v));
const ORDINI = [
  { value: "attenzione", label: "Prima chi ha bisogno" }, { value: "lead", label: "Più lead" },
  { value: "valore", label: "Più venduto" }, { value: "vendite", label: "Più vendite" },
  { value: "appuntamenti", label: "Più appuntamenti" }, { value: "solito", label: "Più sotto il solito" }, { value: "spesa", label: "Più spesa" }, { value: "costo", label: "Lead più cari" }, { value: "lenti", label: "Più lenti a rispondere" }, { value: "nome", label: "Nome" },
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
  // Il solito: i tre mesi prima, letti dopo i numeri principali. Trimestre e anno non ne hanno uno utile.
  const precedenti = useMemo(() => periodiPrecedenti(periodo, dal), [periodo, dal]);
  const storico = useStoricoPortafoglio(precedenti, !!data);
  const solito = useMemo(() => storico.pronto ? solitoPortafoglio(data ?? [], giorniFra(dal, al), storico.periodi.map((p) => ({ clienti: p.clienti, giorni: giorniFra(p.dal, p.al) }))) : null,
    [storico.pronto, storico.periodi, data, dal, al]);
  const quale = periodoIntero(dal, al, periodo) ? "la media dei 3 mesi prima" : "il ritmo dei 3 mesi prima, riportato ai giorni passati";
  const io = persone.data?.find((p) => p.io)?.id ?? "";
  const miei = params.get("seguiti") === "io" && io !== "";
  const oggi = giornoIso(new Date());
  const clienti = useMemo(() => {
    const peso = { attenzione: (c: RigaCliente) => c.avvisi.reduce((t, a) => t + (a.grave ? 10 : 1), 0), lead: (c: RigaCliente) => c.lead, spesa: (c: RigaCliente) => c.ix.spesa, valore: (c: RigaCliente) => c.valore_vendite,
      vendite: (c: RigaCliente) => c.vendite, appuntamenti: (c: RigaCliente) => c.appuntamenti, solito: (c: RigaCliente) => (c.solito?.lead.scarto === null || !c.solito ? -1e9 : -c.solito.lead.scarto), costo: (c: RigaCliente) => c.ix.cpl ?? -1, lenti: (c: RigaCliente) => c.ore_primo_contatto ?? -1, nome: () => 0 }[ordine];
    const perCliente = new Map((schede.data ?? []).map((s) => [s.company_id, s]));
    // Le soglie col costo per lead del mese scelto; su un trimestre non c'è un obiettivo che valga.
    const contesto = passoMese(dal, al) ? contestoDaSchede(schede.data) : contestoDaSchede([]);
    return (data ?? []).map((c) => {
      const scheda = perCliente.get(c.company_id);
      // Gli obiettivi sono mensili: su un trimestre non c'è niente da giudicare.
      const misure = scheda && passoMese(dal, al) && c.livello === "completo" ? avanzamento(c, scheda, dal, al) : [];
      const fuori = misure.filter((m) => m.esito === "fuori" || m.esito === "attenzione");
      const avvisi = [...avvisiCliente(c, contesto(c)), ...fuori.map((m) => ({ testo: `${m.titolo}: ${m.testo.charAt(0).toLowerCase()}${m.testo.slice(1)}`, grave: m.esito === "fuori", pagina: `/agenzia/obiettivi${periodo === "mese-scorso" ? "?mese=scorso" : ""}` }))];
      const daVerificare: Segnalazione[] = [...segnalazioniCliente(c, contesto(c)), ...fuori.map((m) => ({
        id: `${c.company_id}:obiettivo:${m.chiave}`, company_id: c.company_id, cliente: c.nome, tipo: "rendimento" as const, grave: m.esito === "fuori",
        priorita: m.esito === "fuori" ? 300 : 120, titolo: `Obiettivo ${m.titolo.toLowerCase()}`, osservato: m.testo, confronto: null as string | null,
        spiegazione: "Il mese non sta andando come concordato", escludere: "Mese ancora all'inizio: il dato può recuperare",
        responsabile: "Agenzia" as const, azione: "Rivedere l'obiettivo col referente del cliente", pagina: `/agenzia/obiettivi${periodo === "mese-scorso" ? "?mese=scorso" : ""}`, casi: null as number | null }))];
      return { ...c, scheda, avvisi, daVerificare, ix: indici(c), obiettivoLead: misure.find((m) => m.chiave === "lead"), solito: solito?.get(c.company_id) };
    })
      .filter((c) => (!miei || c.scheda?.referente_id === io) && `${c.nome} ${c.citta ?? ""}`.toLowerCase().includes(cerca.trim().toLowerCase()))
      .sort((a, b) => peso(b) - peso(a) || a.nome.localeCompare(b.nome, "it"));
  }, [data, schede.data, cerca, ordine, miei, io, dal, al, periodo, solito]);

  function esporta() {
    scaricaCsv(`clienti-agenzia-${dal}-${al}.csv`, creaCsv(
      ["Cliente", "Lead", "Lead periodo prima", "Appuntamenti", "Vendite", "Valore vendite", "Spesa Meta", "Spesa Google", "Altri costi", "Costo per lead", "Costo per vendita", "Lead senza risposta", "Ore al primo contatto", "Lead rispetto al solito (%)"],
      inLista.map((c) => [c.nome, c.lead, c.lead_prec, c.appuntamenti, c.vendite, c.valore_vendite, c.spesa_meta, c.spesa_google, c.spesa_altro,
        c.ix.cpl === null ? null : Math.round(c.ix.cpl * 100) / 100, c.ix.costoVendita === null ? null : Math.round(c.ix.costoVendita * 100) / 100, c.ferme, c.ore_primo_contatto, c.solito?.lead.scarto == null ? null : Math.round(c.solito.lead.scarto * 100)]),
    ));
  }

  const visibili = clienti.filter((c) => c.livello === "completo"), chiusi = clienti.filter((c) => c.livello !== "completo");
  const vista = leggiVista(params.get("vista"));
  const inLista = visibili.filter(c => inVista(c, vista));
  // Stesso insieme per riepilogo, grafico, segnalazioni ed esportazione.
  const tot = totali(inLista), ix = indici(tot);
  const filtriAttivi = Boolean(cerca || vista || miei);
  const azzera = () => {
    const p = new URLSearchParams(params);
    for (const k of ["q", "vista", "seguiti"]) p.delete(k);
    setParams(p, { replace: true });
  };
  const scadute = (attivita.data ?? []).filter(a => a.scadenza !== null && a.scadenza <= oggi);
  // Quelle già prese in carico con un'attività non scaduta scendono in fondo, senza sparire.
  const daFare = ordinaPerSeguito(inLista.flatMap((c) => c.daVerificare).sort((a, b) => Number(b.grave) - Number(a.grave) || b.priorita - a.priorita || a.cliente.localeCompare(b.cliente, "it")), attivita.data ?? []);
  const pochiDati = datiInsufficienti(inLista);
  const conSpesa = inLista.filter((c) => c.ix.spesa > 0).length;
  const serie = leadDiTutti(inLista);
  const destinazione = (pagina: string, id: string) => {
    const [sezione, query] = pagina.split("?");
    const p = new URLSearchParams(query);
    p.set("cliente", id);
    if (sezione === "/agenzia/lead" || sezione === "/agenzia/campagne") p.set("periodo", periodo);
    return `${sezione}?${p}`;
  };
  const avviso = (c: Pick<RigaCliente, "company_id">, a: AvvisoAgenzia, testo: string, stile: string) => a.pagina.startsWith("/agenzia")
    ? <Link key={a.testo} className={stile} to={destinazione(a.pagina, c.company_id)}>{testo}</Link>
    : <button type="button" key={a.testo} disabled={inApertura !== null} onClick={() => void apri(c.company_id, a.pagina)} className={stile}>{testo}</button>;

  return (
    <div className="space-y-3 lg:space-y-4">
      <Testata titolo="Panoramica" azioni={<Esporta disabled={inLista.length === 0} onClick={esporta} />} />
      <div className="flex flex-wrap items-center gap-2">
        <Periodo periodo={periodo} dal={dal} al={al} onChange={(p) => cambia("periodo", p)} />
        {Boolean(data?.length) && <>
          <div className="relative w-full sm:w-56"><Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Cerca cliente" placeholder="Nome o città" className="h-8 pl-8 text-xs max-lg:h-10 max-lg:text-sm" value={cerca} onChange={(e) => cambia("q", e.target.value)} /></div>
          {filtriAttivi && <Button variant="ghost" size="sm" onClick={azzera}>Azzera filtri</Button>}
        </>}
        {io && (schede.data ?? []).some((s) => s.referente_id) && <label className="flex h-8 items-center gap-2 text-xs max-lg:h-10 max-lg:text-sm"><input type="checkbox" className="size-4" checked={miei} onChange={(e) => cambia("seguiti", e.target.checked ? "io" : "")} /> Solo i clienti che seguo</label>}
      </div>

      {error ? <Errore errore={error} riprova={refetch} /> : isPending ? <Attesa>Caricamento dei clienti…</Attesa> : data.length === 0 ? (
        <div className="rounded-xl border bg-card p-5 text-sm">
          <p className="font-medium">Nessun cliente collegato</p>
          <p className="mt-1 text-muted-foreground">Il cliente ti collega da Impostazioni → Persone → Da altre aziende, con la tua email, e ti dà i permessi di Marketing.</p>
        </div>
      ) : <>
        <Pillole etichetta="Viste dei clienti" scelta={vista} onChange={(v) => cambia("vista", v)} voci={VISTE.map((v) => ({ value: v.value, label: v.label, n: visibili.filter((c) => inVista(c, v.value)).length }))} />
        {inLista.length > 0 && <>
        <Fascia label={filtriAttivi ? "Numeri dei clienti filtrati" : "Numeri di tutti i clienti"} title={`${tot.clienti === 1 ? "1 cliente" : `${formatCount(tot.clienti)} clienti`}${filtriAttivi ? " nella vista" : ""}`} icon={LayoutDashboard}>
          <OperationalSummaryMetric label={<SpiegaKpi voce="lead">Lead</SpiegaKpi>} value={<ConVariazione suScuro valore={formatCount(tot.lead)} adesso={tot.lead} prima={tot.lead_prec} />} />
          <OperationalSummaryMetric label={<SpiegaKpi voce="appuntamenti">Appuntamenti</SpiegaKpi>} value={formatCount(tot.appuntamenti)} />
          <OperationalSummaryMetric label={<SpiegaKpi voce="vendite">Vendite</SpiegaKpi>} value={<ConVariazione suScuro valore={formatCount(tot.vendite)} adesso={tot.vendite} prima={tot.vendite_prec} />} />
          <OperationalSummaryMetric label={<SpiegaKpi voce="venduto">Venduto</SpiegaKpi>} value={<ConVariazione suScuro valore={tot.valore_vendite > 0 ? formatCurrency(tot.valore_vendite) : "—"} adesso={tot.valore_vendite} prima={tot.valore_vendite_prec} />} />
          <OperationalSummaryMetric label={<SpiegaKpi voce="spesa">Spesa pubblicitaria</SpiegaKpi>} value={ix.spesa > 0 ? formatCurrency(ix.spesa) : "—"} />
          <OperationalSummaryMetric label={<SpiegaKpi voce="cpl">Costo per lead</SpiegaKpi>} value={euro(costoLeadTotale(inLista))} hint={`Su ${formatCount(conSpesa)} clienti con spesa registrata`} />
          <OperationalSummaryMetric label={<SpiegaKpi voce="ritorno">Ritorno sulla spesa</SpiegaKpi>} value={tot.ritorno === null ? "—" : `${tot.ritorno.toFixed(1).replace(".", ",")}×`} hint={`Venduto / spesa, su ${formatCount(conSpesa)} clienti con spesa`} />
          <OperationalSummaryMetric label={<SpiegaKpi voce="senzaRisposta">Lead senza risposta</SpiegaKpi>} value={formatCount(tot.ferme)} tone={tot.ferme > 0 ? "amber" : undefined} />
        </Fascia>

        <div className="agenzia-priorita grid items-start gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-4">
          <div className="min-w-0 max-lg:order-last"><LeadAlGiorno serie={serie} /></div>
          <DaVerificare voci={daFare} referente={schede.error ? undefined : (seg) => (schede.data ?? []).find((s) => s.company_id === seg.company_id)?.referente ?? null}
            apri={(seg, testo, stile) => avviso(seg, { testo: seg.titolo, grave: seg.grave, pagina: seg.pagina }, testo, stile)}
            seguito={attivita.error ? undefined : (seg) => {
              const aperta = seguitoAperto(seg, attivita.data ?? []);
              if (!aperta) return <Link to={linkSeguito(seg, new Date(), "", (schede.data ?? []).find((s) => s.company_id === seg.company_id)?.referente ?? null)} className="inline-flex items-center font-medium text-primary underline-offset-2 hover:underline max-lg:min-h-10" aria-label={`Crea un'attività per ${seg.titolo}, ${seg.cliente}`}>Crea attività</Link>;
              const ritardo = aperta.scadenza !== null && aperta.scadenza < oggi;
              return <Link to={`/agenzia/attivita?cliente=${aperta.company_id}`} className={cn("inline-flex items-center underline-offset-2 hover:underline max-lg:min-h-10", ritardo ? GRAVE : "text-muted-foreground")}>
                {ritardo ? `Attività in ritardo: era per il ${dataBreve(aperta.scadenza ?? "")}${aperta.persona ? `, ${aperta.persona}` : ""}`
                  : `Già in carico${aperta.persona ? ` a ${aperta.persona}` : ""}${aperta.scadenza ? `, entro il ${dataBreve(aperta.scadenza)}` : ""}`}</Link>;
            }}
            destra={!filtriAttivi && scadute.length > 0 && <Link to="/agenzia/attivita?vista=entro-oggi" className={cn("py-1 text-xs font-medium underline-offset-2 hover:underline", GRAVE)}>{scadute.length === 1 ? "1 attività da fare oggi o in ritardo" : `${formatCount(scadute.length)} attività da fare oggi o in ritardo`}</Link>}
            nota={pochiDati.length > 0 ? `Pochi dati per giudicare: ${pochiDati.map((c) => c.nome).join(", ")} (meno di 10 lead e nessuna spesa).` : undefined} />
        </div>

        </>}
        <Riquadro titolo="Clienti" conto={vista ? `${inLista.length} di ${visibili.length}` : String(inLista.length)} nota={vista ? VISTE.find((v) => v.value === vista)?.spiega : undefined} destra={<div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <select aria-label="Ordina per" value={ordine} onChange={(e) => cambia("ordine", e.target.value)} className={cn(FILTRO, "max-sm:w-full")}>{ORDINI.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          </div>}>
          {inLista.length === 0 ? <Vuoto>{miei && !cerca && !vista ? "Nessun cliente è affidato a te." : "Nessun cliente con questi filtri."}</Vuoto> : <ElencoClienti righe={inLista} periodo={periodo} quale={quale} inApertura={inApertura} entra={(c) => void apri(c.company_id, "/azienda/marketing")} avviso={avviso} />}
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
