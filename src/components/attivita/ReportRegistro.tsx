import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const schema = z.object({
  persone: z.array(z.object({ id: z.string(), nome: z.string() })),
  scelta: z
    .object({
      id: z.string(),
      attivo: z.boolean(),
      settimanale: z.boolean().default(false),
    })
    .nullable(),
});
type Scelta = NonNullable<z.infer<typeof schema>["scelta"]>;
export default function ReportRegistro({ companyId }: { companyId: string }) {
  const t = useT();
  const [draft, setDraft] = useState<Scelta>();
  async function config(value?: Scelta) {
    const { data, error } = await supabase.rpc(
      "registro_periodicita" as never,
      {
        p_company: companyId,
        p_salva: !!value,
        p_destinatario: value?.id || null,
        p_giornaliero: !!value?.attivo,
        p_settimanale: !!value?.settimanale,
      } as never,
    );
    if (error) throw error;
    return schema.parse(data);
  }
  const query = useQuery({
    queryKey: ["registro-configura", companyId],
    queryFn: () => config(),
    gcTime: 0,
    retry: false,
  });
  const save = useMutation({
    mutationFn: (v: Scelta) => config(v),
    onSuccess: async () => {
      await query.refetch();
      setDraft(undefined);
    },
  });
  const current = draft ??
    query.data?.scelta ?? { id: "", attivo: false, settimanale: false };
  const missing =
    current.id && !query.data?.persone.some((p) => p.id === current.id);
  return (
    <details className="rounded-xl border bg-card px-4 py-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        {t("Responsabile e report giornaliero")} · settimanale
      </summary>
      <p className="my-3 text-muted-foreground">
        {t(
          "La persona scelta potrà leggere tutto lo storico aziendale del registro. Seleziona Nessuno per revocare la delega.",
        )}
      </p>
      {query.isError ? (
        <Button onClick={() => void query.refetch()}>{t("Riprova")}</Button>
      ) : (
        query.data && (
          <fieldset
            disabled={save.isPending}
            className="flex flex-wrap items-center gap-4"
          >
            <UniformSelect
              aria-label={t("Responsabile")}
              className="max-w-full rounded-md border bg-background p-2"
              value={current.id}
              onChange={(e) =>
                setDraft({
                  id: e.target.value,
                  attivo: false,
                  settimanale: false,
                })
              }
            >
              <option value="">{t("Nessuno")}</option>
              {missing && (
                <option value={current.id} disabled>
                  {t("Non disponibile")}
                </option>
              )}
              {query.data.persone.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </UniformSelect>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={!current.id || !!missing}
                checked={current.attivo}
                onChange={(e) =>
                  setDraft({ ...current, attivo: e.target.checked })
                }
              />
              {t(
                "Notifica in app alle 08:00 di Roma con il report del giorno precedente",
              )}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={!current.id || !!missing}
                checked={current.settimanale}
                onChange={(e) =>
                  setDraft({ ...current, settimanale: e.target.checked })
                }
              />
              Notifica in app il lunedì alle 08:00 di Roma per la settimana
              precedente
            </label>
            <Button
              disabled={!draft || !!missing}
              onClick={() => save.mutate(current)}
            >
              {t("Salva")}
            </Button>
            {save.isError && (
              <span role="alert">{t("Salvataggio non riuscito")}</span>
            )}
            {save.isSuccess && !draft && (
              <span role="status">{t("Salvato")}</span>
            )}
          </fieldset>
        )
      )}
    </details>
  );
}
