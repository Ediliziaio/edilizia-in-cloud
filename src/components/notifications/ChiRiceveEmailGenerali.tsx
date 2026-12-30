/**
 * Chi riceve le email delle commesse generali (30/12/2026).
 *
 * Nascono spente: partono solo a chi l'amministratore accende qui, o a chi le accende per sé negli Avvisi
 * (stessa colonna, `commesse_generali_email`). L'elenco e la scrittura passano da generali_email_persone e
 * generali_email_imposta, che ricontrollano il permesso sulle persone e chi può riceverle.
 */
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AmbitoImpostazione, SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/contexts/AuthContext";
import { useImpostazioniCommesseGenerali } from "@/hooks/useCommesseGenerali";
import { supabase } from "@/integrations/supabase/client";
import { motivoDelRifiuto } from "@/lib/impostazioni/erroriPerUtente";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface PersonaEmail {
  user_id: string;
  nome: string;
  email: string;
  amministratore: boolean;
  attiva: boolean;
}

export function ChiRiceveEmailGenerali({ evidenziata = false }: { evidenziata?: boolean }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { attiva: usaGenerali } = useImpostazioniCommesseGenerali();
  const qc = useQueryClient();
  const chiave = ["generali-email-persone", companyId];

  const { data: persone, isError, isFetching, refetch } = useQuery({
    queryKey: chiave,
    enabled: !!companyId && usaGenerali,
    queryFn: async (): Promise<PersonaEmail[]> => {
      const { data, error } = await supabase.rpc("generali_email_persone", { p_company: companyId! });
      if (error) throw error;
      return (data ?? []) as unknown as PersonaEmail[];
    },
  });

  const imposta = useMutation({
    mutationFn: async (p: { user_id: string; attiva: boolean }) => {
      const { error } = await supabase.rpc("generali_email_imposta", { p_company: companyId!, p_user: p.user_id, p_attiva: p.attiva });
      if (error) throw error;
    },
    onSuccess: (_esito, p) => {
      qc.setQueryData<PersonaEmail[]>(chiave, (prima) => prima?.map((x) => (x.user_id === p.user_id ? { ...x, attiva: p.attiva } : x)));
      // Se ha acceso sé stesso, anche il suo interruttore negli Avvisi deve cambiare.
      void qc.invalidateQueries({ queryKey: ["user-notif-prefs", p.user_id] });
    },
    onError: (errore) => toast.error(t("Non sono riuscito a salvare"), { description: motivoDelRifiuto(errore, t("Riprova tra qualche secondo.")) }),
  });

  if (!usaGenerali) return null;

  return (
    <SezioneImpostazione
      id="email-commesse-generali"
      titolo={t("Email delle commesse generali")}
      descrizione={t("Scadenze di garanzie e contratti, documenti mancanti, commesse in perdita. Partono solo a chi accendi qui.")}
      ambito={<AmbitoImpostazione>{t("Tutta l'azienda")}</AmbitoImpostazione>}
      evidenziata={evidenziata}
    >
      {isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm text-destructive">
          <p>{t("Non riesco a leggere chi riceve queste email.")}</p>
          <Button type="button" size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>{t("Riprova")}</Button>
        </div>
      ) : !persone ? (
        <p role="status" className="px-4 py-3 text-sm text-muted-foreground">{t("Caricamento…")}</p>
      ) : (
        <>
          {!persone.some((p) => p.attiva) && (
            <p className="px-4 py-3 text-sm text-muted-foreground">{t("Adesso non le riceve nessuno.")}</p>
          )}
          {persone.map((p) => (
            <div key={p.user_id} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{p.nome}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {p.email} · {p.amministratore ? t("Amministratore") : t("Gestisce una commessa generale")}
                </p>
              </div>
              <Switch
                checked={p.attiva}
                disabled={imposta.isPending}
                onCheckedChange={(attiva) => imposta.mutate({ user_id: p.user_id, attiva })}
                aria-label={t("Email delle commesse generali a {nome}", { nome: p.nome })}
              />
            </div>
          ))}
        </>
      )}
    </SezioneImpostazione>
  );
}
