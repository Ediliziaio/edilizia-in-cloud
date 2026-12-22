/**
 * Impostazioni → Automazioni, «Cosa ha fatto da sola»: le ultime operazioni automatiche, dalla
 * traccia comune (`acquisti_collegamenti`), con l'annullo dove riporta davvero indietro le cose.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { MotivoPopover } from "@/components/acquisti/VerificaCollegamentiDialog";
import { DisfaRegistrazione } from "@/components/fatturazione/DisfaRegistrazione";
import { COLONNE_COLLEGAMENTO, nomiDocumenti, useCambiaStatoCollegamenti } from "@/hooks/useVerificaCollegamenti";
import { usePermissions } from "@/hooks/usePermissions";
import { comeSiAnnulla, ETICHETTA_TIPO, etichettaRegola, type RigaCollegamento } from "@/lib/acquisti/verificaCollegamenti";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const QUANTE = 20;

export function useCosaHaFatto(companyId: string) {
  const t = useT();
  return useQuery({
    queryKey: ["cosa-ha-fatto", companyId],
    enabled: !!companyId,
    staleTime: 30 * 1000,
    queryFn: async () => {
      // Gli agganci «storici» li ha segnati una migrazione, non un automatismo: stanno in «Da fare».
      const { data, error } = await db.from("acquisti_collegamenti").select(COLONNE_COLLEGAMENTO)
        .eq("company_id", companyId).eq("esito", "automatico").not("regola", "like", "%\\_storico")
        .order("created_at", { ascending: false }).limit(QUANTE);
      if (error) throw error;
      const righe = (data ?? []) as RigaCollegamento[];
      return { righe, nomi: await nomiDocumenti(righe, t) };
    },
  });
}

export function CosaHaFatto({ companyId, puoModificare }: { companyId: string; puoModificare: boolean }) {
  const t = useT();
  const permessi = usePermissions();
  const { data, isLoading, isError, refetch } = useCosaHaFatto(companyId);
  const cambia = useCambiaStatoCollegamenti(companyId);
  if (isLoading) return <p className="text-sm text-muted-foreground">{t("Carico…")}</p>;
  if (isError || !data)
    return (
      <p role="alert" className="text-sm text-destructive">
        {t("Non riesco a leggere le operazioni.")}{" "}
        <button type="button" className="underline" onClick={() => void refetch()}>{t("Riprova")}</button>
      </p>
    );
  if (!data.righe.length) return <p className="text-sm text-muted-foreground">{t("Ancora niente: qui compare quello che fa da sola.")}</p>;
  const nome = (tipo: string, id: string) => data.nomi[id] ?? t(ETICHETTA_TIPO[tipo] ?? tipo);
  return (
    <ul className="-my-2 divide-y">
      {data.righe.map((r) => {
        const via = comeSiAnnulla(r);
        const quale = `${nome(r.da_tipo, r.da_id)} → ${nome(r.a_tipo, r.a_id)}`;
        // Il costo e la commessa li tocca solo chi vede i costi: agli altri il database direbbe di no dopo il motivo.
        const puoCosti = puoModificare && permessi.canViewCosts;
        const annullata = r.stato === "annullato" || r.stato === "rifiutato";
        return (
          <li key={r.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2 text-sm">
            <div className="min-w-0 flex-1 basis-64">
              <p className="flex flex-wrap items-center gap-x-1.5 font-medium">
                <span>{nome(r.da_tipo, r.da_id)}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span>{nome(r.a_tipo, r.a_id)}</span>
                {r.importo != null && <span className="font-normal text-muted-foreground">· {formatCurrency(r.importo)}</span>}
              </p>
              <p className="text-xs text-muted-foreground">{formatDateShort(r.created_at)} · {t(etichettaRegola(r.regola))}</p>
            </div>
            {annullata ? (
              <span className="text-xs text-muted-foreground">{t("Annullato")}</span>
            ) : via === "disfa" && puoCosti ? (
              <DisfaRegistrazione fatturaId={r.da_id} companyId={companyId} descrizione={quale} />
            ) : via === "annulla" && (r.a_tipo === "commessa" ? puoCosti : puoModificare) ? (
              <MotivoPopover etichetta={t("Annulla")} descrizione={quale} disabilitato={cambia.isPending} onConferma={(motivo) => cambia.mutate({ ids: [r.id], stato: "annullato", motivo })} />
            ) : via === "tesoreria" && permessi.canViewTesoreria ? (
              <Link to="/azienda/tesoreria" className="text-xs text-primary hover:underline">{t("Si annulla in Tesoreria")}</Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
