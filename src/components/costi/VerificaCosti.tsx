import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { SintesiVerifica } from "./SintesiVerifica";
import {
  useCEMensile,
  useCEriclassificato,
} from "@/hooks/controlloGestione/useCEriclassificato";
import { meseCompleto } from "@/lib/controlloGestione/serieMensile";
import { lazy, Suspense, useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, addMonths } from "date-fns";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { useForecastLedger } from "@/hooks/useForecastLedger";
import { useExpensePaymentDetail } from "@/hooks/useExpensePaymentDetail";
import {
  riepilogoMese,
  analizzaCostiVisibili,
} from "@/lib/finance/meseGestionale";
import { ControlloAnno } from "./ControlloAnno";
import { ControlloMese } from "./ControlloMese";
import { leggiCostiAzienda } from "@/lib/finance/leggiCostiAzienda";
import { dayKey } from "@/lib/finance/forecastLedger";
import { queryKeys } from "@/lib/queryKeys";
import { readAllPages } from "@/lib/personale/readAllPages";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency as eur } from "@/lib/formatters";
import { QuadroFinanza } from "./QuadroFinanza";
import {
  cent,
  type DocumentoCosto,
  type CostoVerifica,
} from "@/lib/finance/verificaCosti";

const Movimento = lazy(() =>
  import("@/components/tesoreria/BankMovementDetail").then((m) => ({
    default: m.BankMovementDetail,
  })),
);
function Riscontro({
  id,
  company,
  documenti,
  pagamenti,
}: {
  id: string;
  company: string;
  documenti: boolean;
  pagamenti: boolean;
}) {
  const saldo = useExpensePaymentDetail(id, pagamenti);
  const fatture = useQuery({
    queryKey: ["costi-verifica-iva", company, id],
    enabled: documenti,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("fatture_ricevute")
        .select(
          "id,data_fattura,imponibile_totale,iva_totale,detraibilita_percentuale,totale_documento,tipo_documento",
        )
        .eq("company_id", company)
        .eq("company_cost_id", id);
      if (error) throw error;
      return data;
    },
  });
  return (
    <>
      {pagamenti &&
        (saldo.isError ? (
          <p role="alert">Saldo non verificabile.</p>
        ) : saldo.data?.company_id === company && saldo.data.id === id ? (
          <div>
            <p>
              <b>Riscontro pagamenti</b>Dovuto {eur(saldo.data.totale)} · Pagato{" "}
              {eur(saldo.data.pagato)} · Residuo {eur(saldo.data.residuo)}{" "}
              {saldo.data.da_verificare ? "· Da verificare" : ""}
            </p>
            {saldo.data.movimenti?.map((m) => (
              <p key={m.id}>
                {m.data} · {m.direzione} {eur(m.importo)} ·{" "}
                {m.banca
                  ? "Banca collegata"
                  : m.fonte === "banca"
                    ? "Banca"
                    : "Prima nota"}{" "}
                {m.storno_di ? "· Storno" : ""}
              </p>
            ))}
          </div>
        ) : (
          <p>Controllo il saldo…</p>
        ))}
      {documenti && fatture.isError && <p>Documenti non disponibili.</p>}
      {documenti &&
        fatture.data?.map((f) => (
          <p key={f.id}>
            {f.tipo_documento} · {f.data_fattura} · Imponibile{" "}
            {f.imponibile_totale == null ? "—" : eur(f.imponibile_totale)} · IVA
            documento {f.iva_totale == null ? "—" : eur(f.iva_totale)} · Totale{" "}
            {f.totale_documento == null ? "—" : eur(f.totale_documento)} ·
            Detraibilità{" "}
            {f.detraibilita_percentuale == null
              ? "da verificare"
              : f.detraibilita_percentuale + "%"}
          </p>
        ))}
    </>
  );
}

const sezioni = {
  mese: "Riepilogo",
  spese: "Spese e IVA",
  banca: "Banca e scadenze",
  margine: "Margine e personale",
  prove: "Simulazioni",
};
export type Sezione = keyof typeof sezioni;
export default function VerificaCosti({
  company,
  month,
  onMonth,
}: {
  company: string;
  month: Date;
  onMonth: (v: Date) => void;
}) {
  const p = usePermissions(),
    tes = useFeatureAccess("tesoreria"),
    cg = useFeatureAccess("controllo_gestione_v1"),
    fat = useFeatureAccess("fatturazione");
  const puoCassa =
    p.canViewTesoreria &&
    p.canViewBankBalances &&
    p.canViewForecast &&
    tes.isEnabled &&
    !tes.isPreview;
  const puoCE =
    p.canViewControlloGestione &&
    p.canViewMargins &&
    cg.isEnabled &&
    !cg.isPreview;
  const azienda = useQuery({
    queryKey: [
      ...queryKeys.costs.list(company),
      undefined,
      undefined,
      "complete",
    ],
    queryFn: () => leggiCostiAzienda(company),
    staleTime: 60000,
  });
  const puoFatture = p.canViewBilling && fat.isEnabled && !fat.isPreview;
  const fonti = useQuery({
    queryKey: ["costi-verifica-iva", company, "archivio"],
    enabled: puoFatture,
    queryFn: async () => {
      const documenti = await readAllPages((da, a) =>
        supabase
          .from("fatture_ricevute")
          .select(
            "id,company_cost_id,data_fattura,iva_totale,imponibile_totale,totale_documento,detraibilita_percentuale",
          )
          .eq("company_id", company)
          .not("company_cost_id", "is", null)
          .order("id")
          .range(da, a),
      );
      const indice = new Map<string, DocumentoCosto | null>();
      for (const f of documenti)
        if (f.company_cost_id)
          indice.set(
            f.company_cost_id,
            indice.has(f.company_cost_id) ? null : f,
          );
      return indice;
    },
  });
  const costi = useMemo(
    () =>
      (azienda.data ?? []).map((c) => ({
        ...c,
        fattura:
          puoFatture && !fonti.isError ? fonti.data?.get(c.id) : undefined,
      })),
    [azienda.data, puoFatture, fonti.data, fonti.isError],
  );
  const ledger = useForecastLedger(puoCassa);

  const mese = format(month, "yyyy-MM");
  const ce = useQuery({
    queryKey: ["cg", "analisi-mese", company, mese],
    enabled: puoCE,
    retry: false,
    queryFn: async ({ signal }) => {
      const anno = month.getFullYear(),
        m = month.getMonth() + 1;
      const vendite = await readAllPages((da, a) =>
        supabase
          .from("v_cg_ricavi_classificati")
          .select("importo_imponibile")
          .eq("company_id", company)
          .eq("anno", anno)
          .eq("mese", m)
          .order("data")
          .order("importo_imponibile")
          .range(da, a)
          .abortSignal(signal),
      );
      const controllo = await supabase
        .rpc("get_my_company_id")
        .abortSignal(signal);
      if (controllo.error || controllo.data !== company)
        throw Error("Azienda non confermata");
      return riepilogoMese(vendite, []);
    },
  });
  const analisi = useMemo(() => {
    if (
      azienda.isFetching ||
      ce.isFetching ||
      !puoCE ||
      !ce.data ||
      ce.isError ||
      (puoFatture && (fonti.isError || fonti.isFetching || !fonti.data))
    )
      return;
    return analizzaCostiVisibili(
      ce.data.ricavi,
      costi as CostoVerifica[],
      mese,
    );
  }, [
    azienda.isFetching,
    ce.isFetching,
    fonti.isError,
    fonti.isFetching,
    puoCE,
    ce.data,
    ce.isError,
    puoFatture,
    fonti.data,
    costi,
    mese,
  ]);
  const banca = useQuery({
    queryKey: ["costi-verifica-banca", company, mese],
    enabled: puoCassa && p.canReconcileBankTransactions,
    queryFn: async () => {
      const righe = await readAllPages((da, a) =>
        supabase
          .from("bank_transactions")
          .select(
            "id,amount,amount_eur,currency,reconciliation_status,description,booking_date,status",
          )
          .eq("company_id", company)
          .lt("amount", 0)
          .gte("booking_date", mese + "-01")
          .lt("booking_date", format(addMonths(month, 1), "yyyy-MM-01"))
          .order("id")
          .range(da, a),
      );
      const liberi = righe.filter(
        (r) => r.reconciliation_status !== "reconciled",
      );
      return {
        movimenti: righe,
        campione: liberi.find((r) => r.currency === "EUR"),
        uscite: righe.length,
        liberi: liberi.length,
        controllare: liberi.reduce(
          (s, r) =>
            s +
            Math.abs(
              cent(r.amount_eur ?? (r.currency === "EUR" ? r.amount : 0)),
            ),
          0,
        ),
      };
    },
  });
  const [pagina, vai] = useState<Sezione>("mese");
  const [ufficiale, leggiUfficiale] = useState(false);
  const [annuale, richiediAnno] = useState(false);
  const numeroMese = month.getMonth() + 1;
  const classificato = useCEriclassificato(
    month.getFullYear(),
    numeroMese,
    numeroMese,
    puoCE && ufficiale,
  );
  const risultatoMese = classificato.data;
  const valido =
    risultatoMese?.meta?.company_id === company &&
    Number(risultatoMese.meta.anno) === month.getFullYear() &&
    Number(risultatoMese.meta.mese_da) === numeroMese &&
    Number(risultatoMese.meta.mese_a) === numeroMese &&
    risultatoMese.voci.length > 0;
  const completo = useCEMensile(
    month.getFullYear(),
    puoCE && ufficiale && annuale,
  );
  // I costi vengono dal conto economico del mese, già letto: la serie annuale somma solo quelli
  // con una voce assegnata e lasciava fuori stipendi e costi da classificare.
  const classificatoMese =
    puoCE && ufficiale && annuale && !completo.isError
      ? completo.data?.find((r) => r.mese === numeroMese)
      : undefined;
  const copertura =
    classificatoMese && valido && !classificato.isError
      ? meseCompleto(classificatoMese.costi_var, risultatoMese.voci)
      : undefined;
  const [filtroBanca, filtra] = useState("");
  const [movimento, apriMovimento] = useState<string | null>(null);
  const movimenti = (banca.data?.movimenti ?? [])
    .filter((r) =>
      (r.description ?? "")
        .toLowerCase()
        .includes(filtroBanca.trim().toLowerCase()),
    )
    .sort((a, b) => b.booking_date.localeCompare(a.booking_date));
  const cache = useQueryClient();
  const [refresh, aggiorna] = useState(false);
  if (azienda.isError)
    return (
      <button onClick={() => void azienda.refetch()}>
        Costi non disponibili · Riprova
      </button>
    );
  if (!azienda.data) return <p role="status" className="text-sm text-muted-foreground">Carico i costi…</p>;
  const dati =
    puoCassa &&
    ledger.data?.companyId === company &&
    !ledger.isError &&
    !ledger.data.issues.length
      ? ledger.data
      : undefined;
  const problemi: string[] = [];
  if (puoFatture && fonti.isError)
    problemi.push("Fatture non disponibili. IVA e competenza da verificare.");
  if (puoFatture && fonti.isPending)
    problemi.push("Recupero imposta e data dalle fatture…");
  if (puoCassa && !dati)
    problemi.push(
      ledger.isPending
        ? "Sto aggiornando la tesoreria…"
        : "Previsionale incompleto. Verifica le fonti in Tesoreria.",
    );
  if (puoCE && ce.isError)
    problemi.push(
      "Ricavi del mese non disponibili. Riprova con Aggiorna dati.",
    );

  if (puoCassa && banca.isError)
    problemi.push(
      "Addebiti non disponibili. Verifica le connessioni bancarie.",
    );
  return (
    <>
      <h2 className={pagina === "mese" ? "sr-only" : "flex items-center gap-2 text-sm font-semibold"}>
        {pagina !== "mese" && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={BOTTONE_SECONDARIO}
            onClick={() => {
              vai("mese");
              leggiUfficiale(false);
              richiediAnno(false);
            }}
          >
            ← Riepilogo
          </Button>
        )}
        {pagina === "mese" ? "Situazione del mese" : sezioni[pagina]}
      </h2>
      <ComandiPagina filtri={
        <input
          className="h-8 rounded-md border bg-background px-2 text-xs"
          aria-label="Mese di analisi"
          type="month"
          value={mese}
          onChange={(e) => {
            if (e.target.value)
              onMonth(new Date(e.target.value + "-01T12:00:00"));
          }}
        />
      } azioni={<>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={BOTTONE_SECONDARIO}
          disabled={refresh}
          onClick={async () => {
            aggiorna(true);
            try {
              await Promise.all([
                azienda.refetch(),
                cache.invalidateQueries({
                  queryKey: ["costi-cedolini-verifica", company],
                }),
                cache.invalidateQueries({
                  queryKey: ["cg", "verifica-12-mesi", company],
                }),
                cache.invalidateQueries({
                  queryKey: ["economics", "company-structure", company],
                }),
                cache.invalidateQueries({
                  queryKey: ["costi-personale-employees", company],
                }),
                cache.invalidateQueries({
                  queryKey: ["costi-personale-rapportini", company],
                }),
                puoFatture && fonti.refetch(),
                puoCassa && ledger.refetch(),
                puoCE && ce.refetch(),
                puoCE && ufficiale && classificato.refetch(),
                puoCE && ufficiale && annuale && completo.refetch(),
                puoCassa && p.canReconcileBankTransactions && banca.refetch(),
              ]);
            } finally {
              aggiorna(false);
            }
          }}
        >
          <RefreshCw className={refresh ? "animate-spin" : undefined} />
          <span className="max-sm:sr-only">{refresh ? "Aggiorno…" : "Aggiorna dati"}</span>
        </Button>
      </>} />
      {pagina === "mese" && (
        <SintesiVerifica
          mese={mese}
          oggi={dati?.today ?? dayKey(new Date())}
          costi={costi as CostoVerifica[]}
          cassa={dati}
          problemi={problemi}
          apri={vai}
          margine={puoCE}
          simula={puoCE && p.canViewEmployees}
          banca={
            puoCassa && p.canReconcileBankTransactions && !banca.isError
              ? banca.data?.liberi
              : undefined
          }
        />
      )}
      {pagina === "banca" &&
        puoCassa &&
        p.canReconcileBankTransactions &&
        banca.data &&
        !banca.isError && (
          <details className="mb-3 rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">
              Addebiti del mese · {banca.data.uscite} movimenti
            </summary>
            <p className="my-2 text-xs text-muted-foreground">
              Apri il movimento in Tesoreria per controllare i documenti o
              abbinare una rata. Le conferme modificano i dati aziendali.
            </p>
            <input
              type="search"
              aria-label="Cerca nella causale"
              placeholder="Cerca nella causale"
              className="mb-2 w-full rounded-md border bg-background p-2"
              value={filtroBanca}
              onChange={(e) => filtra(e.target.value)}
            />
            <div className="max-h-64 overflow-auto">
              {movimenti.length === 0 && <p>Nessun addebito trovato.</p>}
              {movimenti.map((r) => (
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-2 border-t py-2 text-left hover:bg-muted"
                  key={r.id}
                  onClick={() => apriMovimento(r.id)}
                >
                  <span className="min-w-0 flex-1 break-words">
                    {r.booking_date.split("-").reverse().join("/")} ·{" "}
                    {r.description || "Addebito"}
                  </span>
                  <span className="text-xs">
                    {r.reconciliation_status === "reconciled"
                      ? "Abbinato"
                      : r.reconciliation_status === "ignored"
                        ? "Ignorato"
                        : r.status === "pending"
                          ? "In attesa"
                          : "Da verificare"}
                  </span>
                  <strong>
                    {r.currency === "EUR"
                      ? eur(r.amount)
                      : [r.amount, r.currency].join(" ")}{" "}
                    ↗
                  </strong>
                </button>
              ))}
            </div>
            {movimento &&
              banca.data.movimenti.some((r) => r.id === movimento) && (
                <Suspense fallback={<p>Apro il movimento…</p>}>
                  <Movimento
                    company={company}
                    id={movimento}
                    onClose={() => {
                      apriMovimento(null);
                      void banca.refetch();
                    }}
                  />
                </Suspense>
              )}
          </details>
        )}
      {(pagina === "margine" || pagina === "prove") &&
        puoCE &&
        p.canViewEmployees && (
          <ControlloMese
            prove={pagina === "prove"}
            key={company + mese}
            company={company}
            mese={mese}
            campione={
              puoCassa && p.canReconcileBankTransactions && !banca.isError
                ? banca.data?.campione
                : undefined
            }
            ce={analisi}
            cassa={dati}
            costi={costi as CostoVerifica[]}
          />
        )}
      {pagina === "margine" && puoCE && (
        <details
          className="mb-3 rounded-lg border p-3 text-sm"
          onToggle={(e) => leggiUfficiale(e.currentTarget.open)}
        >
          <summary className="cursor-pointer">
            Confronta con il conto economico classificato
          </summary>
          {ufficiale &&
            (classificato.isPending ? (
              <p>Recupero le voci di {mese}…</p>
            ) : classificato.isError || !valido ? (
              <p role="alert">
                Consuntivo di {mese} non verificabile.{" "}
                <button onClick={() => void classificato.refetch()}>
                  Riprova
                </button>
              </p>
            ) : (
              <div className="mt-3 space-y-1">
                {classificato.isFetching && (
                  <p role="status">Aggiornamento del consuntivo in corso…</p>
                )}
                <p className="text-xs text-muted-foreground">
                  Controllo di gestione · {mese} · {risultatoMese.meta.modalita}
                  . Il confronto riguarda le voci registrate nel periodo. La
                  stima sopra include i costi mensili di struttura.
                </p>
                <ControlloAnno
                  key={company + month.getFullYear()}
                  company={company}
                  anno={month.getFullYear()}
                  mese={numeroMese}
                  amministra={p.isAdmin && p.canViewEmployees}
                  consuntivo={risultatoMese}
                />
                {risultatoMese.voci
                  .filter(
                    (v) =>
                      (v.codice === "08b" ||
                        v.label === "Costi non classificati") &&
                      Math.abs(Number(v.valore)) > 0,
                  )
                  .map((v) => (
                    <p key={v.codice} className="text-sm font-medium">
                      Costi da classificare · {eur(Number(v.valore))} già
                      inclusi nel conto economico.
                    </p>
                  ))}
                {risultatoMese.voci.map((v, i) => (
                  <div
                    key={v.codice + i}
                    className={
                      "flex justify-between gap-2 py-1 " +
                      (v.tipo === "voce" ? "" : "border-t font-semibold")
                    }
                  >
                    <span>{v.label}</span>
                    <span className="whitespace-nowrap tabular-nums">
                      {v.valore == null || !Number.isFinite(Number(v.valore))
                        ? "—"
                        : eur(Number(v.valore))}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          {ufficiale && (
            <button
              type="button"
              className="mt-2 rounded-md border px-3 py-1.5"
              onClick={() => richiediAnno(!annuale)}
            >
              {annuale
                ? "Nascondi analisi annuale"
                : "Carica analisi annuale per la copertura"}
            </button>
          )}
          {ufficiale &&
            annuale &&
            (completo.isError ? (
              <p role="alert">
                Analisi annuale non disponibile. La stima sulle spese visibili
                rimane separata.
              </p>
            ) : completo.isPending ? (
              <p>Recupero il consuntivo…</p>
            ) : null)}
        </details>
      )}
      {(pagina === "spese" ||
        pagina === "banca" ||
        (pagina === "margine" && annuale)) && (
        <QuadroFinanza
          sezione={pagina}
          ce={copertura}
          costi={costi as CostoVerifica[]}
          oggi={dati?.today ?? dayKey(new Date())}
          mese={mese}
          cambiaMese={(v) => onMonth(new Date(v + "-01T12:00:00"))}
          cassa={dati}
          problemi={problemi}
          banca={
            puoCassa && p.canReconcileBankTransactions && !banca.isError
              ? banca.data
              : undefined
          }
          dettaglio={(id) => (
            <Riscontro
              key={id}
              id={id}
              company={company}
              documenti={p.canViewBilling && fat.isEnabled && !fat.isPreview}
              pagamenti={p.canViewPrimaNota && tes.isEnabled && !tes.isPreview}
            />
          )}
        />
      )}
      {pagina !== "mese" && (
        <div className="mt-4 flex flex-wrap gap-4 text-sm text-muted-foreground">
          {pagina === "spese" && p.canViewScadenzario && (
            <a href="/azienda/scadenzario">Apri Scadenzario ↗</a>
          )}
          {pagina === "banca" && puoCassa && (
            <a href="/azienda/tesoreria?tab=previsioni">Apri Tesoreria ↗</a>
          )}
          {pagina === "margine" && puoCE && (
            <a href="/azienda/controllo-gestione">
              Apri Controllo di gestione ↗
            </a>
          )}
        </div>
      )}
    </>
  );
}
