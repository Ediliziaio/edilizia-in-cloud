/** /agenzia/obiettivi — lead, costo per lead, budget e vendite concordati con ogni cliente, e a che punto siamo. */
import { useMemo, useState } from "react";
import { Pencil, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Avanzamento } from "@/components/agenzia/Avanzamento";
import { Attesa, CAMPO, Errore, Fascia, FILTRO, NessunCliente, Pillole, Testata, Vuoto } from "@/components/agenzia/comuni";
import { LogoCliente } from "@/components/agenzia/LogoCliente";
import { OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useClientiAgenzia } from "@/hooks/agenzia/useAgenzia";
import { useFiltriUrl } from "@/hooks/agenzia/useFiltriUrl";
import { usePersoneAgenzia, useSchedeClienti, useScriviAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { avanzamento, leggiNumero, passoMese, type SchedaCliente } from "@/lib/agenzia/lavoro";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { intervalloPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const scrivi = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));
const meseEsteso = (iso: string) => new Date(`${iso.slice(0, 7)}-15T12:00:00`).toLocaleDateString("it-IT", { month: "long", year: "numeric" });

function Modulo({ scheda, mese, chiudi }: { scheda: SchedaCliente; mese: string; chiudi: () => void }) {
  const persone = usePersoneAgenzia();
  const { scrivi: salva, inCorso } = useScriviAgenzia();
  const [v, setV] = useState({ lead: scrivi(scheda.lead), costo: scrivi(scheda.costo_lead), budget: scrivi(scheda.budget), vendite: scrivi(scheda.vendite), referente: scheda.referente_id ?? "", note: scheda.note ?? "" });
  const [errore, setErrore] = useState("");
  const adatte = (persone.data ?? []).filter((p) => p.aziende.includes(scheda.company_id));
  const campi = [["lead", "Lead al mese", "numeric"], ["costo", "Costo per lead massimo (€)", "decimal"], ["budget", "Budget del mese (€)", "decimal"], ["vendite", "Vendite al mese", "numeric"]] as const;
  async function invia() {
    const n = { lead: leggiNumero(v.lead), costo: leggiNumero(v.costo), budget: leggiNumero(v.budget), vendite: leggiNumero(v.vendite) };
    const sbagliato = campi.find(([k]) => n[k] !== null && (!(n[k]! > 0) || ((k === "lead" || k === "vendite") && !Number.isInteger(n[k]))));
    if (sbagliato) { setErrore(`«${sbagliato[1]}» deve essere un numero maggiore di zero${sbagliato[2] === "numeric" ? ", senza decimali" : ""}. Lascialo vuoto se non c’è un obiettivo.`); return; }
    const esito = await salva("agenzia_scheda_salva", { p_azienda: scheda.company_id, p_mese: mese, p_lead: n.lead, p_costo_lead: n.costo, p_budget: n.budget, p_vendite: n.vendite, p_referente: v.referente || null, p_note: v.note });
    if (esito.ok) chiudi();
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void invia(); }} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {campi.map(([k, titolo, tastiera]) => <label key={k} className="space-y-1 text-sm"><span>{titolo}</span><Input inputMode={tastiera} value={v[k]} placeholder="Nessuno" onChange={(e) => { setErrore(""); setV((x) => ({ ...x, [k]: e.target.value })); }} /></label>)}
      </div>
      <label className="block space-y-1 text-sm"><span>Chi segue il cliente</span>
        <select className={cn(CAMPO, "w-full")} value={v.referente} onChange={(e) => setV((x) => ({ ...x, referente: e.target.value }))}>
          <option value="">Nessuno</option>
          {scheda.referente_id && !adatte.some((p) => p.id === scheda.referente_id) && <option value={scheda.referente_id}>{scheda.referente ?? "Persona precedente"} (non ha più accesso)</option>}
          {adatte.map((p) => <option key={p.id} value={p.id}>{p.nome}{p.io ? " (tu)" : ""}</option>)}
        </select></label>
      <label className="block space-y-1 text-sm"><span>Appunti interni (il cliente non li vede)</span><Textarea rows={3} maxLength={4000} value={v.note} onChange={(e) => setV((x) => ({ ...x, note: e.target.value }))} /></label>
      {errore && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{errore}</p>}
      <DialogFooter><Button type="button" variant="outline" onClick={chiudi}>Annulla</Button><Button type="submit" disabled={inCorso}>{inCorso ? "Salvo…" : "Salva"}</Button></DialogFooter>
    </form>
  );
}

export default function AgenziaObiettivi() {
  useSEO({ title: "Obiettivi dei clienti", noindex: true });
  const { leggi, cambia } = useFiltriUrl();
  const periodo = leggi("mese") === "scorso" ? "mese-scorso" : "mese";
  const { dal, al } = intervalloPeriodo(periodo);
  const clienti = useClientiAgenzia(dal, al), schede = useSchedeClienti(dal);
  const [aperta, setAperta] = useState<SchedaCliente | null>(null);
  const passo = passoMese(dal, al)!;
  const cliente = leggi("cliente"), filtro = cliente ? "" : leggi("vista");
  const righe = useMemo(() => {
    const numeri = new Map((clienti.data ?? []).map((c) => [c.company_id, c]));
    return (schede.data ?? []).filter((s) => !cliente || s.company_id === cliente).flatMap((s) => { const c = numeri.get(s.company_id); return c ? [{ s, misure: avanzamento(c, s, dal, al) }] : []; })
      .map((r) => ({ ...r, peso: r.misure.reduce((t, m) => t + (m.esito === "fuori" ? 10 : m.esito === "attenzione" ? 1 : 0), 0) }))
      .sort((a, b) => b.peso - a.peso || Number(b.misure.length > 0) - Number(a.misure.length > 0) || a.s.azienda.localeCompare(b.s.azienda, "it"));
  }, [clienti.data, schede.data, dal, al, cliente]);
  const prove: Record<string, (r: (typeof righe)[number]) => boolean> = { "": () => true, fuori: (r) => r.peso > 0, senza: (r) => r.misure.length === 0 };
  const visibili = righe.filter(prove[filtro] ?? prove[""]);
  const errore = clienti.error ?? schede.error;
  // Solo chi ha un budget: la spesa degli altri non ha con cosa confrontarsi.
  const budget = righe.flatMap((r) => r.misure.filter((m) => m.chiave === "budget")), previsto = budget.reduce((t, m) => t + m.obiettivo, 0), speso = budget.reduce((t, m) => t + (m.fatto ?? 0), 0);

  return (
    <div className="space-y-3 lg:space-y-4">
      <Testata titolo="Obiettivi e budget" />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Mese" className={FILTRO} value={periodo} onChange={(e) => cambia({ mese: e.target.value === "mese-scorso" ? "scorso" : "" })}><option value="mese">Questo mese</option><option value="mese-scorso">Mese scorso</option></select>
        <span className="text-xs text-muted-foreground first-letter:uppercase">{meseEsteso(dal)}{passo.chiuso ? ", mese chiuso" : ` · giorno ${passo.fatti} di ${passo.totali}`}</span>
      </div>
      {errore ? <Errore errore={errore} riprova={() => Promise.all([clienti.refetch(), schede.refetch()])} /> : clienti.isPending || schede.isPending ? <Attesa>Caricamento degli obiettivi…</Attesa> : righe.length === 0 ? <NessunCliente /> : <>
        <Fascia label="Numeri degli obiettivi" title={meseEsteso(dal).replace(/^./, (l) => l.toUpperCase())} icon={Target}>
          <OperationalSummaryMetric label="In linea" value={formatCount(righe.filter((r) => r.misure.length > 0 && r.peso === 0).length)} />
          <OperationalSummaryMetric label="Fuori strada" value={formatCount(righe.filter(prove.fuori).length)} tone={righe.some(prove.fuori) ? "amber" : undefined} />
          <OperationalSummaryMetric label="Senza obiettivi" value={formatCount(righe.filter(prove.senza).length)} />
          <OperationalSummaryMetric label="Budget usato" value={previsto > 0 ? `${Math.round((speso / previsto) * 100)}%` : "—"} hint={previsto > 0 ? `${formatCurrency(speso)} su ${formatCurrency(previsto)}` : undefined} />
        </Fascia>
        {!cliente && <Pillole etichetta="Quali clienti" scelta={filtro in prove ? filtro : ""} onChange={(v) => cambia({ vista: v })} voci={[{ value: "", label: "Tutti", n: righe.length }, { value: "fuori", label: "Fuori strada", n: righe.filter(prove.fuori).length }, { value: "senza", label: "Senza obiettivi", n: righe.filter(prove.senza).length }]} />}
        {visibili.length === 0 && <div className="rounded-xl border bg-card"><Vuoto>{filtro === "fuori" ? "Nessun cliente fuori strada." : "Tutti i clienti hanno almeno un obiettivo."}</Vuoto></div>}
        {visibili.length > 0 && <ul className="divide-y rounded-xl border bg-card shadow-sm">{visibili.map(({ s, misure }) => (
          <li key={s.company_id} className="space-y-3 p-3 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2.5"><LogoCliente nome={s.azienda} /><div className="min-w-0"><h2 className="break-words text-sm font-semibold">{s.azienda}</h2>
                <p className="text-xs text-muted-foreground">{s.referente ? `Lo segue ${s.referente}` : "Nessuno lo segue"}{s.obiettivo_mese && misure.length > 0 ? ` · obiettivi da ${meseEsteso(s.obiettivo_mese)}` : ""}</p></div></div>
              <Button size="sm" variant="outline" className="gap-1.5" aria-label={`Modifica obiettivi di ${s.azienda}`} onClick={() => setAperta(s)}><Pencil aria-hidden="true" className="size-3.5" /> {misure.length ? "Modifica" : "Imposta"}</Button>
            </div>
            {misure.length > 0 ? <div className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-4">{misure.map((m) => <Avanzamento key={m.chiave} m={m} />)}</div> : <p className="text-sm text-muted-foreground">Nessun obiettivo: senza, non possiamo avvisarti se si va fuori.</p>}
            {s.note && <p className="whitespace-pre-wrap break-words border-l-2 pl-3 text-xs text-muted-foreground">{s.note}</p>}
          </li>
        ))}</ul>}
        <p className="text-xs text-muted-foreground">La previsione di fine mese tiene il passo dei giorni già passati. Dal budget non si ferma niente: la spesa si cambia dentro Meta o Google.</p>
      </>}
      <Dialog open={aperta !== null} onOpenChange={(o) => { if (!o) setAperta(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Obiettivi di {aperta?.azienda}</DialogTitle><DialogDescription>Valgono da {meseEsteso(dal)} finché non li cambi. I mesi prima restano com’erano.</DialogDescription></DialogHeader>
          {aperta && <Modulo scheda={aperta} mese={dal} chiudi={() => setAperta(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
