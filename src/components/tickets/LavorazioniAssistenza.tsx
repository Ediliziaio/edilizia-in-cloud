import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Plus, Trash2, Wrench } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { withAbortableClientTimeout } from "@/lib/query-timeout";

type Stato = "da_fare" | "in_corso" | "completata";
type Fase = { id: string; parent_id: string | null; nome: string; stato: Stato; assigned_to: string | null; squadra_id: string | null; dal: string | null; al: string | null; posizione: number; versione: number };
type Staff = { id: string; first_name: string | null; last_name: string | null };
type Squadra = { id: string; name: string };
type Props = { companyId: string; canEdit: boolean; staff: Staff[]; squadre: Squadra[]; puoVedereProgrammazione?: boolean } & ({ ticketId: string; impiantoId?: never } | { impiantoId: string; ticketId?: never });
// I tipi saranno generati dopo l'applicazione della migrazione.
const db = supabase as any;
const STATI: { id: Stato; nome: string }[] = [{ id: "da_fare", nome: "Da fare" }, { id: "in_corso", nome: "In corso" }, { id: "completata", nome: "Completata" }];

export function LavorazioniAssistenza({ ticketId, impiantoId, companyId, canEdit, staff, squadre, puoVedereProgrammazione = false }: Props) {
  const qc = useQueryClient();
  const tabella = impiantoId ? "manutenzione_lavorazioni" : "assistenza_lavorazioni";
  const campo = impiantoId ? "impianto_id" : "ticket_id";
  const riferimentoId = impiantoId ?? ticketId;
  const chiave = [impiantoId ? "manutenzione-lavorazioni" : "assistenza-lavorazioni", companyId, riferimentoId];
  const [aperti, setAperti] = useState<string[]>([]);
  const [nuova, setNuova] = useState("");
  const [ricerca, setRicerca] = useState("");
  const [filtroStato, setFiltroStato] = useState<"tutte" | Stato>("tutte");
  const [sotto, setSotto] = useState<Record<string, string>>({});
  const [daEliminare, setDaEliminare] = useState<Fase | null>(null);
  const fasi = useQuery({ queryKey: chiave, retry: false, queryFn: async ({ signal }) => {
    const { data, error } = await withAbortableClientTimeout<{ data: Fase[] | null; error: { code?: string; message?: string } | null }>(
      (readSignal) => db.from(tabella).select("id,parent_id,nome,stato,assigned_to,squadra_id,dal,al,posizione,versione").eq("company_id", companyId).eq(campo, riferimentoId).order("posizione").order("created_at").abortSignal(readSignal),
      "Caricamento lavorazioni", 8000, signal,
    );
    if (error) throw error;
    return (data ?? []) as Fase[];
  } });
  const aggiorna = () => { void qc.invalidateQueries({ queryKey: chiave }); void qc.invalidateQueries({ queryKey: ["programmazione", "fasi-assistenza", companyId] }); };
  const crea = useMutation({ mutationFn: async ({ nome, parentId }: { nome: string; parentId: string | null }) => {
    if (!canEdit || !nome.trim()) throw new Error("Inserisci il nome della lavorazione.");
    const posizione = (fasi.data ?? []).filter((f) => f.parent_id === parentId).reduce((n, f) => Math.max(n, f.posizione), -1) + 1;
    const { data, error } = await db.from(tabella).insert({ company_id: companyId, [campo]: riferimentoId, parent_id: parentId, nome: nome.trim(), posizione }).select("id").single();
    if (error || !data) throw error ?? new Error("Lavorazione non creata.");
    return { parentId };
  }, onSuccess: ({ parentId }) => { if (parentId) setSotto((s) => ({ ...s, [parentId]: "" })); else setNuova(""); aggiorna(); }, onError: (e: Error) => toast.error("Lavorazione non salvata", { description: e.message }) });
  const modifica = useMutation({ mutationFn: async ({ fase, patch }: { fase: Fase; patch: Partial<Fase> }) => {
    if (!canEdit) throw new Error("Sola lettura.");
    const { data, error } = await db.from(tabella).update({ ...patch, versione: fase.versione + 1, updated_at: new Date().toISOString() }).eq("company_id", companyId).eq(campo, riferimentoId).eq("id", fase.id).eq("versione", fase.versione).select("id").maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("La lavorazione è cambiata o non è più modificabile. Ricarica e riprova.");
  }, onSuccess: aggiorna, onError: (e: Error) => { toast.error("Modifica non salvata", { description: e.message }); aggiorna(); } });
  const elimina = useMutation({ mutationFn: async (fase: Fase) => {
    if (!canEdit) throw new Error("Sola lettura.");
    const { data, error } = await db.from(tabella).delete().eq("company_id", companyId).eq(campo, riferimentoId).eq("id", fase.id).eq("versione", fase.versione).select("id").maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("La lavorazione è cambiata o non è più eliminabile.");
  }, onSuccess: () => { setDaEliminare(null); aggiorna(); }, onError: (e: Error) => { toast.error("Eliminazione non riuscita", { description: e.message }); aggiorna(); } });
  if (fasi.isLoading) return <div role="status" className="rounded-lg border p-4 text-sm text-muted-foreground">Caricamento lavorazioni…</div>;
  if (fasi.isError) {
    const code = (fasi.error as { code?: string } | null)?.code;
    const nonInstallato = code === "42P01" || code === "PGRST205" || code === "PGRST204";
    return <div role="alert" className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
      <p>{nonInstallato ? `Le lavorazioni per ${impiantoId ? "la manutenzione" : "l’assistenza"} non sono disponibili: il servizio dati deve essere aggiornato.` : "Non riesco a leggere le lavorazioni. Verifica la connessione e riprova."}</p>
      <Button variant="outline" size="sm" onClick={() => void fasi.refetch()}>Riprova</Button>
    </div>;
  }
  const tutte = fasi.data ?? [];
  const principali = tutte.filter((f) => !f.parent_id);
  // La fase con sottofasi è un contenitore: contarla insieme alle sue voci
  // raddoppierebbe il lavoro e renderebbe l'avanzamento fuorviante.
  const vociEffettive = tutte.filter((f) => !tutte.some((figlia) => figlia.parent_id === f.id));
  const completate = vociEffettive.filter((f) => f.stato === "completata").length;
  const avanzamento = vociEffettive.length ? Math.round(completate / vociEffettive.length * 100) : 0;
  const testoRicerca = ricerca.trim().toLocaleLowerCase("it");
  const corrisponde = (f: Fase) => (filtroStato === "tutte" || f.stato === filtroStato) && (!testoRicerca || f.nome.toLocaleLowerCase("it").includes(testoRicerca));
  const visibili = principali.filter((fase) => corrisponde(fase) || tutte.some((figlia) => figlia.parent_id === fase.id && corrisponde(figlia)));
  const inCorso = modifica.isPending || crea.isPending || elimina.isPending;
  const assegnatario = (f: Fase) => f.assigned_to ? `u:${f.assigned_to}` : f.squadra_id ? `s:${f.squadra_id}` : "";
  const aggiornaData = (f: Fase, campo: "dal" | "al", valore: string) => {
    const data = valore || null;
    const dal = campo === "dal" ? data : f.dal;
    const al = campo === "al" ? data : f.al;
    if (dal && al && dal > al) { toast.error("La fine non può precedere l'inizio."); return false; }
    if (data !== (f[campo] || null)) modifica.mutate({ fase: f, patch: { [campo]: data } });
    return true;
  };
  const riga = (f: Fase, sottofase = false) => <div key={f.id} className={`grid items-center gap-2 border-t px-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(120px,160px)_minmax(125px,165px)_auto] ${sottofase ? "bg-white sm:pl-9" : "bg-slate-50"}`}>
    <div className="flex min-w-0 items-center gap-2">{!sottofase && <button type="button" aria-label={`${aperti.includes(f.id) ? "Chiudi" : "Apri"} ${f.nome}`} aria-expanded={aperti.includes(f.id)} onClick={() => setAperti((x) => x.includes(f.id) ? x.filter((v) => v !== f.id) : [...x, f.id])}>{aperti.includes(f.id) ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</button>}<span className={sottofase ? "text-sm" : "text-sm font-semibold"}>{f.nome}</span>{!sottofase && <span className="ml-auto shrink-0 text-xs text-slate-500">{tutte.filter((voce) => voce.parent_id === f.id).length} sottofasi</span>}</div>
    <UniformSelect aria-label={`Chi svolge ${f.nome}`} value={assegnatario(f)} disabled={!canEdit || inCorso} onChange={(e) => { const [tipo, id] = e.target.value.split(":"); modifica.mutate({ fase: f, patch: { assigned_to: tipo === "u" ? id : null, squadra_id: tipo === "s" ? id : null } }); }} className="h-9 min-w-0 rounded-md border border-slate-200 bg-white px-2 text-sm"><option value="">Da assegnare</option>{staff.length > 0 && <optgroup label="Persone">{staff.map((p) => <option key={p.id} value={`u:${p.id}`}>{[p.first_name, p.last_name].filter(Boolean).join(" ") || "Utente"}</option>)}</optgroup>}{squadre.length > 0 && <optgroup label="Squadre">{squadre.map((s) => <option key={s.id} value={`s:${s.id}`}>{s.name}</option>)}</optgroup>}{assegnatario(f) && !staff.some((p) => p.id === f.assigned_to) && !squadre.some((s) => s.id === f.squadra_id) && <option value={assegnatario(f)}>Assegnazione non disponibile</option>}</UniformSelect>
    <UniformSelect aria-label={`Stato ${f.nome}`} value={f.stato} disabled={!canEdit || inCorso} onChange={(e) => modifica.mutate({ fase: f, patch: { stato: e.target.value as Stato } })} className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm">{STATI.map((st) => <option key={st.id} value={st.id}>{st.nome}</option>)}</UniformSelect>
    <Button type="button" variant="ghost" size="icon" aria-label={`Elimina ${f.nome}`} disabled={!canEdit || inCorso} onClick={() => setDaEliminare(f)}><Trash2 className="h-4 w-4" /></Button>
    <div className="flex flex-wrap items-center gap-3 sm:col-span-4"><label className="flex items-center gap-2 text-xs text-slate-600">Dal <Input type="date" aria-label={`Inizio ${f.nome}`} key={`${f.id}-dal-${f.versione}`} defaultValue={f.dal || ""} disabled={!canEdit || inCorso} onBlur={(e) => { if (!aggiornaData(f, "dal", e.target.value)) e.target.value = f.dal || ""; }} className="h-8 w-auto text-xs" /></label><label className="flex items-center gap-2 text-xs text-slate-600">Al <Input type="date" aria-label={`Fine ${f.nome}`} key={`${f.id}-al-${f.versione}`} defaultValue={f.al || ""} disabled={!canEdit || inCorso} onBlur={(e) => { if (!aggiornaData(f, "al", e.target.value)) e.target.value = f.al || ""; }} className="h-8 w-auto text-xs" /></label>{f.dal && puoVedereProgrammazione && <a className="text-xs font-medium text-blue-700 underline" href={`/azienda/ordini?tab=programmazione&giorno=${encodeURIComponent(f.dal)}`}>Apri Programmazione per {f.nome}</a>}</div>
  </div>;
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="flex items-center gap-2 text-base font-semibold"><Wrench className="h-4 w-4 text-orange-600" />Lavorazioni</h2><p className="text-xs text-muted-foreground">Organizza le fasi, assegna le persone e segui lo stato. Le assegnazioni non modificano automaticamente la Programmazione.</p></div><span className="text-xs text-muted-foreground">{principali.length} fasi · {completate}/{vociEffettive.length} lavorazioni completate</span></div>
    <div className="rounded-lg border bg-slate-50 p-3"><div className="flex justify-between text-sm"><span className="font-medium">Avanzamento lavorazioni</span><span>{avanzamento}%</span></div><div className="mt-2 h-2 overflow-hidden rounded bg-slate-200" role="progressbar" aria-label="Avanzamento lavorazioni" aria-valuemin={0} aria-valuemax={100} aria-valuenow={avanzamento}><div className="h-full rounded bg-orange-500" style={{ width: `${avanzamento}%` }} /></div><p className="mt-1 text-xs text-muted-foreground">Calcolato sulle lavorazioni, senza contare due volte le fasi con sottofasi.</p></div>
    <div className="flex flex-wrap items-center gap-2"><Input className="min-w-[200px] flex-1" aria-label="Cerca una lavorazione" placeholder="Cerca una fase o una sottofase" value={ricerca} onChange={(e) => { const valore = e.target.value; setRicerca(valore); if (valore.trim()) setAperti(principali.filter((fase) => fase.nome.toLocaleLowerCase("it").includes(valore.trim().toLocaleLowerCase("it")) || tutte.some((figlia) => figlia.parent_id === fase.id && figlia.nome.toLocaleLowerCase("it").includes(valore.trim().toLocaleLowerCase("it")))).map((fase) => fase.id)); }} /><UniformSelect aria-label="Filtra per stato" className="h-10 rounded-md border bg-white px-3 text-sm" value={filtroStato} onChange={(e) => { setFiltroStato(e.target.value as "tutte" | Stato); setAperti(principali.map(f => f.id)); }}><option value="tutte">Tutte</option>{STATI.map(st => <option key={st.id} value={st.id}>{st.nome}</option>)}</UniformSelect><Button type="button" variant="outline" onClick={() => setAperti(visibili.map((f) => f.id))}>Apri tutte</Button><Button type="button" variant="outline" onClick={() => setAperti([])}>Chiudi tutte</Button></div>
    {canEdit && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); crea.mutate({ nome: nuova, parentId: null }); }}><Input aria-label="Nome fase" value={nuova} onChange={(e) => setNuova(e.target.value)} placeholder="Nome della fase" maxLength={200} /><Button type="submit" disabled={!nuova.trim() || inCorso}><Plus className="mr-1 h-4 w-4" /> Aggiungi fase</Button></form>}
    <div className="overflow-hidden rounded-lg border"><div className="hidden grid-cols-[minmax(0,1fr)_minmax(120px,160px)_minmax(125px,165px)_40px] gap-2 bg-slate-50 px-3 py-2 text-xs text-slate-500 sm:grid"><span>Fase / lavorazione</span><span>Chi la svolge</span><span>Stato</span><span /></div>{visibili.length === 0 ? <p className="p-5 text-center text-sm text-muted-foreground">{principali.length === 0 ? "Nessuna fase. Aggiungi la prima lavorazione." : "Nessuna lavorazione corrisponde alla ricerca."}</p> : visibili.map((fase) => <div key={fase.id}>{riga(fase)}{aperti.includes(fase.id) && <div>{tutte.filter((f) => f.parent_id === fase.id && (filtroStato === "tutte" || f.stato === filtroStato) && (!testoRicerca || fase.nome.toLocaleLowerCase("it").includes(testoRicerca) || f.nome.toLocaleLowerCase("it").includes(testoRicerca))).map((f) => riga(f, true))}{canEdit && <form className="flex gap-2 border-t bg-white px-3 py-2 sm:pl-9" onSubmit={(e) => { e.preventDefault(); crea.mutate({ nome: sotto[fase.id] ?? "", parentId: fase.id }); }}><Input aria-label={`Nuova sottofase di ${fase.nome}`} placeholder="Aggiungi sottofase" maxLength={200} value={sotto[fase.id] ?? ""} onChange={(e) => setSotto((x) => ({ ...x, [fase.id]: e.target.value }))} /><Button type="submit" variant="outline" disabled={!(sotto[fase.id] ?? "").trim() || inCorso}><Plus className="mr-1 h-4 w-4" /> Aggiungi</Button></form>}</div>}</div>)}</div>
    <AlertDialog open={!!daEliminare} onOpenChange={(open) => { if (!open) setDaEliminare(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Elimina lavorazione</AlertDialogTitle><AlertDialogDescription>Eliminare «{daEliminare?.nome}»? Le eventuali sottofasi saranno eliminate insieme alla fase.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Annulla</AlertDialogCancel><AlertDialogAction onClick={(e) => { e.preventDefault(); if (daEliminare) elimina.mutate(daEliminare); }} disabled={elimina.isPending}>Elimina</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>;
}
