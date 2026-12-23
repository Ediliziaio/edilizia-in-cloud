import { DistintaStipendi } from "./DistintaStipendi";
import { useState } from "react";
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
  solaLettura = true,
  commesse,
  company,
  anno,
  mese,
}: {
  solaLettura?: boolean;
  commesse: boolean;
  company: string;
  anno: number;
  mese: number;
}) {
  const da = iso(anno, mese, 1),
    a = iso(anno, mese + 1, 0),
    fine = iso(anno, mese + 3, 0);
  const [cerca, cercaNome] = useState("");
  const [filtro, seleziona] = useState("Tutti");
  const q = useQuery({
    queryKey: ["stipendi-mese", company, anno, mese, commesse],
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
          commesse
            ? []
            : readAllPages((i, j) =>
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
          !commesse ? [] : leggiCostiRapportini({ da, a }, signal),
          !commesse
            ? []
            : readAllPages((i, j) =>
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
          commesse
            ? { data: [], error: null }
            : db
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
      const { data: vincoli, error } = commesse
        ? {
            data: { occupati: [] as string[], gestiti: [] as string[] },
            error: null,
          }
        : await db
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
      const dipendenti = new Map(
        persone.map((p) => [
          p.id,
          [p.first_name, p.last_name].filter(Boolean).join(" "),
        ]),
      );
      const righe = commesse
        ? []
        : abbina(
            paghe,
            dipendenti,
            movimenti,
            new Set(occupati),
            new Set(gestiti),
            anno,
            mese,
          );
      return {
        movimenti: movimenti.filter((m) => !occupati.includes(m.id)),
        righe,
        dipendenti,
        costi,
        nomi,
        esclusi: ok.size - filtrati.length,
        ultima: ultima.data[0]?.booking_date,
      };
    },
  });
  const d = q.data;
  const sc = useQuery({
    queryKey: [
      "paghe-scadenze",
      company,
      anno,
      mese,
      d?.righe.map((r) => r.h.scadenza_id),
    ],
    enabled: !!d && !commesse,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const ids = [
        ...new Set(
          (d?.righe ?? []).flatMap((r) =>
            r.h.scadenza_id ? [r.h.scadenza_id] : [],
          ),
        ),
      ];
      const result = new Map<
        string,
        {
          status: string;
          due_date: string | null;
          amount: number;
          paid_amount: number | null;
        }
      >();
      for (let i = 0; i < ids.length; i += 80) {
        const { data, error } = await db
          .from("scadenze")
          .select("id,status,due_date,amount,paid_amount")
          .eq("company_id", company)
          .in("id", ids.slice(i, i + 80))
          .abortSignal(signal);
        if (error) throw error;
        for (const row of data) result.set(row.id, row);
      }
      return result;
    },
  });
  const multipli = new Set<string>(),
    visti = new Set<string>();
  for (const { h } of d?.righe ?? []) {
    if (visti.has(h.employee_id)) multipli.add(h.employee_id);
    visti.add(h.employee_id);
  }
  const elenco = (d?.righe ?? []).map((r) => {
    const scad = r.h.scadenza_id ? sc.data?.get(r.h.scadenza_id) : null;
    const anomalia =
      multipli.has(r.h.employee_id) ||
      !r.h.scadenza_id ||
      !scad ||
      r.h.netto == null ||
      scad.amount !== r.h.netto ||
      !scad.due_date ||
      scad.status === "annullata" ||
      (r.h.stato === "pagato" && scad.status !== "pagata") ||
      Number(scad.paid_amount) < 0 ||
      (scad.status === "pagata") !==
        (scad.amount === Number(scad.paid_amount)) ||
      Number(scad.paid_amount) > scad.amount;
    const parziale =
      !!scad &&
      Number(scad.paid_amount) > 0 &&
      Number(scad.paid_amount) < scad.amount;
    const gruppo =
      parziale && !anomalia
        ? "Parziali"
        : anomalia
          ? "Scadenza da verificare"
          : r.unico
            ? "Proposte"
            : scad?.status === "pagata"
              ? "Pagati"
              : r.gestito
                ? "Collegati con saldo aperto"
                : "Da controllare";
    return { ...r, gruppo, anomalia, unico: parziale ? null : r.unico };
  });
  const visibili = elenco
    .filter(
      (r) =>
        (filtro === "Tutti" || r.gruppo === filtro) &&
        r.nome.toLowerCase().includes(cerca.trim().toLowerCase()),
    )
    .sort((a, b) => a.nome.localeCompare(b.nome, "it"));
  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div className="flex items-center justify-between">
        <strong>
          {commesse ? "Manodopera per commessa" : "Riconciliazione stipendi"}
        </strong>
        <button
          type="button"
          className="text-primary"
          disabled={q.isFetching}
          onClick={() => {
            void q.refetch();
            if (!commesse && d) void sc.refetch();
          }}
        >
          Aggiorna controlli
        </button>
      </div>
      {q.isError ? (
        <p role="alert">
          {commesse
            ? "Verifica l’accesso a paghe e rapportini."
            : "Verifica l’accesso a paghe e banca."}
        </p>
      ) : !d ? (
        <p>
          {commesse ? "Controllo delle presenze…" : "Confronto con la banca…"}
        </p>
      ) : (
        <>
          {!commesse ? (
            <>
              {" "}
              <p>
                Ultimo movimento disponibile ·{" "}
                {d.ultima ? d.ultima.split("-").reverse().join("/") : "nessuno"}
                . Ricerca nel mese e nei due successivi. Le proposte richiedono
                conferma in Tesoreria.
              </p>
              {(!d.ultima || d.ultima < da) && (
                <p className="text-orange-800">
                  Mancano movimenti bancari per il periodo. Lo stato degli
                  stipendi resta da verificare.
                </p>
              )}
              {sc.isError && (
                <p role="alert">
                  Scadenze non disponibili. Aggiorna i controlli prima di
                  procedere.
                </p>
              )}
              {sc.isSuccess && (
                <DistintaStipendi
                  company={company}
                  anno={anno}
                  mese={mese}
                  solaLettura={solaLettura}
                  movimenti={d.movimenti}
                  paghe={elenco.map((r) => ({
                    nome: r.nome,
                    h: r.h,
                    disponibile:
                      !r.gestito &&
                      !r.anomalia &&
                      !r.unico &&
                      r.gruppo !== "Parziali" &&
                      sc.data.get(r.h.scadenza_id ?? "")?.status ===
                        "da_pagare",
                  }))}
                />
              )}
              <div className="flex flex-wrap gap-2 items-center">
                <input
                  type="search"
                  aria-label="Cerca dipendente"
                  placeholder="Cerca dipendente"
                  value={cerca}
                  onChange={(e) => cercaNome(e.target.value)}
                  className="min-w-0 rounded-lg border px-3 py-2"
                />
                {[
                  "Tutti",
                  "Scadenza da verificare",
                  "Da controllare",
                  "Parziali",
                  "Proposte",
                  "Collegati con saldo aperto",
                  "Pagati",
                ].map((g) => (
                  <button
                    type="button"
                    key={g}
                    aria-pressed={g === filtro}
                    onClick={() => seleziona(g)}
                    className="rounded-lg border px-3 py-2 aria-pressed:bg-orange-50 dark:aria-pressed:bg-orange-500/15 aria-pressed:text-orange-700 dark:aria-pressed:text-orange-300"
                  >
                    {g} ·{" "}
                    {sc.isLoading || sc.isError
                      ? "—"
                      : elenco.filter((r) => g === "Tutti" || r.gruppo === g)
                          .length}
                  </button>
                ))}
              </div>
              <div className="overflow-auto max-h-[50vh] rounded-lg border">
                <table className="w-full text-left tabular-nums [&_td]:p-2 [&_th]:p-2">
                  <thead className="sticky top-0 bg-muted text-xs">
                    <tr>
                      <th>Dipendente</th>
                      <th className="text-right">Netto</th>
                      <th>Scadenza</th>
                      <th className="text-right">Pagato</th>
                      <th className="text-right">Residuo</th>
                      <th>Banca</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!visibili.length && (
                      <tr>
                        <td colSpan={6}>
                          Nessun cedolino{" "}
                          {elenco.length ? "con questi filtri" : "nel mese"}.{" "}
                          {elenco.length > 0 && (
                            <button
                              type="button"
                              className="text-primary"
                              onClick={() => {
                                cercaNome("");
                                seleziona("Tutti");
                              }}
                            >
                              Azzera filtri
                            </button>
                          )}
                        </td>
                      </tr>
                    )}
                    {visibili.map((r) => {
                      const x = r.h.scadenza_id
                        ? sc.data?.get(r.h.scadenza_id)
                        : null;
                      return (
                        <tr key={r.h.id} className="border-t">
                          <td>{r.nome || "Da verificare"}</td>
                          <td className="text-right">
                            {r.h.netto == null ? "—" : euro(r.h.netto)}
                          </td>
                          <td>
                            {!r.h.scadenza_id ? (
                              "Mancante"
                            ) : x ? (
                              <>
                                {x.due_date?.split("-").reverse().join("/") ??
                                  "Senza data"}
                                <div className="text-xs">
                                  {x.status.replaceAll("_", " ")}
                                  {x.amount !== r.h.netto
                                    ? " · Importo " + euro(x.amount)
                                    : ""}
                                </div>
                              </>
                            ) : sc.isLoading ? (
                              "…"
                            ) : (
                              "Non disponibile"
                            )}
                          </td>
                          <td className="text-right">
                            {x ? euro(x.paid_amount ?? 0) : "—"}
                          </td>
                          <td className="text-right">
                            {x ? euro(x.amount - (x.paid_amount ?? 0)) : "—"}
                          </td>
                          <td>
                            {" "}
                            {sc.isLoading ? (
                              "…"
                            ) : sc.isError ? (
                              "Controllo sospeso"
                            ) : r.anomalia ? (
                              <span className="text-amber-800">
                                {multipli.has(r.h.employee_id)
                                  ? "Più cedolini · verifica mensilità aggiuntive e TFR"
                                  : "Verifica scadenza"}
                              </span>
                            ) : r.gruppo === "Parziali" ? (
                              "Pagamento parziale · verifica saldo"
                            ) : r.unico ? (
                              <Link
                                className="text-primary underline"
                                to={
                                  "/azienda/tesoreria?tab=transazioni&movimento=" +
                                  r.unico.id
                                }
                              >
                                Verifica e collega · {r.unico.booking_date}
                              </Link>
                            ) : r.gruppo === "Pagati" ? (
                              "Saldo registrato"
                            ) : r.gruppo === "Collegati con saldo aperto" ? (
                              "Verifica saldo in Tesoreria"
                            ) : (
                              r.stato
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <>
              <p>
                Confronto sulle presenze approvate. Il costo stimato dai
                cedolini non si somma al costo registrato.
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
                {d.costi.impossibili} · Rapportini esclusi · {d.esclusi} ·
                Presenze identiche da verificare · {d.costi.ripetute} · Dati
                incompleti · {d.costi.mancanti}
              </p>
              {d.costi.multipli > 0 && (
                <p role="alert">
                  Persone con più cedolini · {d.costi.multipli}. Verifica le
                  competenze prima del riparto.
                </p>
              )}
              {d.costi.scoperti.length > 0 && (
                <div className="rounded-lg bg-amber-50 p-3 text-amber-950">
                  <strong>
                    Ore da attribuire o giustificare · {d.costi.scoperti.length}{" "}
                    persone
                  </strong>
                  <p>
                    Confronta le ore del cedolino con presenze approvate,
                    assenze e attività interne.
                  </p>
                  <ul className="max-h-40 overflow-auto">
                    {d.costi.scoperti.map((x) => (
                      <li className="flex justify-between py-1" key={x.id}>
                        <span>
                          {d.dipendenti.get(x.id) || "Persona da verificare"}
                        </span>
                        <b>
                          {x.ore.toLocaleString("it-IT", {
                            maximumFractionDigits: 2,
                          })}{" "}
                          h
                        </b>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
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
                    {l.incompleto || l.anomalia
                      ? "da verificare"
                      : euro(l.registrato / 100)}{" "}
                    ·{" "}
                    {l.scoperte || l.incompleto || l.anomalia
                      ? "Verifica le ore"
                      : "Stima " +
                        euro(l.stimato / 100) +
                        " · Scarto " +
                        euro((l.stimato - l.registrato) / 100)}
                  </span>
                </div>
              ))}
            </>
          )}{" "}
        </>
      )}
    </section>
  );
}
