// Clienti che sembrano una Pubblica Amministrazione ma non sono segnati PA
// (vista anagrafiche_pa_da_confermare, lotto 1, 15/11/2026). Niente si cambia da solo:
// si apre la scheda, si sceglie il tipo con «Modifica» e il cliente esce dall'elenco.

import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { DaSistemare } from "@/components/shared/DaSistemare";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function PaDaConfermare() {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const navigate = useNavigate();
  const { data = [] } = useQuery({
    queryKey: ["anagrafiche-pa-da-confermare", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("anagrafiche_pa_da_confermare")
        .select("id, denominazione, codice_sdi, motivo")
        .eq("company_id", companyId!)
        .order("denominazione");
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 5 * 60_000,
  });
  if (data.length === 0) return null;

  return (
    <DaSistemare
      n={data.length}
      etichetta={t("Da controllare")}
      intro={<><strong className="font-semibold text-foreground">{data.length === 1 ? t("Un cliente sembra un ente pubblico") : t("{n} clienti sembrano enti pubblici", { n: data.length })}.</strong>{" "}
        {t("Sono segnati come azienda o privato: la fattura parte nel formato dei privati (FPR12) e non come PA. Apri la scheda, premi «Modifica» e scegli il tipo giusto: chi confermi esce dall'elenco.")}</>}
    >
      {data.map((r) => (
        <li key={r.id}>
          <button
            type="button"
            className="flex w-full flex-wrap items-baseline gap-x-2 px-3 py-2 text-left text-sm hover:bg-muted/40"
            onClick={() => navigate(`/azienda/documenti/anagrafiche/${r.id}`)}
          >
            <span className="font-medium">{r.denominazione || "—"}</span>
            {r.codice_sdi && <span className="font-mono text-xs">{r.codice_sdi}</span>}
            <span className="text-xs text-muted-foreground">{r.motivo}</span>
          </button>
        </li>
      ))}
    </DaSistemare>
  );
}
