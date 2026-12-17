import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";

type Documento = {
  tipo: "sal" | "fattura";
  riferimento: string;
  numero: string | null;
  stato: string;
  percentuale: number | null;
  dettaglio: string;
};

type Props = {
  order: string;
  company: string;
  extra: string;
  fatture: boolean;
  apri: (area: "sal" | "fatture" | "cronoprogramma") => void;
};

export function SalExtra({ order, company, extra, fatture, apri }: Props) {
  const t = useT();
  const [mostra, setMostra] = useState(false);
  const dati = useQuery<Documento[]>({
    queryKey: ["sal-extra", company, order, extra, fatture],
    enabled: mostra,
    staleTime: 0,
    refetchInterval: mostra ? 10000 : false,
    queryFn: async () => {
      const rpc = supabase.rpc as unknown as (nome: "extra_sal_fatture", args: {
        p_company: string; p_order: string; p_extra: string; p_fatture: boolean;
      }) => Promise<{ data: Documento[] | null; error: unknown }>;
      const { data, error } = await rpc.call(supabase, "extra_sal_fatture", {
        p_company: company, p_order: order, p_extra: extra, p_fatture: fatture,
      });
      if (error) throw error;
      return data ?? [];
    },
  });
  return <details onToggle={e => setMostra(e.currentTarget.open)} className="mt-2 text-xs">
    <summary className="cursor-pointer font-medium">{fatture ? t("SAL e fatture") : t("SAL")}</summary>
    {dati.isError ? <p role="alert">{t("Documenti non disponibili.")} <Button size="sm" onClick={() => void dati.refetch()}>{t("Riprova")}</Button></p>
      : dati.isPending ? t("Verifico i documenti…")
      : dati.data.length ? <ul className="my-2 divide-y">{dati.data.map(v =>
        <li key={v.tipo + v.riferimento} className="flex flex-wrap items-center gap-2 py-1.5">
          <strong>{v.tipo === "sal" ? t("SAL") : t("Fattura")} {v.numero || t("senza numero")}</strong>
          <span className="rounded bg-muted px-1.5 py-0.5">{v.stato}</span>
          <span>{v.dettaglio}{v.percentuale != null && " · " + Number(v.percentuale).toLocaleString("it-IT") + "%"}</span>
        </li>)}</ul> : <p className="py-2">{t("Nessun documento collegato.")}</p>}
    {fatture && <p className="my-1 text-muted-foreground">{t("Le fatture di fase o SAL possono includere altri lavori. Le bozze sono ancora da emettere.")}</p>}
    <div className="flex flex-wrap gap-1">
      <Button size="sm" variant="outline" onClick={() => apri("sal")}>{t("Apri SAL")}</Button>
      {fatture && <Button size="sm" variant="outline" onClick={() => apri("fatture")}>{t("Fatture commessa")}</Button>}
      <Button size="sm" variant="outline" onClick={() => apri("cronoprogramma")}>{t("Cronoprogramma")}</Button>
    </div>
  </details>;
}
