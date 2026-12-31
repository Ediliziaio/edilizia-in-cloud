/** /agenzia/report — lo storico dei report salvati e la veste (nome, contatti, logo) con cui escono. */
import { useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { FileText, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Attesa, Errore, FILTRO, Riquadro, Tagliato, Testata, Vuoto } from "@/components/agenzia/comuni";
import { Elenco, type Colonna } from "@/components/agenzia/Elenco";
import { LogoCliente } from "@/components/agenzia/LogoCliente";
import { useFiltriUrl } from "@/hooks/agenzia/useFiltriUrl";
import { useMarchio, useReportSalvati, useSchedeClienti, useScriviAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { nomePeriodo, righeOltre, type Marchio, type ReportSalvato } from "@/lib/agenzia/lavoro";
import { preparaLogo } from "@/lib/agenzia/logo";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { dataBreve, giornoIso, intervalloPeriodo } from "@/lib/periodoReport";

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
    <Riquadro titolo="Veste dei report"><div className="p-3 sm:p-4">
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
    </div></Riquadro>
  );
}

export default function AgenziaReport() {
  useSEO({ title: "Report salvati", noindex: true });
  const { leggi, cambia } = useFiltriUrl();
  const { search } = useLocation();
  const cliente = leggi("cliente");
  const { data, error, isPending, refetch } = useReportSalvati(cliente || null);
  const { marchio } = useMarchio();
  const scorso = intervalloPeriodo("mese-scorso");
  const schede = useSchedeClienti(scorso.dal);
  const { scrivi, inCorso } = useScriviAgenzia();
  const conferma = useConfirm();
  const cerca = leggi("q").trim().toLocaleLowerCase("it");
  const anno = leggi("anno");
  const archivio = (data ?? []).filter(r => !cliente || r.company_id === cliente);
  const anni = [...new Set(archivio.map(r => r.dal.slice(0, 4)))].sort().reverse();
  const visibili = archivio.filter(r => (!anno || r.dal.startsWith(anno)) &&
    (!cerca || [r.azienda, nomePeriodo(r.dal, r.al), r.commento].join(" ").toLocaleLowerCase("it").includes(cerca)));
  const mancano = data && righeOltre(data) === null ? (schede.data ?? []).filter((s) => (!cliente || s.company_id === cliente) && !data.some((r) => r.company_id === s.company_id && r.dal === scorso.dal && r.al === scorso.al)) : [];
  async function elimina(r: ReportSalvato) {
    if (await conferma({ title: "Eliminare questo report?", description: `${r.azienda}, ${nomePeriodo(r.dal, r.al)}. I numeri e il commento salvati non si recuperano.`, confirmLabel: "Elimina", variant: "destructive" })) await scrivi("agenzia_report_elimina", { p_id: r.id });
  }
  const colonne: Colonna<ReportSalvato>[] = [
    { titolo: "Report", posto: "testa", classe: "min-w-56", ordina: (r) => r.azienda, cella: (r) => <div className="flex items-center gap-2.5"><LogoCliente nome={r.azienda} /><div className="min-w-0"><Link to={`/agenzia/report/${r.id}${search}`} className="break-words font-semibold underline-offset-2 hover:underline">{r.azienda}</Link><p className="text-xs text-muted-foreground">{nomePeriodo(r.dal, r.al)}</p></div></div> },
    { titolo: "Lead", numero: true, ordina: (r) => r.lead, cella: (r) => formatCount(r.lead) },
    { titolo: "Vendite", numero: true, ordina: (r) => r.vendite, cella: (r) => formatCount(r.vendite) },
    { titolo: "Venduto", numero: true, ordina: (r) => r.valore || null, cella: (r) => (r.valore > 0 ? formatCurrency(r.valore) : "—") },
    { titolo: "Commento", posto: "riga", classe: "max-w-80", cella: (r) => (r.commento ? <p className="line-clamp-2 break-words text-xs">{r.commento}</p> : <span className="text-xs text-muted-foreground">Senza commento</span>) },
    { titolo: "Salvato", posto: "riga", ordina: (r) => r.salvato_il, cella: (r) => <span className="text-xs tabular-nums text-muted-foreground">{dataBreve(giornoIso(new Date(r.salvato_il)))}{r.salvato_da ? `, ${r.salvato_da}` : ""}</span> },
    { titolo: "Azioni", posto: "azioni", cella: (r) => <Button size="icon" variant="ghost" className="size-8 max-lg:size-10" disabled={inCorso} aria-label={`Elimina il report di ${r.azienda}, ${nomePeriodo(r.dal, r.al)}`} onClick={() => void elimina(r)}><Trash2 aria-hidden="true" className="size-4" /></Button> },
  ];
  return (
    <div className="space-y-3 lg:space-y-4">
      <Testata titolo="Report" />
      {error ? <Errore errore={error} riprova={refetch} /> : isPending ? <Attesa>Caricamento dei report…</Attesa> : <>
        {mancano.length > 0 && <Riquadro titolo={`Da preparare per ${nomePeriodo(scorso.dal, scorso.al)}`} conto={String(mancano.length)}>
          <ul className="grid gap-px bg-border sm:grid-cols-2 xl:grid-cols-4">{mancano.map((s) => <li key={s.company_id} className="bg-card"><Link to={`/agenzia/clienti/${s.company_id}?periodo=mese-scorso`} className="flex h-full items-center gap-2.5 p-3 text-[13px] font-medium hover:bg-muted/60 sm:px-4"><LogoCliente nome={s.azienda} /><span className="min-w-0 flex-1 break-words">{s.azienda}</span><FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /></Link></li>)}</ul>
        </Riquadro>}
        <Tagliato mostrate={data.length} totale={righeOltre(data)} cosa="report, i più recenti," nota="Quelli più vecchi si aprono dalla scheda del cliente." />
        <Riquadro titolo="Storico" conto={String(visibili.length)}>
          {(archivio.length > 0 || cerca || anno) && <div className="flex flex-wrap items-center gap-2 border-b p-3">
            <Input type="search" aria-label="Cerca nello storico" placeholder="Cliente, periodo o commento" value={leggi("q")}
              onChange={e => cambia({ q: e.target.value })} className="min-w-0 flex-[1_1_16rem] sm:max-w-sm" />
            <select aria-label="Anno del report" value={anno} onChange={e => cambia({ anno: e.target.value })} className={FILTRO}>
              <option value="">Tutti gli anni</option>
              {anno && !anni.includes(anno) && <option value={anno}>{anno}</option>}
              {anni.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
            {(leggi("q") || anno) && <Button size="sm" variant="ghost" onClick={() => cambia({ q: "", anno: "" })}>Azzera filtri</Button>}
          </div>}
          {visibili.length === 0 ? <Vuoto>{cerca || anno ? "Nessun report con questi filtri." : <>Nessun report salvato. Apri il report di un cliente e premi «Salva nello storico».</>}</Vuoto> : <Elenco etichetta="Storico dei report" righe={visibili} colonne={colonne} chiave={(r) => r.id} />}
        </Riquadro>
      </>}
      {marchio && <Veste key={JSON.stringify([marchio.nome, marchio.contatti, marchio.logo?.length])} marchio={marchio} />}
    </div>
  );
}
