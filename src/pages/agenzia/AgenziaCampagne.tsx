/** /agenzia/campagne — spesa e resa di tutte le campagne, confronto fra clienti e quelle da guardare. Sola lettura. */
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Download, Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { AVVISO, Attesa, CAMPO, Errore, GRAVE, Pillole } from "@/components/agenzia/comuni";
import { BarraPeriodo } from "@/components/piu-aziende/BarraPeriodo";
import { Numero } from "@/components/piu-aziende/Numero";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useFiltriUrl } from "@/hooks/agenzia/useFiltriUrl";
import { useCampagneClienti, useSchedeClienti } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { CANALI, costoLead, linkAttivita, mediaPerCliente, nomeCanale, segnaliCampagna, type CampagnaClienti } from "@/lib/agenzia/lavoro";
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
  const tot = somma(scelte), massimo = Math.max(0, ...clienti.map((c) => c.spesa));

  return (
    <div className="space-y-4">
      <StudioPageHeader title="Campagne" icon={Megaphone} description="Spesa e resa di tutti i clienti. Per crearne o cambiarne una, scegli il cliente nel menu." action={
        <Button variant="outline" className="gap-1.5" disabled={visibili.length === 0} onClick={() => scaricaCsv(`campagne-agenzia-${dal}-${al}.csv`, creaCsv(
          ["Cliente", "Campagna", "Canale", "Spesa", "Spesa periodo prima", "Lead", "Lead periodo prima", "Costo per lead", "Vendite", "Valore", "Da guardare"],
          visibili.map((c) => [c.azienda, c.campagna, nomeCanale(c.canale), due(c.spesa || null), due(c.spesa_prec || null), c.lead, c.lead_prec, due(c.cpl), c.vendite, due(c.valore), c.segnali.map((s) => s.testo).join("; ")])))}>
          <Download aria-hidden="true" className="size-4" /> Esporta per Excel</Button>
      } />
      <div className="flex flex-wrap items-center gap-2">
        <BarraPeriodo periodo={periodo} dal={dal} al={al} onChange={(p) => cambia({ periodo: p })} />
        <select aria-label="Cliente" className={cn(CAMPO, "min-w-0 flex-1 sm:max-w-64 sm:flex-none")} value={cliente} onChange={(e) => cambia({ cliente: e.target.value })}><option value="">Tutti i clienti</option>{clienti.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>
        <select aria-label="Canale" className={cn(CAMPO, "min-w-0 flex-1 sm:flex-none")} value={canale} onChange={(e) => cambia({ canale: e.target.value })}><option value="">Tutti i canali</option>{CANALI.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
      </div>
      {error ? <Errore errore={error} riprova={refetch} /> : isPending ? <Attesa>Caricamento delle campagne…</Attesa> : data.length === 0 ? (
        <p className="rounded-xl border bg-card p-5 text-sm">Nessuna campagna con spesa o lead in questo periodo.</p>
      ) : <>
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5">
          <Numero titolo="Spesa" valore={euro(tot.spesa)} adesso={tot.spesa || undefined} prima={tot.prima || undefined} />
          <Numero titolo="Lead dalle campagne" valore={formatCount(tot.lead)} />
          <Numero titolo="Costo per lead" valore={euro(tot.cpl)} nota={tot.notorieta > 0 ? `Senza ${formatCurrency(tot.notorieta)} di notorietà` : undefined} />
          <Numero titolo="Vendite da questi lead" valore={formatCount(tot.vendite)} nota={tot.valore > 0 ? formatCurrency(tot.valore) : undefined} />
          <Numero titolo="Campagne da guardare" valore={formatCount(daGuardare)} nota={`su ${formatCount(scelte.length)}`} />
        </div>

        {!cliente && clienti.length > 1 && <section aria-labelledby="confronto-clienti" className="rounded-xl border bg-card">
          <h2 id="confronto-clienti" className="border-b p-3 text-sm font-semibold sm:px-4">Confronto tra clienti</h2>
          <ul className="divide-y">{clienti.map((c) => (
            <li key={c.id}><button type="button" onClick={() => cambia({ cliente: c.id })} className="grid w-full gap-x-4 gap-y-1.5 p-3 text-left hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,2fr)] lg:items-center">
              <span className="min-w-0 break-words text-sm font-medium">{c.nome}</span>
              <span aria-hidden="true" className="h-2 rounded bg-muted"><span className="block h-2 rounded bg-[#2a78d6]" style={{ width: `${massimo > 0 ? (c.spesa / massimo) * 100 : 0}%` }} /></span>
              <span className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs tabular-nums sm:grid-cols-4">
                {[["Spesa", euro(c.spesa)], ["Lead", formatCount(c.lead)], ["Costo per lead", euro(c.cpl)], ["Vendite", `${formatCount(c.vendite)}${c.valore ? ` · ${formatCurrency(c.valore)}` : ""}`]].map(([t, v]) => <span key={t} className="min-w-0"><span className="text-muted-foreground">{t}</span> <span className="block break-words text-sm font-medium">{v}</span></span>)}
              </span>
            </button></li>
          ))}</ul>
        </section>}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Pillole etichetta="Quali campagne" scelta={soloGuai ? "guardare" : ""} onChange={(v) => cambia({ vista: v })} voci={[{ value: "", label: "Tutte", n: scelte.length }, { value: "guardare", label: "Da guardare", n: daGuardare }]} />
          <select aria-label="Ordina per" className={CAMPO} value={ordine} onChange={(e) => cambia({ ordine: e.target.value })}>{ORDINI.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        </div>
        <section aria-label="Elenco delle campagne" className="rounded-xl border bg-card">
          {visibili.length === 0 && <p className="p-5 text-sm">{soloGuai ? "Nessuna campagna da guardare: spesa e costi sono nella norma." : "Nessuna campagna con questi filtri."}</p>}
          <ul className="divide-y">{visibili.map((c) => (
            <li key={`${c.company_id}-${c.chiave}`} className="grid gap-x-4 gap-y-2 p-3 sm:p-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,2fr)_auto] lg:items-center">
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold">{c.campagna}</p>
                <p className="break-words text-xs text-muted-foreground">{[c.azienda, nomeCanale(c.canale), c.notorieta ? "notorietà" : null, c.ultima_spesa ? `ultima spesa ${dataBreve(c.ultima_spesa)}` : null].filter(Boolean).join(" · ")}</p>
                {c.segnali.map((s) => <p key={s.testo} className={cn("mt-0.5 text-xs font-medium", s.grave ? GRAVE : AVVISO)}>{s.grave ? "Urgente: " : ""}{s.testo}</p>)}
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm sm:grid-cols-4">
                {[["Spesa", euro(c.spesa), c.spesa_prec ? `prima ${formatCurrency(c.spesa_prec)}` : ""], ["Lead", formatCount(c.lead), c.lead_prec ? `prima ${formatCount(c.lead_prec)}` : ""],
                  ["Costo per lead", euro(c.cpl), ""], ["Vendite", formatCount(c.vendite), c.valore ? formatCurrency(c.valore) : ""]].map(([t, v, s]) => (
                  <div key={t} className="min-w-0"><dt className="text-xs text-muted-foreground">{t}</dt><dd className="break-words font-medium tabular-nums">{v}{s && <span className="block text-xs font-normal text-muted-foreground">{s}</span>}</dd></div>
                ))}
              </dl>
              <div className="flex flex-wrap gap-1.5 lg:justify-end">
                <Button size="sm" variant="outline" disabled={inApertura !== null} aria-label={`Apri le campagne di ${c.azienda}`} onClick={() => void apri(c.company_id, "/azienda/marketing/pubblicita")}>{inApertura === c.company_id ? "Apertura…" : "Apri"}</Button>
                <Button asChild size="sm" variant="outline"><Link aria-label={`Crea attività per ${c.campagna}`} to={linkAttivita(c.company_id, `Rivedere la campagna ${c.campagna}`)}>Crea attività</Link></Button>
              </div>
            </li>
          ))}</ul>
          <p className="border-t p-3 text-xs text-muted-foreground">Qui il costo per lead conta solo i lead arrivati dalle campagne; nella pagina Clienti li conta tutti. Le vendite sono quelle nate dai lead arrivati nel periodo. Una campagna è «da guardare» quando spende senza lead, supera l’obiettivo del cliente o costa molto più di prima.</p>
        </section>
      </>}
    </div>
  );
}
