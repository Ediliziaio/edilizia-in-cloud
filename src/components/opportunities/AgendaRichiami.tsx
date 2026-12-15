import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronDown, PhoneOutgoing } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { oraRoma } from "./regolePopup";

type Richiamo = {
  id: string;
  title: string;
  opportunity_id: string;
  callback_at: string;
  callback_moves: number;
  status: string;
};
export function AgendaRichiami(
  { giorno, apri }: { giorno?: string; apri?: (id: string) => void },
) {
  const { effectiveCompany, user, viewAsUserId } = useAuth();
  const perm = usePermissions();
  const company = effectiveCompany?.id;
  const [open, toggle] = useState(false);
  const [tab, select] = useState("Tutti");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const [oggi] = oraRoma(now);
  const data = giorno || oggi;
  const allowed = !!company && !!user && !viewAsUserId &&
    (perm.isAdmin ||
      (perm.canViewMarketingActivities && perm.canViewMarketingOpportunities));
  const query = useQuery({
    queryKey: ["tasks", "richiami", company, user?.id, data],
    enabled: allowed && open,
    refetchInterval: open ? 60000 : false,
    queryFn: async () => {
      const rows: Richiamo[] = [];
      for (let offset = 0;; offset += 250) {
        const { data: batch, error } = await supabase.from("tasks")
          .select("id,title,opportunity_id,callback_at,callback_moves,status")
          .eq("company_id", company!).eq("assigned_to", user!.id).eq(
            "due_date",
            data,
          )
          .not("callback_at", "is", null).not("opportunity_id", "is", null).neq(
            "status",
            "annullata",
          )
          .order("callback_at").order("id").range(offset, offset + 249);
        if (error) throw error;
        rows.push(...batch as unknown as Richiamo[]);
        if (batch.length < 250) return rows;
      }
    },
  });
  if (!allowed) return null;
  const rows = query.data ?? [];
  const state = (r: Richiamo) =>
    r.status === "completata"
      ? "Completati"
      : Date.parse(r.callback_at) < now
      ? "In ritardo"
      : "In programma";
  const match = (r: Richiamo, k: string) =>
    k === "Tutti" || (k === "Spostati" ? r.callback_moves > 0 : state(r) === k);
  const visible = rows.filter((r) => match(r, tab));
  return (
    <section className="shrink-0 rounded-xl border bg-background text-sm">
      <button
        type="button"
        className="flex w-full items-center gap-2 px-4 py-2.5 font-medium"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <PhoneOutgoing className="size-4 text-blue-600" />
        {data === oggi
          ? "I miei richiami di oggi"
          : "I miei richiami del " + data.split("-").reverse().join("/")}
        <ChevronDown
          className={"ml-auto size-4 " + (open ? "rotate-180" : "")}
        />
      </button>
      {open && (
        <div className="px-4 pb-3">
          {query.isError
            ? (
              <p role="alert">
                Richiami non disponibili.{" "}
                <button onClick={() => void query.refetch()}>Riprova</button>
              </p>
            )
            : query.isPending
            ? <p>Caricamento…</p>
            : (
              <>
                <div className="mb-2 flex flex-wrap gap-2">
                  {[
                    "Tutti",
                    "In programma",
                    "In ritardo",
                    "Completati",
                    "Spostati",
                  ].map((k) => (
                    <button
                      type="button"
                      key={k}
                      aria-pressed={tab === k}
                      className="rounded-full border px-3 py-1 text-xs aria-pressed:bg-blue-50 aria-pressed:text-blue-900"
                      onClick={() => select(k)}
                    >
                      {k} · {rows.filter((r) => match(r, k)).length}
                    </button>
                  ))}
                </div>
                <div className="max-h-52 divide-y overflow-auto">
                  {!visible.length && (
                    <p className="py-2 text-muted-foreground">
                      Nessun richiamo per questa selezione.
                    </p>
                  )}
                  {visible.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center gap-3 py-2"
                    >
                      <strong>{oraRoma(Date.parse(r.callback_at))[1]}</strong>
                      <span className="flex-1 break-words">
                        {r.title.replace(/^Richiamare alle \d\d:\d\d · /, "")}
                      </span>
                      <span
                        className={state(r) === "In ritardo"
                          ? "text-red-700"
                          : "text-muted-foreground"}
                      >
                        {state(r)}
                      </span>
                      {apri
                        ? (
                          <button
                            className="text-blue-700 underline"
                            onClick={() => apri(r.opportunity_id)}
                          >
                            Apri trattativa
                          </button>
                        )
                        : (
                          <Link
                            className="text-blue-700 underline"
                            to={"/azienda/marketing/opportunita?apri=" +
                              r.opportunity_id}
                          >
                            Apri trattativa
                          </Link>
                        )}
                    </div>
                  ))}
                </div>
              </>
            )}
        </div>
      )}
    </section>
  );
}
