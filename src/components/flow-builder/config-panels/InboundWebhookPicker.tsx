import { UniformSelect } from "@/components/ui/uniform-select";
import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {Label} from '@/components/ui/label';
import { useT } from "@/lib/campo/lingua/LinguaCampo";
interface Endpoint {
  id: string;
  name: string;
  is_active: boolean;
  mapping_json: { entity_type: string } | null;
}

interface Props {
  companyId?: string;
  flowId?: string;
  value: string;
  onChange: (id: string, objectType: string) => void;
}

export function InboundWebhookPicker({ companyId, flowId, value, onChange }: Props) {
  const t = useT();
  const q = useQuery({
    queryKey: ["webhook-trigger-endpoints", companyId, flowId],
    enabled: !!companyId && !!flowId,
    queryFn: async () => {
      const { data, error } = await supabase.from("automation_webhook_endpoints" as never)
        .select("id,name,is_active,mapping_json")
        .eq("company_id", companyId!).eq("flow_id", flowId!);
      if (error) throw error;
      return (data ?? []) as unknown as Endpoint[];
    },
  });
  const selected = q.data?.find(row => row.id === value);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label htmlFor="webhook-trigger-endpoint">{t("Ingresso webhook")}</Label>
        {companyId && flowId && (
          <button type="button" disabled={q.isFetching} className="text-xs text-primary underline"
            onClick={() => q.refetch()}>
            {q.isFetching ? t("Caricamento…") : q.isError ? t("Riprova") : t("Aggiorna")}
          </button>
        )}
      </div>
      <UniformSelect id="webhook-trigger-endpoint" className="h-10 w-full rounded border bg-background px-3"
        value={value} onChange={event => {
          const row = q.data?.find(x => x.id === event.target.value);
          onChange(event.target.value, row?.mapping_json?.entity_type ?? "contact");
        }}>
        <option value="">{t("Scegli un ingresso di questo flusso")}</option>
        {q.data?.map(x => (
          <option key={x.id} value={x.id}>{x.name}{x.is_active ? "" : " " + t("· sospeso")}</option>
        ))}
      </UniformSelect>
      {q.isError ? <p role="alert">{t("Impossibile leggere gli ingressi.")}</p>
        : !q.isFetching && !selected?.is_active && (
          <p className="text-xs text-muted-foreground">
            {selected ? selected.name + " " + t("· sospeso")
              : t("Crea l’ingresso in Impostazioni → Integrazioni → Webhook, scegliendo questa automazione. Poi riapri questa partenza.")}
          </p>
        )}
    </div>
  );
}
