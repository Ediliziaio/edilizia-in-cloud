import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { timer } from "@/lib/attivita/operazioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Pause, Play, Square, Timer } from "lucide-react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
export function TaskTimer({
  company,
  id,
  estimate,
  disabled = false,
  inline,
}: {
  /** Nella scheda l'etichetta «Tempo» c'è già. */
  inline?: boolean;
  company: string;
  id: string;
  estimate?: number | null;
  disabled?: boolean;
}) {
  const t = useT();
  const { user } = useAuth();
  const { solaLettura } = usePermissions();
  const qc = useQueryClient();
  const key = ["task-clock", company, user?.id, id];
  const q = useQuery({
    queryKey: key,
    queryFn: () => timer(company, id),
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  });
  const state = q.data;
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!state?.start) return;
    const interval = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [state?.start]);
  const change = useMutation({ meta: { avvisoProprio: true },
    mutationFn: (cmd: string) => timer(company, id, cmd, state?.id),
    onSuccess: (data) => {
      tick(Date.now());
      qc.setQueryData(key, data);
      qc.invalidateQueries({ queryKey: ["task-clock"] });
      qc.invalidateQueries({ queryKey: ["registro-giornata"] });
    },
    onError: () => {
      toast.error(t("Timer non aggiornato. Verifica stato e assegnatario."));
      void q.refetch();
    },
  });
  if (!state)
    return q.isError ? (
      <button type="button" className="text-start text-xs text-muted-foreground hover:underline" onClick={() => void q.refetch()}>
        {t("Timer non disponibile")} · {t("Riprova")}
      </button>
    ) : null;
  const seconds = Math.floor(
    state.seconds +
      Math.max(0, state.start ? (now - Date.parse(state.start)) / 1000 : 0),
  );
  const total = [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  // Nella scheda, a tempo avviato, bastano due icone: la riga non va a capo e la scheda non si sposta.
  const compact = inline && !!state.id && !state.finished;
  const action = (cmd: string, label: string, Icon: typeof Play) => (
    <button
      type="button"
      title={compact ? label : undefined}
      aria-label={compact ? label : undefined}
      className={"rounded-md border bg-background text-xs font-medium hover:bg-muted disabled:opacity-50 " + (compact ? "grid size-7 place-items-center" : "px-2 py-1")}
      onClick={() => change.mutate(cmd)}
      disabled={
        change.isPending || solaLettura || (cmd === "start" && disabled)
      }
    >
      {compact ? <Icon size={13} aria-hidden fill="currentColor" /> : label}
    </button>
  );
  return (
    <div className={"flex flex-wrap items-center gap-2 text-xs text-muted-foreground" + (inline ? "" : " border-b pb-2")}>
      {!inline && <><Timer size={16} /> <span>{t("Il mio tempo")}</span></>}
      <strong className="font-mono text-sm text-foreground">{total}</strong>
      {estimate != null && <span>{t("di {n} h previste", { n: estimate })}</span>}
      {state.running && state.running !== id ? (
        <Link
          className="underline"
          to={(company === PLATFORM_ADMIN_COMPANY_ID ? "/admin/attivita" : "/azienda/attivita") + "?vista=progetti&commenti=" + state.running}
        >
          {t("Apri il timer attivo")}
        </Link>
      ) : (
        <>
          {state.start
            ? action("pause", t("Pausa"), Pause)
            : action(
                "start",
                state.id && !state.finished ? t("Riprendi") : t("Avvia timer"),
                Play,
              )}
          {state.id && !state.finished && action("finish", t("Termina"), Square)}
        </>
      )}
      <p className="sr-only">
        {t("Il timer misura il tempo personale. Il consuntivo della scheda resta manuale.")}
      </p>
    </div>
  );
}
