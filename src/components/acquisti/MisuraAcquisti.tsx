/**
 * Analisi acquisti → Automazioni: la misura di quanto il ciclo acquisti si chiude da sé
 * (lotto 6 di docs/automazioni-acquisti.md §7).
 *
 * Quattro numeri in cima — fatture arrivate, quante registrate, quante si sono chiuse senza una
 * sola chiamata AI, quante registrate da sole — poi le correzioni che una persona ha dovuto fare,
 * le chiamate AI fatte e quelle risparmiate, quanto resta «da attribuire» e il dettaglio regola
 * per regola. Tutto da `acquisti_misura`, una sola chiamata, sola lettura.
 *
 * Se la lettura fallisce (permesso, rete) il riquadro lo dice e non inventa numeri.
 */
import { Zap } from "lucide-react";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { OperationalHelp } from "@/components/orders/OperationalHelp";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useIsMobile } from "@/hooks/use-mobile";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { etichettaRegola } from "@/lib/acquisti/verificaCollegamenti";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface MisuraAcquistiDati {
  giorni: number;
  fatture: {
    arrivate: number; registrate: number; da_sole: number; chiuse_senza_ai: number;
    pct_senza_ai: number | null; da_registrare: number; importo_da_registrare: number;
  };
  correzioni: { collegamenti: number; da_regole: number; corretti: number; pct_corretti: number | null; a_mano: number; in_attesa: number };
  da_attribuire: { costi: number; importo: number };
  ai: { fatte: number; evitate: number; eccezioni: number; per_flusso: Array<{ flusso: string; lavori: number; fatte: number; evitate: number }> };
  regole: Array<{ regola: string; totali: number; da_soli: number; confermati: number; in_attesa: number; corretti: number; pct_corretti: number | null; con_ai: number }> | null;
}

/** I flussi del ciclo acquisti, col nome da cantiere. */
export const NOME_FLUSSO: Record<string, string> = {
  fattura_classifica: "Commessa e categoria delle fatture ricevute",
  fattura_riconcilia_righe: "Righe della fattura con bolle e ordini",
  ddt_lettura: "Lettura delle bolle",
  bolletta_lettura: "Lettura delle bollette",
  generale_da_documenti: "Documenti della contabilità generale",
  listino_abbina_voci: "Abbinamento delle voci di listino",
};

export function useMisuraAcquisti(companyId: string | undefined, giorni: number) {
  return useQuery({
    queryKey: ["misura-acquisti", companyId, giorni],
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<MisuraAcquistiDati | null> => {
      const { data, error } = await db.rpc("acquisti_misura", { p_company: companyId, p_giorni: giorni });
      if (error || !data) return null;
      return data as MisuraAcquistiDati;
    },
  });
}

const cella = "px-3 py-2 text-right tabular-nums";

export function MisuraAcquisti() {
  const t = useT();
  const companyId = useAuth().effectiveCompany?.id ?? undefined;
  const [giorni, setGiorni] = useState(30);
  const { data, isLoading } = useMisuraAcquisti(companyId, giorni);
  const telefono = useIsMobile(640);
  const periodo = (
    <Select value={String(giorni)} onValueChange={(v) => setGiorni(Number(v))}>
      <SelectTrigger className="h-8 w-auto gap-1 text-xs" aria-label={t("Periodo")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="7">{t("Ultimi 7 giorni")}</SelectItem>
        <SelectItem value="30">{t("Ultimi 30 giorni")}</SelectItem>
        <SelectItem value="90">{t("Ultimi 90 giorni")}</SelectItem>
        <SelectItem value="365">{t("Ultimo anno")}</SelectItem>
      </SelectContent>
    </Select>
  );
  return (
    <section className="space-y-3" aria-label={t("Quanto si chiude da sé")}>
      {telefono ? data && (
        <KpiMobili voci={[
          { label: t("Fatture arrivate"), valore: data.fatture.arrivate, tono: "text-[color:var(--blu)]" },
          { label: t("Registrate"), valore: data.fatture.registrate, tono: "text-[color:var(--blu)]" },
          { label: t("Chiuse senza AI"), valore: `${data.fatture.pct_senza_ai ?? 0}%`, tono: "text-[color:var(--blu)]" },
          { label: t("Registrate da sole"), valore: data.fatture.da_sole, tono: "text-[color:var(--blu)]" },
        ]} />
      ) : (
        <OperationalSummary compatto fascia label={t("Quanto si chiude da sé")} title={t("Riepilogo")} icon={Zap}
          destra={<>
            {periodo}
            <OperationalHelp>{t("Quante fatture si chiudono senza AI, quante correzioni ha dovuto fare una persona, quante chiamate AI sono state risparmiate e quanto resta da attribuire.")}</OperationalHelp>
          </>}>
          {data && <>
            <OperationalSummaryMetric label={t("Fatture arrivate")} value={data.fatture.arrivate} tone="blue" />
            <OperationalSummaryMetric label={t("Registrate")} value={data.fatture.registrate} tone="blue" hint={data.fatture.da_registrare > 0 ? undefined : t("nessuna in attesa")} />
            {data.fatture.da_registrare > 0 && <OperationalSummaryMetric label={t("Da registrare")} value={data.fatture.da_registrare} tone="orange" hint={formatCurrency(data.fatture.importo_da_registrare ?? 0)} />}
            <OperationalSummaryMetric label={t("Chiuse senza AI")} value={`${data.fatture.pct_senza_ai ?? 0}%`} tone="blue" hint={`${data.fatture.chiuse_senza_ai} ${t("su")} ${data.fatture.registrate}`} />
            <OperationalSummaryMetric label={t("Registrate da sole")} value={data.fatture.da_sole} tone="blue" hint={t("dalla registrazione automatica")} />
          </>}
        </OperationalSummary>
      )}
      {telefono && <div className="flex">{periodo}</div>}

      {isLoading && <p className="text-sm text-muted-foreground">{t("Carico…")}</p>}
      {!isLoading && !data && (
        <p className="text-sm text-muted-foreground">{t("Non disponibile per il tuo ruolo: serve il permesso sui costi o sull'ufficio acquisti.")}</p>
      )}

      {data && (
        <>
          <div className="grid gap-3 lg:grid-cols-3">
            <div className="min-w-0 rounded-xl border bg-card">
              <p className="border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">{t("Correzioni di una persona")}</p>
              <dl className="divide-y text-sm">
                <Voce nome={t("Collegamenti fatti dalle regole")} valore={String(data.correzioni.da_regole)} />
                <Voce
                  nome={t("Annullati o rifiutati")}
                  valore={`${data.correzioni.corretti}${data.correzioni.da_regole ? ` (${data.correzioni.pct_corretti ?? 0}%)` : ""}`}
                  tono={data.correzioni.corretti > 0 ? "attenzione" : undefined}
                />
                <Voce nome={t("In attesa di conferma")} valore={String(data.correzioni.in_attesa)} />
                <Voce nome={t("Fatti a mano da zero")} valore={String(data.correzioni.a_mano)} />
              </dl>
              <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                {t("Se gli annullati salgono, è la regola che sbaglia: guardali nel popup di verifica.")}
              </p>
            </div>

            <div className="min-w-0 rounded-xl border bg-card">
              <p className="border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">{t("Chiamate AI")}</p>
              <dl className="divide-y text-sm">
                <Voce nome={t("Fatte")} valore={String(data.ai.fatte)} />
                <Voce nome={t("Evitate (chiuse coi dati)")} valore={String(data.ai.evitate)} tono={data.ai.evitate > 0 ? "ok" : undefined} />
                <Voce nome={t("Lavori finiti in eccezione")} valore={String(data.ai.eccezioni)} />
              </dl>
              {data.ai.per_flusso.length > 0 && (
                <ul className="border-t px-3 py-2 text-xs text-muted-foreground">
                  {data.ai.per_flusso.map((f) => (
                    <li key={f.flusso}>
                      {t(NOME_FLUSSO[f.flusso] ?? f.flusso)}: {f.evitate} {t("senza AI")}, {f.fatte} {t("chiamate")}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="min-w-0 rounded-xl border bg-card">
              <p className="border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">{t("Resta da attribuire")}</p>
              <div className="px-3 py-3">
                <p className="text-2xl font-semibold tabular-nums">{formatCurrency(data.da_attribuire.importo ?? 0)}</p>
                <p className="text-sm text-muted-foreground">
                  {data.da_attribuire.costi} {data.da_attribuire.costi === 1 ? t("costo registrato") : t("costi registrati")}{" "}
                  {t("senza commessa, senza magazzino e senza la dichiarazione di spese generali del fornitore.")}
                </p>
              </div>
            </div>
          </div>

          <div className="min-w-0 rounded-xl border bg-card">
            <p className="border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">{t("Regola per regola")}</p>
            {data.regole === null ? (
              <p className="px-3 py-3 text-sm text-muted-foreground">{t("Non disponibile per il tuo ruolo.")}</p>
            ) : data.regole.length === 0 ? (
              <p className="px-3 py-3 text-sm text-muted-foreground">{t("Nessun collegamento nel periodo.")}</p>
            ) : (
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-normal">{t("Regola")}</th>
                    <th className={cella}>{t("Da soli")}</th>
                    <th className={cella}>{t("Confermati")}</th>
                    <th className={cella}>{t("In attesa")}</th>
                    <th className={cella}>{t("Corretti")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.regole.map((r) => (
                    <tr key={r.regola} className="border-t">
                      <td className="px-3 py-2">{etichettaRegola(r.regola)}</td>
                      <td className={cella}>{r.da_soli}</td>
                      <td className={cella}>{r.confermati}</td>
                      <td className={cella}>{r.in_attesa}</td>
                      <td className={`${cella} ${r.corretti > 0 ? "text-orange-700 dark:text-orange-300" : ""}`}>
                        {r.corretti}
                        {r.totali ? ` (${r.pct_corretti ?? 0}%)` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Voce({ nome, valore, tono }: { nome: string; valore: string; tono?: "ok" | "attenzione" }) {
  const colore = tono === "ok" ? "text-emerald-700 dark:text-emerald-400" : tono === "attenzione" ? "text-orange-700 dark:text-orange-300" : "";
  return (
    <div className="flex items-baseline justify-between gap-2 px-3 py-2">
      <dt>{nome}</dt>
      <dd className={`tabular-nums ${colore}`}>{valore}</dd>
    </div>
  );
}
