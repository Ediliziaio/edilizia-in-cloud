/** /agenzia/report — lo storico dei report salvati e la veste (nome, contatti, logo) con cui escono. */
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FileText, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { Attesa, CAMPO, Errore } from "@/components/agenzia/comuni";
import { useFiltriUrl } from "@/hooks/agenzia/useFiltriUrl";
import { useMarchio, useReportSalvati, useSchedeClienti, useScriviAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { nomePeriodo, type Marchio, type ReportSalvato } from "@/lib/agenzia/lavoro";
import { preparaLogo } from "@/lib/agenzia/logo";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { dataBreve, giornoIso, intervalloPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

function Veste({ marchio }: { marchio: Marchio }) {
  // Il logo preso dall'azienda è un indirizzo, non un file nostro: si usa finché non se ne carica uno.
  const [v, setV] = useState({ nome: marchio.nome, contatti: marchio.contatti ?? "", logo: marchio.logo });
  const file = useRef<HTMLInputElement>(null);
  const { scrivi, inCorso } = useScriviAgenzia();
  const cambiato = v.nome !== marchio.nome || v.contatti !== (marchio.contatti ?? "") || v.logo !== marchio.logo;
  const logoAzienda = !!v.logo && !v.logo.startsWith("data:");
  async function salva() {
    if (!v.nome.trim()) { toast.error("Scrivi il nome dell’agenzia."); return; }
    let logo = v.logo;
    if (logoAzienda) {
      // Si copia nella veste, così non sparisce se l'azienda lo cambia.
      try { const r = await fetch(v.logo!); if (!r.ok) throw new Error(); const b = await r.blob(); logo = await preparaLogo(new File([b], "logo", { type: b.type })); }
      catch { toast.error("Il logo dell’azienda non si può copiare: caricane uno da qui."); return; }
    }
    const r = await scrivi("agenzia_marchio_salva", { p_nome: v.nome, p_contatti: v.contatti, p_logo: logo });
    if (r.ok) toast.success("Veste dei report salvata");
  }
  return (
    <section aria-labelledby="veste-report" className="rounded-xl border bg-card p-3 sm:p-4">
      <h2 id="veste-report" className="text-sm font-semibold">Veste dei report</h2>
      <p className="text-xs text-muted-foreground">Nome, contatti e logo in cima a ogni report, anche a quelli già salvati.</p>
      <form onSubmit={(e) => { e.preventDefault(); void salva(); }} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto_auto] lg:items-end">
        <label className="space-y-1 text-sm"><span>Nome dell’agenzia</span><Input maxLength={120} value={v.nome} onChange={(e) => setV((x) => ({ ...x, nome: e.target.value }))} /></label>
        <label className="space-y-1 text-sm"><span>Contatti</span><Input maxLength={300} placeholder="Email, telefono, sito" value={v.contatti} onChange={(e) => setV((x) => ({ ...x, contatti: e.target.value }))} /></label>
        <div className="flex flex-wrap items-center gap-2">
          {v.logo && <img src={v.logo} alt="Logo attuale" className="h-10 max-w-28 object-contain" />}
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-label="File del logo" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = "";
            if (!f) return;
            try { const logo = await preparaLogo(f); setV((x) => ({ ...x, logo })); } catch (err) { toast.error(err instanceof Error ? err.message : "Logo non caricato."); }
          }} />
          <Button type="button" variant="outline" onClick={() => file.current?.click()}>{v.logo ? "Cambia logo" : "Carica logo"}</Button>
          {v.logo && <Button type="button" variant="ghost" onClick={() => setV((x) => ({ ...x, logo: null }))}>Togli</Button>}
        </div>
        <Button type="submit" disabled={inCorso || !cambiato}>{inCorso ? "Salvo…" : "Salva"}</Button>
      </form>
    </section>
  );
}

export default function AgenziaReport() {
  useSEO({ title: "Report salvati", noindex: true });
  const { leggi, cambia } = useFiltriUrl();
  const cliente = leggi("cliente");
  const { data, error, isPending, refetch } = useReportSalvati(null);
  const { marchio } = useMarchio();
  const scorso = intervalloPeriodo("mese-scorso");
  const schede = useSchedeClienti(scorso.dal);
  const { scrivi, inCorso } = useScriviAgenzia();
  const conferma = useConfirm();
  const visibili = (data ?? []).filter((r) => !cliente || r.company_id === cliente);
  const mancano = data ? (schede.data ?? []).filter((s) => !data.some((r) => r.company_id === s.company_id && r.dal === scorso.dal && r.al === scorso.al)) : [];
  async function elimina(r: ReportSalvato) {
    if (await conferma({ title: "Eliminare questo report?", description: `${r.azienda}, ${nomePeriodo(r.dal, r.al)}. I numeri e il commento salvati non si recuperano.`, confirmLabel: "Elimina", variant: "destructive" })) await scrivi("agenzia_report_elimina", { p_id: r.id });
  }
  return (
    <div className="space-y-4">
      <StudioPageHeader title="Report" icon={FileText} description="I report salvati, coi numeri di quel giorno" />
      {error ? <Errore errore={error} riprova={refetch} /> : isPending ? <Attesa>Caricamento dei report…</Attesa> : <>
        {mancano.length > 0 && <section aria-labelledby="report-da-fare" className="rounded-xl border bg-card p-3 sm:p-4">
          <h2 id="report-da-fare" className="text-sm font-semibold">Da preparare per {nomePeriodo(scorso.dal, scorso.al)} <span className="font-normal text-muted-foreground">({mancano.length})</span></h2>
          <div className="mt-2 flex flex-wrap gap-1.5">{mancano.map((s) => <Button key={s.company_id} asChild size="sm" variant="outline" className="h-auto min-h-9 max-w-full whitespace-normal"><Link to={`/agenzia/clienti/${s.company_id}?periodo=mese-scorso`}>{s.azienda}</Link></Button>)}</div>
        </section>}
        <section aria-label="Storico dei report" className="rounded-xl border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3 sm:px-4"><h2 className="text-sm font-semibold">Storico <span className="font-normal text-muted-foreground">({visibili.length})</span></h2>
            <select aria-label="Cliente" className={cn(CAMPO, "max-w-full sm:max-w-64")} value={cliente} onChange={(e) => cambia({ cliente: e.target.value })}><option value="">Tutti i clienti</option>{[...new Map((data ?? []).map((r) => [r.company_id, r.azienda]))].sort((a, b) => a[1].localeCompare(b[1], "it")).map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select></div>
          {visibili.length === 0 ? <p className="p-5 text-sm">Nessun report salvato. Apri il report di un cliente e premi «Salva nello storico».</p> : <ul className="divide-y">{visibili.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 p-3 sm:px-4">
              <div className="min-w-0">
                <Link to={`/agenzia/report/${r.id}`} className="break-words text-sm font-semibold underline-offset-2 hover:underline">{r.azienda}, {nomePeriodo(r.dal, r.al)}</Link>
                <p className="text-xs tabular-nums text-muted-foreground">{formatCount(r.lead)} lead · {formatCount(r.vendite)} vendite{r.valore > 0 ? ` · ${formatCurrency(r.valore)}` : ""} · salvato il {dataBreve(giornoIso(new Date(r.salvato_il)))}{r.salvato_da ? ` da ${r.salvato_da}` : ""}</p>
                {r.commento ? <p className="mt-1 line-clamp-2 break-words text-xs">{r.commento}</p> : <p className="mt-1 text-xs text-muted-foreground">Senza commento</p>}
              </div>
              <Button size="icon" variant="ghost" className="size-9 shrink-0" disabled={inCorso} aria-label={`Elimina il report di ${r.azienda}, ${nomePeriodo(r.dal, r.al)}`} onClick={() => void elimina(r)}><Trash2 aria-hidden="true" className="size-4" /></Button>
            </li>
          ))}</ul>}
        </section>
      </>}
      {marchio && <Veste key={JSON.stringify([marchio.nome, marchio.contatti, marchio.logo?.length])} marchio={marchio} />}
    </div>
  );
}
