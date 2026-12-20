import { lazy, Suspense, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, RefreshCw } from "lucide-react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { AdminHeroHeader } from "@/components/admin/AdminHeroHeader";
import { Button } from "@/components/ui/button";
import { MonitorSpazio } from "@/components/admin/MonitorSpazio";
import { Input } from "@/components/ui/input";

const FinOpsPanel = lazy(() => import("@/components/admin/FinOpsPanel"));
const schema = z.object({ dal: z.string(), al: z.string(), righe: z.array(z.object({
  company_id: z.string().nullable(), azienda: z.string(), fonte: z.string(),
  operazioni: z.number(), errori: z.number(), durata_media_ms: z.number().nullable(),
  costo_eur: z.number().nullable(), tokens: z.number().nullable(),
})) });
const numero = (value: number | null, digits = 0) => value === null ? "—" : value.toLocaleString("it-IT", { maximumFractionDigits: digits });
type Ordine = "operazioni" | "errori" | "costo_eur" | "durata_media_ms";

export default function ConsumiAziendePage() {
  const [finops, setFinops] = useState(false);
  const [spazio, setSpazio] = useState(false);
  const [giorni, setGiorni] = useState(1);
  const [fonte, setFonte] = useState("AI");
  const [ricerca, setRicerca] = useState("");
  const [ordine, setOrdine] = useState<Ordine>("operazioni");
  const query = useQuery({
    enabled: !spazio, queryKey: ["admin-consumi-aziende", giorni], staleTime: 300_000,
    refetchOnWindowFocus: false, retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_consumi_aziende" as never, { p_giorni: giorni } as never).abortSignal(AbortSignal.timeout(15_000));
      if (error) throw error;
      return schema.parse(data);
    },
  });
  const righe = useMemo(() => (query.data?.righe ?? [])
    .filter(r => r.fonte === fonte && r.azienda.toLocaleLowerCase("it").includes(ricerca.toLocaleLowerCase("it")))
    .sort((a,b) => (b[ordine] ?? -1) - (a[ordine] ?? -1)), [query.data, fonte, ricerca, ordine]);
  return <div className="mx-auto max-w-[1500px] space-y-4 p-3 pb-20 sm:p-5">
    <AdminHeroHeader icon={Activity} title="Consumi per azienda" subtitle="Confronta l’attività registrata e individua errori e operazioni lente."
      actions={spazio ? undefined : <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />Aggiorna</Button>} />
    <div className="flex gap-2">
      <Button aria-pressed={!spazio} variant={spazio?"outline":"default"} onClick={()=>setSpazio(false)}>Attività</Button>
      <Button aria-pressed={spazio} variant={spazio?"default":"outline"} onClick={()=>setSpazio(true)}>Spazio e backup</Button>
    </div>
    {spazio ? <MonitorSpazio/> : <>
    <Button variant="outline" aria-expanded={finops} onClick={() => setFinops(open => !open)}>
      {finops ? "Chiudi e cancella i dati del prospetto" : "Infrastruttura e margini"}
    </Button>
    {finops && <Suspense fallback={<p role="status">Caricamento prospetto…</p>}><FinOpsPanel /></Suspense>}
    <div className="rounded-lg border bg-card p-4 text-sm space-y-2">
      <p><strong>Cosa misura:</strong> chiamate AI, richieste delle integrazioni API e passaggi delle automazioni. Seleziona una categoria per confrontare le aziende.</p>
      <p className="text-muted-foreground">La copertura è parziale: le normali richieste del gestionale al database, i backup, lo spazio dei file e la RAM per azienda non sono inclusi. I tempi comprendono le attese e non misurano la CPU. Le categorie possono riferirsi alla stessa attività: non vanno sommate. I costi AI sono quelli registrati dal sistema, anche stimati, e non gli addebiti ai clienti.</p>
    </div>
    <div className="flex flex-wrap gap-3 items-end">
      <label className="text-sm space-y-1">Periodo<select className="block rounded-md border bg-background p-2" value={giorni} onChange={e => setGiorni(Number(e.target.value))}><option value={1}>Ultime 24 ore</option><option value={7}>Ultimi 7 giorni</option></select></label>
      <label className="text-sm space-y-1">Categoria<select className="block rounded-md border bg-background p-2" value={fonte} onChange={e => setFonte(e.target.value)}>{["AI","API integrazioni","Automazioni"].map(f => <option key={f}>{f}</option>)}</select></label>
      <label className="text-sm space-y-1">Ordina per<select className="block rounded-md border bg-background p-2" value={ordine} onChange={e => setOrdine(e.target.value as Ordine)}><option value="operazioni">Più operazioni</option><option value="errori">Più errori</option><option value="durata_media_ms">Più lente</option><option value="costo_eur">Costo AI maggiore</option></select></label>
      <label className="text-sm space-y-1">Cerca azienda<Input value={ricerca} onChange={e => setRicerca(e.target.value)} placeholder="Nome azienda" /></label>
    </div>
    {query.isError && <div role="alert" className="rounded-lg border border-destructive p-3">Impossibile aggiornare i consumi. <Button variant="outline" onClick={() => void query.refetch()}>Riprova</Button></div>}
    {query.isPending ? <p role="status">Caricamento dei consumi…</p> : query.data && <>
      <p className="text-xs text-muted-foreground">Dal {new Date(query.data.dal).toLocaleString("it-IT")} al {new Date(query.data.al).toLocaleString("it-IT")}. Aggiornamento manuale; “—” indica una misura non disponibile.</p>
      {righe.length === 0 ? <p className="rounded-lg border p-6">Nessuna attività registrata per questi filtri. Non significa assenza di utilizzo del gestionale.</p> : <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm"><caption className="sr-only">Consumi {fonte} per azienda</caption>
          <thead><tr className="border-b bg-muted/50">{["Azienda","Operazioni","Errori","Durata media (ms)","Costo AI (€)","Token AI"].map(h => <th key={h} scope="col" className="p-3 text-left whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody>{righe.map(r => <tr key={`${r.company_id ?? "non-attribuita"}-${r.fonte}`} className="border-b last:border-0">
            <th scope="row" className="p-3 text-left font-medium">{r.azienda}</th>
            <td className="p-3 tabular-nums">{numero(r.operazioni)}</td><td className="p-3 tabular-nums">{numero(r.errori)}</td>
            <td className="p-3 tabular-nums">{numero(r.durata_media_ms,1)}</td><td className="p-3 tabular-nums">{numero(r.costo_eur,4)}</td><td className="p-3 tabular-nums">{numero(r.tokens)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </>}
    </>}
  </div>;
}
