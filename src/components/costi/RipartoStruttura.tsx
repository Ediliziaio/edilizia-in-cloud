import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCompanyStructure } from "@/hooks/controlloGestione/useCompanyStructure";
import { useMarginalitaCommesse } from "@/hooks/controlloGestione/useMarginalitaCommesse";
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
  const [criterio, scegli] = useState<CriterioStruttura>("uniforme");
  const [ricerca, cerca] = useState("");
  const struttura = useCompanyStructure();
  const dati = struttura.data;
  const lavori = useMarginalitaCommesse(null, null, !!dati?.activeOrders);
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
    const ids = new Set(dati?.activeOrderIds);
    return (lavori.data?.righe ?? [])
      .filter((r) => ids.has(r.id))
      .map((r) => ({
        id: r.id,
        nome: [r.order_code, r.description].filter(Boolean).join(" · ") || r.id,
        fatturato: usaRicavi ? (ricavi.data?.get(r.id) ?? 0) : 0,
        ore: r.ore_manodopera,
        diretti: r.consuntivo,
      }));
  }, [dati, lavori.data, ricavi.data, usaRicavi]);
  if (struttura.isError || lavori.isError)
    return (
      <div role="alert">
        Dati incompleti.{" "}
        <Button
          type="button"
          onClick={() => {
            void struttura.refetch();
            if (lavori.isError) void lavori.refetch();
          }}
        >
          Riprova
        </Button>
      </div>
    );
  if (!dati) return <p role="status">Calcolo della struttura…</p>;
  const riparto = ripartisciStruttura(dati.monthlyStructure, base, criterio);
  const uniformi = new Map(
    ripartisciStruttura(dati.monthlyStructure, base, "uniforme")?.map((r) => [
      r.id,
      r.quota,
    ]),
  );
  const visibili = riparto
    ?.filter((r) => r.nome.toLowerCase().includes(ricerca.trim().toLowerCase()))
    .sort((a, b) => b.quota - a.quota);
  const esclusi = base.filter(
    (r) => criterio !== "uniforme" && r[criterio] <= 0,
  ).length;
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
              onClick={() => scegli(k)}
            >
              {criteriStruttura[k]}
            </Button>
          ))}
      </div>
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
      ) : lavori.isPending || (usaRicavi && ricavi.isPending) ? (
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
                      {criterio === "uniforme"
                        ? "1"
                        : criterio === "ore"
                          ? r.ore.toLocaleString("it-IT") + " h"
                          : euro(r[criterio])}
                    </td>
                    <td className="p-2">{(100 * r.peso).toLocaleString("it-IT", {minimumFractionDigits: 2, maximumFractionDigits: 2})}%</td>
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
