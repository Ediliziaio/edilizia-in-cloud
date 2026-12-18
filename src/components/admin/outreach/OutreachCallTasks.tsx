import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Phone, Loader2, Check, X, AlertTriangle, MessageSquare } from "lucide-react";
import { Link } from "react-router-dom";
import { INTENTI_SENZA_RISPOSTA, quandoBreve } from "./postaViste";
import { leggiNotaChiamata, stessoNumero, type TipoChiamata } from "./leadListe";

/**
 * Chiamate da fare — nascono dalle risposte (interessati, domande, «più
 * avanti») e dai nodi 'call' delle sequenze. Il commerciale le segna fatte o le
 * salta, e può tornare indietro. Prima chi ha scritto da meno tempo: è quello
 * che si ricorda di noi. RLS super_admin (outreach_call_tasks).
 */

const VISIBILI = 8;

interface CallTask {
  id: string;
  contact_id: string | null;
  phone: string | null;
  contact_name: string | null;
  company_name: string | null;
  note: string | null;
  due_at: string;
}
interface Risposta { id: string; contact_id: string | null; intent: string | null; outreach_brands: { name: string } | null }

const TIPO: Record<TipoChiamata, { nome: string; classe: string } | null> = {
  interessato: { nome: "Interessato", classe: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300" },
  domanda: { nome: "Domanda", classe: "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300" },
  richiamo: { nome: "Più avanti", classe: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300" },
  altro: null,
};

export function OutreachCallTasks({ companyId, focusId }: { companyId: string; focusId?: string }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [filtro, setFiltro] = useState<TipoChiamata | "tutte">("tutte");
  const [tutte, setTutte] = useState(false);

  const q = useQuery({
    queryKey: ["outreach-call-tasks", companyId, focusId],
    staleTime: 30_000,
    queryFn: async () => {
      if (focusId && !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(focusId)) return { righe: [] as CallTask[], totale: 0 };
      const query = supabase
        .from("outreach_call_tasks")
        .select("id,contact_id,phone,contact_name,company_name,note,due_at", { count: "exact" })
        .eq("company_id", companyId)
        .eq("status", "pending");
      const { data, error, count } = await (focusId
        ? query.eq("id", focusId).limit(1)
        : query.order("due_at", { ascending: false }).limit(200));
      if (error) throw error;
      return { righe: (data ?? []) as CallTask[], totale: count ?? data?.length ?? 0 };
    },
  });

  const contatti = [...new Set((q.data?.righe ?? []).map((t) => t.contact_id).filter((id): id is string => !!id))].sort();
  // L'ultima risposta di ciascuno: per aprire la conversazione, sapere a nome di
  // quale brand si chiama e accorgersi di chi nel frattempo ha detto no.
  const risposte = useQuery({
    queryKey: ["outreach-call-tasks", companyId, "risposte", contatti.join()],
    enabled: contatti.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("outreach_replies")
        .select("id,contact_id,intent,outreach_brands(name)")
        .eq("company_id", companyId).in("contact_id", contatti)
        .or("intent.is.null,intent.neq.auto_reply")
        .order("received_at", { ascending: false });
      if (error) throw error;
      const ultima = new Map<string, Risposta>();
      for (const r of (data ?? []) as Risposta[]) if (r.contact_id && !ultima.has(r.contact_id)) ultima.set(r.contact_id, r);
      return ultima;
    },
  });

  const aggiorna = () => {
    void qc.invalidateQueries({ queryKey: ["outreach-call-tasks", companyId] });
    void qc.invalidateQueries({ queryKey: ["outreach-oggi", companyId] });
  };

  const setStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "done" | "skipped" | "pending" }) => {
      const chiusa = status !== "pending";
      const base = supabase.from("outreach_call_tasks")
        .update({ status, done_at: chiusa ? new Date().toISOString() : null, done_by: chiusa ? user?.id ?? null : null })
        .eq("id", id).eq("company_id", companyId);
      const { data, error } = await (chiusa ? base.eq("status", "pending") : base.in("status", ["done", "skipped"])).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("La chiamata è già stata aggiornata da qualcun altro.");
    },
    onSuccess: (_d, v) => {
      if (v.status === "pending") { toast.success("Chiamata rimessa fra quelle da fare"); return; }
      toast.success(v.status === "done" ? "Chiamata segnata come fatta" : "Chiamata saltata", {
        action: { label: "Annulla", onClick: () => setStatus.mutate({ id: v.id, status: "pending" }) },
      });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Chiamata non aggiornata"),
    onSettled: aggiorna,
  });

  const voci = (q.data?.righe ?? []).map((t) => ({ t, nota: leggiNotaChiamata(t.note) }));
  const conta = (f: TipoChiamata) => voci.filter((v) => v.nota.tipo === f).length;
  // Chiusa l'ultima chiamata di un tipo, si torna a tutte invece di un elenco vuoto.
  const attivo = filtro !== "tutte" && conta(filtro) === 0 ? "tutte" : filtro;
  const filtrate = attivo === "tutte" ? voci : voci.filter((v) => v.nota.tipo === attivo);
  const mostrate = tutte ? filtrate : filtrate.slice(0, VISIBILI);
  const tipi = (["interessato", "domanda", "richiamo"] as const).filter((f) => conta(f) > 0);

  return (
    <section className="rounded-xl border border-border bg-card shadow-sm">
      <header className="flex items-center gap-2.5 border-b border-border px-4 py-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Phone className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold leading-tight">{focusId ? "Chiamata da fare" : "Chi ha risposto e aspetta una chiamata"}</h3>
        </div>
        {!!q.data?.totale && <Badge variant="secondary" className="shrink-0 tabular-nums">{q.data.totale.toLocaleString("it-IT")} da fare</Badge>}
        {focusId && <Button asChild size="sm" variant="ghost"><Link to="/admin/marketing?tab=lead">Tutte le chiamate</Link></Button>}
      </header>

      <div className="space-y-3 p-3">
        {!focusId && tipi.length > 1 && (
          <div className="flex flex-wrap gap-1" role="group" aria-label="Filtra le chiamate">
            {(["tutte", ...tipi] as const).map((f) => (
              <Button key={f} size="sm" variant={attivo === f ? "secondary" : "ghost"} aria-pressed={attivo === f} className="h-7 gap-1 px-2 text-xs"
                onClick={() => { setFiltro(f); setTutte(false); }}>
                {f === "tutte" ? "Tutte" : TIPO[f]?.nome} <span className="tabular-nums opacity-70">{f === "tutte" ? voci.length : conta(f)}</span>
              </Button>
            ))}
          </div>
        )}
        {q.isLoading ? (
          <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : q.isError ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <AlertTriangle className="h-6 w-6 text-red-500" />
            <p className="text-sm font-medium">Chiamate non caricate</p>
            <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Riprova</Button>
          </div>
        ) : voci.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center">
            <Phone className="mx-auto mb-2 h-6 w-6 text-muted-foreground/60" />
            <p className="text-sm font-medium">{focusId ? "Chiamata già gestita o non disponibile" : "Nessuna chiamata in coda"}</p>
            {!focusId && <p className="mt-1 text-xs text-muted-foreground">Chi risponde interessato o fa una domanda compare qui.</p>}
          </div>
        ) : (
          <div className="divide-y divide-border overflow-hidden rounded-lg border border-border">
            {mostrate.map(({ t, nota }) => {
              const nome = t.contact_name || t.company_name || "Contatto";
              const r = t.contact_id ? risposte.data?.get(t.contact_id) : undefined;
              const tipo = TIPO[nota.tipo];
              // Chi ha scritto «più avanti» è già registrato come «non ora»: non è un ripensamento.
              const haDettoNo = nota.tipo !== "richiamo" && !!r?.intent && INTENTI_SENZA_RISPOSTA.has(r.intent);
              // Il numero scritto nella risposta vale più di quello in rubrica.
              const scritto = nota.cellulare && !stessoNumero(nota.cellulare, t.phone) ? nota.cellulare : null;
              return (
                <div key={t.id} className="space-y-1 px-3 py-2.5">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      {t.contact_id
                        ? <Link to={`/admin/marketing/contatti/${t.contact_id}`} className="block truncate text-sm font-medium hover:text-primary hover:underline" title={nome}>{nome}</Link>
                        : <span className="block truncate text-sm font-medium" title={nome}>{nome}</span>}
                      {t.company_name && t.company_name !== nome && <p className="truncate text-xs text-muted-foreground">{t.company_name}</p>}
                    </div>
                    <span className="shrink-0 pt-0.5 text-[11px] tabular-nums text-muted-foreground" title="Da richiamare dal">{quandoBreve(t.due_at)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {haDettoNo
                      ? <Badge variant="outline" className="border-red-200 bg-red-50 px-1.5 py-0 text-[11px] font-medium text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">Poi ha detto no</Badge>
                      : tipo && <Badge variant="outline" className={`px-1.5 py-0 text-[11px] font-medium ${tipo.classe}`}>{tipo.nome}</Badge>}
                    {r?.outreach_brands?.name && <span className="text-muted-foreground" title="Il brand a cui ha risposto">{r.outreach_brands.name}</span>}
                  </div>
                  {nota.testo && <p className="line-clamp-2 text-xs leading-snug text-muted-foreground" title={nota.testo}>{nota.testo}</p>}
                  <div className="flex flex-wrap items-center gap-1 pt-0.5 max-sm:gap-y-1.5">
                    {scritto && <Button asChild size="sm" variant="outline" className="h-8 gap-1 px-2 text-xs tabular-nums" title="Il numero scritto nella risposta">
                      <a href={`tel:${scritto}`}><Phone className="h-3.5 w-3.5" /> {scritto}</a>
                    </Button>}
                    {t.phone
                      ? <Button asChild size="sm" variant={scritto ? "ghost" : "outline"} className="h-8 gap-1 px-2 text-xs tabular-nums" title={scritto ? "Il numero in rubrica" : undefined}>
                          <a href={`tel:${t.phone}`}>{!scritto && <Phone className="h-3.5 w-3.5" />} {t.phone}</a>
                        </Button>
                      : !scritto && <span className="px-1 text-xs text-muted-foreground">Nessun telefono</span>}
                    {r && <Button asChild size="sm" variant="ghost" className="h-8 w-8 p-0" title="Apri la conversazione">
                      <Link to={`/admin/marketing?tab=posta&risposta=${r.id}`} aria-label={`Apri la conversazione con ${nome}`}><MessageSquare className="h-3.5 w-3.5" /></Link>
                    </Button>}
                    <span className="ml-auto flex items-center gap-1">
                      <Button size="sm" variant="outline" className="h-8 gap-1 px-2 text-xs text-emerald-700 dark:text-emerald-400" disabled={setStatus.isPending}
                        onClick={() => setStatus.mutate({ id: t.id, status: "done" })}>
                        <Check className="h-3.5 w-3.5" /> <span className="max-sm:sr-only">Fatta</span>
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-muted-foreground" title="Salta" aria-label={`Salta la chiamata a ${nome}`} disabled={setStatus.isPending}
                        onClick={() => setStatus.mutate({ id: t.id, status: "skipped" })}>
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {filtrate.length > VISIBILI && (
          <Button size="sm" variant="ghost" className="w-full text-xs" onClick={() => setTutte((v) => !v)}>
            {tutte ? "Mostra meno" : `Mostra tutte (${filtrate.length})`}
          </Button>
        )}
      </div>
    </section>
  );
}
