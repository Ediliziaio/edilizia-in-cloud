import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { CalendarCheck, MessageCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { toast } from "sonner";

type Settings = {
  assign_staff: boolean;
  triage: boolean;
  change_booking: boolean;
  wa_template: string | null;
  revision: string | null;
};
const defaults: Settings = {
  assign_staff: false,
  triage: false,
  change_booking: false,
  wa_template: null,
  revision: null,
};
type Template = { id: string; name: string; body: string };
type Props = { company: string; agent: string; name: string };
export function AssistanceControl(props: Props) {
  const t = useT();
  const { company, agent, name } = props;
  const query = useQuery({
    queryKey: ["centralino-assistenza-config", company, agent],
    retry: false,
    queryFn: async () => {
      const { error, data } = await supabase
        .from("centralino_assistenza_config" as never)
        .select("assign_staff,triage,change_booking,wa_template,revision")
        .eq("company_id", company)
        .eq("agent_id", agent)
        .maybeSingle();
      if (error) throw error;
      return data as unknown as Settings | null;
    },
  });
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 text-sm">
      <h2 className="flex items-center gap-2 font-semibold">
        <CalendarCheck className="size-5 text-primary" />
        {t("Autonomia di Silvio")} · {name}
      </h2>
      {query.isError ? (
        <Button variant="outline" onClick={() => void query.refetch()}>
          {t("Impostazioni non disponibili. Riprova")}
        </Button>
      ) : query.isPending ? (
        t("Caricamento…")
      ) : (
        <Editor
          key={agent + (query.data?.revision || "")}
          {...props}
          saved={query.data || defaults}
          refresh={() => query.refetch()}
        />
      )}
    </section>
  );
}
function Editor({
  company,
  agent,
  saved,
  refresh,
}: Props & { saved: Settings; refresh: () => Promise<unknown> }) {
  const t = useT();
  const [draft, set] = useState(saved);
  const options = useQuery({
    queryKey: ["centralino-utility", company],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("wa_meta_templates")
        .select(
          "id,template_name,template_language,variables_count,components_json,wa_number_id",
        )
        .eq("company_id", company)
        .ilike("category", "utility")
        .ilike("status", "approved")
        .eq("variables_count", 2);
      if (error) throw error;
      const { data: numbers, error: failed } = await supabase
        .from("ai_whatsapp_numbers")
        .select("id,numero")
        .eq("company_id", company)
        .eq("stato", "active")
        .is("deleted_at", null)
        .or("provider.is.null,provider.eq.meta");
      if (failed) throw failed;
      const list: Template[] = [];
      for (const item of data) {
        const sender = numbers.find((n) => n.id === item.wa_number_id);
        const components = item.components_json;
        if (!sender || !Array.isArray(components)) continue;
        const body = components.find(
          (c) =>
            c &&
            typeof c === "object" &&
            !Array.isArray(c) &&
            c.type === "BODY",
        );
        if (
          !body ||
          typeof body !== "object" ||
          Array.isArray(body) ||
          typeof body.text !== "string" ||
          !body.text.includes("{{1}}") ||
          !body.text.includes("{{2}}")
        )
          continue;
        list.push({
          id: item.id,
          name:
            item.template_name +
            " · " +
            item.template_language +
            " · " +
            sender.numero,
          body: body.text,
        });
      }
      return list;
    },
  });
  const preview = options.data?.find((o) => o.id === draft.wa_template);
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc(
        "centralino_assistenza_save" as never,
        {
          p_company: company,
          p_agent: agent,
          p_assign: draft.assign_staff,
          p_triage: draft.triage,
          p_change: draft.change_booking,
          p_template: draft.wa_template,
          p_revision: saved.revision,
        } as never,
      );
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      toast.success(t("Impostazioni salvate"));
    },
  });
  return (
    <fieldset disabled={save.isPending} className="min-w-0 space-y-3">
      {(
        [
          [
            "assign_staff",
            "Assegna i ticket liberi al tecnico prenotato",
            "Solo dipendenti attivi non commerciali. Le assegnazioni manuali restano invariate.",
          ],
          [
            "triage",
            "Alza la priorità per i blocchi di utilizzo",
            "Solo sui nuovi ticket. L’ufficio verifica i casi segnalati.",
          ],
          [
            "change_booking",
            "Consenti spostamenti e disdette a voce",
            "Solo con cliente verificato, conferma separata e almeno un’ora di anticipo. Il tecnico deve restare lo stesso.",
          ],
        ] as const
      ).map(([key, title, detail]) => (
        <label
          key={key}
          className="flex cursor-pointer items-start gap-3 border-b pb-3"
        >
          <input
            className="mt-1 size-4 shrink-0"
            type="checkbox"
            checked={draft[key]}
            onChange={(e) => set({ ...draft, [key]: e.target.checked })}
          />
          <span>
            <strong className="font-medium">{t(title)}</strong>
            <span className="mt-1 block text-xs text-muted-foreground">
              {t(detail)}
            </span>
          </span>
        </label>
      ))}
      <label className="block">
        <span className="flex gap-2 font-medium">
          <MessageCircle className="size-4" />
          {t("Conferma e promemoria WhatsApp")}
        </span>
        <UniformSelect
          className="mt-2 h-11 w-full rounded-lg border bg-background px-2"
          value={draft.wa_template || ""}
          onChange={(e) =>
            set({ ...draft, wa_template: e.target.value || null })
          }
        >
          <option value="">{t("Disattivati")}</option>
          {draft.wa_template && !preview && (
            <option value={draft.wa_template} disabled>
              {t("Modello da verificare")}
            </option>
          )}
          {options.data?.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </UniformSelect>
      </label>
      {preview && (
        <p className="whitespace-pre-wrap break-words rounded-xl bg-muted p-3">
          {preview.body
            .replaceAll("{{1}}", "18/06/2027")
            .replaceAll("{{2}}", "15:30")}
        </p>
      )}
      {options.isError && (
        <p role="alert">{t("Impossibile leggere i modelli WhatsApp.")}</p>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t(
          "Usa un modello Utility approvato con data e ora, in questo ordine. Solo con consenso vocale e contatto CRM verificato. Il promemoria parte circa 24 ore prima per prenotazioni con oltre 25 ore di anticipo. Si applicano i costi del canale.",
        )}
      </p>
      <p className="text-xs text-muted-foreground">
        {t(
          "Salvando, i messaggi in attesa con le impostazioni precedenti saranno bloccati.",
        )}
      </p>
      {save.isError && (
        <p role="alert">
          {t("Salvataggio non riuscito. Ricarica e verifica le impostazioni.")}
        </p>
      )}
      <Button
        disabled={
          JSON.stringify(draft) === JSON.stringify(saved) ||
          (!!draft.wa_template && !preview)
        }
        onClick={() => save.mutate()}
      >
        {t("Salva impostazioni")}
      </Button>
    </fieldset>
  );
}
