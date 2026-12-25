/**
 * Il render dal progetto aperto da un preventivo bagno (`?bagno=<id>`, 18/12/2026).
 * - prima: prodotti e finiture del computo diventano le «indicazioni» del render, da correggere a mano;
 * - dopo: il render finisce da solo tra i media del preventivo come «render», senza scaricarlo e ricaricarlo.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, RotateCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { indicazioniRenderDalPreventivo } from "@/lib/bagni/catenaSopralluogo";
import { copiaInMediaProgetto, percorsoMediaDelPreventivo } from "@/lib/bagni/collegamentoBagno";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Prodotti e finiture del computo, una riga per capitolo. Niente prezzi: al render non servono. */
export function useIndicazioniDalPreventivo(progettoId: string | null, companyId: string | null | undefined) {
  return useQuery({
    queryKey: ["bgn-indicazioni-render", progettoId, companyId ?? null],
    enabled: !!progettoId && !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).from("bgn_computo_voci").select("capitolo_nome, descrizione, ordine")
        .eq("progetto_id", progettoId).eq("company_id", companyId).order("ordine", { ascending: true });
      if (error) throw new Error(error.message);
      return indicazioniRenderDalPreventivo((data ?? []) as Array<{ capitolo_nome: string | null; descrizione: string | null }>);
    },
  });
}

/** Sotto il render pronto: lo copia nel preventivo una volta sola e dice com'è andata. */
export function RenderNelPreventivo({ progettoId, companyId, sessioneId, url }: { progettoId: string; companyId: string; sessioneId: string; url: string }) {
  const t = useT();
  const qc = useQueryClient();
  const [stato, setStato] = useState<"copio" | "fatto" | "errore">("copio");
  const [errore, setErrore] = useState("");
  const [giro, setGiro] = useState(0);
  const partita = useRef<string | null>(null);
  useEffect(() => {
    const chiave = `${sessioneId}:${giro}`;
    if (partita.current === chiave) return;
    partita.current = chiave;
    let vivo = true;
    copiaInMediaProgetto({ companyId, progettoId, url, origine: "render", origineId: sessioneId, tipo: "render", caption: "Render dal progetto" })
      .then(() => { if (vivo) setStato("fatto"); void qc.invalidateQueries({ queryKey: ["bgn-progetto", progettoId] }); })
      .catch((e) => { if (vivo) { setErrore(messaggioErrore(e)); setStato("errore"); } });
    return () => { vivo = false; };
  }, [companyId, progettoId, sessioneId, url, giro, qc]);

  return (
    <div role="status" className={`flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm ${stato === "errore" ? "border-orange-300 bg-orange-50 text-orange-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>
      {stato === "copio" && <><Loader2 className="h-4 w-4 animate-spin" />{t("Aggiungo il render al preventivo bagno…")}</>}
      {stato === "fatto" && <><CheckCircle2 className="h-4 w-4" />{t("Render aggiunto alle foto del preventivo bagno.")}</>}
      {stato === "errore" && <><span>{t("Render non aggiunto al preventivo: {errore}", { errore })}</span>
        <button type="button" className="inline-flex items-center gap-1 underline" onClick={() => { setStato("copio"); setGiro((g) => g + 1); }}><RotateCw className="h-3.5 w-3.5" />{t("Riprova")}</button></>}
      <Link className="ml-auto font-medium underline" to={percorsoMediaDelPreventivo(progettoId)}>{t("Torna al preventivo")}</Link>
    </div>
  );
}
