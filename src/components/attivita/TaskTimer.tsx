import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { timer } from "@/lib/attivita/operazioni";
import { Timer } from "lucide-react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
export function TaskTimer({
  company,
  id,
  estimate,
  disabled = false,
}: {
  company: string;
  id: string;
  estimate?: number | null;
  disabled?: boolean;
}) {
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
  const change = useMutation({
    mutationFn: (cmd: string) => timer(company, id, cmd, state?.id),
    onSuccess: (data) => {
      tick(Date.now());
      qc.setQueryData(key, data);
      qc.invalidateQueries({ queryKey: ["task-clock"] });
      qc.invalidateQueries({ queryKey: ["registro-giornata"] });
    },
    onError: () => {
      toast.error("Timer non aggiornato. Verifica stato e assegnatario.");
      void q.refetch();
    },
  });
  if (!state)
    return q.isError ? (
      <button type="button" onClick={() => void q.refetch()}>
        Timer non disponibile · Riprova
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
  const action = (cmd: string, label: string) => (
    <button
      type="button"
      className="rounded-md border bg-background px-2 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
      onClick={() => change.mutate(cmd)}
      disabled={
        change.isPending || solaLettura || (cmd === "start" && disabled)
      }
    >
      {label}
    </button>
  );
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-blue-50/70 p-3 text-xs dark:bg-muted">
      <Timer size={16} /> <span>Il mio tempo</span>
      <strong className="font-mono text-base">{total}</strong>
      {estimate != null && <span>di {estimate} h previste</span>}
      {state.running && state.running !== id ? (
        <Link
          className="underline"
          to={(company === PLATFORM_ADMIN_COMPANY_ID ? "/admin/attivita" : "/azienda/attivita") + "?vista=progetti&commenti=" + state.running}
        >
          Apri il timer attivo
        </Link>
      ) : (
        <>
          {state.start
            ? action("pause", "Pausa")
            : action(
                "start",
                state.id && !state.finished ? "Riprendi" : "Avvia timer",
              )}
          {state.id && !state.finished && action("finish", "Termina")}
        </>
      )}
      <p className="w-full text-muted-foreground">
        Il timer misura il tempo personale. Il consuntivo della scheda resta
        manuale.
      </p>
    </div>
  );
}
