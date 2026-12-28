/** Chi ha confermato il rendiconto e quando; se poi un ALTRO ne ha cambiato il contenuto, il richiamo a riguardarlo
 *  (28/12/2026). «Ricontrollato» scrive solo chi ha riguardato e quando: stato, righe e periodo restano com'erano. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fmtSafeDate } from "@/components/orders/TesseraGiorno";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { refreshRendicontoQueries } from "@/lib/orders/refreshRendicontoQueries";

type Riga = { confermato_da: string | null; confermato_at: string | null; updated_at: string | null; corretto_da: string | null; corretto_il: string | null };
/** Le colonne e la funzione nuove non sono ancora nei tipi generati. */
const db = supabase as unknown as {
  from: (t: string) => { select: (c: string) => { eq: (c: string, v: string) => { maybeSingle: () => PromiseLike<{ data: Riga | null; error: unknown }> } } };
  rpc: (f: string, a: Record<string, string>) => PromiseLike<{ error: unknown }>;
};

export function ConfermatoDa({ rendicontoId, orderId, companyId, puoModificare, versioneVista }: { rendicontoId: string; orderId: string; companyId: string | null | undefined; puoModificare?: boolean; /** `updated_at` delle righe a schermo. */ versioneVista?: string | null }) {
  const t = useT();
  const qc = useQueryClient();
  const { data } = useQuery({
    // Stessa testa di chiave del documento: confermando o riaprendo si rilegge anche questo.
    queryKey: ["rendiconto-giornaliero", rendicontoId, orderId, companyId, "confermato-da"],
    retry: false,
    gcTime: 0,
    staleTime: 0,
    queryFn: async () => {
      const { data: riga, error } = await db.from("rendiconti_giornalieri").select("confermato_da, confermato_at, updated_at, corretto_da, corretto_il").eq("id", rendicontoId).maybeSingle();
      if (error) throw error;
      if (!riga?.confermato_at) return null;
      const chi = [...new Set([riga.confermato_da, riga.corretto_da].filter((x): x is string => !!x))];
      const profili = chi.length ? (await supabase.from("profiles").select("id, first_name, last_name").in("id", chi)).data ?? [] : [];
      const nome = (id: string | null) => { const p = profili.find((x) => x.id === id); return [p?.first_name, p?.last_name].filter(Boolean).join(" "); };
      return { nome: nome(riga.confermato_da), il: riga.confermato_at, correttoDa: nome(riga.corretto_da), correttoIl: riga.corretto_il, versione: riga.updated_at,
        modificato: !riga.corretto_il && riga.updated_at && Date.parse(riga.updated_at) - Date.parse(riga.confermato_at) > 60_000 ? riga.updated_at : null };
    },
  });
  const segna = useMutation({
    mutationFn: async (vistoIl: string) => {
      const { error } = await db.rpc("rendiconto_giornaliero_ricontrolla", { p_id: rendicontoId, p_corretto_il: vistoIl });
      if (error) throw error;
    },
    onSuccess: () => toast.success(t("Rendiconto ricontrollato")),
    onError: (e) => toast.error(messaggioErrore(e, t("Non segnato: riprova."))),
    onSettled: () => refreshRendicontoQueries(qc, orderId, companyId),
  });
  if (!data) return null;
  const quando = (d: string) => fmtSafeDate(d, "dd/MM/yyyy HH:mm");
  const visto = data.correttoIl;
  // Cambiato mentre la scheda è aperta: quello che si legge non è l'ultima versione, e non si può dire ricontrollato.
  const aggiornato = data.versione === versioneVista;
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {data.nome ? t("Confermato da {nome} il {data}", { nome: data.nome, data: quando(data.il) }) : t("Confermato il {data}", { data: quando(data.il) })}
        {data.modificato && <span className="font-medium text-amber-700"> · {t("modificato dopo, il {data}", { data: quando(data.modificato) })}</span>}
      </p>
      {visto && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900">
          <span className="flex min-w-0 items-center gap-2"><RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            {data.correttoDa ? t("Corretto da {nome} dopo la conferma, il {data}: riguardalo.", { nome: data.correttoDa, data: quando(visto) }) : t("Corretto dopo la conferma, il {data}: riguardalo.", { data: quando(visto) })}
            {!aggiornato && ` ${t("Il rendiconto è cambiato di nuovo: riaprilo e ricontrollalo.")}`}</span>
          {puoModificare && aggiornato && <Button type="button" size="sm" disabled={segna.isPending} onClick={() => segna.mutate(visto)}>
            {segna.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}{t("Ricontrollato")}</Button>}
        </div>
      )}
    </div>
  );
}
