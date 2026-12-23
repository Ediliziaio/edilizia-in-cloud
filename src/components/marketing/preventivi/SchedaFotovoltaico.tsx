import { AlertTriangle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency as eur } from "@/lib/formatters";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import type { FvIncentivoApplicato } from "@/lib/fotovoltaico/tipi";
import { Button } from "@/components/ui/button";

/** Costi e margini non ci sono di proposito: li legge `useDatiProgetto`, solo per chi li può vedere. */
const COLONNE =
  "potenza_kwp,payback_anni,risparmio_anno1,produzione_annua_kwh,autoconsumo_pct,numero_pannelli_scelti,con_accumulo,capacita_accumulo_kwh,con_wallbox,con_ottimizzatori,co2_evitata_25_anni_kg,npv_25_anni,consumo_annuo_kwh,costo_kwh_attuale,tariffa_tipo,profilo_consumo,tipologia_immobile,prima_casa,capienza_irpef_warning,incentivi_applicati";

/** L'impianto di un preventivo fotovoltaico. `aggiornato` nella chiave: dopo una modifica si rilegge. */
export function useImpiantoFotovoltaico(company: string, id: string, aggiornato: string | null, abilitato: boolean) {
  return useQuery({
    queryKey: ["hub-impianto-fv", company, id, aggiornato],
    enabled: abilitato && !!company,
    retry: false,
    queryFn: async () => {
      const [progetto, componenti] = await Promise.all([
        supabase.from("fv_progetti").select(COLONNE).eq("company_id", company).eq("id", id).maybeSingle(),
        supabase
          .from("fv_componenti_progetto")
          .select("id,descrizione,marca,modello,quantita,prezzo_unitario_vendita")
          .eq("progetto_id", id)
          .order("ordinamento"),
      ]);
      if (progetto.error) throw progetto.error;
      if (componenti.error) throw componenti.error;
      return { ...progetto.data, componenti: componenti.data ?? [] };
    },
  });
}
export type ImpiantoFv = NonNullable<ReturnType<typeof useImpiantoFotovoltaico>["data"]>;

export const numeroFv = (v: number | string | null | undefined, decimali = 2) =>
  v == null || v === "" || !Number.isFinite(Number(v))
    ? null
    : Number(v).toLocaleString(intlCampo(), { maximumFractionDigits: decimali, useGrouping: true });
const con = (v: string | null, unita: string) => (v == null ? null : `${v} ${unita}`);

const RIGHE_VISIBILI = 5;

function Dati({ titolo, righe }: { titolo: string; righe: [string, string | null | undefined][] }) {
  const presenti = righe.filter(([, v]) => v);
  if (!presenti.length) return null;
  return (
    <section className="min-w-0 space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titolo}</h3>
      <dl className="divide-y">
        {presenti.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 py-1">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Tutto quello che prima si leggeva solo aprendo la pagina del progetto fotovoltaico. */
export function SchedaFotovoltaico({ impianto: f }: { impianto: ImpiantoFv }) {
  const t = useT();
  const [tutti, mostraTutti] = useState(false);
  const scritto = (v: string | null | undefined) => (v ? v.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : null);
  const incentivi = (Array.isArray(f.incentivi_applicati) ? f.incentivi_applicati : []) as unknown as FvIncentivoApplicato[];
  const componenti = tutti ? f.componenti : f.componenti.slice(0, RIGHE_VISIBILI);
  return (
    <>
      {f.capienza_irpef_warning && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            <b className="font-semibold">{t("Capienza IRPEF da verificare")}.</b> {f.capienza_irpef_warning}
          </span>
        </p>
      )}
      <div className="grid gap-6 max-sm:gap-4 sm:grid-cols-2">
        <Dati
          titolo={t("Impianto")}
          righe={[
            [t("Pannelli installati"), numeroFv(f.numero_pannelli_scelti, 0)],
            [t("Accumulo"), f.con_accumulo ? (con(numeroFv(f.capacita_accumulo_kwh), "kWh") ?? t("Sì")) : t("No")],
            [t("Wallbox"), f.con_wallbox ? t("Sì") : null],
            [t("Ottimizzatori"), f.con_ottimizzatori ? t("Sì") : null],
            [t("Produzione anno 1"), con(numeroFv(f.produzione_annua_kwh, 0), "kWh")],
            [t("Autoconsumo"), f.autoconsumo_pct == null ? null : `${numeroFv(Number(f.autoconsumo_pct) * 100, 1)}%`],
            [t("Guadagno netto 25 anni"), f.npv_25_anni == null ? null : eur(f.npv_25_anni)],
            [t("CO₂ evitata"), con(numeroFv(f.co2_evitata_25_anni_kg, 0), "kg")],
          ]}
        />
        <Dati
          titolo={t("Consumi")}
          righe={[
            [t("Consumo annuo"), con(numeroFv(f.consumo_annuo_kwh, 0), "kWh")],
            [t("Costo €/kWh"), numeroFv(f.costo_kwh_attuale, 3)],
            [t("Tariffa"), scritto(f.tariffa_tipo)],
            [t("Profilo"), scritto(f.profilo_consumo)],
            [t("Tipologia"), scritto(f.tipologia_immobile)],
            [t("Prima casa"), f.prima_casa == null ? null : t(f.prima_casa ? "Sì" : "No")],
          ]}
        />
      </div>
      {f.componenti.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("Componenti")} · {f.componenti.length}
          </h3>
          <ul className="divide-y rounded-lg border">
            {componenti.map((c) => {
              const totale = (Number(c.quantita) || 1) * (Number(c.prezzo_unitario_vendita) || 0);
              const marca = [c.marca, c.modello].filter(Boolean).join(" ");
              return (
                <li key={c.id} className="flex items-baseline gap-3 px-3 py-1.5">
                  <span className="w-10 shrink-0 text-right tabular-nums text-muted-foreground">{numeroFv(c.quantita ?? 1)} ×</span>
                  <span className="min-w-0 flex-1">
                    {c.descrizione}
                    {marca && !c.descrizione?.includes(marca) && <span className="block text-xs text-muted-foreground">{marca}</span>}
                  </span>
                  {/* Col prezzo a corpo la singola voce non ha un suo prezzo: niente «0,00 €». */}
                  {totale > 0 && <span className="shrink-0 tabular-nums">{eur(totale)}</span>}
                </li>
              );
            })}
          </ul>
          {f.componenti.length > RIGHE_VISIBILI && (
            <Button type="button" size="sm" variant="ghost" onClick={() => mostraTutti(!tutti)}>
              {tutti ? t("Mostra meno") : t("Mostra tutto")}
            </Button>
          )}
        </section>
      )}
      <Dati
        titolo={t("Incentivi applicati")}
        righe={incentivi.map((i) => [
          i.nome,
          [i.importo_eur != null ? eur(i.importo_eur) : t("Disponibile"), i.durata_anni ? t("{n} anni", { n: i.durata_anni }) : null]
            .filter(Boolean)
            .join(" · "),
        ])}
      />
    </>
  );
}
