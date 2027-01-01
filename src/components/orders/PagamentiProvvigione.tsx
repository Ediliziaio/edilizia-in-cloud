import { Trash2 } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { format, parseISO } from "date-fns";
import { formatCurrency } from "@/lib/formatters";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import type { PagamentoProvvigione } from "@/lib/orders/pagamentiProvvigione";

/** Le quote già versate di una provvigione, ognuna con la sua data. Se ne toglie una alla volta. */
export function PagamentiProvvigione({ pagamenti, readOnly, onTolto }: { pagamenti: PagamentoProvvigione[]; readOnly?: boolean; onTolto: () => void }) {
  const t = useT();
  const confirm = useConfirm();
  const togli = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("provvigioni_pagamenti").delete().eq("id", id).select("id");
      if (error) throw error;
      // Senza permesso il database non dà errore: non tocca nessuna riga.
      if (!data?.length) throw new Error("nessuna riga rimossa");
    },
    onSuccess: () => { onTolto(); toast.success(t("Pagamento annullato")); },
    onError: () => toast.error(t("Operazione non riuscita")),
  });
  if (!pagamenti.length) return null;
  return (
    <ul className="space-y-1" aria-label={t("Pagamenti della provvigione")}>
      {[...pagamenti].sort((a, b) => a.data.localeCompare(b.data)).map((p) => {
        const voce = { data: format(parseISO(p.data), "d MMM yyyy", { locale: dateFnsCampo() }), importo: formatCurrency(Number(p.importo)) };
        return (
          <li key={p.id} className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
            <span className="tabular-nums">{t("{data}: {importo}", voce)}</span>
            {!readOnly && (
              <Button type="button" variant="ghost" size="icon" className="h-7 w-7" disabled={togli.isPending}
                aria-label={t("Annulla il pagamento di {importo} del {data}", voce)}
                onClick={async () => {
                  if (await confirm({ title: t("Annullare questo pagamento?"), description: t("{data}: {importo}", voce), confirmLabel: t("Annulla pagamento"), variant: "destructive" })) togli.mutate(p.id);
                }}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
