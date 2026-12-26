/**
 * Il «Riepilogo per registri IVA», sopra i righi VP della liquidazione.
 *
 * È la prima pagina del foglio che l'azienda riceve dallo studio: quattro
 * registri, una riga per codice IVA, sei colonne. Un codice di reverse charge
 * o di autofattura compare in due registri — in acquisti e nel registro
 * vendite proiettato — con lo stesso imponibile e la stessa imposta: non è un
 * doppione, ed è scritto sotto la tabella perché nessuno lo prenda per tale.
 *
 * Denso per scelta: i numeri restano tutti in vista, le righe senza movimenti
 * in fondo e in grigio.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { FiscalQueryState } from "@/components/fatturazione/FiscalQueryState";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  leggiRiepilogoRegistri,
  rigaVuota,
  scartiDelDoppioPassaggio,
  type RegistroIvaRiepilogo,
  type ValoriRegistroIva,
} from "@/lib/contabilita/riepilogoRegistri";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

// La detraibilità riguarda gli acquisti, l'esigibilità differita le vendite:
// una colonna sempre a zero fa solo scorrere la riga più a destra.
const COLONNE: { k: keyof ValoriRegistroIva; nome: string; lato?: "acquisti" | "vendite" }[] = [
  { k: "imponibile", nome: "Imponibile" },
  { k: "imposta", nome: "Imposta" },
  { k: "imposta_detraibile", nome: "Detraibile", lato: "acquisti" },
  { k: "imposta_indetraibile", nome: "Indetraibile", lato: "acquisti" },
  { k: "imposta_differita", nome: "Differita", lato: "vendite" },
  // L'imposta in scissione dei pagamenti è dentro «Imposta» — la fattura si annota
  // per intero (DM 23/1/2015 art. 2 c. 2) — ma qui si legge a parte: sul foglio
  // dello studio non va confusa con l'imposta dovuta, che la versa il committente.
  { k: "imposta_split_payment", nome: "Split payment", lato: "vendite" },
  { k: "non_imponibile_esente", nome: "Non imp./esente" },
];

const zero = (v: number) => v === 0;

function Tabella({ reg }: { reg: RegistroIvaRiepilogo }) {
  const t = useT();
  // Lo studio elenca i codici in ordine di codice e tiene le righe vuote:
  // qui scendono in fondo, perché un mese senza movimenti non si legge prima
  // di uno con movimenti.
  const righe = useMemo(
    () => [...reg.righe].sort((a, b) => Number(rigaVuota(a)) - Number(rigaVuota(b))),
    [reg.righe],
  );
  const colonne = COLONNE.filter((c) => !c.lato || c.lato === reg.lato);
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="border-b text-muted-foreground">
          <th className="py-1 text-left font-medium">{t("Codice")}</th>
          {colonne.map((c) => (
            <th key={c.k} className="py-1 text-right font-medium">{t(c.nome)}</th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y">
        {righe.map((r) => (
          <tr key={r.codice} className={cn(rigaVuota(r) && "text-muted-foreground")}>
            <td className="py-1 font-mono" title={r.descrizione}>{r.codice}</td>
            {colonne.map((c) => (
              <td key={c.k} className={cn("py-1 text-right tabular-nums", zero(r[c.k]) && "text-muted-foreground")}>
                {zero(r[c.k]) ? "—" : formatCurrency(r[c.k])}
              </td>
            ))}
          </tr>
        ))}
        {righe.length === 0 && (
          <tr><td colSpan={colonne.length + 1} className="py-2 text-muted-foreground">{t("Nessun movimento nel periodo.")}</td></tr>
        )}
      </tbody>
      <tfoot>
        <tr className="border-t font-semibold">
          <td className="py-1">{t("Totale")}</td>
          {colonne.map((c) => (
            <td key={c.k} className="py-1 text-right tabular-nums">{formatCurrency(reg.totale[c.k])}</td>
          ))}
        </tr>
      </tfoot>
    </table>
  );
}

export function RiepilogoRegistriIva({ company, anno, periodo }: { company: string; anno: number; periodo: number }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const query = useQuery({
    queryKey: ["iva-riepilogo-registri", company, anno, periodo],
    enabled: !!company,
    queryFn: async () => {
      const { data, error } = await db.rpc("iva_riepilogo_registri", {
        p_company: company, p_anno: anno, p_periodo: periodo,
      });
      if (error) throw error;
      return leggiRiepilogoRegistri(data);
    },
  });
  const r = query.data;
  const registri = useMemo(() => r?.registri ?? [], [r?.registri]);
  const scarti = useMemo(() => scartiDelDoppioPassaggio(registri), [registri]);
  const acquisti = r?.totali_lato?.acquisti;
  const vendite = r?.totali_lato?.vendite;
  const daChiedere = useMemo(() => r?.documenti?.reverse_charge_da_chiedere ?? [], [r?.documenti]);

  if (query.isPending) return <p className="text-xs text-muted-foreground">{t("Riepilogo per registri…")}</p>;
  // Se la lettura fallisce si dice: sparendo sembrava un periodo senza registri.
  if (query.isError) return <FiscalQueryState loading={false} error onRetry={() => void query.refetch()} />;
  // Un periodo che non si può certificare non sparisce: i numeri restano in
  // vista e il motivo è scritto (P0-1 e P0-2 dell'audit del 30/11/2026).
  // Senza registri non c'è niente da mostrare: lì sì, il blocco non c'è.
  if (!r || (!r.calcolabile && registri.length === 0)) return null;

  return (
    <div className="rounded-md border bg-white">
      <button
        type="button"
        aria-expanded={aperto}
        onClick={() => setAperto((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left"
      >
        <span className="text-sm font-medium">{t("Riepilogo per registri IVA")}</span>
        {/* Compattato non vuol dire nascosto: i due totali restano in testa,
            e accanto, se i numeri non si possono certificare, lo dice. */}
        {!r.calcolabile && (
          <span className="rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-medium text-red-800">
            {t("da verificare")}
          </span>
        )}
        <span className="ml-auto flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
          {!!vendite && <span>{t("Vendite")} {formatCurrency(vendite.imposta)}</span>}
          {!!acquisti && <span>{t("Acquisti")} {formatCurrency(acquisti.imposta_detraibile)}</span>}
          <ChevronDown className={cn("h-4 w-4 transition-transform", aperto && "rotate-180")} />
        </span>
      </button>
      {aperto && (
        <div className="space-y-3 border-t px-3 py-2">
          {!r.calcolabile && !!r.motivo && (
            <p role="alert" className="rounded-md bg-red-50 px-2 py-1 text-xs text-red-800">
              {t("Questi numeri non si possono certificare:")} {r.motivo}
            </p>
          )}
          {daChiedere.length > 0 && (
            <p className="rounded-md bg-orange-50 px-2 py-1 text-xs text-orange-900">
              {t("Fatture in attesa dell’aliquota di integrazione:")}{" "}
              {daChiedere
                .map((d) => `n. ${d.numero ?? "—"} del ${d.data ?? "—"} (${formatCurrency(d.imponibile ?? 0)})`)
                .join(" · ")}
            </p>
          )}
          {registri.map((reg) => (
            <section key={reg.chiave}>
              <h4 className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{reg.nome}</h4>
              <Tabella reg={reg} />
            </section>
          ))}
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-muted-foreground">
                <th className="py-1 text-left font-medium" />
                <th className="py-1 text-right font-medium">{t("Imponibile")}</th>
                <th className="py-1 text-right font-medium">{t("Imposta")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {!!acquisti && (
                <tr className="font-semibold">
                  <td className="py-1">{t("Totale registri acquisti")}</td>
                  <td className="py-1 text-right tabular-nums">{formatCurrency(acquisti.imponibile)}</td>
                  <td className="py-1 text-right tabular-nums">{formatCurrency(acquisti.imposta)}</td>
                </tr>
              )}
              {!!vendite && (
                <tr className="font-semibold">
                  <td className="py-1">{t("Totale registri vendite")}</td>
                  <td className="py-1 text-right tabular-nums">{formatCurrency(vendite.imponibile)}</td>
                  <td className="py-1 text-right tabular-nums">{formatCurrency(vendite.imposta)}</td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="text-xs text-muted-foreground">
            {t("Il reverse charge e le autofatture intra CEE compaiono due volte, in acquisti e nel registro vendite: è l’IVA a debito e a credito dello stesso movimento, non un doppione.")}
          </p>
          {scarti.length > 0 && (
            <p role="alert" className="rounded-md bg-red-50 px-2 py-1 text-xs text-red-800">
              {t("Il doppio passaggio non torna:")} {scarti.join(" · ")}
            </p>
          )}
          {r.avvisi?.map((a) => (
            <p key={a} className="rounded-md bg-orange-50 px-2 py-1 text-xs text-orange-900">{a}</p>
          ))}
        </div>
      )}
    </div>
  );
}
