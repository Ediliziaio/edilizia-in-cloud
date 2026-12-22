import { Link } from "react-router-dom";
import { lazy, Suspense } from "react";
import { useF24 } from "@/hooks/useF24";
import { useFiscalPeriod } from "@/hooks/useFiscalPeriod";
import { F24Generator } from "@/components/contabilita/F24Generator";
import { LiquidazioniIVA } from "@/components/contabilita/LiquidazioniIVA";
import { ImpostazioniIVA } from "@/components/contabilita/ImpostazioniIVA";
import {
  FiscalLegacyRedirect,
  FiscalStandaloneWorkspace,
} from "@/components/fatturazione/FiscalWorkspace";
import { FiscalQueryState } from "@/components/fatturazione/FiscalQueryState";
import { Button } from "@/components/ui/button";
import { FiscalPeriodControl } from "@/components/fatturazione/FiscalPeriodControl";
import { FiscalSectionHeader } from "@/components/fatturazione/FiscalSectionLayout";
import {
  fiscalAmountTotal,
  partitionFiscalMonths,
} from "@/lib/fatturazione/fiscalWorkspace";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
const RitenuteBonificiPanel = lazy(
  () => import("@/components/fatturazione/RitenuteBonificiPanel"),
);
// Beni sotto sorveglianza per la rettifica della detrazione (art. 19-bis2 DPR 633/72).
const BeniSorvegliatiPanel = lazy(() =>
  import("@/components/contabilita/BeniSorvegliati").then((m) => ({
    default: m.BeniSorvegliati,
  })),
);
/** Per la testata della stampa del registro F24: il mese in lettere, come sul foglio. */
const MESI_F24 = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno",
  "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];
export default function ContabilitaFiscale({
  embedded = false,
}: { embedded?: boolean } = {}) {
  return embedded ? (
    <Content />
  ) : (
    <FiscalLegacyRedirect
      section="contabilita"
      fallback={<FiscalStandaloneWorkspace section="contabilita" />}
    />
  );
}
/**
 * Liquidazione IVA, registro F24, ritenute bancarie e impostazioni IVA.
 * Vive in Fatture → Fiscalità e, dal 23/11/2026, anche nella vista IVA della Contabilità
 * generale: lì `vista` è già la linguetta della pagina, quindi la sottovista usa un'altra
 * chiave dell'indirizzo e il ritorno al registro lo decide chi la ospita.
 */
export function LiquidazioneIvaEF24({
  chiaveVista = "vista",
  onApriRegistro,
}: {
  chiaveVista?: string;
  onApriRegistro?: () => void;
} = {}) {
  return <Content chiaveVista={chiaveVista} onApriRegistro={onApriRegistro} />;
}
function Content({
  chiaveVista = "vista",
  onApriRegistro,
}: {
  chiaveVista?: string;
  onApriRegistro?: () => void;
}) {
  const t = useT();
  const p = useFiscalPeriod(),
    f = useF24(p.anno);
  const requestedView = p.params.get(chiaveVista);
  const view =
    requestedView === "f24" ||
    requestedView === "ritenute_bancarie" ||
    requestedView === "impostazioni_iva" ||
    requestedView === "beni_sorvegliati"
      ? requestedView
      : "iva";
  const { selected: periodEntries, unassigned } = partitionFiscalMonths(
    f.entries,
    p,
  );
  return (
    <div className="space-y-4">
      <FiscalSectionHeader
        title={t("Liquidazione IVA e F24")}
        actions={
          <Link
            className="text-sm text-blue-700 underline"
            to="/azienda/prima-nota"
          >
            {t("Apri Prima Nota →")}
          </Link>
        }
      />
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={view === "iva" ? "default" : "outline"}
          onClick={() => p.set({ [chiaveVista]: "iva" })}
        >
          {t("Liquidazione IVA")}
        </Button>
        <Button
          size="sm"
          variant={view === "f24" ? "default" : "outline"}
          onClick={() => p.set({ [chiaveVista]: "f24" })}
        >
          {t("Registro F24")}
        </Button>
        <Button
          size="sm"
          variant={view === "ritenute_bancarie" ? "default" : "outline"}
          onClick={() => p.set({ [chiaveVista]: "ritenute_bancarie" })}
        >
          {t("Ritenute bancarie")}
        </Button>
        <Button
          size="sm"
          variant={view === "beni_sorvegliati" ? "default" : "outline"}
          onClick={() => p.set({ [chiaveVista]: "beni_sorvegliati" })}
        >
          {t("Beni sorvegliati")}
        </Button>
        <Button
          size="sm"
          variant={view === "impostazioni_iva" ? "default" : "outline"}
          onClick={() => p.set({ [chiaveVista]: "impostazioni_iva" })}
        >
          {t("Impostazioni IVA")}
        </Button>
      </div>
      {p.tipo === "mensile" && (view === "f24" || view === "ritenute_bancarie") && (
        <FiscalPeriodControl
          key={`${f.companyId}:${p.anno}:${p.mese}`}
          anno={p.anno}
          mese={p.mese}
          canManage={f.canCloseMonth}
        />
      )}
      {view === "ritenute_bancarie" ? (
        <Suspense
          fallback={<p role="status">{t("Caricamento registro ritenute…")}</p>}
        >
          <RitenuteBonificiPanel />
        </Suspense>
      ) : view === "beni_sorvegliati" ? (
        <Suspense fallback={<p role="status">{t("Caricamento beni sorvegliati…")}</p>}>
          <BeniSorvegliatiPanel anno={p.anno} />
        </Suspense>
      ) : view === "impostazioni_iva" ? (
        <ImpostazioniIVA anno={p.anno} onSalvate={() => p.set({ [chiaveVista]: "iva" })} />
      ) : view === "iva" ? (
        <LiquidazioniIVA
          anno={p.anno}
          onApriImpostazioni={() => p.set({ [chiaveVista]: "impostazioni_iva" })}
          onApriRegistro={onApriRegistro ?? (() => p.set({ sezione: "iva", vista: "" }))}
          onApriF24={(mese) => p.set({ [chiaveVista]: "f24", mese: String(mese) })}
          periodoRichiesto={Number(p.params.get("iva_periodo")) || null}
          onPeriodoAperto={() => p.set({ iva_periodo: "" })}
        />
      ) : (
        <>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
            {t("Qui registri gli F24 pagati o comunicati dal consulente: non è la delega trasmessa all'Agenzia.")}
          </div>
          {f.isLoading || f.isError ? (
            <FiscalQueryState
              loading={f.isLoading}
              error={f.isError}
              onRetry={() => void f.refetch()}
            />
          ) : (
            <>
              {unassigned.length > 0 && (
                <details className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
                  <summary className="cursor-pointer font-medium">
                    {t(unassigned.length === 1 ? "{n} registrazione del {anno} senza mese valido" : "{n} registrazioni del {anno} senza mese valido", { n: unassigned.length, anno: String(p.anno ?? "") })}
                  </summary>
                  <p className="mt-2 text-muted-foreground">
                    {t("Non incluse nei totali del periodo. Occorre verificare il mese di riferimento con il consulente.")}
                  </p>
                  <ul className="mt-3 space-y-2">
                    {unassigned.map((entry) => (
                      <li key={entry.id}>
                        {t("Codice {codice}", { codice: String(entry.tributo_code ?? "") })} ·{" "}
                        {fiscalAmountTotal([entry.importo]) === null
                          ? t("Importo da verificare")
                          : formatCurrency(entry.importo)}{" "}
                        ·{" "}
                        {entry.stato === "da_pagare"
                          ? t("Da pagare")
                          : entry.stato === "pagato"
                            ? t("Pagato")
                            : t("Annullato")}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <F24Generator
                key={`${f.companyId}:${p.anno}:${p.tipo}:${p.mese}:${p.trimestre}`}
                entries={periodEntries}
                isLoading={false}
                onSalva={(data, versione) => f.salva({ ...data, versione })}
                onAnteprima={f.anteprima}
                onSegnaPagato={f.segnaPagato}
                onCorreggi={f.correggi}
                isSalvando={f.isSalvando}
                totaleAPagare={fiscalAmountTotal(
                  periodEntries
                    .filter((e) => e.stato === "da_pagare")
                    .map((e) => e.importo),
                )}
                scadentiProssimi30gg={f.scadentiProssimi30gg.filter((e) =>
                  periodEntries.some((r) => r.id === e.id),
                )}
                readOnly={!f.canEdit}
                periodoEtichetta={p.tipo === "mensile"
                  ? `${MESI_F24[p.mese - 1] ?? ""} ${p.anno}`.trim()
                  : `${p.trimestre}° trimestre ${p.anno}`}
                periodMonth={p.tipo === "mensile" ? p.mese : undefined}
                periodMonths={
                  p.tipo === "mensile"
                    ? [p.mese]
                    : Array.from(
                        { length: 3 },
                        (_, i) => (p.trimestre - 1) * 3 + i + 1,
                      )
                }
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
