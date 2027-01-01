import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ArrowUpRight, ChartNoAxesCombined, Clock, ShoppingCart, Warehouse } from "lucide-react";
import { righeMagazzino } from "@/lib/magazzino/righeMagazzino";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";

export function OperativitaMateriali({ azienda, ordine, apriConto }: {
  azienda: string; ordine: string; apriConto?: () => void;
}) {
  const t = useT();
  const oggi = format(new Date(), "yyyy-MM-dd");
  const dati = useQuery({
    queryKey: ["warehouse", "operativita-materiali", azienda, ordine, oggi],
    staleTime: 30000,
    queryFn: async () => {
      // Lo stato deriva da ordini e bolle. Leggiamo solo il conteggio esatto, anche oltre la prima pagina.
      const base = () => righeMagazzino(azienda, "id", true).eq("order_id", ordine).limit(1);
      const risultati = await Promise.all([
        base().eq("status", "da_ordinare"),
        base().not("status", "in", '("in_magazzino","in_cantiere","installato")')
          .or(`expected_date.lt.${oggi},and(expected_date.is.null,work_start_date.lt.${oggi})`),
      ]);
      return risultati.map(({ count, error }) => {
        if (error || count == null) throw error ?? new Error("Conteggio non disponibile");
        return count;
      });
    },
  });
  const azioni = [
    { nome: t("Da ordinare"), icona: ShoppingCart, stato: "da_ordinare", rapido: "all" },
    { nome: t("In ritardo"), icona: Clock, stato: "all", rapido: "overdue" },
    { nome: t("Magazzino"), icona: Warehouse, stato: "all", rapido: "all" },
  ];
  return <section aria-label={t("Materiali")} className="space-y-1 print:hidden">
    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {azioni.map(({ nome, icona: Icona, stato, rapido }, i) => (
        <Button key={nome} asChild variant="outline" className="h-auto min-h-11 justify-start gap-2 whitespace-normal px-3 py-2 text-left text-xs">
          <Link aria-label={i < 2 && dati.isSuccess ? nome + " " + dati.data[i] : nome} to={"/azienda/magazzino?" + new URLSearchParams({ ordine, stato, rapido })}>
            <Icona aria-hidden="true" />{nome}
            {i < 2 ? <strong className="ml-auto tabular-nums">{dati.isError ? "—" : dati.data?.[i] ?? "…"}</strong> : <ArrowUpRight aria-hidden="true" className="ml-auto" />}
          </Link>
        </Button>
      ))}
      {apriConto && <Button type="button" variant="outline" className="h-auto min-h-11 justify-start gap-2 whitespace-normal px-3 py-2 text-left text-xs" onClick={apriConto}>
        <ChartNoAxesCombined aria-hidden="true" />{t("Marginalità")}
      </Button>}
    </div>
    {dati.isError && <p role="alert" className="text-sm">{t("Elenco non disponibile")} <Button variant="link" onClick={() => void dati.refetch()}>{t("Riprova")}</Button></p>}
  </section>;
}
