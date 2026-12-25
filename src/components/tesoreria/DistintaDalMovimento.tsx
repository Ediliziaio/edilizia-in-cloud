/**
 * La distinta, aperta dal movimento (12/12/2026).
 *
 * Il banco di lavoro delle Ri.Ba. esisteva dal 30/11, ma ci si arrivava solo
 * dalla scheda «Distinte e addebiti» della panoramica. Chi parte da «Movimenti
 * e riconciliazione» — ed è la strada che viene in mente: vedo l'uscita da
 * 30.000 €, ci clicco sopra — trovava il dettaglio generico, con la ricerca
 * delle scadenze una per una, e delle Ri.Ba. agganciate a quell'addebito
 * nessuna traccia.
 *
 * Qui non c'è nessuna regola nuova: `distinta_proposta` dice se quel movimento
 * è una distinta Ri.Ba. o un addebito RID, e in quel caso si apre lo stesso
 * banco di lavoro (`DistintaRibaDialog`) o la lettura di quello già chiuso
 * (`DistintaLetturaDialog`). Sui movimenti che distinte non sono — la gran
 * parte — il riquadro non c'è.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import {
  centesimi, differenza, rateAbbinabili, sceltePredefinite, sommaScelte,
  type PropostaDistinta,
} from "@/lib/finance/distintaRiba";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DistintaRibaDialog } from "./DistintaRibaDialog";
import { DistintaLetturaDialog } from "./DistintaLetturaDialog";

// `distinta_proposta` è del 30/11/2026 e in `types.ts` non c'è.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export function DistintaDalMovimento({
  companyId, movimentoId, uscita,
}: {
  companyId: string;
  movimentoId: string;
  /** Solo le uscite possono essere una distinta: sugli incassi non si chiede niente al database. */
  uscita: boolean;
}) {
  const t = useT();
  const [aperta, setAperta] = useState(false);
  // Stessa chiave del banco di lavoro: la finestra che si apre non rifà la domanda,
  // e quando chiude l'abbinamento questo riquadro si aggiorna con lei.
  const proposta = useQuery<PropostaDistinta>({
    queryKey: ["distinta-proposta", movimentoId, companyId],
    enabled: uscita,
    staleTime: 0,
    // Un movimento che non è una distinta non è un errore da mostrare: il riquadro non c'è e basta.
    retry: false,
    queryFn: async () => {
      const { data, error } = await db.rpc("distinta_proposta", { p_movimento: movimentoId });
      if (error) throw new Error(error.message);
      return data as PropostaDistinta;
    },
  });

  const p = proposta.data;
  const scelte = useMemo(() => new Set(sceltePredefinite(p)), [p]);

  if (!uscita || !p || !p.strumento) return null;

  const chiusa = p.riconciliato || centesimi(p.residuo) <= 0;
  const quante = rateAbbinabili(p).length;
  const nostro = sommaScelte(p, scelte);
  const diff = differenza(p, scelte);

  return (
    <section
      aria-label={t("Distinta della banca")}
      className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 dark:border-sky-900 dark:bg-sky-950/30"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Landmark aria-hidden="true" className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" />
        <span className="font-semibold">
          {p.strumento === "rid"
            ? t("Addebito RID del {data}", { data: formatDateIt(p.data) })
            : t("Distinta Ri.Ba. del {data}", { data: formatDateIt(p.data) })}
        </span>
        {!chiusa && <span className="text-xs font-medium">{t("Rate candidate")}</span>}
        <span className="text-sm text-muted-foreground">
          {t("{n} rate per {importo}", { n: quante, importo: formatCurrency(nostro) })}
        </span>
        {!chiusa && centesimi(diff) !== 0 && (
          <span className="text-sm font-semibold tabular-nums text-orange-700 dark:text-orange-400">
            {diff > 0
              ? t("mancano {importo}", { importo: formatCurrency(diff) })
              : t("Le rate superano il residuo di {importo}", { importo: formatCurrency(-diff) })}
          </span>
        )}
        <Button
          type="button"
          size="sm"
          variant={chiusa ? "outline" : "default"}
          className="ml-auto h-8"
          onClick={() => setAperta(true)}
        >
          {chiusa ? t("Vedi la distinta") : t("Apri la distinta")}
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {chiusa
          ? t("Questo addebito ha già chiuso le sue rate: qui si vede quali, e si può disfare.")
           : t("Confronta le rate della scadenza con la contabile bancaria. Il totale delle candidate non modifica il residuo.")}
      </p>

      {aperta && (chiusa
        ? <DistintaLetturaDialog companyId={companyId} movimentoId={movimentoId} onClose={() => setAperta(false)} />
        : <DistintaRibaDialog companyId={companyId} movimentoId={movimentoId} onClose={() => setAperta(false)} />)}
    </section>
  );
}
