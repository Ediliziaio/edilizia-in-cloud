import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/personale/readAllPages";
import { formatCurrency } from "@/lib/formatters";
export function StoricoPaghe({
  company,
  anno,
  mese,
}: {
  company: string;
  anno: number;
  mese: number;
}) {
  const q = useQuery({
    queryKey: ["storico-paghe", company, anno, mese],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const mesi = Array.from(
        { length: 6 },
        (_, i) => new Date(Date.UTC(anno, mese - 1 - i, 1)),
      );
      const dati = await readAllPages((i, j) =>
        supabase
          .from("hr_cedolini")
          .select("anno,mese,netto,lordo,contributi_datore,stato")
          .eq("company_id", company)
          .in("stato", ["emesso", "pagato"])
          .or(
            mesi
              .map(
                (d) =>
                  "and(anno.eq." +
                  d.getUTCFullYear() +
                  ",mese.eq." +
                  (d.getUTCMonth() + 1) +
                  ")",
              )
              .join(","),
          )
          .order("id")
          .range(i, j)
          .abortSignal(signal),
      );
      return mesi.map((d) => {
        const m = d.getUTCMonth() + 1,
          a = d.getUTCFullYear(),
          rows = dati.filter((x) => x.anno === a && x.mese === m);
        const sum = (k: "netto" | "lordo" | "contributi_datore") =>
          !rows.length || rows.some((x) => x[k] == null)
            ? "—"
            : formatCurrency(
                rows.reduce((s, x) => s + Math.round(Number(x[k]) * 100), 0) /
                  100,
              );
        return [
          m + "/" + a,
          rows.length,
          sum("netto"),
          sum("lordo"),
          sum("contributi_datore"),
          rows.filter((x) => x.stato === "pagato").length,
        ];
      });
    },
  });
  return (
    <section className="overflow-auto">
      <h3 className="font-semibold">
        Ultimi sei mesi · cedolini emessi e pagati
      </h3>
      <p>
        Il trattino indica dati assenti o incompleti. Lo stato del cedolino va
        confrontato con la banca.
      </p>
      {q.isError ? (
        <p role="alert">Storico non disponibile</p>
      ) : !q.data ? (
        <p>Caricamento…</p>
      ) : (
        <table className="w-full text-right tabular-nums [&_td]:p-2 [&_th]:p-2">
          <thead className="bg-muted">
            <tr>
              {[
                "Mese",
                "Cedolini",
                "Netto",
                "Lordo",
                "Contributi azienda",
                "Pagati",
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {q.data.map((row) => (
              <tr key={row[0]}>
                {row.map((v, i) => (
                  <td key={i}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
