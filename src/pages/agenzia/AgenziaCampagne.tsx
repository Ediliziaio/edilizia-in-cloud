/** /agenzia/campagne — spesa e resa di tutte le campagne, confronto fra clienti e quelle da guardare. Sola lettura. */
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AVVISO, Attesa, ConVariazione, Errore, Fascia, Esporta, FILTRO, GRAVE, Periodo, Pillole, Riquadro, Tagliato, Testata, Vuoto } from "@/components/agenzia/comuni";
import { Elenco, type Colonna } from "@/components/agenzia/Elenco";
import { LogoCliente } from "@/components/agenzia/LogoCliente";
import { OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useFiltriUrl } from "@/hooks/agenzia/useFiltriUrl";
import { useCampagneClienti, useSchedeClienti } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { CANALI, costoLead, linkAttivita, mediaPerCliente, nomeCanale, righeOltre, segnaliCampagna, type CampagnaClienti } from "@/lib/agenzia/lavoro";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { creaCsv, dataBreve, intervalloPeriodo, leggiPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const euro = (v: number | null) => (v === null || v === 0 ? "—" : formatCurrency(v));
const ORDINI = [{ value: "spesa", label: "Più spesa" }, { value: "lead", label: "Più lead" }, { value: "costo", label: "Costo per lead più alto" }, { value: "valore", label: "Più venduto" }] as const;
const due = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

function somma(righe: CampagnaClienti[]) {
  const spesa = righe.reduce((t, c) => t + (c.spesa ?? 0), 0), prima = righe.reduce((t, c) => t + (c.spesa_prec ?? 0), 0);
  const notorieta = righe.reduce((t, c) => t + (c.notorieta ? c.spesa ?? 0 : 0), 0);
  // Il costo per lead guarda solo chi ha speso per avere lead: il passaparola lo abbasserebbe per finta.
  const conSpesa = righe.filter((c) => c.spesa && !c.notorieta);
  const lead = righe.reduce((t, c) => t + c.lead, 0), vendite = righe.reduce((t, c) => t + c.vendite, 0), valore = righe.reduce((t, c) => t + c.valore, 0);
  return { spesa, prima, notorieta, lead, vendite, valore, cpl: costoLead(spesa - notorieta, conSpesa.reduce((t, c) => t + c.lead, 0)) };
}

export default function AgenziaCampagne() {
  useSEO({ title: "Campagne dei clienti", noindex: true });
  const { leggi, cambia } = useFiltriUrl();
  const periodo = leggiPeriodo(leggi("periodo"));
  const { dal, al } = intervalloPeriodo(periodo);
  const { data, error, isPending, refetch } = useCampagneClienti(dal, al);
  const schede = useSchedeClienti(al);
  const { apri, inApertura } = useApriCliente();
  const cliente = leggi("cliente"), canale = leggi("canale"), soloGuai = leggi("vista") === "guardare";
  const ordine = ORDINI.find((o) => o.value === leggi("ordine"))?.value ?? "spesa";

  const tutte = useMemo(() => {
    const medie = mediaPerCliente(data ?? []);
    const obiettivi = new Map((schede.data ?? []).map((s) => [s.company_id, s.costo_lead]));
    return (data ?? []).map((c) => ({ ...c, cpl: c.notorieta ? null : costoLead(c.spesa, c.lead), segnali: segnaliCampagna(c, obiettivi.get(c.company_id) ?? null, medie.get(c.company_id) ?? null) }));
  }, [data, schede.data]);
  const clienti = useMemo(() => [...new Map(tutte.map((c) => [c.company_id, c.azienda]))].map(([id, nome]) => ({ id, nome, righe: tutte.filter((c) => c.company_id === id), ...somma(tutte.filter((c) => c.company_id === id)) }))
    .sort((a, b) => b.spesa - a.spesa || b.lead - a.lead), [tutte]);
  const scelte = tutte.filter((c) => (!cliente || c.company_id === cliente) && (!canale || c.canale === canale));
  const daGuardare = scelte.filter((c) => c.segnali.length > 0).length;
  const peso = { spesa: (c: (typeof tutte)[number]) => c.spesa ?? 0, lead: (c: (typeof tutte)[number]) => c.lead, costo: (c: (typeof tutte)[number]) => c.cpl ?? 0, valore: (c: (typeof tutte)[number]) => c.valore }[ordine];
  const visibili = scelte.filter((c) => !soloGuai || c.segnali.length > 0).sort((a, b) => peso(b) - peso(a) || a.campagna.localeCompare(b.campagna, "it"));
  const oltre = righeOltre(data), senzaFiltri = !cliente && !canale;
  // Elenco tagliato e nessun filtro: spesa, lead, vendite e venduto in alto sono quelli di tutte le campagne, dal server.
  const tot = (() => {
    const t = somma(scelte), r = data?.[0];
    if (oltre === null || !senzaFiltri || !r) return t;
    return { ...t, spesa: Number(r.spesa_totale) || 0, lead: Number(r.lead_totali) || 0, vendite: Number(r.vendite_totali) || 0, valore: Number(r.valore_totale) || 0 };
  })();
  const totale = clienti.reduce((t, c) => t + c.spesa, 0);

  type Campagna = (typeof tutte)[number]; type Cliente = (typeof clienti)[number];
  const colonneClienti: Colonna<Cliente>[] = [
    { titolo: "Cliente", posto: "testa", classe: "min-w-52", ordina: (c) => c.nome, cella: (c) => <div className="flex items-center gap-2.5"><LogoCliente nome={c.nome} /><button type="button" onClick={() => cambia({ cliente: c.id })} className="min-w-0 break-words text-left font-semibold underline-offset-2 hover:underline">{c.nome}</button></div> },
    { titolo: "Quota di spesa", posto: "riga", classe: "w-1/4 align-middle", cella: (c) => <span role="img" aria-label={`${Math.round(totale > 0 ? (c.spesa / totale) * 100 : 0)}% della spesa`} className="block h-2 rounded bg-muted"><span className="block h-2 rounded bg-[#2a78d6]" style={{ width: `${totale > 0 ? (c.spesa / totale) * 100 : 0}%` }} /></span> },
    { titolo: "Spesa", numero: true, ordina: (c) => c.spesa || null, cella: (c) => <ConVariazione neutra valore={euro(c.spesa)} adesso={c.spesa} prima={c.prima} /> },
    { titolo: "Lead", numero: true, ordina: (c) => c.lead, cella: (c) => formatCount(c.lead) },
    { titolo: "Costo per lead", numero: true, ordina: (c) => c.cpl, cella: (c) => euro(c.cpl) },
    { titolo: "Vendite", numero: true, ordina: (c) => c.vendite, cella: (c) => formatCount(c.vendite) },
    { titolo: "Venduto", numero: true, ordina: (c) => c.valore || null, cella: (c) => euro(c.valore) },
  ];
  const colonne: Colonna<Campagna>[] = [
    { titolo: "Campagna", posto: "testa", classe: "min-w-64", ordina: (c) => c.campagna, cella: (c) => <>
      <p className="break-words font-semibold">{c.campagna}</p>
      <p className="break-words text-xs text-muted-foreground">{[cliente ? null : c.azienda, nomeCanale(c.canale), c.notorieta ? "notorietà" : null, c.ultima_spesa ? `ultima spesa ${dataBreve(c.ultima_spesa)}` : null].filter(Boolean).join(" · ")}</p>
      {c.segnali.map((s) => <p key={s.testo} className={cn("mt-0.5 text-xs font-medium", s.grave ? GRAVE : AVVISO)}>{s.grave ? "Urgente: " : ""}{s.testo}</p>)}</> },
    { titolo: "Spesa", numero: true, ordina: (c) => c.spesa || null, cella: (c) => <ConVariazione neutra valore={euro(c.spesa)} adesso={c.spesa ?? 0} prima={c.spesa_prec ?? 0} /> },
    { titolo: "Lead", numero: true, ordina: (c) => c.lead, cella: (c) => <ConVariazione valore={formatCount(c.lead)} adesso={c.lead} prima={c.lead_prec} /> },
    { titolo: "Costo per lead", numero: true, ordina: (c) => c.cpl, cella: (c) => euro(c.cpl) },
    { titolo: "Vendite", numero: true, ordina: (c) => c.vendite, cella: (c) => formatCount(c.vendite) },
    { titolo: "Venduto", numero: true, ordina: (c) => c.valore || null, cella: (c) => euro(c.valore) },
    { titolo: "Azioni", posto: "azioni", cella: (c) => <>
      <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs max-lg:h-10 max-lg:text-sm" disabled={inApertura !== null} aria-label={`Apri le campagne di ${c.azienda}`} onClick={() => void apri(c.company_id, "/azienda/marketing/pubblicita")}>{inApertura === c.company_id ? "Apertura…" : "Apri"}</Button>
      <Button asChild size="sm" variant="outline" className="h-8 px-2.5 text-xs max-lg:h-10 max-lg:text-sm"><Link aria-label={`Crea attività per ${c.campagna}`} to={linkAttivita(c.company_id, `Rivedere la campagna ${c.campagna}`, cliente)}>Crea attività</Link></Button></> },
  ];

  return (
    <div className="space-y-3 lg:space-y-4">
      <Testata titolo="Campagne" azioni={<Esporta disabled={visibili.length === 0} onClick={() => scaricaCsv(`campagne-agenzia-${dal}-${al}.csv`, creaCsv(
        ["Cliente", "Campagna", "Canale", "Spesa", "Spesa periodo prima", "Lead", "Lead periodo prima", "Costo per lead", "Vendite", "Valore", "Da guardare"],
        visibili.map((c) => [c.azienda, c.campagna, nomeCanale(c.canale), due(c.spesa || null), due(c.spesa_prec || null), c.lead, c.lead_prec, due(c.cpl), c.vendite, due(c.valore), c.segnali.map((s) => s.testo).join("; ")])))} />} />
      <div className="flex flex-wrap items-center gap-2">
        <Periodo periodo={periodo} dal={dal} al={al} onChange={(p) => cambia({ periodo: p })} />
        <select aria-label="Canale" className={FILTRO} value={canale} onChange={(e) => cambia({ canale: e.target.value })}><option value="">Tutti i canali</option>{CANALI.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
      </div>
      {error ? <Errore errore={error} riprova={refetch} /> : isPending ? <Attesa>Caricamento delle campagne…</Attesa> : data.length === 0 ? (
        <div className="rounded-xl border bg-card"><Vuoto>Nessuna campagna con spesa o lead in questo periodo.</Vuoto></div>
      ) : <>
        <Fascia label="Numeri delle campagne" title={scelte.length === 1 ? "1 campagna" : `${formatCount(scelte.length)} campagne`} icon={Megaphone}>
          <OperationalSummaryMetric label="Spesa" value={<ConVariazione suScuro neutra valore={euro(tot.spesa)} adesso={tot.spesa} prima={tot.prima} />} />
          <OperationalSummaryMetric label="Lead dalle campagne" value={<ConVariazione suScuro valore={formatCount(tot.lead)} adesso={tot.lead} prima={scelte.reduce((t, c) => t + c.lead_prec, 0)} />} />
          <OperationalSummaryMetric label="Costo per lead" value={euro(tot.cpl)} hint={tot.notorieta > 0 ? `Senza ${formatCurrency(tot.notorieta)} di notorietà` : undefined} />
          <OperationalSummaryMetric label="Vendite da questi lead" value={formatCount(tot.vendite)} hint={tot.valore > 0 ? formatCurrency(tot.valore) : undefined} />
        </Fascia>

        <Tagliato mostrate={data.length} totale={oltre} cosa="campagne, quelle con più spesa," nota={senzaFiltri ? "Spesa, lead e vendite in alto contano tutte; costo per lead, elenco e confronto solo quelle mostrate." : "I numeri qui sotto contano solo quelle mostrate."} />
        {!cliente && clienti.length > 1 && <Riquadro titolo="Confronto tra clienti" conto={String(clienti.length)}><Elenco etichetta="Confronto tra clienti" righe={clienti} colonne={colonneClienti} chiave={(c) => c.id} /></Riquadro>}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Pillole etichetta="Quali campagne" scelta={soloGuai ? "guardare" : ""} onChange={(v) => cambia({ vista: v })} voci={[{ value: "", label: "Tutte", n: scelte.length }, { value: "guardare", label: "Da guardare", n: daGuardare }]} />
          <select aria-label="Ordina per" className={cn(FILTRO, "lg:hidden")} value={ordine} onChange={(e) => cambia({ ordine: e.target.value })}>{ORDINI.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        </div>
        <Riquadro titolo="Elenco delle campagne" conto={formatCount(visibili.length)}
          nota="Qui il costo per lead conta solo i lead arrivati dalle campagne; nella Panoramica li conta tutti. Le vendite sono quelle nate dai lead arrivati nel periodo. Una campagna è «da guardare» quando spende senza lead, supera l’obiettivo del cliente o costa molto più di prima.">
          {visibili.length === 0 ? <Vuoto>{soloGuai ? "Nessuna campagna da guardare: spesa e costi sono nella norma." : "Nessuna campagna con questi filtri."}</Vuoto> : <Elenco etichetta="Campagne" righe={visibili} colonne={colonne} chiave={(c) => `${c.company_id}-${c.chiave}`} />}
        </Riquadro>
      </>}
    </div>
  );
}
