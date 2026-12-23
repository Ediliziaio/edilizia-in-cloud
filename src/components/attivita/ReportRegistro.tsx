import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { BellRing } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useDialogFocusReturn } from "@/hooks/useDialogFocusReturn";
import { tendina } from "./taskViewStyles";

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

/** Chi legge il registro oltre agli amministratori, e quando gli arriva da solo. */
export default function ReportRegistro({ companyId }: { companyId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ritorno = useDialogFocusReturn();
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
    meta: { avvisoProprio: true },
    mutationFn: (v: Scelta) => config(v),
    onSuccess: async () => {
      await query.refetch();
      setDraft(undefined);
      setOpen(false);
      toast.success(t("Salvato"));
    },
  });
  const saved = query.data?.scelta;
  const current = draft ?? saved ?? { id: "", attivo: false, settimanale: false };
  const missing = !!current.id && !query.data?.persone.some((p) => p.id === current.id);
  const active = !!saved?.id && (saved.attivo || saved.settimanale);
  function toggle(next: boolean) {
    if (save.isPending) return;
    if (!next) {
      setDraft(undefined);
      save.reset();
    }
    setOpen(next);
  }
  return (
    <>
      <Button size="sm" variant="outline" className="relative h-8 gap-1.5 text-xs" title={t("Report automatico")} onClick={() => toggle(true)}>
        <BellRing className="size-4" aria-hidden />
        <span className="max-xl:sr-only">{t("Report automatico")}</span>
        {active && <span className="size-2 rounded-full bg-emerald-500 max-xl:absolute max-xl:-end-0.5 max-xl:-top-0.5"><span className="sr-only">{t("Attivo")}</span></span>}
      </Button>
      <Dialog open={open} onOpenChange={toggle}>
        <DialogContent {...ritorno} className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Report automatico")}</DialogTitle>
            <DialogDescription>
              {t("La persona scelta potrà leggere tutto lo storico aziendale del registro. Seleziona Nessuno per revocare la delega.")}
            </DialogDescription>
          </DialogHeader>
          {query.isError ? (
            <p role="alert" className="flex flex-wrap items-center gap-3 text-sm">
              {t("Lettura non riuscita")}
              <Button size="sm" variant="outline" onClick={() => void query.refetch()}>{t("Riprova")}</Button>
            </p>
          ) : !query.data ? (
            <p role="status" className="text-sm text-muted-foreground">{t("Caricamento…")}</p>
          ) : (
            <fieldset disabled={save.isPending} className="space-y-3 text-sm">
              <label className="block space-y-1.5">
                <span className="font-medium">{t("Responsabile")}</span>
                <select
                  aria-label={t("Responsabile")}
                  className={tendina + " h-10 w-full rounded-md border bg-background px-3"}
                  value={current.id}
                  onChange={(e) => setDraft({ id: e.target.value, attivo: false, settimanale: false })}
                >
                  <option value="">{t("Nessuno")}</option>
                  {missing && <option value={current.id} disabled>{t("Non disponibile")}</option>}
                  {query.data.persone.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                </select>
              </label>
              <div className="space-y-2">
                {([
                  ["attivo", t("Ogni giorno alle 08:00, il report del giorno prima")],
                  ["settimanale", t("Il lunedì alle 08:00, il report della settimana prima")],
                ] as const).map(([key, label]) => (
                  <label key={key} className="flex min-h-9 items-center gap-2.5 has-[:disabled]:text-muted-foreground">
                    <input type="checkbox" className="size-4 shrink-0" disabled={!current.id || missing} checked={current[key]}
                      onChange={(e) => setDraft({ ...current, [key]: e.target.checked })} />
                    {label}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{t("Arriva come notifica nell’app, all’ora di Roma.")}</p>
              {save.isError && <p role="alert" className="text-destructive">{t("Salvataggio non riuscito")}</p>}
            </fieldset>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={save.isPending} onClick={() => toggle(false)}>{t("Annulla")}</Button>
            <Button disabled={!draft || missing || save.isPending} onClick={() => save.mutate(current)}>{t("Salva")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
