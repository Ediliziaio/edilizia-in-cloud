import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useArticoliAssistenza } from "./ArticoliAssistenza";

const db = supabase as any;
type Rdo = { id: string; rfq_number: string; titolo: string; status: string; created_at: string };
export function RichiesteOffertaAssistenza({ companyId, ticketId, canEdit }: { companyId: string; ticketId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const chiave = ["assistenza-rdo", companyId, ticketId];
  const articoli = useArticoliAssistenza(companyId, ticketId);
  const richieste = useQuery({ queryKey: chiave, queryFn: async (): Promise<Rdo[]> => {
    const tutte: Rdo[] = [];
    for (let offset = 0; ; offset += 200) {
      const { data, error } = await db.from("supplier_rfqs").select("id,rfq_number,titolo,status,created_at").eq("company_id", companyId).eq("ticket_id", ticketId).order("created_at", { ascending: false }).order("id").range(offset, offset + 199);
      if (error) throw error;
      tutte.push(...(data ?? []));
      if (!data || data.length < 200) return tutte;
    }
  } });
  const [titolo, setTitolo] = useState("");
  const [selezionati, setSelezionati] = useState<string[]>([]);
  const [inSospeso, setInSospeso] = useState(false);
  const operazione = useRef<string | null>(null);
  const crea = useMutation({ mutationFn: async () => {
    if (!canEdit || !titolo.trim()) throw new Error("Inserisci il titolo della richiesta.");
    operazione.current ??= crypto.randomUUID();
    const { data, error } = await db.rpc("assistenza_crea_rdo", { p_ticket: ticketId, p_titolo: titolo.trim(), p_articoli: selezionati, p_operazione: operazione.current });
    if (error) throw error;
    if (!data) throw new Error("Richiesta non confermata.");
    return data as string;
  }, onSuccess: () => { operazione.current = null; setInSospeso(false); setTitolo(""); setSelezionati([]); void qc.invalidateQueries({ queryKey: chiave }); void qc.invalidateQueries({ queryKey: ["supplier-rfqs"] }); toast.success("Richiesta creata in bozza"); }, onError: (e: Error) => { setInSospeso(true); void qc.invalidateQueries({ queryKey: chiave }); toast.error("Richiesta non confermata", { description: e.message }); } });
  if (richieste.isLoading) return <p role="status">Caricamento richieste…</p>;
  if (richieste.isError) return <p role="alert" className="rounded-lg border border-allerta-300 bg-allerta-50 p-4 text-sm">Non riesco a caricare le richieste dell'assistenza. Il servizio dati potrebbe richiedere un aggiornamento. <Button variant="link" onClick={() => void richieste.refetch()}>Riprova</Button></p>;
  return <Card><CardContent className="space-y-4 p-4"><div><h3 className="font-semibold">Richieste d'offerta</h3><p className="text-sm text-muted-foreground">Crea una bozza per questa assistenza. Fornitori, invio e offerte si gestiscono nella richiesta.</p></div>
    {canEdit && <form className="space-y-3 rounded-lg border bg-slate-50 p-3" onSubmit={(e) => { e.preventDefault(); crea.mutate(); }}>
      <label className="block text-sm">Cosa serve *<Input maxLength={200} required value={titolo} disabled={inSospeso || crea.isPending} onChange={(e) => setTitolo(e.target.value)} placeholder="Es. Guarnizioni e cerniere" /></label>
      {articoli.isError ? <p role="alert" className="text-sm text-allerta-700">Articoli non disponibili. <button type="button" className="underline" onClick={() => void articoli.refetch()}>Riprova</button></p> : <fieldset disabled={inSospeso || crea.isPending} className="space-y-1"><legend className="text-sm font-medium">Articoli da chiedere (facoltativo)</legend>{articoli.isLoading ? <p className="text-sm">Caricamento articoli…</p> : (articoli.data ?? []).length === 0 ? <p className="text-xs text-muted-foreground">Puoi creare una richiesta vuota e aggiungere le voci dopo.</p> : (articoli.data ?? []).map((a) => <label key={a.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selezionati.includes(a.id)} onChange={(e) => setSelezionati((s) => e.target.checked ? [...s, a.id] : s.filter((id) => id !== a.id))} />{a.nome} · {a.quantita} {a.unita}{a.misure ? ` · ${a.misure}` : ""}</label>)}</fieldset>}
      {inSospeso && <p role="alert" className="text-sm text-allerta-700">Esito non confermato. Riprova la stessa richiesta: il sistema riusa l'identificativo per evitare duplicati. Controlla l'elenco prima di ricaricare.</p>}
      <Button disabled={crea.isPending || !titolo.trim() || articoli.isLoading} type="submit">{inSospeso ? "Riprova creazione" : "Crea richiesta in bozza"}</Button>
    </form>}
    {!richieste.data?.length ? <p className="rounded-lg bg-slate-50 p-3 text-sm text-muted-foreground">Nessuna richiesta per questa assistenza.</p> : <ul className="divide-y rounded-lg border">{richieste.data.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><Link className="font-medium text-primary hover:underline" to={`/azienda/richieste-offerta/${r.id}`}>{r.rfq_number || "Richiesta"} · {r.titolo}</Link><p className="text-xs text-muted-foreground">{r.status}</p></div><Button asChild variant="outline" size="sm"><Link to={`/azienda/richieste-offerta/${r.id}`}>Gestisci richiesta</Link></Button></li>)}</ul>}
  </CardContent></Card>;
}
