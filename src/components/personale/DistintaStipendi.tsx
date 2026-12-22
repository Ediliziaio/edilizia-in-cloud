import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency as euro } from "@/lib/formatters";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import {
  leggiDistinta,
  verificaDistinta,
  type RigaDistinta,
  type Candidato,
} from "@/lib/paghe/distintaStipendi";
import type { Movimento } from "@/lib/paghe/controlloStipendi";
export function DistintaStipendi({
  company,
  anno,
  mese,
  paghe,
  movimenti,
  solaLettura,
}: {
  company: string;
  anno: number;
  mese: number;
  paghe: Candidato[];
  movimenti: Movimento[];
  solaLettura: boolean;
}) {
  const periodo = anno + "-" + String(mese).padStart(2, "0");
  const [rows, set] = useState<RigaDistinta[]>([]),
    [tx, choose] = useState(""),
    [msg, info] = useState(""),
    [busy, wait] = useState(false),
    [open, show] = useState(false);
  const client = useQueryClient();
  const v = verificaDistinta(rows, paghe, movimenti);
  const valido = v.pronta && v.movimenti.some((m) => m.id === tx);
  async function importa(file: File) {
    wait(true);
    set([]);
    choose("");
    info("");
    try {
      if (file.size > 500000)
        throw new Error("CSV troppo grande (massimo 500 KB).");
      set(leggiDistinta(await file.text(), periodo));
    } catch (e) {
      info(e instanceof Error ? e.message : "File non leggibile");
    } finally {
      wait(false);
    }
  }
  async function collega() {
    if (!valido || busy || solaLettura) return;
    wait(true);
    info("");
    try {
      const { error, data } = await supabase.rpc(
        "paghe_collega_distinta" as never,
        {
          p_company: company,
          p_anno: anno,
          p_mese: mese,
          p_tx: tx,
          p_quote: v.righe.map(({ id, cent, persona }) => ({
            id,
            cent,
            persona,
          })),
        } as never,
      );
      if (error || data !== rows.length) throw new Error();
      set([]);
      choose("");
      info(
        rows.length + " cedolini collegati. Scadenze e pagamenti invariati.",
      );
    } catch {
      choose("");
      info(
        "Esito da controllare in Tesoreria. Verifica i collegamenti prima di riprovare.",
      );
    } finally {
      wait(false);
      void refreshFinancialQueries(client);
    }
  }
  return (
    <div className="rounded-lg border bg-slate-50 p-3 text-slate-900">
      <button
        type="button"
        className="font-semibold text-primary"
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        {open ? "Nascondi distinta" : "Verifica bonifico cumulativo"}
      </button>
      {open && (
        <fieldset disabled={busy} className="space-y-2 pt-2 min-w-0">
          <p>
            Carica la distinta bancaria del periodo {periodo}. Il CSV resta nel
            browser. Sono ammessi solo netti interi per singolo beneficiario,
            senza commissioni.
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              className="text-primary underline"
              download={"distinta-" + periodo + ".csv"}
              href={
                "data:text/csv;charset=utf-8," +
                encodeURIComponent(
                  "Beneficiario;Importo;Periodo\r\nMario Rossi;1200,00;" +
                    periodo +
                    "\r\nAnna Bianchi;1300,00;" +
                    periodo +
                    "\r\n",
                )
              }
            >
              Modello CSV di esempio
            </a>
            <input
              aria-label="Distinta stipendi CSV"
              type="file"
              accept=".csv,text/csv"
              className="max-w-full"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void importa(f);
              }}
            />
          </div>
          {msg && <p role="status">{msg}</p>}
          {rows.length > 0 && (
            <>
              <b>
                {rows.length} beneficiari · {euro(v.totale / 100)} ·{" "}
                {v.righe.filter((r) => r.motivo).length} da verificare
              </b>
              <ul className="max-h-44 overflow-auto divide-y">
                {v.righe.map((r, i) => (
                  <li
                    className="flex flex-wrap justify-between gap-2 py-1"
                    key={i}
                  >
                    <span>
                      {r.nome} · {euro(r.cent / 100)}
                    </span>
                    <span
                      className={r.motivo ? "text-amber-900" : "text-green-800"}
                    >
                      {r.motivo || "Netto coerente"}
                    </span>
                  </li>
                ))}
              </ul>
              {!v.movimenti.length ? (
                <p>
                  Nessun addebito libero di pari importo. Controlla estratto
                  conto e commissioni.
                </p>
              ) : (
                <fieldset>
                  <legend>
                    Scegli l’addebito solo dopo aver verificato data,
                    riferimento e causale
                  </legend>
                  {v.movimenti.map((m) => (
                    <label key={m.id} className="block p-1">
                      <input
                        type="radio"
                        name="addebito"
                        checked={tx === m.id}
                        onChange={() => choose(m.id)}
                      />{" "}
                      {m.booking_date} · {m.reference} · {m.description} ·{" "}
                      {euro(m.amount)}
                    </label>
                  ))}
                </fieldset>
              )}
              <p>
                {solaLettura
                  ? "Simulazione in sola lettura."
                  : "La conferma collega i cedolini al movimento in Tesoreria. Non registra pagamenti e non chiude scadenze."}
              </p>
              {!solaLettura && (
                <button
                  type="button"
                  disabled={!valido}
                  className="rounded bg-primary text-primary-foreground px-3 py-2 disabled:opacity-50"
                  onClick={() => void collega()}
                >
                  Conferma {rows.length} collegamenti
                </button>
              )}
              <button
                type="button"
                className="px-3"
                onClick={() => {
                  set([]);
                  choose("");
                }}
              >
                Rimuovi anteprima
              </button>
            </>
          )}
        </fieldset>
      )}
    </div>
  );
}
