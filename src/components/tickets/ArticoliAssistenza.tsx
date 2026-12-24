import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { Layers, Package, Plus, Search } from "lucide-react";

export type ArticoloAssistenza = { id: string; nome: string; codice: string | null; quantita: number; unita: string; misure: string | null; note: string | null; fase_id: string | null; versione: number };
const db = supabase as any;
export const chiaveArticoli = (companyId: string, ticketId: string) => ["assistenza-articoli", companyId, ticketId] as const;
export function useArticoliAssistenza(companyId: string, ticketId: string) {
  return useQuery({ queryKey: chiaveArticoli(companyId, ticketId), queryFn: async (): Promise<ArticoloAssistenza[]> => {
    const tutte: ArticoloAssistenza[] = [];
    for (let offset = 0; ; offset += 200) {
      const { data, error } = await db.from("assistenza_articoli").select("id,nome,codice,quantita,unita,misure,note,fase_id,versione").eq("company_id", companyId).eq("ticket_id", ticketId).order("created_at").order("id").range(offset, offset + 199);
      if (error) throw error;
      tutte.push(...(data ?? []));
      if (!data || data.length < 200) return tutte;
    }
  } });
}
type Form = { nome: string; codice: string; quantita: string; unita: string; misure: string; note: string; fase_id: string };
const vuoto = (): Form => ({ nome: "", codice: "", quantita: "1", unita: "pz", misure: "", note: "", fase_id: "" });
export function ArticoliAssistenza({ companyId, ticketId, canEdit }: { companyId: string; ticketId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const query = useArticoliAssistenza(companyId, ticketId);
  const fasi = useQuery({ queryKey: ["assistenza-fasi-articoli", companyId, ticketId], queryFn: async () => {
    const { data, error } = await db.from("assistenza_lavorazioni").select("id,nome").eq("company_id", companyId).eq("ticket_id", ticketId).order("posizione");
    if (error) throw error;
    return (data ?? []) as Array<{ id: string; nome: string }>;
  } });
  const [form, setForm] = useState<Form>(vuoto);
  const [aperto, setAperto] = useState(false);
  const [modifica, setModifica] = useState<ArticoloAssistenza | null>(null);
  const [ricerca, setRicerca] = useState("");
  const [faseScelta, setFaseScelta] = useState("tutte");
  const salva = useMutation({ mutationFn: async () => {
    if (!canEdit || !form.nome.trim() || !form.unita.trim() || !Number.isFinite(Number(form.quantita)) || Number(form.quantita) <= 0) throw new Error("Inserisci descrizione, unità e quantità positiva.");
    const valori = { nome: form.nome.trim(), codice: form.codice.trim() || null, quantita: Number(form.quantita), unita: form.unita.trim(), misure: form.misure.trim() || null, note: form.note.trim() || null, fase_id: form.fase_id || null };
    if (modifica) {
      const { data, error } = await db.from("assistenza_articoli").update({ ...valori, versione: modifica.versione + 1, updated_at: new Date().toISOString() }).eq("company_id", companyId).eq("ticket_id", ticketId).eq("id", modifica.id).eq("versione", modifica.versione).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("L'articolo è stato modificato da un'altra persona. Ricarica e riprova.");
    } else {
      const { error } = await db.from("assistenza_articoli").insert({ ...valori, company_id: companyId, ticket_id: ticketId });
      if (error) throw error;
    }
  }, onSuccess: () => { void qc.invalidateQueries({ queryKey: chiaveArticoli(companyId, ticketId) }); setForm(vuoto()); setModifica(null); setAperto(false); toast.success("Articolo salvato"); }, onError: (e: Error) => toast.error("Articolo non salvato", { description: e.message }) });
  const articoli = query.data ?? [];
  const nomeFase = (id: string | null) => id ? fasi.data?.find((f) => f.id === id)?.nome ?? "Fase non disponibile" : "Senza fase";
  const idFasi = [...new Set(articoli.map((a) => a.fase_id ?? ""))];
  const fasiDisponibili = idFasi.map((id) => ({ id, nome: nomeFase(id || null), numero: articoli.filter((a) => (a.fase_id ?? "") === id).length }));
  const visualizzati = articoli.filter((a) => (faseScelta === "tutte" || (a.fase_id ?? "") === faseScelta) && `${a.nome} ${a.codice ?? ""} ${a.misure ?? ""}`.toLocaleLowerCase("it").includes(ricerca.trim().toLocaleLowerCase("it")));
  if (query.isLoading) return <p role="status">Caricamento articoli…</p>;
  if (query.isError) return <div role="alert" className="rounded-lg border border-allerta-300 bg-allerta-50 p-4 text-sm dark:border-allerta-500/40 dark:bg-allerta-500/10">Non riesco a caricare gli articoli dell'assistenza. Il servizio dati potrebbe richiedere un aggiornamento. <Button variant="link" onClick={() => void query.refetch()}>Riprova</Button></div>;
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white p-3 shadow-sm dark:bg-white/5"><div className="flex items-center gap-2"><Package className="h-4 w-4 text-orange-600" /><h3 className="font-semibold">Articoli e materiali</h3><span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium dark:bg-white/10">{articoli.length} {articoli.length === 1 ? "articolo" : "articoli"}</span></div>{canEdit && <Button type="button" size="sm" onClick={() => { setModifica(null); setForm(vuoto()); setAperto(true); }}><Plus className="mr-1 h-4 w-4" />Aggiungi articolo</Button>}</div>
    {aperto && <form className="grid gap-2 rounded-lg border bg-slate-50 p-3 sm:grid-cols-4 dark:bg-white/5" onSubmit={(e) => { e.preventDefault(); salva.mutate(); }}>
      <label className="text-xs sm:col-span-2">Descrizione *<Input value={form.nome} maxLength={200} onChange={(e) => setForm({ ...form, nome: e.target.value })} required /></label>
      <label className="text-xs">Codice<Input value={form.codice} maxLength={100} onChange={(e) => setForm({ ...form, codice: e.target.value })} /></label>
      <label className="text-xs">Fase<select aria-label="Fase" className="h-10 w-full rounded-md border bg-white px-2 text-sm dark:bg-white/5" value={form.fase_id} onChange={(e) => setForm({ ...form, fase_id: e.target.value })}><option value="">Senza fase</option>{(fasi.data ?? []).map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}</select></label>
      <label className="text-xs">Quantità *<Input type="number" min="0.0001" step="any" value={form.quantita} onChange={(e) => setForm({ ...form, quantita: e.target.value })} required /></label>
      <label className="text-xs">Unità *<Input value={form.unita} maxLength={20} onChange={(e) => setForm({ ...form, unita: e.target.value })} required /></label>
      <label className="text-xs sm:col-span-2">Misure<Input value={form.misure} maxLength={500} onChange={(e) => setForm({ ...form, misure: e.target.value })} placeholder="Es. 120 × 140 cm" /></label>
      <label className="text-xs sm:col-span-4">Note<Input value={form.note} maxLength={2000} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
      {fasi.isError && <p role="alert" className="text-xs text-allerta-700 sm:col-span-4 dark:text-allerta-300">Fasi non disponibili. Riprova prima di assegnarne una. <button type="button" className="underline" onClick={() => void fasi.refetch()}>Riprova</button></p>}
      <div className="flex gap-2 sm:col-span-4"><Button disabled={salva.isPending} type="submit">{modifica ? "Salva modifiche" : "Salva articolo"}</Button><Button type="button" variant="outline" onClick={() => { setAperto(false); setModifica(null); }}>Annulla</Button></div>
    </form>}
    <div className="grid gap-3 md:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="rounded-xl border bg-white p-3 dark:bg-white/5"><h4 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Layers className="h-4 w-4 text-slate-500 dark:text-slate-400" /> Fasi</h4><div className="flex gap-1 overflow-x-auto md:flex-col"><button type="button" aria-pressed={faseScelta === "tutte"} onClick={() => setFaseScelta("tutte")} className={`flex shrink-0 items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm ${faseScelta === "tutte" ? "bg-blue-50 font-semibold text-blue-700 dark:bg-blue-500/10" : "hover:bg-slate-50"}`}>Tutte le fasi <span className="text-xs">{articoli.length}</span></button>{fasiDisponibili.map((fase) => <button key={fase.id} type="button" aria-pressed={faseScelta === fase.id} onClick={() => setFaseScelta(fase.id)} className={`flex shrink-0 items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm ${faseScelta === fase.id ? "bg-blue-50 font-semibold text-blue-700 dark:bg-blue-500/10" : "hover:bg-slate-50"}`}><span>{fase.nome}</span><span className="text-xs text-slate-500 dark:text-slate-400">{fase.numero}</span></button>)}</div>{fasi.isError && <p role="alert" className="mt-2 text-xs text-allerta-700 dark:text-allerta-300">Nomi delle fasi non disponibili. <button type="button" className="underline" onClick={() => void fasi.refetch()}>Riprova</button></p>}</aside>
      <div className="space-y-3 rounded-xl border bg-white p-3 dark:bg-white/5"><div className="relative"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" /><Input className="pl-9" aria-label="Cerca articolo" placeholder="Cerca un articolo, una misura o un codice…" value={ricerca} onChange={(e) => setRicerca(e.target.value)} /></div><div className="flex justify-between text-xs text-muted-foreground"><span>{visualizzati.length} {visualizzati.length === 1 ? "articolo visualizzato" : "articoli visualizzati"}</span><span>Quantità richieste</span></div>
      {visualizzati.length === 0 ? <p className="rounded-lg bg-slate-50 p-4 text-sm text-muted-foreground dark:bg-white/5">{articoli.length ? "Nessun articolo corrisponde ai filtri." : "Nessun articolo inserito. Aggiungi il primo articolo."}</p> : <div className="divide-y overflow-hidden rounded-lg border">{visualizzati.map((a) => <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"><div className="min-w-0 flex-1"><p className="break-words font-medium">{a.nome}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{[a.codice, nomeFase(a.fase_id), a.misure].filter(Boolean).join(" · ")}</p></div><span className="shrink-0 font-medium tabular-nums">{a.quantita} {a.unita}</span>{canEdit && <Button size="sm" variant="outline" aria-label={`Modifica ${a.nome}`} onClick={() => { setModifica(a); setForm({ nome: a.nome, codice: a.codice ?? "", quantita: String(a.quantita), unita: a.unita, misure: a.misure ?? "", note: a.note ?? "", fase_id: a.fase_id ?? "" }); setAperto(true); }}>Modifica</Button>}</div>)}</div>}
      <p className="text-xs text-muted-foreground">Articoli dell'intervento selezionato. Le quantità dichiarate nei rapportini e i movimenti di magazzino sono separati.</p></div>
    </div>
  </div>;
}
