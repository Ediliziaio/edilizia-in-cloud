import { UniformSelect } from "@/components/ui/uniform-select";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { RigaFabbisogno } from "@/lib/acquisti/fabbisogno";
import { simulaDepositi, stessoConsumabile } from "@/lib/acquisti/scortaCondivisa";

const fmt = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 6 }).format;

export function ScortaCondivisa({ azienda, righe }: { azienda: string; righe: RigaFabbisogno[] }) {
  const t = useT();
  const [aperto, apri] = useState(false);
  const [id, scegli] = useState("");
  const [altri, includi] = useState<string[]>([]);
  const [cantieri, confronta] = useState<string[]>([]);
  const nome = righe[0]?.name.trim();
  const compatibili = stessoConsumabile(righe);
  const query = useQuery({
    queryKey: ["warehouse", "scorta-condivisa", azienda, nome],
    enabled: aperto && compatibili,
    staleTime: 0,
    queryFn: async () => {
      const data = await readAllOrderRows((da, a) => supabase.from("warehouse_stock")
        .select("id, internal_code, name, quantity_available, unita_misura, min_stock_level, deposito:warehouses!warehouse_stock_warehouse_id_fkey!inner(name, company_id, is_active, linked_order_id)")
        .eq("company_id", azienda).eq("tracking_mode", "fungible")
        .eq("deposito.company_id", azienda).eq("deposito.is_active", true)
        .ilike("name", nome.replace(/[\\%_]/g, "\\$&")).order("id").range(da, a));
      if (new Set(data.map(s => s.id)).size !== data.length) throw new Error("Controlla i depositi disponibili");
      return data;
    },
  });
  const depositi = query.data?.filter(s => !s.deposito.linked_order_id) ?? [];
  const esterni = query.data?.filter(s => s.deposito.linked_order_id
    && !righe.some(r => r.order_id === s.deposito.linked_order_id)) ?? [];
  const stock = depositi.find(s => s.id === id);
  const selezione = stock ? [stock, ...depositi.filter(s => altri.includes(s.id))] : [];
  const piano = selezione.length === altri.length + 1 && simulaDepositi(righe, selezione);
  const fonti = esterni.filter(s => cantieri.includes(s.id));
  const alternativa = piano && fonti.length > 0 && simulaDepositi(righe, [...selezione, ...fonti]);
  const perId = new Map(selezione.map(s => [s.id, s]));
  return <Dialog open={aperto} onOpenChange={v => { apri(v); scegli(""); includi([]); confronta([]); }}>
    <DialogTrigger asChild><Button variant="outline" size="sm">{t("Simula ripartizione")}</Button></DialogTrigger>
    <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{t("Consumabili condivisi")}</DialogTitle>
        <DialogDescription>{t("Seleziona lo stesso materiale per più commesse. La simulazione usa le quantità ancora scoperte in ordine di utilizzo e preserva la scorta minima.")}</DialogDescription>
      </DialogHeader>
      {!compatibili ? <p>{t("Seleziona un solo articolo con le stesse specifiche. Escludi manodopera, serramenti e prodotti su misura.")}</p>
        : query.isFetching ? <p>{t("Controllo disponibilità…")}</p>
        : query.isError ? <p role="alert">{t("Disponibilità non verificata. Riapri la simulazione per riprovare.")}</p>
        : !depositi.length ? <p>{t("Nessuna scorta condivisa con questo nome nei depositi accessibili.")}</p>
        : <>
          <label className="grid gap-2 text-sm font-medium">{nome} · {t("Scegli una scorta compatibile")}
            <UniformSelect className="w-full min-w-0 rounded-md border bg-background p-2" value={id} onChange={e => { scegli(e.target.value); includi([]); confronta([]); }}>
              <option value="">{t("Scegli il deposito")}</option>
              {depositi.map(s => <option key={s.id} value={s.id}>{s.deposito.name} · {s.internal_code || s.id.slice(0,8)} · {s.quantity_available == null ? "—" : fmt(s.quantity_available)} {s.unita_misura}</option>)}
            </UniformSelect>
          </label>
          {stock && depositi.length > 1 && <fieldset className="space-y-2 rounded-lg border p-3 text-sm">
            <legend className="px-1 font-medium">{t("Altri depositi")}</legend>
            {depositi.filter(s => s.id !== id).map(s => (
              <label key={s.id} className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={altri.includes(s.id)}
                  onChange={e => includi(e.target.checked ? [...altri, s.id] : altri.filter(x => x !== s.id))} />
                <span>{s.deposito.name} · {s.internal_code || s.id.slice(0,8)}
                  <small className="block text-muted-foreground">{t("Disponibile")} {s.quantity_available == null ? "—" : fmt(s.quantity_available)} {s.unita_misura} · {t("Scorta minima")} {fmt(s.min_stock_level)}</small>
                </span>
              </label>
            ))}
          </fieldset>}
          {stock && (piano ? <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-3">
              <p>{t("Quantità residua")}<strong className="block text-lg">{fmt(piano.scoperto + piano.disponibile - piano.eccedente)} {stock.unita_misura}</strong></p>
              <p>{t("Da scorta")}<strong className="block text-lg">{fmt(piano.disponibile - piano.eccedente)} {stock.unita_misura}</strong></p>
            </div>
            <p>{stock.deposito.name} · {t("Disponibile")} {fmt(stock.quantity_available!)} · {t("Scorta minima")} {fmt(stock.min_stock_level)} {stock.unita_misura}</p>
            <table className="w-full text-right tabular-nums"><thead><tr>
              <th className="text-left">{t("Commessa")}</th><th>{t("Serve")}</th><th>{t("Da scorta")}</th><th>{t("Manca")}</th>
            </tr></thead><tbody>{piano.quote.map(({r, assegnabile, manca, prelievi}) => <tr key={r.order_item_id} className="border-t">
              <td className="py-2 text-left">{r.commessa || "—"}<small className="block text-muted-foreground">{r.data_serve?.split("-").reverse().join("/") || t("Senza data")}</small></td>
              <td>{fmt(r.residuo)}</td><td>{fmt(assegnabile)}{selezione.length > 1 && prelievi.map(x => <small key={x.id} className="block text-muted-foreground">{perId.get(x.id)?.deposito.name} · {fmt(x.quantita)}</small>)}</td><td>{fmt(manca)}</td>
            </tr>)}</tbody></table>
            <div className="rounded-md bg-muted p-3">
              <strong>{t("Da coprire")} {fmt(piano.totale)} {stock.unita_misura}</strong>
              <p>{t("Commesse")} {fmt(piano.scoperto)} · {t("Reintegro scorta minima")} {fmt(piano.reintegro)}</p>
            </div>
            {esterni.length > 0 && piano.scoperto > 0 && <fieldset className="space-y-2 rounded-lg border p-3">
              <legend className="px-1 font-medium">{t("Cantiere")} · {t("Da confermare")}</legend>
              {esterni.map(s => <label key={s.id} className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={cantieri.includes(s.id)}
                  onChange={e => confronta(e.target.checked ? [...cantieri, s.id] : cantieri.filter(x => x !== s.id))} />
                <span>{s.deposito.name} · {s.internal_code || s.id.slice(0,8)}
                  <small className="block text-muted-foreground">{t("Disponibile")} {s.quantity_available == null ? "—" : fmt(s.quantity_available)} {s.unita_misura} · {t("Scorta minima")} {fmt(s.min_stock_level)}</small>
                </span>
              </label>)}
              {fonti.length > 0 && (alternativa ?
                <p className="rounded-md bg-amber-50 p-2 text-amber-950">{t("Verifica se puoi trasferire {quota} da altri cantieri. Dopo il trasferimento resterebbero da acquistare {residuo}.", {
                  quota: fmt(piano.scoperto - alternativa.scoperto) + " " + stock.unita_misura,
                  residuo: fmt(alternativa.scoperto + piano.reintegro) + " " + stock.unita_misura,
                })}</p> : <p role="alert">{t("Verifica le unità, le quantità e i dati tecnici prima di ripartire il materiale.")}</p>)}
            </fieldset>}
            <p className="text-muted-foreground">{t("Solo simulazione. Prima di ordinare, verifica gli arrivi generici e gli altri depositi. Prenota le quote nelle commesse per ridurre le bozze da creare.")}</p>
          </div> : <p role="alert">{t("Verifica le unità, le quantità e i dati tecnici prima di ripartire il materiale.")}</p>)}
        </>}
    </DialogContent>
  </Dialog>;
}
