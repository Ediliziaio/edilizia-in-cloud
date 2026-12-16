/** /agenzia/clienti/:companyId — il report di un cliente, da guardare o da stampare e mandargli. */
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ChartNoAxesColumn, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { BarraPeriodo } from "@/components/piu-aziende/BarraPeriodo";
import { Numero } from "@/components/piu-aziende/Numero";
import { LeadAlGiorno } from "@/components/piu-aziende/LeadAlGiorno";
import { useCampagneCliente, useClientiAgenzia } from "@/hooks/agenzia/useAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { indici } from "@/lib/agenzia/riepilogo";
import { erroreRiepilogo } from "@/lib/erroreRiepilogo";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { intervalloPeriodo, leggiPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const euro = (v: number | null) => (v === null ? "—" : formatCurrency(v));

export default function AgenziaCliente() {
  const { companyId = "" } = useParams<{ companyId: string }>();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const periodo = leggiPeriodo(params.get("periodo"));
  const { dal, al } = intervalloPeriodo(periodo);
  const { data, error, isPending, refetch } = useClientiAgenzia(dal, al);
  const clienti = (data ?? []).filter((c) => c.livello === "completo");
  const cliente = clienti.find((c) => c.company_id === companyId);
  const campagne = useCampagneCliente(companyId, dal, al, !!cliente);
  // Un commento per cliente: cambiando cliente non deve finire nel report di un altro.
  const [commenti, setCommenti] = useState<Record<string, string>>({});
  const commento = commenti[companyId] ?? "";
  useSEO({ title: cliente ? `Report ${cliente.nome}` : "Report cliente", noindex: true });

  if (error) return <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-4 text-sm">{erroreRiepilogo(error)} <Button size="sm" variant="outline" onClick={() => void refetch()}>Riprova</Button></div>;
  if (isPending) return <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" /> Caricamento del report…</p>;
  if (!cliente) return <div className="rounded-xl border bg-card p-5 text-sm"><p>Questo report non è disponibile col tuo accesso.</p><Button asChild variant="outline" className="mt-3"><Link to="/agenzia">Tutti i clienti</Link></Button></div>;

  const ix = indici(cliente);
  const canali = [["Facebook e Instagram", cliente.lead_meta], ["Google", cliente.lead_google], ["Sito e moduli", cliente.lead_sito], ["Altro", cliente.lead_altri]] as const;

  return (
    <div className="space-y-5 print:px-px">
      {/* In stampa l'app nasconde le testate: senza questa riga il report uscirebbe senza il nome del cliente. */}
      <p className="hidden text-xl font-semibold print:block">{cliente.nome} · Report marketing</p>
      <StudioPageHeader title={cliente.nome} icon={ChartNoAxesColumn} description="Report marketing" action={
        <div className="flex flex-wrap gap-2 print:hidden">
          <select aria-label="Cambia cliente" value={companyId} onChange={(e) => navigate(`/agenzia/clienti/${e.target.value}?periodo=${periodo}`)} className="h-10 max-w-56 rounded-md border border-input bg-background px-2 text-sm">
            {clienti.map((c) => <option key={c.company_id} value={c.company_id}>{c.nome}</option>)}
          </select>
          <Button asChild variant="outline"><Link to={`/agenzia?periodo=${periodo}`}>Tutti i clienti</Link></Button>
          <Button className="gap-1.5" disabled={campagne.isPending} onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" /> Stampa o PDF</Button>
        </div>
      } />
      <BarraPeriodo periodo={periodo} dal={dal} al={al} onChange={(p) => setParams({ periodo: p }, { replace: true })} />

      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4 print:grid-cols-4">
        <Numero titolo="Lead" valore={formatCount(cliente.lead)} adesso={cliente.lead} prima={cliente.lead_prec} />
        <Numero titolo="Appuntamenti" valore={formatCount(cliente.appuntamenti)} nota={`${formatCount(cliente.trattative_aperte)} trattative aperte`} />
        <Numero titolo="Vendite chiuse" valore={formatCount(cliente.vendite)} adesso={cliente.vendite} prima={cliente.vendite_prec} />
        <Numero titolo="Valore venduto" valore={formatCurrency(cliente.valore_vendite)} adesso={cliente.valore_vendite} prima={cliente.valore_vendite_prec} />
        <Numero titolo="Spesa pubblicitaria" valore={ix.spesa > 0 ? formatCurrency(ix.spesa) : "—"} nota={ix.spesa > 0 ? undefined : "Nessuna spesa registrata"} />
        <Numero titolo="Costo per lead" valore={euro(ix.cpl)} />
        <Numero titolo="Costo per vendita" valore={euro(ix.costoVendita)} />
        <Numero titolo="Ritorno sulla spesa" valore={ix.ritorno === null ? "—" : `${ix.ritorno.toFixed(1).replace(".", ",")}×`} nota="Tutto il venduto diviso spesa" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <LeadAlGiorno serie={cliente.lead_giorni} />
        <section aria-labelledby="report-canali" className="break-inside-avoid rounded-xl border bg-card p-3 sm:p-4">
          <h2 id="report-canali" className="text-sm font-semibold">Da dove arrivano</h2>
          <ul className="mt-3 space-y-3">
            {canali.map(([nome, n]) => (
              <li key={nome} className="text-sm">
                <div className="flex justify-between gap-2"><span>{nome}</span><span className="tabular-nums">{formatCount(n)}</span></div>
                <div className="mt-1 h-2 rounded bg-muted"><div className="h-2 rounded bg-[#2a78d6] [print-color-adjust:exact]" style={{ width: `${cliente.lead > 0 ? (n / cliente.lead) * 100 : 0}%` }} /></div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section aria-labelledby="report-campagne" className="rounded-xl border bg-card">
        <h2 id="report-campagne" className="border-b p-3 text-sm font-semibold sm:p-4">Campagne</h2>
        {campagne.isError ? <p role="alert" className="flex flex-wrap items-center gap-2 p-4 text-sm">{erroreRiepilogo(campagne.error)} <Button size="sm" variant="outline" onClick={() => void campagne.refetch()}>Riprova</Button></p>
          : campagne.isPending ? <p role="status" className="p-4 text-sm text-muted-foreground">Caricamento delle campagne…</p>
          : campagne.data.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nessuna campagna collegata ai lead di questo periodo.</p>
          : <div className="overflow-x-auto print:overflow-visible"><table className="w-full min-w-[36rem] text-sm print:min-w-0">
            <thead><tr className="border-b text-left text-xs text-muted-foreground"><th scope="col" className="p-3 font-medium">Campagna</th>{["Spesa", "Lead", "Costo per lead", "Vendite", "Valore"].map((t) => <th scope="col" key={t} className="p-3 text-right font-medium">{t}</th>)}</tr></thead>
            <tbody className="divide-y">{campagne.data.map((c) => (
              <tr key={c.chiave} className="break-inside-avoid"><th scope="row" className="max-w-72 break-words p-3 text-left font-medium">{c.campagna}</th>
                {[euro(c.spesa), formatCount(c.lead), c.spesa && c.lead ? formatCurrency(c.spesa / c.lead) : "—", formatCount(c.vendite), formatCurrency(c.valore)].map((v, i) => <td key={i} className="whitespace-nowrap p-3 text-right tabular-nums">{v}</td>)}</tr>
            ))}</tbody>
          </table></div>}
        <p className="border-t p-3 text-xs text-muted-foreground">Le vendite per campagna sono quelle nate dai lead arrivati in questo periodo: possono essere meno delle vendite chiuse in alto.</p>
      </section>

      <section className={cn("break-inside-avoid rounded-xl border bg-card p-3 sm:p-4", !commento.trim() && "print:hidden")}>
        <label htmlFor="report-commento" className="text-sm font-semibold">Commento per il cliente</label>
        <Textarea id="report-commento" rows={4} className="mt-2 print:hidden" value={commento} placeholder="Cosa è andato bene, cosa cambiamo il prossimo mese" onChange={(e) => setCommenti((c) => ({ ...c, [companyId]: e.target.value }))} />
        <p className="mt-1 text-xs text-muted-foreground print:hidden">Finisce nella stampa; non viene salvato.</p>
        <p className="mt-2 hidden whitespace-pre-wrap text-sm print:block">{commento}</p>
      </section>
    </div>
  );
}
