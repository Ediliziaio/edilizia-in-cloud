/**
 * Le distinte viste dal lato del fornitore (07/12/2026).
 *
 * «Quanto ho pagato a CANDIANI quest'anno in Ri.Ba.?» e «dov'è finita la
 * fattura 838?» sono le due domande che arrivano per telefono, e il registro —
 * che è ordinato per addebito della banca — non sapeva rispondere: si aprivano
 * le distinte una per una.
 *
 * Qui la riga è il FORNITORE, con quanto è uscito, in quante distinte e
 * l'ultima volta. Aperto un fornitore (o cercata una fattura) compaiono le
 * rate, ognuna con la distinta che l'ha portata via: da lì si torna nel
 * registro, sulla distinta giusta.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Landmark, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  nomeStrumento, quotaFornitore, ricercaUtile,
  type Fornitori, type FornitoreDistinte,
} from "@/lib/finance/registroDistinte";

// `distinte_fornitori` è del 07/12/2026 e nei tipi generati non c'è.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export function DistinteFornitori({ companyId, dal, al, strumento, onApriDistinta }: {
  companyId: string | null | undefined;
  dal: string | null;
  al: string | null;
  strumento: "tutti" | "riba" | "rid";
  /** Torna nel registro, sulla distinta che ha portato via questa rata. */
  onApriDistinta: (movimentoId: string) => void;
}) {
  const t = useT();
  const [cerca, setCerca] = useState("");
  const [aperto, setAperto] = useState<FornitoreDistinte | null>(null);

  // Una ricerca troppo corta non si manda: tornerebbe tutto. Il fornitore
  // aperto, invece, vale sempre.
  const testo = ricercaUtile(cerca) ? cerca.trim() : "";

  const dati = useQuery<Fornitori>({
    queryKey: ["distinte-fornitori", companyId, dal, al, strumento, testo, aperto?.supplier_id ?? null],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("distinte_fornitori", {
        p_company_id: companyId,
        p_dal: dal,
        p_al: al,
        p_strumento: strumento === "tutti" ? null : strumento,
        p_cerca: testo || null,
        p_fornitore: aperto?.supplier_id ?? null,
      });
      if (error) throw new Error(error.message);
      return data as Fornitori;
    },
  });

  const d = dati.data;
  const totale = Number(d?.totali?.totale ?? 0);

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={cerca}
          onChange={(e) => { setCerca(e.target.value); setAperto(null); }}
          placeholder={t("Cerca un fornitore, una fattura o un importo")}
          className="h-9 pl-9 text-sm"
        />
      </div>

      {aperto && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setAperto(null)}>
            {t("Tutti i fornitori")}
          </Button>
          <span className="font-medium">{aperto.fornitore}</span>
          <span className="text-muted-foreground">
            {t("{n} Ri.Ba. in {d} distinte · {importo}", {
              n: aperto.rate, d: aperto.distinte, importo: formatCurrency(aperto.totale),
            })}
          </span>
        </div>
      )}

      {dati.isLoading ? <Skeleton className="h-40 rounded-xl" />
        : dati.isError ? (
          <p role="alert" className="py-6 text-sm text-destructive">
            {t("Non riesco a leggere i pagamenti per fornitore.")}{" "}
            <Button variant="link" size="sm" onClick={() => void dati.refetch()}>{t("Riprova")}</Button>
          </p>
        ) : !d?.permesso ? (
          <p className="py-6 text-sm text-muted-foreground">{t("Per vedere quanto esce ai fornitori serve il permesso sui costi.")}</p>
        ) : (
          <>
            {/* Le righe: ci sono solo quando una scelta è stata fatta, perché
                senza scelta sarebbero tutte le rate dell'anno. */}
            {d.righe.length > 0 && (
              <ul className="divide-y rounded-xl border text-sm">
                {d.righe.map((r) => (
                  <li key={r.rata_id} className="flex items-center gap-3 px-3 py-2">
                    <span className="w-20 shrink-0 text-xs tabular-nums text-muted-foreground">
                      {r.scadenza ? formatDateIt(r.scadenza) : "—"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{r.fornitore ?? t("Senza fornitore")}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {r.numero_fattura ? t("Fattura {numero}", { numero: r.numero_fattura }) : t("Registrata a mano")}
                        {r.numero_rata ? ` · ${t("rata {n}", { n: r.numero_rata })}` : ""}
                        {r.commessa ? ` · ${r.commessa}` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 font-medium tabular-nums">{formatCurrency(r.importo)}</span>
                    <button
                      type="button"
                      onClick={() => onApriDistinta(r.movimento_id)}
                      className="inline-flex shrink-0 items-center gap-1 text-xs text-primary hover:underline"
                    >
                      <Landmark aria-hidden="true" className="h-3 w-3" />
                      {t("{strumento} del {data}", {
                        strumento: nomeStrumento(r.strumento),
                        data: formatDateIt(r.data_distinta),
                      })}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {/* L'elenco dei fornitori resta anche durante una ricerca: dice
                subito quanti fornitori tocca quello che si è scritto. */}
            {d.fornitori.length === 0 ? (
              <p className="py-6 text-sm text-muted-foreground">
                {testo ? t("Nessuna Ri.Ba. con questo testo in questo periodo.")
                       : t("Nessuna Ri.Ba. uscita in questo periodo.")}
              </p>
            ) : (
              <ul className="divide-y rounded-xl border text-sm">
                {d.fornitori.map((f) => (
                  <li key={f.supplier_id ?? f.fornitore}>
                    <button
                      type="button"
                      onClick={() => setAperto(aperto?.supplier_id === f.supplier_id ? null : f)}
                      aria-pressed={aperto?.supplier_id === f.supplier_id}
                      className={cn(
                        "flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-muted/50",
                        aperto?.supplier_id === f.supplier_id && "bg-muted/60",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{f.fornitore}</p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {t("{n} Ri.Ba. in {d} distinte", { n: f.rate, d: f.distinte })}
                          {f.ultima ? ` · ${t("ultima il {data}", { data: formatDateIt(f.ultima) })}` : ""}
                        </p>
                        {/* La barra non è decorazione: dice chi pesa, senza far
                            leggere dieci numeri uno accanto all'altro. */}
                        <div aria-hidden="true" className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-primary/50" style={{ width: `${quotaFornitore(f, totale)}%` }} />
                        </div>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">{formatCurrency(f.totale)}</span>
                      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {d.totali.rate > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("{fornitori} fornitori · {rate} Ri.Ba. · {distinte} distinte · {totale} in tutto", {
                  fornitori: d.totali.fornitori, rate: d.totali.rate,
                  distinte: d.totali.distinte, totale: formatCurrency(d.totali.totale),
                })}
              </p>
            )}
          </>
        )}
    </div>
  );
}
