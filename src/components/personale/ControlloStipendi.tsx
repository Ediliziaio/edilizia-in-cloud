import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase as db } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/personale/readAllPages";
import { leggiCostiRapportini } from "@/lib/campo/colonneRapportino";
import { type Paga, abbina, costiMese } from "@/lib/paghe/controlloStipendi";
import { formatCurrency as euro } from "@/lib/formatters";
const iso = (y: number, m: number, d: number) =>
  new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
export function ControlloStipendi({
  company,
  anno,
  mese,
}: {
  company: string;
  anno: number;
  mese: number;
}) {
  const da = iso(anno, mese, 1),
    a = iso(anno, mese + 1, 0),
    fine = iso(anno, mese + 3, 0);
  const q = useQuery({
    queryKey: ["stipendi-mese", company, anno, mese],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const [paghe, persone, movimenti, rapporti, validi, ultima] =
        await Promise.all([
          readAllPages((i, j) =>
            db
              .from("hr_cedolini")
              .select(
                "id,employee_id,netto,lordo,contributi_datore,ore_lavorate,scadenza_id,stato",
              )
              .eq("company_id", company)
              .eq("anno", anno)
              .eq("mese", mese)
              .in("stato", ["emesso", "pagato"])
              .order("id")
              .range(i, j)
              .abortSignal(signal)
              .overrideTypes<Paga[], { merge: false }>(),
          ),
          readAllPages((i, j) =>
            db
              .from("employees")
              .select("id,first_name,last_name")
              .eq("company_id", company)
              .order("id")
              .range(i, j)
              .abortSignal(signal),
          ),
          readAllPages((i, j) =>
            db
              .from("bank_transactions")
              .select(
                "id,booking_date,amount,description,creditor_name,counterparty_name,reference",
              )
              .eq("company_id", company)
              .eq("status", "booked")
              .eq("currency", "EUR")
              .eq("reconciliation_status", "pending")
              .lt("amount", 0)
              .gte("booking_date", da)
              .lte("booking_date", fine)
              .is("linked_scadenza_id", null)
              .is("linked_invoice_id", null)
              .is("linked_cost_id", null)
              .is("linked_installment_id", null)
              .is("reconciled_invoice_id", null)
              .is("chiuso_senza_documento", null)
              .order("id")
              .range(i, j)
              .abortSignal(signal),
          ),
          leggiCostiRapportini({ da, a }, signal),
          readAllPages((i, j) =>
            db
              .from("campo_rapportini")
              .select("id")
              .eq("company_id", company)
              .eq("stato", "approvato")
              .is("annullato_at", null)
              .gte("data_lavoro", da)
              .lte("data_lavoro", a)
              .order("id")
              .range(i, j)
              .abortSignal(signal),
          ),
          db
            .from("bank_transactions")
            .select("booking_date")
            .eq("company_id", company)
            .eq("status", "booked")
            .order("booking_date", { ascending: false })
            .limit(1)
            .abortSignal(signal),
        ]);
      if (ultima.error) throw ultima.error;
      const ok = new Set(validi.map((r) => r.id));
      const filtrati = rapporti.filter((r) => ok.has(r.id) && r.order_id);
      const costi = costiMese(paghe, filtrati);
      const nomi = new Map<string, string>();
      for (let k = 0; k < costi.lavori.length; k += 100) {
        const { data, error } = await db
          .from("orders")
          .select("id,order_code,description")
          .eq("company_id", company)
          .in(
            "id",
            costi.lavori.slice(k, k + 100).map(([id]) => id),
          )
          .abortSignal(signal);
        if (error) throw error;
        for (const o of data) nomi.set(o.id, o.order_code || o.description);
      }
      const { data: vincoli, error } = await db
        .rpc(
          "paghe_riscontri" as never,
          { p_company: company, p_anno: anno, p_mese: mese } as never,
        )
        .abortSignal(signal);
      if (error || !vincoli)
        throw new Error("Riscontri bancari non disponibili");
      const { occupati, gestiti } = vincoli as {
        occupati: string[];
        gestiti: string[];
      };
      const righe = abbina(
        paghe,
        new Map(persone.map((p) => [p.id, p.first_name + " " + p.last_name])),
        movimenti,
        new Set(occupati),
        new Set(gestiti),
        anno,
        mese,
      );
      return {
        righe,
        costi,
        nomi,
        esclusi: ok.size - filtrati.length,
        ultima: ultima.data[0]?.booking_date,
      };
    },
  });
  const d = q.data;
  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div className="flex items-center justify-between">
        <strong>Riconciliazione stipendi</strong>
        <button
          type="button"
          className="text-primary"
          disabled={q.isFetching}
          onClick={() => void q.refetch()}
        >
          Aggiorna controlli
        </button>
      </div>
      {q.isError ? (
        <p role="alert">
          Dati non disponibili. Verifica accessi a banca, paghe e rapportini.
        </p>
      ) : !d ? (
        <p>Confronto con la banca…</p>
      ) : (
        <>
          <p>
            Ultimo movimento disponibile · {d.ultima ?? "nessuno"}. Ricerca nel
            mese e nei due successivi. Le proposte richiedono conferma in
            Tesoreria.
          </p>
          {(!d.ultima || d.ultima < da) && (
            <p className="text-orange-800">
              Mancano movimenti bancari per il periodo. Lo stato degli stipendi
              resta da verificare.
            </p>
          )}
          <details>
            <summary className="cursor-pointer">
              {d.righe.length} cedolini ·{" "}
              {d.righe.filter((r) => r.unico).length} proposte univoche
            </summary>
            {d.righe.map((r) => (
              <div
                key={r.h.id}
                className="flex flex-wrap justify-between gap-2 border-t py-2"
              >
                <span>
                  {r.nome || "Dipendente da verificare"} ·{" "}
                  {r.h.netto == null ? "Netto assente" : euro(r.h.netto)}
                </span>
                {r.unico ? (
                  <Link
                    className="text-primary underline"
                    to={
                      "/azienda/tesoreria?tab=transazioni&movimento=" +
                      r.unico.id
                    }
                  >
                    Verifica e collega · {r.unico.booking_date}
                  </Link>
                ) : (
                  r.stato
                )}
              </div>
            ))}
          </details>
          <strong className="block">Manodopera per commessa</strong>
          <p>
            Confronto sulle presenze approvate. Il costo stimato dai cedolini
            non si somma al costo registrato.
          </p>
          {!d.costi.lavori.length && (
            <p>
              Nessun rapportino approvato collegato a commesse. Margini non
              verificabili.
            </p>
          )}
          <p>
            Paghe senza ore · {d.costi.senzaOre} · Persone oltre le ore del
            cedolino · {d.costi.eccessi} · Giornate oltre 24 ore ·{" "}
            {d.costi.impossibili} · Rapportini esclusi · {d.esclusi} · Presenze
            identiche da verificare · {d.costi.ripetute} · Dati incompleti ·{" "}
            {d.costi.mancanti}
          </p>
          {d.costi.lavori.map(([id, l]) => (
            <div
              key={id}
              className="flex flex-wrap justify-between gap-2 border-t py-2"
            >
              <Link
                className="text-primary underline"
                to={"/azienda/ordini/" + id}
              >
                {d.nomi.get(id) || "Apri commessa"}
              </Link>
              <span>
                {l.ore.toFixed(2)} h · Registrato{" "}
                {l.incompleto ? "da verificare" : euro(l.registrato / 100)} ·{" "}
                {l.scoperte ||
                l.incompleto ||
                d.costi.eccessi ||
                d.costi.impossibili ||
                d.costi.ripetute
                  ? "Verifica le ore"
                  : "Stima " +
                    euro(l.stimato / 100) +
                    " · Scarto " +
                    euro((l.stimato - l.registrato) / 100)}
              </span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
