import { pagineArchivio } from "@/lib/computo/pagineArchivio";
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Calculator, ChevronRight, FileText, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/formatters";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { conAvvisi, type VoceImportata } from "@/lib/computo/importaVoci";

import { filtraDocumenti, vociDaPreventivo, type DocumentoGestionale, type RigaPreventivo } from "@/lib/orders/fasiDaComputo";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export interface FonteGestionale { nome: string; tipo: "computo" | "preventivo"; id: string }

const STATI: Record<string, string> = {
  draft: "Bozza", bozza: "Bozza", sent: "Inviato", inviato: "Inviato", viewed: "Visto", accepted: "Accettato",
  accettato: "Accettato", signed: "Firmato", firmato: "Firmato", rejected: "Rifiutato", refused: "Rifiutato", expired: "Scaduto",
};
const dataBreve = (d: string | null) => (d ? new Date(d).toLocaleDateString(intlCampo(), { day: "2-digit", month: "short", year: "numeric" }) : "");

/** Le voci di un documento del gestionale, già pronte per la schermata di scelta. */
async function vociDelDocumento(companyId: string, d: DocumentoGestionale, copia: boolean): Promise<VoceImportata[]> {
  if (d.tipo === "computo") {
    const c = await (await import("@/lib/computo/cloudComputo")).leggiComputoCloud(companyId, d.id, { includiCosti: !copia });
    if (!c) throw new Error("Questo computo non si trova più.");
    return c.bozza.voci.filter(v => v.descrizione.trim()).map(v => conAvvisi(copia ? {
      ...v, id: crypto.randomUUID(), costo: "", numero: "",
      misure: v.misure.map(m => ({ ...m, id: crypto.randomUUID() })),
    } : v, d.titolo));
  }
  const data = await pagineArchivio((da, a) => supabase.from("quote_items")
    .select("name, description, quantity, unit_of_measure, unit_price, line_total, is_optional, custom_field_values")
    .eq("quote_id", d.id).eq("company_id", companyId)
    .order("sort_order").order("id").range(da, a));
  return vociDaPreventivo((data ?? []) as RigaPreventivo[], d.titolo);
}

export function DocumentiDelGestionale({ companyId, mostraImporti, onScelto, soloComputi }: {
  companyId: string;
  /** «Venduto e importi»: senza, i totali dei documenti non si vedono. */
  mostraImporti: boolean;
  onScelto: (voci: VoceImportata[], fonte: FonteGestionale) => void;
  /** Nel computo si copiano le lavorazioni commerciali di un altro documento. */
  soloComputi?: { draftId: string; userId: string };
}) {
  const tr = useT();
  const lista=useRef<HTMLUListElement>(null);
  const [pagina,setPagina]=useState(0);
  const [anno,setAnno]=useState("");
  const riparti=()=>{setPagina(0);if(lista.current) lista.current.scrollTop=0;};
  const [testo, setTesto] = useState("");
  const [tipo, setTipo] = useState<"tutti" | DocumentoGestionale["tipo"]>("tutti");

  const documenti = useQuery({
    queryKey: ["importa-fasi", "documenti", companyId, soloComputi?.userId, soloComputi?.draftId],
    queryFn: async () => {
      const cloud = await import("@/lib/computo/cloudComputo");
      const [c,p] = await Promise.allSettled([
        cloud.elencaComputiCloud(companyId),
        soloComputi ? Promise.resolve([]) : pagineArchivio((da,a)=>supabase.from("quotes").select("id, quote_number, title, client_name, status, total, updated_at")
          .eq("company_id", companyId).is("deleted_at", null).order("updated_at",{ascending:false}).order("id").range(da,a)),
      ]);
      if(c.status==="rejected" && (soloComputi || p.status==="rejected")) throw c.reason;
      const computi=c.status==="fulfilled"?c.value:[];
      const preventivi=p.status==="fulfilled"?p.value:[];
      return { errore:c.status==="rejected"?"computi":p.status==="rejected"?"preventivi":null, righe:[
        // Un computo senza voci non ha niente da importare: non si propone.
        ...computi.filter((c) => c.numeroVoci > 0 && c.id !== soloComputi?.draftId).map((c): DocumentoGestionale => ({
          id: c.id, tipo: "computo", titolo: c.titolo || tr("Computo senza titolo"), cliente: c.committente, numero: null, stato: null,
          voci: c.numeroVoci, totale: c.totale, aggiornato: c.updatedAt,
        })),
        ...(preventivi as Array<{ id: string; quote_number: string | null; title: string | null; client_name: string | null; status: string | null; total: number | null; updated_at: string | null }>)
          .map((q): DocumentoGestionale => ({
            id: q.id, tipo: "preventivo", titolo: q.title?.trim() || `Preventivo ${q.quote_number ?? ""}`.trim(), cliente: q.client_name ?? "",
            numero: q.quote_number, stato: q.status, voci: null, totale: q.total == null ? null : Number(q.total), aggiornato: q.updated_at,
          })),
      ]};
    },
  });

  const tutti = documenti.data?.righe;
  const anni = [...new Set((tutti??[]).map(d=>d.aggiornato?.slice(0,4)).filter(Boolean))].sort().reverse();
  const trovati = useMemo(()=>filtraDocumenti(tutti??[],testo,"tutti").filter(d=>!anno||d.aggiornato?.startsWith(anno)),[tutti,testo,anno]);
  const mostrati = trovati.filter(d=>tipo==="tutti"||d.tipo===tipo);
  const conta = (t: DocumentoGestionale["tipo"]) => trovati.filter((d) => d.tipo === t).length;
  const pagine=Math.max(1,Math.ceil(mostrati.length/20));
  const corrente=Math.min(pagina,pagine-1);
  function vai(n:number){setPagina(n);if(lista.current) lista.current.scrollTop=0;}

  const scelta = useMutation({ mutationFn: (d: DocumentoGestionale) => vociDelDocumento(companyId, d, !!soloComputi) });
  const scegli = (d: DocumentoGestionale) => scelta.mutate(d, {
    onSuccess: voci => {
      if (!voci.length) { toast.error(tr("Nessuna voce da importare"), { description: tr("«{titolo}» non ha righe con una descrizione.", { titolo: String(d.titolo ?? "") }) }); return; }
      onScelto(voci, { nome: d.numero ? `Preventivo ${d.numero}` : d.titolo, tipo: d.tipo, id: d.id });
    },
    onError: e => toast.error(tr("Documento non aperto"), { description: userErrorMessage(e, e instanceof Error ? e.message : "Riprova.") }),
  });

  return (
    <section className="space-y-2" aria-label={soloComputi ? tr("Computi salvati") : tr("Documenti del gestionale")}>
      {!soloComputi && <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium">{tr("Archivio della tua azienda")}</p>
        {!!tutti?.length && <span className="text-xs text-muted-foreground tabular-nums">{tr("{n} documenti", { n: tutti?.length })}</span>}
      </div>}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={testo} onChange={(e) => {riparti();setTesto(e.target.value);}} placeholder={soloComputi ? tr("Cerca per titolo o cliente") : tr("Cerca per titolo, cliente o numero")}
            aria-label={soloComputi ? tr("Cerca computi salvati") : tr("Cerca un computo o un preventivo")} className="h-9 pl-8" />
        </div>
        {anni.length>1 && <select className="h-9 rounded-md border bg-background px-2 text-sm" aria-label={tr("Anno di aggiornamento")} value={anno} onChange={e=>{riparti();setAnno(e.target.value);}}>
          <option value="">{tr("Tutti gli anni")}</option>{anni.map(a=><option key={a} value={a}>{a}</option>)}
        </select>}
        {!soloComputi && <div className="flex flex-wrap gap-1" role="group" aria-label={tr("Tipo di documento")}>
          {([["tutti", `Tutti`], ["computo", `Computi ${conta("computo")}`], ["preventivo", `Preventivi ${conta("preventivo")}`]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={tipo === k} onClick={() => {riparti();setTipo(k);}}
              className={`h-9 rounded-md border px-2.5 text-xs font-medium transition-colors ${tipo === k ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "bg-background hover:bg-muted"}`}>
              {l}
            </button>
          ))}
        </div>}
      </div>

      {documenti.data?.errore && <p role="alert" className="text-sm">{tr("Archivio parziale")} · {documenti.data.errore} <button type="button" className="underline" onClick={()=>void documenti.refetch()}>{tr("Riprova")}</button></p>}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span role="status">{tr("Risultati")} · {mostrati.length}</span>
        {(testo||anno||tipo!=="tutti") && <button type="button" className="text-primary" onClick={()=>{riparti();setTesto("");setAnno("");setTipo("tutti");}}>{tr("Azzera filtri")}</button>}
        {pagine>1 && <div className="ml-auto flex items-center gap-2">
          <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={!corrente} onClick={()=>vai(corrente-1)}>{tr("Precedente")}</button>
          {corrente+1} / {pagine}
          <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={corrente+1>=pagine} onClick={()=>vai(corrente+1)}>{tr("Successiva")}</button>
        </div>}
      </div>
      <ul ref={lista} aria-label={soloComputi ? tr("Computi da cui copiare") : tr("Computi e preventivi")} className="max-h-[48dvh] divide-y overflow-y-auto rounded-lg border bg-card">
        {documenti.isLoading && <li className="flex items-center gap-2 p-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />{soloComputi ? tr("Carico i computi…") : tr("Carico computi e preventivi…")}</li>}
        {documenti.isError && <li role="alert" className="p-3 text-sm text-destructive">{userErrorMessage(documenti.error, "Non riesco a leggere computi e preventivi.")}</li>}
        {!documenti.isLoading && !documenti.isError && !mostrati.length && (
          <li className="p-3 text-sm text-muted-foreground">{tutti?.length ? tr("Nessun documento con questa ricerca.") : soloComputi ? tr("Nessun altro computo con lavorazioni da copiare.") : tr("Nel gestionale non ci sono ancora computi o preventivi: scegli Da file.")}</li>
        )}
        {mostrati.slice(corrente*20,corrente*20+20).map((d) => {
          const Icona = d.tipo === "computo" ? Calculator : FileText;
          const dettagli = [d.cliente, d.numero && `n. ${d.numero}`, d.stato && (STATI[d.stato] ?? d.stato), d.voci != null && `${d.voci} ${d.voci === 1 ? "voce" : "voci"}`, dataBreve(d.aggiornato)].filter(Boolean);
          return (
            <li key={`${d.tipo}-${d.id}`}>
              <button type="button" disabled={scelta.isPending} onClick={() => scegli(d)} aria-label={tr("Importa da {tipo} {titolo}", { tipo: String(d.tipo ?? ""), titolo: String(d.titolo ?? "") })}
                className="group flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-primary/5 focus-visible:bg-primary/5 focus-visible:outline-none disabled:opacity-60">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${d.tipo === "computo" ? "bg-sky-100 text-sky-700" : "bg-allerta-100 text-allerta-700"}`}>
                  <Icona className="h-4 w-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">{d.titolo}</span>
                    {!soloComputi && <span className="shrink-0 rounded-full border px-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">{d.tipo}</span>}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{dettagli.join(" · ")}</span>
                </span>
                {mostraImporti && d.totale != null && <span className="shrink-0 text-sm tabular-nums">{formatCurrency(d.totale)}</span>}
                {scelta.isPending && scelta.variables.id === d.id
                  ? <Loader2 className="h-4 w-4 shrink-0 text-primary motion-safe:animate-spin" aria-label={tr("Apro il documento")} />
                  : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
