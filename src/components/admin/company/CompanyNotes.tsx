import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Riquadro, SchedaInAttesa } from "./Riquadro";
import { Button } from "@/components/ui/button";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { Input } from "@/components/ui/input";
import { Send, Loader2, Search } from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";
import { toast } from "sonner";

interface CompanyNotesProps {
  companyId: string;
}

export function CompanyNotes({ companyId }: CompanyNotesProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [newNote, setNewNote] = useState("");
  const [search, setSearch] = useState("");

  const { data: notes = [], isLoading } = useQuery({
    queryKey: queryKeys.admin.companyNotes(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_notes")
        .select("*")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false });
      if (error) throw error;

      // Fetch author names
      const authorIds = [...new Set((data || []).map((n: any) => n.author_id))];
      const authorMap: Record<string, string> = {};
      if (authorIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, first_name, last_name")
          .in("id", authorIds);
        (profiles || []).forEach((p) => {
          authorMap[p.id] = `${p.first_name || ""} ${p.last_name || ""}`.trim() || "Admin";
        });
      }

      return (data || []).map((n: any) => ({
        ...n,
        authorName: authorMap[n.author_id] || "Admin",
      }));
    },
    enabled: !!companyId,
    staleTime: 60 * 1000,
  });

  const addNoteMutation = useMutation({
    mutationFn: async (content: string) => {
      // FIX: prima usava `user!.id` — se la sessione era scaduta o AuthContext
      // non aveva completato il caricamento, questo crashava (null pointer).
      // Ora throw esplicito con messaggio utile per l'utente.
      if (!user?.id) throw new Error("Sessione scaduta: effettua di nuovo il login");
      const { error } = await supabase.from("company_notes").insert({
        company_id: companyId,
        author_id: user.id,
        content,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.companyNotes(companyId) });
      setNewNote("");
      toast.success("Nota aggiunta");
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Errore sconosciuto";
      toast.error("Errore", { description: msg });
    },
  });

  const handleSubmit = () => {
    const trimmed = newNote.trim();
    if (!trimmed) return;
    addNoteMutation.mutate(trimmed);
  };

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n: any) =>
        (n.content ?? "").toLowerCase().includes(q) ||
        (n.authorName ?? "").toLowerCase().includes(q),
    );
  }, [notes, search]);

  return (
    <Riquadro titolo="Note CRM" nota={notes.length || undefined} destra={notes.length > 3 && (
      <div className="relative w-56">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label="Cerca nelle note" placeholder="Cerca nelle note..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8 text-xs" />
      </div>
    )}>
      <div className="flex items-end gap-2 border-b p-3">
        <TestoCheCresce minRighe={2} maxAltezza={280}
          aria-label="Nuova nota"
          placeholder="Aggiungi una nota... (⌘/Ctrl + Enter per inviare)"
          value={newNote}
          onChange={(e) => setNewNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleSubmit();
          }}
        />
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} aria-label="Aggiungi nota" onClick={handleSubmit} disabled={!newNote.trim() || addNoteMutation.isPending}>
          {addNoteMutation.isPending ? <Loader2 className="animate-spin" /> : <Send />}<span className="max-sm:hidden">Aggiungi</span>
        </Button>
      </div>

      {isLoading ? <SchedaInAttesa /> : filteredNotes.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{notes.length === 0 ? "Nessuna nota" : `Nessuna nota corrisponde a "${search}"`}</p>
      ) : (
        <ul className="divide-y text-sm">
          {filteredNotes.map((note: any) => (
            <li key={note.id} className="px-3 py-2">
              <p className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                <span><strong className="font-semibold text-foreground">{note.authorName}</strong>{note.author_id === user?.id && " (tu)"}</span>
                <span title={format(new Date(note.created_at), "dd MMMM yyyy, HH:mm", { locale: it })}>
                  {formatDistanceToNow(new Date(note.created_at), { addSuffix: true, locale: it })}
                </span>
              </p>
              <p className="whitespace-pre-wrap">{note.content}</p>
            </li>
          ))}
        </ul>
      )}
    </Riquadro>
  );
}
