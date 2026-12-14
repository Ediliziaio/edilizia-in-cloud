import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import type { Json, TablesUpdate } from "@/integrations/supabase/types";

export class CampaignChanged extends Error {}

export async function saveEditorRevision(
  companyId: string,
  campaignId: string,
  version: { current: string | null },
  payload: Pick<TablesUpdate<"email_campaigns">, "name" | "html_content" | "json_content">,
) {
  // Read the token when the serialized mutation starts, not when it was queued.
  if (!version.current) throw new CampaignChanged();
  const { data, error } = await supabase.from("email_campaigns")
    .update(payload)
    .eq("company_id", companyId)
    .eq("id", campaignId)
    .eq("updated_at", version.current)
    .in("status", ["draft", "scheduled", "failed"])
    .select("updated_at").maybeSingle();
  if (error) throw error;
  if (!data?.updated_at) {
    version.current = null;
    throw new CampaignChanged();
  }
  version.current = data.updated_at;
}

export function CampaignConflict({ companyId, campaignId, name, kind, read, revision }: {
  companyId: string;
  campaignId: string;
  name: string;
  kind: "html" | "blocks";
  read: () => Json;
  revision: number;
}) {
  const t = useT();
  const [saved, setSaved] = useState<number>();
  const backup = useMutation({
    mutationFn: async () => {
      const current = revision;
      const { error } = await supabase.from("email_studio_items").insert({
        company_id: companyId, campaign_id: campaignId, kind,
        name: (name.trim() || t("Campagna")).slice(0, 150), content: read(),
      });
      if (error) throw error;
      return current;
    },
    onSuccess: setSaved,
  });
  const safe = saved !== undefined && saved === revision;
  return <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
    <p className="min-w-0 flex-1">{t("La campagna è cambiata. Salva il contenuto in Versioni prima di ricaricare.")}</p>
    <Button size="sm" variant="outline" disabled={backup.isPending || safe} onClick={() => backup.mutate()}>
      {safe ? t("Versione salvata") : backup.isPending ? t("Salvataggio...") : backup.isError ? t("Riprova") : t("Salva versione ora")}
    </Button>
    <Button size="sm" disabled={backup.isPending} onClick={() => window.location.reload()}>
      {safe ? t("Aggiorna") : t("Scarta e ricarica")}
    </Button>
  </div>;
}
