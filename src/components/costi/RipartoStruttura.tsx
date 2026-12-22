import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCompanyStructure } from "@/hooks/controlloGestione/useCompanyStructure";
import { leggiEconomiaCommesse } from "@/lib/economiaCommesse";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency as euro } from "@/lib/formatters";
import {
  criteriStruttura,
  ripartisciStruttura,
  type CriterioStruttura,
} from "@/lib/controlloGestione/ripartoStruttura";
import { Button } from "@/components/ui/button";

export default function RipartoStruttura({
  company,
  puoFatture,
}: {
  company: string;
  puoFatture: boolean;
}) {
  return (
    <RipartoAzienda key={company} company={company} puoFatture={puoFatture} />
  );
}

function RipartoAzienda({
  company,
  puoFatture,
}: {
  company: string;
  puoFatture: boolean;
}) {
  const chiave = "eic:riparto-simulato:" + company;
  const [selezione, scegli] = useState<CriterioStruttura>(() => {
    try {
      const dato = localStorage.getItem(chiave);
      if (dato && Object.hasOwn(criteriStruttura, dato) && dato !== "manuale")
        return dato as CriterioStruttura;
    } catch {
      /* preferenze facoltative */
    }
    return "uniforme";
  });
  const criterio =
    selezione === "fatturato" && !puoFatture ? "uniforme" : selezione;
  const [quota, setQuota] = useState(50);
  const [manuale, cambia] = useState<Record<string, string>>({});
  const [ricerca, cerca] = useState("");
  const struttura = useCompanyStructure();
  const dati = struttura.data;
  const servonoConsuntivi =
    criterio === "ore" || criterio === "diretti" || criterio === "misto";
  const lavori = useQuery({
    queryKey: [
      "economics",
      "riparto-attivi",
      company,
      criterio,
      dati?.activeOrderIds,
    ],
    enabled: servonoConsuntivi && !!dati?.activeOrders,
    retry: false,
    queryFn: async ({ signal }) => {
      const ids = dati!.activeOrderIds;
      const valori = new Map<string, number>();
      for (let i = 0; i < ids.length; i += 20) {
        const blocco = ids.slice(i, i + 20);
        if (criterio === "ore") {
          const righe = await leggiTutteLeRighe((da, a) =>
            supabase
              .from("order_employees")
              .select(
                "id,order_id,hours_worked,orders!inner(company_id,deleted_at)",
                { count: "exact" },
              )
              .eq("orders.company_id", company)
              .is("orders.deleted_at", null)
              .in("order_id", blocco)
              .order("id")
              .range(da, a)
              .abortSignal(signal),
          );
          for (const id of blocco) valori.set(id, 0);
          for (const r of righe)
            if (r.order_id)
              valori.set(
                r.order_id,
                (valori.get(r.order_id) ?? 0) + Number(r.hours_worked ?? 0),
              );
        } else {
          const righe = await leggiEconomiaCommesse<{
            id: string;
            consuntivo: number | null;
          }>(blocco, { companyId: company, signal, colonne: "id,consuntivo" });
          for (const r of righe)
            if (r.consuntivo != null) valori.set(r.id, Number(r.consuntivo));
        }
      }
      return valori;
    },
  });
  const usaRicavi = criterio === "fatturato" && puoFatture;
  const ricavi = useQuery({
    queryKey: ["riparto-fatturato", company, dati?.today],
    enabled: usaRicavi && !!dati?.activeOrders,
    retry: false,
    queryFn: async () => {
      const rows = await leggiTutteLeRighe((da, a) =>
        supabase
          .from("v_cg_ricavi_classificati")
          .select("order_id,importo_imponibile", { count: "exact" })
          .eq("company_id", company)
          .not("order_id", "is", null)
          .lte("data", dati!.today)
          .order("order_id")
          .order("data")
          .order("importo_imponibile")
          .range(da, a),
      );
      const m = new Map<string, number>();
      for (const r of rows)
        if (r.order_id)
          m.set(
            r.order_id,
            (m.get(r.order_id) ?? 0) + Number(r.importo_imponibile),
          );
      return m;
    },
  });
  const base = useMemo(() => {
    return (dati?.activeOrderIds ?? [])
      .filter((id) => !servonoConsuntivi || lavori.data?.has(id))
      .map((id) => ({
        id,
        nome: dati?.nomiAttivi?.[id] ?? id,
        ore: criterio === "ore" ? (lavori.data?.get(id) ?? 0) : 0,
        diretti:
          criterio === "diretti" || criterio === "misto"
            ? (lavori.data?.get(id) ?? 0)
            : 0,
        fatturato: usaRicavi ? (ricavi.data?.get(id) ?? 0) : 0,
      }));
  }, [dati, lavori.data, ricavi.data, usaRicavi, servonoConsuntivi, criterio]);
  if (struttura.isError)
    return (
      <div role="alert">
        Dati incompleti.{" "}
        <Button
          type="button"
          onClick={() => {
            void struttura.refetch();
          }}
        >
          Riprova
        </Button>
      </div>
    );
  if (!dati) return <p role="status">Calcolo della struttura…</p>;
  const pesi = Object.fromEntries(
    base.map((r) => [
      r.id,
      manuale[r.id] === "" ? NaN : Number(manuale[r.id] ?? 1),
    ]),
  );
  const riparto = ripartisciStruttura(dati.monthlyStructure, base, criterio, {
    percentualeDiretti: quota,
    pesi,
  });
  const uniformi = new Map(
    ripartisciStruttura(dati.monthlyStructure, base, "uniforme")?.map((r) => [
      r.id,
      r.quota,
    ]),
  );
  const visibili = riparto
    ?.filter((r) => r.nome.toLowerCase().includes(ricerca.trim().toLowerCase()))
    .sort((a, b) => b.quota - a.quota);
  const esclusi = riparto?.filter((r) => r.peso === 0).length ?? 0;
  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4">
      <h2 className="font-semibold">
        Ripartizione mensile sui cantieri attivi
      </h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {(
          [
            ["Fissi non imputati", dati.fixedCostsMonthly],
            ["Personale d’ufficio", dati.officeSalariesMonthly],
            ["Struttura al mese", dati.monthlyStructure],
          ] as const
        ).map(([nome, n]) => (
          <div key={nome} className="rounded-xl bg-muted/50 p-3 text-sm">
            {nome}
            <strong className="block text-lg tabular-nums">{euro(n)}</strong>
          </div>
        ))}
      </div>
      {!!dati.fissiInPartenza && (
        <p className="rounded-lg bg-muted/50 p-3 text-sm">
          <strong>
            {euro(dati.fissiInPartenza)} al mese di costi fissi in partenza
            entro fine mese.
          </strong>{" "}
          Il riparto di oggi li esclude fino alla data del documento o, se
          manca, alla scadenza.
        </p>
      )}
      {dati.storico?.quadrature?.length > 0 && (
        <details className="rounded-xl border p-3 text-sm">
          <summary className="cursor-pointer font-medium">
            Quadratura mensile della struttura normalizzata
          </summary>
          <p className="my-2 text-muted-foreground">
            Fissi e personale di struttura maturati fino a oggi. I giorni senza
            cantieri restano in azienda. Le spese variabili si verificano nella
            scheda Verifica.
          </p>
          <div className="overflow-auto">
            <table className="w-full whitespace-nowrap text-right tabular-nums">
              <thead>
                <tr>
                  {[
                    "Mese",
                    "Maturato",
                    "Commesse",
                    "In azienda",
                    "Giorni senza cantieri",
                    "Scarto",
                  ].map((t) => (
                    <th key={t} className="p-2">
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...dati.storico.quadrature].reverse().map((q) => (
                  <tr className="border-t" key={q.mese}>
                    <th className="p-2">{q.mese}</th>
                    <td>{euro(q.origine)}</td>
                    <td>{euro(q.attribuito)}</td>
                    <td>{euro(q.azienda)}</td>
                    <td>{q.giorniScoperti}</td>
                    <td className={q.scarto ? "text-amber-700" : ""}>
                      {euro(q.scarto)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <p className="text-sm">
        Simulazione su {dati.activeOrders} cantieri attivi oggi. I pesi usano i
        valori cumulati di ogni cantiere. Non modifica contratti, contabilità o
        cassa.
      </p>
      {dati.daAttribuire.righe > 0 && (
        <p className="text-sm text-amber-800">
          {dati.daAttribuire.righe} spese da attribuire ai cantieri per{" "}
          {euro(dati.daAttribuire.totale)}, escluse dalla struttura.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {(Object.keys(criteriStruttura) as CriterioStruttura[])
          .filter((k) => k !== "fatturato" || puoFatture)
          .map((k) => (
            <Button
              type="button"
              size="sm"
              key={k}
              aria-pressed={criterio === k}
              variant={criterio === k ? "default" : "outline"}
              onClick={() => {
                scegli(k);
                try {
                  if (k !== "manuale" && k !== "misto")
                    localStorage.setItem(chiave, k);
                  else localStorage.removeItem(chiave);
                } catch {
                  /* browser senza memoria locale */
                }
              }}
            >
              {criteriStruttura[k]}
            </Button>
          ))}
      </div>
      {criterio === "misto" && (
        <label className="block text-sm">
          {quota}% per costi diretti · {100 - quota}% in quote uguali
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            className="ml-3 align-middle"
            value={quota}
            onChange={(e) => setQuota(Number(e.target.value))}
          />
        </label>
      )}
      {criterio === "manuale" && base.length === dati.activeOrders && (
        <div>
          <p className="text-sm">
            Pesi relativi temporanei. Imposta zero per escludere un cantiere.
          </p>
          <div className="grid max-h-48 gap-2 overflow-auto sm:grid-cols-2">
            {base.map((r) => (
              <label
                key={r.id}
                className="flex items-center justify-between gap-2 text-sm"
              >
                {r.nome}
                <input
                  type="number"
                  step="any"
                  min="0"
                  className="w-24 rounded border p-1 text-right"
                  value={manuale[r.id] ?? "1"}
                  onChange={(e) =>
                    cambia({ ...manuale, [r.id]: e.target.value })
                  }
                />
              </label>
            ))}
          </div>
        </div>
      )}
      {usaRicavi && (
        <p className="text-sm">
          Imponibili collegati alla commessa, al netto delle note di credito.
          Gli incassi non modificano il peso.
        </p>
      )}
      {!dati.activeOrders ? (
        <p>Nessun cantiere attivo.</p>
      ) : usaRicavi && ricavi.isError ? (
        <Button type="button" onClick={() => void ricavi.refetch()}>
          Fatturato non disponibile. Riprova
        </Button>
      ) : servonoConsuntivi && lavori.isError ? (
        <Button type="button" onClick={() => void lavori.refetch()}>
          Consuntivi non disponibili. Riprova
        </Button>
      ) : (servonoConsuntivi && lavori.isPending) ||
        (usaRicavi && ricavi.isPending) ? (
        <p role="status">Leggo i valori delle commesse…</p>
      ) : base.length !== dati.activeOrders ? (
        <p role="alert">
          Visibili {base.length} cantieri su {dati.activeOrders}. Ripartizione
          sospesa per evitare di sovraccaricare le sole commesse visibili.
        </p>
      ) : !riparto ? (
        <p role="alert">
          Manca la struttura mensile o una base positiva per questo criterio.
          Scegli un altro criterio o verifica le registrazioni.
        </p>
      ) : (
        <>
          {esclusi > 0 && (
            <p role="status" className="text-sm text-amber-800">
              {esclusi} cantieri senza base positiva ricevono quota zero.
              Controlla i dati prima di usare la simulazione.
            </p>
          )}
          <input
            type="search"
            aria-label="Cerca cantiere nel riparto"
            placeholder="Cerca cantiere"
            className="w-full rounded-md border bg-background p-2 text-sm sm:max-w-sm"
            value={ricerca}
            onChange={(e) => cerca(e.target.value)}
          />
          <div className="max-h-[55vh] overflow-auto">
            <table className="w-full text-right text-sm tabular-nums">
              <thead className="sticky top-0 bg-muted">
                <tr>
                  {[
                    "Cantiere",
                    "Base",
                    "Peso",
                    "Quota mensile",
                    "Differenza dalle quote uguali",
                  ].map((n) => (
                    <th className="p-2 first:text-left" key={n}>
                      {n}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibili?.map((r) => (
                  <tr key={r.id} className="border-b">
                    <th className="min-w-40 p-2 text-left font-medium">
                      {r.nome}
                    </th>
                    <td className="p-2">
                      {criterio === "manuale"
                        ? pesi[r.id]
                        : criterio === "misto"
                          ? euro(r.diretti)
                          : criterio === "uniforme"
                            ? "1"
                            : criterio === "ore"
                              ? r.ore.toLocaleString("it-IT") + " h"
                              : euro(r[criterio])}
                    </td>
                    <td className="p-2">
                      {(100 * r.peso).toLocaleString("it-IT", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                      %
                    </td>
                    <td className="whitespace-nowrap p-2 font-semibold">
                      {euro(r.quota)}
                    </td>
                    <td className="p-2">
                      {euro(r.quota - uniformi.get(r.id)!)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!visibili?.length && <p>Nessuna corrispondenza.</p>}
          </div>
          <p className="text-sm" aria-live="polite">
            Totale ripartito su tutti i cantieri{" "}
            {euro(riparto.reduce((s, r) => s + r.quota, 0))}. La ricerca non
            cambia i pesi.
          </p>
        </>
      )}
    </section>
  );
}
