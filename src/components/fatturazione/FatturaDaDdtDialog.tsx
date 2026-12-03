import { useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { mapRow, useCreateDocumento } from "@/hooks/useDocumentiFiscali";
import { riepilogoFatturaDdt } from "@/lib/fatturazione/fatturaDaDdtMultipli";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { nomeCliente } from "@/lib/fatturazione/clienteSnapshot";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Loader2, X } from "lucide-react";
import { withAbortableClientTimeout } from "@/lib/query-timeout";
import type { DocumentoFiscale } from "@/types/fatturazione";

interface Props { companyId: string; ids: string[]; onClose: () => void; onCreated: (doc: DocumentoFiscale) => void }

/** Montato solo quando serve: una lettura limitata dei documenti selezionati, nessuna scrittura all'apertura. */
export function FatturaDaDdtDialog({companyId, ids, onClose, onCreated}: Props) {
  const [esclusi, setEsclusi] = useState<Set<string>>(new Set());
  const [tipo, setTipo] = useState<"fattura" | "fattura_riepilogativa">("fattura_riepilogativa");
  const [clienteId, setClienteId] = useState("");
  const [pagamento, setPagamento] = useState<"origine" | "da_definire">("da_definire");
  const [errore, setErrore] = useState<string | null>(null);
  const busy = useRef(false);
  const crea = useCreateDocumento();
  const query = useQuery({
    queryKey: ["ddt-da-fatturare", companyId, [...ids].sort().join(",")], retry: false, staleTime: 0,
    queryFn: async ({signal}) => {
      if (!ids.length || ids.length > 100) throw new Error("Seleziona da 1 a 100 DDT.");
      const {data, error} = await withAbortableClientTimeout(abort => supabase.from("documenti_fiscali").select("*").eq("company_id", companyId).eq("tipo", "ddt").in("id", ids).limit(100).abortSignal(abort), "Lettura DDT", 12_000, signal);
      if (error) throw error;
      if (data.length !== ids.length) throw new Error("Uno dei DDT non è più disponibile. Ricarica l’elenco.");
      return data.map(d => mapRow(d)).sort((a,b) => a.data_emissione.localeCompare(b.data_emissione) || a.numero.localeCompare(b.numero));
    },
  });
  const documenti = (query.data || []).filter(d => !esclusi.has(d.id));
  const riepilogo = riepilogoFatturaDdt(documenti, tipo);
  const intestazione = documenti.find(d => d.id === clienteId) || documenti[0];
  async function conferma() {
    if (busy.current || riepilogo.errori.length || !intestazione) return;
    busy.current = true; setErrore(null);
    try {
      const doc = await crea.mutateAsync({tipo, daDdtIds: documenti.map(d => d.id), opzioniDdt: {tipo, cliente_ddt_id: intestazione.id, pagamento: riepilogo.pagamentiCompatibili ? pagamento : "da_definire"}});
      onCreated(doc);
    } catch (e) { setErrore(e instanceof Error ? e.message : "Creazione non riuscita. Puoi riprovare senza duplicare la fattura."); }
    finally { busy.current = false; }
  }
  return <Dialog open onOpenChange={v => {if (!v && !busy.current) onClose();}}>
    <DialogContent className="flex max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0">
      <DialogHeader className="border-b px-5 py-4 pr-10"><DialogTitle>Fattura dai DDT</DialogTitle>
        <DialogDescription>Controlla le consegne e genera una bozza modificabile. L’emissione e l’invio restano separati.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4 overflow-y-auto p-5">
        {query.isPending ? <p role="status" className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin"/>Caricamento DDT…</p> : query.isError ? <div role="alert" className="space-y-2"><p>Impossibile leggere i DDT selezionati.</p><Button variant="outline" onClick={() => void query.refetch()}>Riprova</Button></div> : <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="ddt-tipo">Documento da generare</Label><Select value={tipo} onValueChange={v => setTipo(v as typeof tipo)} disabled={crea.isPending}><SelectTrigger id="ddt-tipo"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="fattura_riepilogativa">Fattura differita · TD24</SelectItem><SelectItem value="fattura">Fattura ordinaria · TD01</SelectItem></SelectContent></Select></div>
            <div className="space-y-1"><Label htmlFor="ddt-pagamento">Pagamento</Label><Select value={pagamento} onValueChange={v => setPagamento(v as typeof pagamento)} disabled={crea.isPending || !riepilogo.pagamentiCompatibili}><SelectTrigger id="ddt-pagamento"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="da_definire">Completa nella bozza</SelectItem><SelectItem value="origine">Metodo e IBAN dei DDT</SelectItem></SelectContent></Select></div>
          </div>
          <div className="space-y-1"><Label htmlFor="ddt-cliente">Intestazione cliente</Label><Select value={intestazione?.id || ""} onValueChange={setClienteId} disabled={crea.isPending}><SelectTrigger id="ddt-cliente"><SelectValue placeholder="Seleziona cliente"/></SelectTrigger><SelectContent>{documenti.map(d => <SelectItem key={d.id} value={d.id}>{nomeCliente(d.cliente_snapshot)} · dati del {d.numero}</SelectItem>)}</SelectContent></Select>
          <p className="text-xs text-muted-foreground">Si usano i dati conservati nel DDT scelto. L’anagrafica originale resta invariata.</p></div>
          <div className="divide-y rounded-lg border">{documenti.map(d => <details key={d.id} className="group p-3"><summary className="flex cursor-pointer items-start justify-between gap-3"><span><span className="font-medium">{d.numero}</span><span className="ml-2 text-sm text-muted-foreground">{formatDateShort(d.data_emissione)}</span><span className="block text-xs text-muted-foreground">{d.ddt_indirizzo_consegna ? "Destinazione di consegna nel DDT" : "Destinazione del cliente"}{d.ordine_id ? " · Commessa collegata" : ""} · {d.righe.length} righe</span></span><Button type="button" size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`Escludi ${d.numero}`} disabled={crea.isPending} onClick={e => {e.preventDefault(); setEsclusi(prima => new Set([...prima, d.id]));}}><X className="h-4 w-4"/></Button></summary>
            <div className="mt-3 space-y-2 text-sm">{d.righe.map((r,i) => <div key={`${r.id}:${i}`} className="flex justify-between gap-3 border-t pt-2"><span>{r.descrizione}<span className="block text-xs text-muted-foreground">{r.quantita} {r.unita_misura} · IVA {r.natura_iva || `${r.aliquota_iva}%`}</span></span><span className="shrink-0 tabular-nums">{r.prezzo_da_definire || r.prezzo_unitario == null ? "Prezzo da definire" : `${formatCurrency(r.prezzo_unitario)}/${r.unita_misura}`}</span></div>)}</div>
          </details>)}</div>
          {!!esclusi.size && <Button variant="link" className="h-auto p-0" disabled={crea.isPending} onClick={() => setEsclusi(new Set())}>Ripristina i DDT esclusi</Button>}
          {!!riepilogo.errori.length && <div role="alert" className="space-y-1 rounded-lg bg-destructive/5 p-3 text-sm text-destructive">{riepilogo.errori.map(e => <p key={e}>{e}</p>)}</div>}
          {!!riepilogo.avvisi.length && <div className="space-y-1 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{riepilogo.avvisi.map(e => <p key={e}>{e}</p>)}</div>}
          <div className="grid grid-cols-3 gap-3 rounded-lg bg-muted/50 p-3 text-sm"><div className="min-w-0">Imponibile<strong className="block break-words tabular-nums">{formatCurrency(riepilogo.totali.imponibile_totale)}</strong></div><div>IVA<strong className="block break-words tabular-nums">{formatCurrency(riepilogo.totali.iva_totale)}</strong></div><div>{riepilogo.mancanti ? "Totale parziale" : "Totale"}<strong className="block break-words tabular-nums">{formatCurrency(riepilogo.totali.totale_documento)}</strong></div></div>
          <p className="text-xs text-muted-foreground">Le righe restano separate per DDT. Si fatturano DDT interi; la fatturazione parziale non è disponibile. Nessun movimento di magazzino viene creato dalla fattura.</p>
        </>}
        {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
      </div>
      <DialogFooter className="border-t px-5 py-3"><Button variant="outline" disabled={crea.isPending} onClick={onClose}>Annulla</Button><Button disabled={query.isPending || query.isError || !!riepilogo.errori.length || crea.isPending} onClick={() => void conferma()}>{crea.isPending ? "Creazione…" : "Genera bozza fattura"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
