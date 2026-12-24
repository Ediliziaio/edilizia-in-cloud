import { useRef, useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { toast } from "sonner";
interface Owner { owner_id: string | null; revision: number }
interface Draft { ownerId: string; revision: number }
export function ClientOwner({ companyId }: { companyId: string }) {
  const saving = useRef(false);
  const client = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const current = useQuery({
    queryKey: ["admin-client-owner", companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from("admin_client_owners")
        .select("owner_id,revision").eq("company_id", companyId).maybeSingle();
      if (error) throw error;
      return data as Owner | null;
    },
  });
  const team = useQuery({
    queryKey: ["super-admin-assignees"],
    queryFn: async () => {
      const roles = await supabase.from("user_roles").select("user_id").eq("role", "super_admin");
      if (roles.error) throw roles.error;
      const ids = [...new Set((roles.data ?? []).map(r => r.user_id))];
      if (!ids.length) return [];
      const { data, error } = await supabase.from("profiles")
        .select("id,first_name,last_name,email,avatar_url").in("id", ids);
      if (error) throw error;
      return data ?? [];
    },
  });
  const save = useMutation({
    mutationFn: async () => {
      if (!draft || current.isError || current.isPending) throw Error("Ricarica il responsabile");
      const { data, error } = await supabase.rpc("admin_client_owner_save", {
        p_company_id: companyId, p_owner_id: draft.ownerId || null, p_revision: draft.revision,
      });
      if (error) throw error;
      return { owner_id: draft.ownerId || null, revision: data };
    },
    onSuccess: (owner) => {
      client.setQueryData(["admin-client-owner", companyId], owner);
      setDraft(null);
      void client.invalidateQueries({ queryKey: ["admin-client-owner-labels"] });
      toast.success("Responsabile aggiornato");
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => { saving.current = false; },
  });
  const selected = draft?.ownerId ?? current.data?.owner_id ?? "";
  const reload = async () => {
    const result = await current.refetch();
    if (!result.isError) { setDraft(null); save.reset(); }
  };
  return <section className="rounded-xl border bg-card p-3" aria-label="Responsabile cliente">
    <label className="text-sm font-semibold" htmlFor="client-owner">Responsabile stabile del cliente</label>
    {current.isError || team.isError ? <p role="alert" className="text-sm text-destructive">Responsabile non disponibile. <Button variant="link" onClick={() => { void reload(); void team.refetch(); }}>Riprova</Button></p> : <div className="mt-2 flex flex-wrap gap-2">
      <select id="client-owner" className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-2 text-sm" value={selected}
        disabled={current.isPending || team.isPending || save.isPending}
        onChange={e => setDraft({ ownerId: e.target.value, revision: draft?.revision ?? current.data?.revision ?? 0 })}>
        <option value="">Non assegnato</option>
        {selected && !team.data?.some(p => p.id === selected) && <option value={selected}>Responsabile precedente non disponibile</option>}
        {team.data?.map(p => <option key={p.id} value={p.id}>{[p.first_name, p.last_name].filter(Boolean).join(" ") || p.email}</option>)}
      </select>
      <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={!draft || save.isPending || current.isPending || team.isPending}
        onClick={() => { if (saving.current) return; saving.current = true; save.mutate(); }}>{save.isPending ? "Salvataggio…" : "Salva responsabile"}</Button>
      {draft && <Button variant="ghost" size="sm" className={BOTTONE_SECONDARIO} disabled={save.isPending} onClick={() => { setDraft(null); save.reset(); }}>Annulla</Button>}
    </div>}
    {save.isError && <p role="alert" className="mt-2 text-sm text-destructive">{save.error.message} <Button variant="link" size="sm" onClick={() => void reload()}>Ricarica responsabile</Button></p>}
    <p className="mt-2 text-xs text-muted-foreground">Segue il rapporto con il cliente. Le attività già assegnate restano invariate.</p>
  </section>;
}
