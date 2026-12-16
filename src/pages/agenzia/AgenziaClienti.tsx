/** /agenzia — il quadro di tutti i clienti: lead, vendite, spesa e cosa guardare prima. */
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download, Loader2, Megaphone, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { BarraPeriodo } from "@/components/piu-aziende/BarraPeriodo";
import { Numero } from "@/components/piu-aziende/Numero";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useClientiAgenzia } from "@/hooks/agenzia/useAgenzia";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useSEO } from "@/hooks/useSEO";
import { avvisiCliente, indici, totali } from "@/lib/agenzia/riepilogo";
import { erroreRiepilogo } from "@/lib/erroreRiepilogo";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { creaCsv, intervalloPeriodo, leggiPeriodo, variazione } from "@/lib/periodoReport";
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

  const tot = useMemo(() => totali(data ?? []), [data]);
  const ix = indici(tot);
  const clienti = useMemo(() => {
    const peso = { attenzione: (c: Riga) => c.avvisi.reduce((t, a) => t + (a.grave ? 10 : 1), 0), lead: (c: Riga) => c.lead, spesa: (c: Riga) => c.ix.spesa, valore: (c: Riga) => c.valore_vendite, nome: () => 0 }[ordine];
    return (data ?? []).map((c) => ({ ...c, avvisi: avvisiCliente(c), ix: indici(c) }))
      .filter((c) => `${c.nome} ${c.citta ?? ""}`.toLowerCase().includes(cerca.trim().toLowerCase()))
      .sort((a, b) => peso(b) - peso(a) || a.nome.localeCompare(b.nome, "it"));
  }, [data, cerca, ordine]);

  function esporta() {
    scaricaCsv(`clienti-agenzia-${dal}-${al}.csv`, creaCsv(
      ["Cliente", "Lead", "Lead periodo prima", "Appuntamenti", "Vendite", "Valore vendite", "Spesa Meta", "Spesa Google", "Altri costi", "Costo per lead", "Costo per vendita", "Lead fermi", "Ore al primo contatto"],
      clienti.filter((c) => c.livello === "completo").map((c) => [c.nome, c.lead, c.lead_prec, c.appuntamenti, c.vendite, c.valore_vendite, c.spesa_meta, c.spesa_google, c.spesa_altro,
        c.ix.cpl === null ? null : Math.round(c.ix.cpl * 100) / 100, c.ix.costoVendita === null ? null : Math.round(c.ix.costoVendita * 100) / 100, c.ferme, c.ore_primo_contatto]),
    ));
  }

  return (
    <div className="space-y-5">
      <StudioPageHeader title="I tuoi clienti" icon={Megaphone} description="Lead, vendite e campagne di tutte le aziende che segui" action={
        <Button variant="outline" className="gap-1.5" disabled={tot.clienti === 0} onClick={esporta}><Download aria-hidden="true" className="size-4" /> Esporta per Excel</Button>
      } />
      <BarraPeriodo periodo={periodo} dal={dal} al={al} onChange={(p) => cambia("periodo", p)} />

      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-4 text-sm">{erroreRiepilogo(error)} <Button size="sm" variant="outline" onClick={() => void refetch()}>Riprova</Button></div>
      ) : isPending ? (
        <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" /> Caricamento dei clienti…</p>
      ) : data.length === 0 ? (
        <div className="rounded-xl border bg-card p-5 text-sm">
          <p className="font-medium">Nessun cliente collegato</p>
          <p className="mt-1 text-muted-foreground">Il cliente ti collega da Impostazioni → Persone → Da altre aziende, con la tua email, e ti dà i permessi di Marketing.</p>
        </div>
      ) : <>
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5">
          <Numero titolo="Lead" valore={formatCount(tot.lead)} adesso={tot.lead} prima={tot.lead_prec} />
          <Numero titolo="Appuntamenti" valore={formatCount(tot.appuntamenti)} nota={`${formatCount(tot.ferme)} lead fermi da 48 ore`} />
          <Numero titolo="Vendite" valore={formatCurrency(tot.valore_vendite)} adesso={tot.valore_vendite} prima={tot.valore_vendite_prec} nota={`${formatCount(tot.vendite)} chiuse`} />
          <Numero titolo="Spesa pubblicitaria" valore={ix.spesa > 0 ? formatCurrency(ix.spesa) : "—"} nota={ix.spesa > 0 ? `su ${tot.clienti} clienti` : "Nessuna spesa registrata"} />
          <Numero titolo="Ritorno sulla spesa" valore={tot.ritorno === null ? "—" : `${tot.ritorno.toFixed(1).replace(".", ",")}×`} nota="Tutto il venduto diviso spesa" />
        </div>

        <section aria-labelledby="agenzia-clienti" className="rounded-xl border bg-card">
          <div className="flex flex-wrap items-center gap-2 border-b p-3 sm:p-4">
            <h2 id="agenzia-clienti" className="mr-auto text-base font-semibold">Clienti <span className="text-xs font-normal text-muted-foreground">({clienti.length} di {data.length})</span></h2>
            <div className="relative min-w-0 flex-[1_1_12rem] sm:max-w-64">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" aria-label="Cerca cliente" placeholder="Cerca cliente" className="pl-9" value={cerca} onChange={(e) => cambia("q", e.target.value)} />
            </div>
            <select aria-label="Ordina per" value={ordine} onChange={(e) => cambia("ordine", e.target.value)} className="h-10 rounded-md border border-input bg-background px-2 text-sm">
              {ORDINI.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          {clienti.length === 0 && <p className="p-5 text-sm">Nessun cliente con questo nome.</p>}
          <ul className="divide-y">
            {clienti.map((c) => {
              const delta = variazione(c.lead, c.lead_prec);
              return (
                <li key={c.company_id} className="space-y-2.5 p-3 sm:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="min-w-0 break-words text-sm font-semibold">{c.nome}{c.propria && <span className="font-normal text-muted-foreground"> · la tua azienda</span>}{c.citta && <span className="font-normal text-muted-foreground"> · {c.citta}</span>}</h3>
                    <div className="flex flex-wrap gap-1.5">
                      {c.livello === "completo" && <Button asChild size="sm" variant="outline"><Link aria-label={`Report di ${c.nome}`} to={`/agenzia/clienti/${c.company_id}?periodo=${periodo}`}>Report</Link></Button>}
                      {c.livello !== "senza_permesso" && <Button size="sm" disabled={inApertura !== null} aria-label={`Apri il marketing di ${c.nome}`} onClick={() => void apri(c.company_id, "/azienda/marketing")}>{inApertura === c.company_id ? "Apertura…" : "Apri marketing"}</Button>}
                    </div>
                  </div>
                  {c.livello === "senza_permesso" ? <p className="text-xs text-muted-foreground">I numeri non sono visibili: chiedi al cliente il permesso «Dashboard marketing» o «Report marketing».</p>
                    : c.livello === "limitato" ? <p className="text-xs text-muted-foreground">Il cliente ti ha aperto solo una parte del CRM: i totali non sono visibili, i tuoi lead li trovi dentro l’azienda.</p>
                    : <>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
                        {([["Lead", `${formatCount(c.lead)}${delta === null ? "" : ` (${delta > 0 ? "+" : ""}${delta}%)`}`], ["Appuntamenti", formatCount(c.appuntamenti)], ["Vendite", `${formatCount(c.vendite)} · ${formatCurrency(c.valore_vendite)}`],
                          ["Spesa", c.ix.spesa > 0 ? formatCurrency(c.ix.spesa) : "—"], ["Costo per lead", euro(c.ix.cpl)], ["Primo contatto", c.ore_primo_contatto === null ? "—" : `${String(c.ore_primo_contatto).replace(".", ",")} ore`]] as const).map(([t, v]) => (
                          <div key={t} className="min-w-0"><dt className="text-xs text-muted-foreground">{t}</dt><dd className="break-words font-medium tabular-nums">{v}</dd></div>
                        ))}
                      </dl>
                      {c.avvisi.length > 0 && <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                        {c.avvisi.map((a) => <button type="button" key={a.testo} disabled={inApertura !== null} onClick={() => void apri(c.company_id, a.pagina)}
                          className={cn("text-left font-medium hover:underline", a.grave ? "text-red-700 dark:text-red-300" : "text-amber-800 dark:text-amber-300")}>{a.grave ? "Urgente: " : ""}{a.testo}</button>)}
                      </div>}
                    </>}
                </li>
              );
            })}
          </ul>
        </section>
      </>}
    </div>
  );
}

type Riga = NonNullable<ReturnType<typeof useClientiAgenzia>["data"]>[number] & { avvisi: ReturnType<typeof avvisiCliente>; ix: ReturnType<typeof indici> };
