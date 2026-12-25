import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ListChecks } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { SilvioActionProposals } from "./SilvioActionProposals";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Remains reachable after the last pending action completes. */
export function SilvioActionsBar({ className }: { className?: string } = {}) {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const userId = user?.id;
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ["silvio-proposals-count", companyId, userId],
    enabled: !!companyId && !!userId,
    queryFn: async () => {
      const { count, error } = await supabase.from("ai_action_proposals")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId!).eq("user_id", userId!).eq("status", "pending");
      if (error) throw error;
      return count ?? 0;
    },
    staleTime: 15_000, refetchInterval: 30_000, retry: false,
  });
  if (!companyId || !userId) return null;
  const daVerificare = query.isError ? 0 : query.data ?? 0;
  return <div className={cn("mb-2", className)}>
    <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}
      className={cn("tap-compact flex min-h-9 w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-[13px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600",
        // Con qualcosa da confermare si fa vedere; senza, resta una riga discreta.
        daVerificare ? "border-orange-300 bg-orange-50 font-semibold text-orange-800 hover:bg-orange-100" : "border-slate-200 bg-white font-medium text-slate-600 hover:bg-slate-50")}>
      <ListChecks aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span>{t("Azioni e risultati")}{daVerificare ? ` · ${t("{n} da verificare", { n: daVerificare })}` : ""}</span>
      <ChevronDown aria-hidden="true" className={`ml-auto h-4 w-4 shrink-0 ${open ? "rotate-180" : ""}`} />
    </button>
    {open && <div className="mt-2 max-h-[50dvh] space-y-2 overflow-y-auto"><SilvioActionProposals compact /></div>}
  </div>;
}
