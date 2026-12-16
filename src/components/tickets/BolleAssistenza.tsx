import { UniformSelect } from "@/components/ui/uniform-select";
import { lazy, Suspense, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const NewDDTDialog = lazy(() => import("@/components/ddt/NewDDTDialog").then((m) => ({ default: m.NewDDTDialog })));
const db = supabase as any;
type Oda = { id: string; oda_number: string | null };
type Bolla = { id: string; purchase_order_id: string; numero_ddt: string | null; data_ricezione: string | null; stato: string | null };
export function BolleAssistenza({ companyId, ticketId, canUpload, canViewOrders }: { companyId: string; ticketId: string; canUpload: boolean; canViewOrders: boolean }) {
 const qc = useQueryClient();
 const [oda, setOda] = useState("");
 const [aperto, setAperto] = useState(false);
 const chiave = ["assistenza-bolle", companyId, ticketId];
 const query = useQuery({ queryKey: chiave, queryFn: async () => {
   const ordini: Oda[] = []; const bolle: Bolla[] = []; const ddtIds = new Set<string>();
   for (let start = 0; ; start += 200) {
     const { data, error } = await db.from("purchase_orders").select("id,oda_number").eq("company_id", companyId).eq("ticket_id", ticketId).order("id").range(start, start + 199);
     if (error) throw error; ordini.push(...(data ?? [])); if (!data || data.length < 200) break;
   }
   // La vista comprende anche associazioni secondarie, righe e consegne: una
   // bolla può riguardare l'OdA del ticket senza averlo come ordine principale.
   for (let i = 0; i < ordini.length; i += 100) for (let start = 0; ; start += 200) {
     const { data, error } = await db.from("ddt_ordini_collegati").select("id,ddt_id").eq("company_id", companyId).in("purchase_order_id", ordini.slice(i, i + 100).map((o) => o.id)).order("id").range(start, start + 199);
     if (error) throw error;
     for (const legame of data ?? []) if (legame.ddt_id) ddtIds.add(legame.ddt_id);
     if (!data || data.length < 200) break;
   }
   const ids = [...ddtIds];
   for (let i = 0; i < ids.length; i += 100) for (let start = 0; ; start += 200) {
     const { data, error } = await db.from("ddt_ricezione").select("id,purchase_order_id,numero_ddt,data_ricezione,stato").eq("company_id", companyId).in("id", ids.slice(i, i + 100)).order("id").range(start, start + 199);
     if (error) throw error; bolle.push(...(data ?? [])); if (!data || data.length < 200) break;
   }
   return { ordini, bolle };
 } });
 if (query.isLoading) return <p role="status">Caricamento bolle…</p>;
 if (query.isError) return <p role="alert" className="rounded-lg border border-amber-300 p-3 text-sm">Non riesco a caricare le bolle. <Button variant="link" onClick={() => void query.refetch()}>Riprova</Button></p>;
 return <Card><CardContent className="space-y-3 p-4"><h3 className="font-semibold">Bolle e DDT dell'assistenza</h3><p className="text-sm text-muted-foreground">Sono mostrate le bolle collegate agli ordini d'acquisto di questa assistenza. Se nel caricamento scegli un altro ordine, la bolla non comparirà qui.</p>
 {canUpload && <div className="flex flex-wrap items-end gap-2"><label className="text-sm">Ordine d'acquisto<UniformSelect className="ml-2 h-10 rounded-md border bg-white px-2" value={oda} onChange={(e) => setOda(e.target.value)}><option value="">Seleziona ordine</option>{query.data?.ordini.map((o) => <option key={o.id} value={o.id}>{o.oda_number || "Ordine in bozza"}</option>)}</UniformSelect></label><Button type="button" size="sm" disabled={!oda} onClick={() => setAperto(true)}>Carica bolla</Button></div>}
 {!query.data?.ordini.length && <p className="text-sm text-muted-foreground">Crea prima un ordine d'acquisto per collegare una bolla all'assistenza.</p>}
 {!query.data?.bolle.length ? <p className="rounded-lg bg-slate-50 p-3 text-sm text-muted-foreground">Nessuna bolla collegata agli ordini di questa assistenza.</p> : <ul className="divide-y rounded-lg border">{query.data.bolle.map((b) => <li key={b.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><span>{b.numero_ddt || "Bolla senza numero"} · {b.data_ricezione || "Data non indicata"} · {b.stato || "Stato non indicato"}</span>{canViewOrders && <Link className="text-primary underline" to={`/azienda/ddt/${b.id}`}>Apri bolla</Link>}</li>)}</ul>}
 {aperto && <Suspense fallback={<p role="status">Apertura…</p>}><NewDDTDialog open onOpenChange={setAperto} prefillPurchaseOrderId={oda} restaQui onCreated={() => { void qc.invalidateQueries({ queryKey: chiave }); }} /></Suspense>}
 </CardContent></Card>;
}
