import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { it } from "date-fns/locale";
import { BellRing, StickyNote } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { followUpDate } from "@/lib/admin/followUpDate";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";

const LINK = "text-xs font-medium text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-blue-300";
const giorno = (tra: number) => format(addDays(new Date(), tra), "yyyy-MM-dd");
const SCORCIATOIE = [{ nome: "Domani", tra: 1 }, { nome: "Tra 3 giorni", tra: 3 }, { nome: "Tra una settimana", tra: 7 }];

/**
 * Nota e promemoria di un cliente, scritti senza lasciare l'elenco. La nota va
 * tra le Note CRM, il promemoria tra le Attività: nessun archivio in più.
 */
export function NotaRapida({ azienda, note, ultima }: {
  azienda: { id: string; name: string }; note: string; ultima?: { content: string; created_at: string; authorName: string };
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [aperta, setAperta] = useState(false);
  const [testo, setTesto] = useState("");
  const [data, setData] = useState("");
  /** Nota già scritta con promemoria fallito: riprovando non si scrive due volte. */
  const notaScritta = useRef<string | null>(null);

  const prossimo = useQuery({
    queryKey: [...queryKeys.csTasks.all, "prossimo-promemoria", azienda.id],
    queryFn: async () => {
      const { data: righe, error } = await supabase.from("cs_tasks").select("id, title, due_date")
        .eq("company_id", azienda.id).in("status", ["open", "todo", "pending", "in_progress"]).not("due_date", "is", null)
        .order("due_date").order("id").limit(1);
      if (error) throw error;
      return righe?.[0] ?? null;
    },
    staleTime: 30_000,
  });

  const salva = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error("La sessione è scaduta: accedi di nuovo.");
      const contenuto = testo.trim();
      if (contenuto && notaScritta.current !== contenuto) {
        const { error } = await supabase.from("company_notes").insert({ company_id: azienda.id, author_id: user.id, content: contenuto });
        if (error) throw error;
        notaScritta.current = contenuto;
      }
      if (data) {
        const { error } = await supabase.from("cs_tasks").insert({
          company_id: azienda.id, title: `Richiamare ${azienda.name}`, description: contenuto || null,
          task_type: "follow_up", priority: "medium", due_date: data, created_by: user.id, assigned_to: user.id,
        });
        if (error) throw new Error(contenuto ? `La nota è salvata, il promemoria no: ${error.message}` : error.message);
      }
    },
    meta: { silent: true },
    onSuccess: () => {
      toast.success(!data ? "Nota salvata" : testo.trim() ? "Nota e promemoria salvati" : "Promemoria salvato", data ? { description: `Lo trovi in Attività, ${followUpDate(data)}` } : undefined);
      notaScritta.current = null;
      setTesto(""); setData(""); setAperta(false);
    },
    onError: (e: Error) => toast.error("Non è andato tutto a buon fine", { description: e.message }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.companiesLatestNotes });
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.companyNotes(azienda.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.csTasks.all });
      void queryClient.invalidateQueries({ queryKey: ["admin-attivita-tasks"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] });
    },
  });
  const oggi = giorno(0);
  const pronta = (!!testo.trim() || !!data) && (!data || data >= oggi) && !salva.isPending;
  const invia = (e: FormEvent) => { e.preventDefault(); if (pronta) salva.mutate(); };
  const scaduto = !!prossimo.data?.due_date && prossimo.data.due_date < oggi;

  return (
    <div className="min-w-0 flex-1 basis-60 space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="flex min-w-0 items-center gap-1.5">
          <StickyNote aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-orange-700 dark:text-orange-300" />
          {ultima ? <>
            <span className="truncate" title={ultima.content}>{ultima.content}</span>
            <span className="shrink-0 text-muted-foreground">{ultima.authorName}, {format(new Date(ultima.created_at), "d MMM yyyy", { locale: it })}</span>
            <Link className={cn(LINK, "shrink-0")} to={note}>Tutte le note</Link>
          </> : <span className="text-muted-foreground">Nessuna nota</span>}
        </p>
        {prossimo.data && (
          <Link to={`/admin/attivita?tab=tutte&company=${encodeURIComponent(azienda.id)}`} title={prossimo.data.title}
            className={cn("flex items-center gap-1.5 rounded px-1.5 py-0.5 font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", scaduto ? "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-100" : "bg-sky-100 text-sky-950 dark:bg-sky-950 dark:text-sky-100")}>
            <BellRing aria-hidden="true" className="h-3.5 w-3.5" />{scaduto ? "Promemoria scaduto" : "Promemoria"}: {followUpDate(prossimo.data.due_date)}
          </Link>
        )}
        {!aperta && <button type="button" className={LINK} onClick={() => setAperta(true)}>Scrivi nota o promemoria</button>}
      </div>
      {aperta && (
        <form onSubmit={invia} className="space-y-1.5" onKeyDown={e => { if (e.key === "Escape" && !salva.isPending) setAperta(false); }}>
          <Textarea autoFocus rows={2} value={testo} onChange={e => setTesto(e.target.value)} aria-label={`Nota su ${azienda.name}`} placeholder="Cosa vi siete detti, cosa resta da fare…" className="min-h-[52px] text-sm" />
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="flex items-center gap-1.5 font-medium">Richiamare il <Input type="date" min={oggi} value={data} onChange={e => setData(e.target.value)} className="h-8 w-36 text-xs" /></label>
            {SCORCIATOIE.map(s => <Button key={s.tra} type="button" variant="outline" size="sm" aria-pressed={data === giorno(s.tra)} className={cn("h-8 px-2 text-xs", data === giorno(s.tra) && "border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-700 dark:bg-blue-950 dark:text-blue-100")} onClick={() => setData(data === giorno(s.tra) ? "" : giorno(s.tra))}>{s.nome}</Button>)}
            <span className="ml-auto flex gap-1.5">
              <Button type="button" variant="ghost" size="sm" className="h-8" disabled={salva.isPending} onClick={() => setAperta(false)}>Annulla</Button>
              <Button type="submit" size="sm" className="h-8" disabled={!pronta}>{salva.isPending ? "Salvo…" : "Salva"}</Button>
            </span>
          </div>
        </form>
      )}
    </div>
  );
}
