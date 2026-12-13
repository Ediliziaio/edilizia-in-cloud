import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { RigaFabbisogno } from "@/lib/acquisti/fabbisogno";
import { ripartiScorta, stessoConsumabile } from "@/lib/acquisti/scortaCondivisa";

const fmt = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 6 }).format;

export function ScortaCondivisa({ azienda, righe }: { azienda: string; righe: RigaFabbisogno[] }) {
  const t = useT();
  const [aperto, apri] = useState(false);
  const [id, scegli] = useState("");
  const nome = righe[0]?.name.trim();
  const compatibili = stessoConsumabile(righe);
  const query = useQuery({
    queryKey: ["warehouse", "scorta-condivisa", azienda, nome],
    enabled: aperto && compatibili,
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("warehouse_stock")
        .select("id, internal_code, name, quantity_available, unita_misura, min_stock_level, deposito:warehouses!warehouse_stock_warehouse_id_fkey!inner(name, company_id, is_active, linked_order_id)")
        .eq("company_id", azienda).eq("tracking_mode", "fungible")
        .eq("deposito.company_id", azienda).eq("deposito.is_active", true).is("deposito.linked_order_id", null)
        .ilike("name", nome.replace(/[\\%_]/g, "\\$&")).order("id").limit(101);
      if (error || data.length > 100) throw new Error("Controlla i depositi disponibili");
      return data;
    },
  });
  const stock = query.data?.find(s => s.id === id);
  const piano = stock && ripartiScorta(righe, stock);
  return <Dialog open={aperto} onOpenChange={v => { apri(v); scegli(""); }}>
    <DialogTrigger asChild><Button variant="outline" size="sm">{t("Simula ripartizione")}</Button></DialogTrigger>
    <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{t("Consumabili condivisi")}</DialogTitle>
        <DialogDescription>{t("Seleziona lo stesso materiale per più commesse. La simulazione usa le quantità ancora scoperte in ordine di utilizzo e preserva la scorta minima.")}</DialogDescription>
      </DialogHeader>
      {!compatibili ? <p>{t("Seleziona un solo articolo con le stesse specifiche. Escludi manodopera, serramenti e prodotti su misura.")}</p>
        : query.isFetching ? <p>{t("Controllo disponibilità…")}</p>
        : query.isError ? <p role="alert">{t("Disponibilità non verificata. Riapri la simulazione per riprovare.")}</p>
        : !query.data?.length ? <p>{t("Nessuna scorta condivisa con questo nome nei depositi accessibili.")}</p>
        : <>
          <label className="grid gap-2 text-sm font-medium">{nome} · {t("Scegli una scorta compatibile")}
            <select className="w-full min-w-0 rounded-md border bg-background p-2" value={id} onChange={e => scegli(e.target.value)}>
              <option value="">{t("Scegli il deposito")}</option>
              {query.data.map(s => <option key={s.id} value={s.id}>{s.deposito.name} · {s.internal_code || s.id.slice(0,8)} · {s.quantity_available == null ? "—" : fmt(s.quantity_available)} {s.unita_misura}</option>)}
            </select>
          </label>
          {stock && (piano ? <div className="space-y-3 text-sm">
            <p>{t("Disponibile")} {fmt(stock.quantity_available!)} · {t("Scorta minima")} {fmt(stock.min_stock_level)} {stock.unita_misura}</p>
            <table className="w-full text-right tabular-nums"><thead><tr>
              <th className="text-left">{t("Commessa")}</th><th>{t("Serve")}</th><th>{t("Da scorta")}</th><th>{t("Manca")}</th>
            </tr></thead><tbody>{piano.quote.map(({r, assegnabile, manca}) => <tr key={r.order_item_id} className="border-t">
              <td className="py-2 text-left">{r.commessa || "—"}<small className="block text-muted-foreground">{r.data_serve?.split("-").reverse().join("/") || t("Senza data")}</small></td>
              <td>{fmt(r.residuo)}</td><td>{fmt(assegnabile)}</td><td>{fmt(manca)}</td>
            </tr>)}</tbody></table>
            <div className="rounded-md bg-muted p-3">
              <strong>{t("Da coprire")} {fmt(piano.totale)} {stock.unita_misura}</strong>
              <p>{t("Commesse")} {fmt(piano.scoperto)} · {t("Reintegro scorta minima")} {fmt(piano.reintegro)}</p>
            </div>
            <p className="text-muted-foreground">{t("Solo simulazione. Prima di ordinare, verifica gli arrivi generici e gli altri depositi. Prenota le quote nelle commesse per ridurre le bozze da creare.")}</p>
          </div> : <p role="alert">{t("Verifica le unità, le quantità e i dati tecnici prima di ripartire il materiale.")}</p>)}
        </>}
    </DialogContent>
  </Dialog>;
}
