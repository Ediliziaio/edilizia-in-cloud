/**
 * Un reso dal cantiere, da confermare. Di ogni avanzo si dice se è riutilizzabile o un recupero senza valore.
 * La merce che in magazzino non era mai passata è quella consegnata dal fornitore direttamente in cantiere, o
 * scritta a mano dall'operaio (01/01/2027). Chi la riceve dice dove va: su un articolo che c'è già (proposto se il
 * nome è lo stesso), come articolo nuovo, oppure che non è arrivata. Solo allora la giacenza sale.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Loader2, PackagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SceltaArticolo } from "@/components/warehouse/SceltaArticolo";
import { ValoreAvanzo } from "@/components/warehouse/ValoreAvanzo";
import { WarehouseSelect } from "@/components/warehouse/WarehouseSelect";
import { useWarehouses } from "@/hooks/useWarehouses";
import { supabase } from "@/integrations/supabase/client";
import { formatoInputQuantita } from "@/components/campo/QuantitaMateriale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { quantitaPrelievo } from "@/lib/campo/magazzino";
import { stessoMateriale } from "@/lib/campo/resoInCoda";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { unitaConfrontabile } from "@/lib/distinta/confrontaTavole";
import { cn } from "@/lib/utils";

interface Riga { stock_item_id: string | null; name: string; quantita: number; unita?: string | null; origine?: string }
interface Articolo { id: string; name: string; internal_code: string | null; barcode: string | null; unita_misura: string | null; tracking_mode: string; warehouses: { name: string } | null }
interface Scelta { modo: "articolo" | "nuovo" | "escludi"; articolo: string; quantita: string }

export function ResoDaSistemare({ companyId, righe, busy, onConferma, onRifiuta }: {
  companyId: string; righe: Riga[]; busy: boolean;
  onConferma: (destinazioni: Record<string, unknown>) => void; onRifiuta: () => void;
}) {
  const t = useT();
  const [scelte, setScelte] = useState<Record<number, Partial<Scelta>>>({});
  const [recupero, setRecupero] = useState<Record<number, boolean>>({});
  const [deposito, setDeposito] = useState<string | null>(null);
  const { warehouses } = useWarehouses();
  const magazzino = deposito ?? warehouses.find(w => w.is_default)?.id ?? (warehouses.length === 1 ? warehouses[0].id : null);
  const elenco = useQuery({
    queryKey: ["reso-articoli", companyId],
    staleTime: 60_000,
    enabled: righe.some(r => !r.stock_item_id),
    queryFn: () => loadCatalogPages<Articolo>((da, a) => supabase.from("warehouse_stock")
      .select("id, name, internal_code, barcode, unita_misura, tracking_mode, warehouses(name)")
      .eq("company_id", companyId).neq("tracking_mode", "serialized").order("name").order("id").range(da, a) as never),
  });
  const articoli = useMemo(() => (elenco.data ?? []).map(a => ({ ...a, nota: [a.unita_misura, a.warehouses?.name].filter(Boolean).join(" · ") })), [elenco.data]);

  const voci = righe.flatMap((riga, indice) => {
    if (riga.stock_item_id) return [];
    const proposto = articoli.find(a => stessoMateriale(a.name, riga.name) && unitaConfrontabile(a.unita_misura) === unitaConfrontabile(riga.unita))?.id ?? "";
    const s = scelte[indice] ?? {};
    const modo = s.modo ?? (proposto || s.articolo ? "articolo" : undefined);
    const articolo = s.articolo ?? proposto;
    const scelto = modo === "articolo" ? articoli.find(a => a.id === articolo) : undefined;
    const altraUnita = !!scelto && unitaConfrontabile(scelto.unita_misura) !== unitaConfrontabile(riga.unita);
    // Con un'altra unità la quantità dell'operaio non vale: si scrive quella dell'articolo.
    const quantita = s.quantita ?? (altraUnita ? "" : formatoInputQuantita.format(Number(riga.quantita)));
    const pronta = modo === "escludi" || ((modo === "nuovo" ? !!magazzino : !!scelto) && quantitaPrelievo(quantita) > 0);
    return [{ indice, riga, modo, articolo, unita: scelto?.unita_misura ?? riga.unita, altraUnita, quantita, pronta }];
  });
  const cambia = (indice: number, modifica: Partial<Scelta>) => setScelte(prima => ({ ...prima, [indice]: { ...prima[indice], ...modifica } }));
  const arrivaQualcosa = righe.some(r => r.stock_item_id) || voci.some(v => v.modo !== "escludi");
  const pronto = voci.every(v => v.pronta) && arrivaQualcosa && !busy;
  const valore = (indice: number, nome: string) => <ValoreAvanzo nome={nome} senzaValore={!!recupero[indice]} disabled={busy}
    onCambia={senzaValore => setRecupero(prima => ({ ...prima, [indice]: senzaValore }))} />;
  const senza = (indice: number) => recupero[indice] ? { senza_valore: true } : {};
  const conferma = () => onConferma(Object.fromEntries([
    ...righe.flatMap((r, indice) => r.stock_item_id && recupero[indice] ? [[indice, senza(indice)]] : []),
    ...voci.map(v => [v.indice, v.modo === "escludi" ? { escludi: true }
      : { ...(v.modo === "nuovo" ? { warehouse_id: magazzino } : { stock_item_id: v.articolo }), quantita: quantitaPrelievo(v.quantita), ...senza(v.indice) }])]));

  return (
    <div className="mt-2 space-y-2">
      {voci.length < righe.length && (
        <ul className="divide-y rounded-lg border">
          {righe.map((riga, indice) => riga.stock_item_id && (
            <li key={indice} className="space-y-2 p-2.5 text-sm">
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words font-medium">{riga.name}</span>
                <span className="shrink-0 font-semibold tabular-nums">× {formatoInputQuantita.format(Number(riga.quantita))}{riga.unita ? ` ${riga.unita}` : ""}</span>
              </div>
              {valore(indice, riga.name)}
            </li>
          ))}
        </ul>
      )}
      {voci.length > 0 && <>
      <p className="text-xs text-muted-foreground">{t("Questa merce non era mai entrata in magazzino: scegli l’articolo su cui caricarla.")}</p>
      <ul className="divide-y rounded-lg border">
        {voci.map(({ indice, riga, modo, articolo, unita, altraUnita, quantita }) => (
          <li key={indice} className="space-y-2 p-2.5 text-sm">
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0 break-words font-medium"><span className={cn(modo === "escludi" && "text-muted-foreground line-through")}>{riga.name}</span>
                <span className="block text-xs font-normal text-muted-foreground">
                  {modo === "escludi" ? t("Non è arrivato") : riga.origine === "cantiere" ? t("Arrivato direttamente in cantiere") : t("Scritto a mano dall’operaio")} · {formatoInputQuantita.format(Number(riga.quantita))} {riga.unita}
                </span>
              </span>
              <Button type="button" size="sm" variant="ghost" className="shrink-0 text-muted-foreground max-md:min-h-11" disabled={busy}
                aria-label={modo === "escludi" ? undefined : t("Non è arrivato: {nome}", { nome: riga.name })}
                onClick={() => cambia(indice, { modo: modo === "escludi" ? undefined : "escludi" })}>
                {modo === "escludi" ? t("Annulla") : t("Non è arrivato")}
              </Button>
            </div>
            {modo !== "escludi" && (
              <div className="flex flex-wrap items-center gap-2">
                {modo === "nuovo"
                  ? <WarehouseSelect className="min-w-44 flex-1 max-md:w-full max-md:flex-none max-md:min-h-11" value={magazzino} onChange={setDeposito} disabled={busy} />
                  : <SceltaArticolo className="min-w-44 flex-1 max-md:w-full max-md:flex-none" etichetta={t("Articolo per {nome}", { nome: riga.name })} articoli={articoli} valore={articolo} disabled={busy}
                      lettura={elenco.isError ? "fallita" : elenco.isLoading ? "in corso" : "pronta"} onScegli={id => cambia(indice, { modo: "articolo", articolo: id, quantita: undefined })} />}
                <Button type="button" size="sm" variant="outline" className="gap-1.5 max-md:min-h-11" disabled={busy}
                  onClick={() => cambia(indice, { modo: modo === "nuovo" ? "articolo" : "nuovo", quantita: undefined })}>
                  {modo === "nuovo" ? t("Articolo esistente") : <><PackagePlus className="h-4 w-4" />{t("Nuovo articolo")}</>}
                </Button>
                {modo && (
                  <label className="flex items-center gap-1.5">
                    <Input inputMode="decimal" value={quantita} disabled={busy} onChange={e => cambia(indice, { quantita: e.target.value })}
                      aria-label={t("Quantità di {nome}", { nome: riga.name })} className="h-9 w-20 text-center tabular-nums max-md:h-11 max-md:w-16" />
                    <span className="text-muted-foreground">{unita}</span>
                  </label>
                )}
                {modo && valore(indice, riga.name)}
                {altraUnita && <p className="w-full text-xs text-amber-800">{t("L’articolo si conta in {unita}: scrivi quanti ne entrano.", { unita: unita ?? "pz" })}</p>}
              </div>
            )}
          </li>
        ))}
      </ul>
      </>}
      {voci.some(v => v.riga.origine === "cantiere" && v.modo !== "escludi" && !recupero[v.indice]) && (
        <p className="text-xs text-muted-foreground">{t("Il costo di ciò che torna passa dalla commessa al magazzino, anche se la fattura arriva dopo.")}</p>
      )}
      <div className="flex gap-2 max-sm:flex-col-reverse">
        <Button size="sm" variant="outline" className="gap-1.5 sm:flex-1 text-destructive max-md:min-h-11" disabled={busy} onClick={onRifiuta}><X className="h-4 w-4" /> {t("Rifiuta")}</Button>
        <Button size="sm" className="gap-1.5 sm:flex-1 max-md:min-h-11" disabled={!pronto} onClick={conferma}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {t("Conferma il rientro")}
        </Button>
      </div>
    </div>
  );
}
