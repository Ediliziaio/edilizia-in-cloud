import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

interface Riga {
  id: string; admin_nome: string; persona_nome: string; iniziata_il: string; scade_il: string;
  finita_il: string | null; motivo_fine: string | null;
}

/** Chi ha guardato come chi, dall'inizio alla fine. Lo leggono gli amministratori: lo decide il database. */
export default function RegistroVisite({ onChiudi }: { onChiudi: () => void }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const registro = useQuery({
    queryKey: ["registro-visite", companyId],
    enabled: !!companyId,
    meta: { silent: true },
    queryFn: async (): Promise<Riga[]> => {
      const { data, error } = await (supabase as unknown as SupabaseClient).from("visite_persona")
        .select("id, admin_nome, persona_nome, iniziata_il, scade_il, finita_il, motivo_fine")
        .eq("company_id", companyId!).order("iniziata_il", { ascending: false }).limit(200);
      if (error) throw error;
      return data as Riga[];
    },
  });
  const ora = (iso: string) => new Date(iso).toLocaleTimeString(intlCampo(), { hour: "2-digit", minute: "2-digit" });
  const fine = (r: Riga) => {
    if (r.finita_il) return ora(r.finita_il);
    return new Date(r.scade_il).getTime() <= registro.dataUpdatedAt ? `${ora(r.scade_il)} · ${t("chiusa da sola")}` : t("in corso");
  };
  return (
    <Dialog open onOpenChange={(aperta) => { if (!aperta) onChiudi(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Registro «Vedi come»")}</DialogTitle>
          <DialogDescription>{t("Chi ha visto il gestionale come un'altra persona, e quando.")}</DialogDescription>
        </DialogHeader>
        {registro.isPending ? (
          <div role="status" className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /><span className="sr-only">{t("Carico…")}</span></div>
        ) : registro.isError ? (
          <div role="alert" className="flex items-center justify-between gap-3 text-sm">
            {t("Non è stato possibile leggere il registro.")}
            <Button size="sm" variant="outline" onClick={() => void registro.refetch()}>{t("Riprova")}</Button>
          </div>
        ) : registro.data.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("Nessuna visita finora.")}</p>
        ) : (
          <ul className="max-h-[60vh] divide-y overflow-y-auto text-sm">
            {registro.data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
                <span className="min-w-0 break-words">{t("{admin} ha visto come {persona}", { admin: r.admin_nome, persona: r.persona_nome })}</span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {new Date(r.iniziata_il).toLocaleDateString(intlCampo(), { day: "2-digit", month: "2-digit", year: "numeric" })} · {ora(r.iniziata_il)} – {fine(r)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
