import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { readAudience } from "../../../supabase/functions/send-email-campaign/policy";
import { toast } from "sonner";

type Segment = ReturnType<typeof readAudience>;
export function SavedSegments({ companyId, owner, segment, apply }: {
  companyId: string; owner: string; segment: Segment | null; apply: (segment: Segment) => void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const [selected, setSelected] = useState("");
  const list = useQuery({
    queryKey: ["email-segments", companyId, owner],
    queryFn: async () => {
      const { data, error } = await supabase.from("email_saved_segments").select("id,name,filters")
        .eq("company_id", companyId).eq("owner_id", owner).order("name");
      if (error) throw error;
      return data;
    },
  });
  const current = list.data?.find(row => row.id === selected);
  const change = useMutation({
    mutationFn: async (remove: boolean) => {
      const query = supabase.from("email_saved_segments");
      const { error } = remove
        ? await query.delete().eq("company_id", companyId).eq("owner_id", owner).eq("id", selected).select("id").single()
        : await query.insert({ name: name.trim(), company_id: companyId, filters: readAudience(segment) });
      if (error) throw error;
    },
    onSuccess: (_, remove) => {
      if (!remove) setName("");
      setSelected("");
      list.refetch();
    },
    onError: () => toast.error(t("Errore")),
  });
  return <details className="rounded-md border bg-background p-2 text-sm">
    <summary className="cursor-pointer font-medium">{t("I miei segmenti")} · {list.data?.length ?? "—"}</summary>
    {list.isError ? <Button type="button" onClick={() => list.refetch()}>{t("Riprova")}</Button> :
      <div className="mt-2 space-y-2">
        {!!list.data?.length && <div className="flex flex-wrap gap-2">
          <UniformSelect className="min-w-0 flex-1 rounded border bg-background px-2" aria-label={t("Segmento")} value={selected} onChange={e => setSelected(e.target.value)}>
            <option value="">{t("Seleziona")}</option>
            {list.data.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </UniformSelect>
          <Button type="button" size="sm" disabled={!current || change.isPending} onClick={() => {
            try { if (current) apply(readAudience(current.filters)); } catch { toast.error(t("Errore")); }
          }}>{t("Applica")}</Button>
          <Button type="button" size="sm" variant="outline" disabled={!current || change.isPending}
            onClick={() => { if (current && window.confirm(t("Elimina") + " · " + current.name + "?")) change.mutate(true); }}>{t("Elimina")}</Button>
        </div>}
        <div className="flex gap-2">
          <Input className="h-9 min-w-0" aria-label={t("Nome")} placeholder={t("Nome")} value={name} maxLength={80} onChange={e => setName(e.target.value)} />
          <Button type="button" size="sm" variant="outline" disabled={change.isPending || !name.trim() || !segment || list.data?.some(row => row.name === name.trim())}
            onClick={() => change.mutate(false)}>{t("Salva filtri")}</Button>
        </div>
      </div>}
  </details>;
}
