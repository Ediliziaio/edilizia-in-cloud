import { OfficeSelect } from "./OfficeSelect";
import { useState } from "react";
import { controlloFase } from "@/lib/orders/baseMargine";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import type { EconomiaFasi } from "@/lib/orders/economiaFasi";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { CampoVenduto, costoSforato, dettaglioVoci, fontePrevistoTesto, margineDaMostrare } from "./EconomiaFaseRiga";

const eur = { format: formatCurrency };
const pct = (v: number | null) => (v == null ? "—" : `${v.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`);

const TH = "px-3 py-1.5 text-right font-medium";
const TD = "px-3 py-1.5 text-right tabular-nums";

/**
 * Economia delle lavorazioni (06/10/2026), in cima a Lavorazioni: una tabella
 * con una riga per fase — venduto (scrivibile), costo previsto, costo
 * consuntivo, margine — il totale, quello che non sta in nessuna fase e il
 * confronto col contratto, per vedere quanto resta da ripartire. Chiusa mostra
 * i totali in una riga. Da telefono non c'è.
 */
export function RiepilogoEconomicoFasi({
  economia,
  fasi,
  importoContratto,
  vedeVenduto,
  vedeCosti,
  vedeMargini,
  onSalvaVenduto,
}: {
  economia: EconomiaFasi;
  fasi: ReadonlyArray<{ id: string; name: string; status: string; percentuale?: number }>;
  /** Valore del contratto (imponibile, con le varianti approvate). */
  importoContratto?: number | null;
  vedeVenduto: boolean;
  vedeCosti: boolean;
  vedeMargini: boolean;
  onSalvaVenduto?: (faseId: string, importo: number | null) => void | Promise<boolean>;
}) {
  const tr = useT();
  const [soglia, impostaSoglia] = useState(20);
  const colMargine = vedeVenduto && vedeMargini;
  type Riga = { f: (typeof fasi)[number]; e: NonNullable<ReturnType<EconomiaFasi["perFase"]["get"]>> };
  const margine = (r: Riga) => (r.e.fonteVenduto !== null ? margineDaMostrare(r.e, r.f.status === "completata") : null);
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026, «fai lo stesso anche nella
  // commessa normale»). Il venduto si scrive ancora nella sua cella.
  const tab = useTabellaAScelta<Riga>("commessa_fasi_economia", [
    { chiave: "fase", titolo: tr("Fase"), prima: true, valore: (r) => r.f.name, classe: "px-3 py-1.5 font-medium" },
    ...(vedeVenduto ? [{ chiave: "venduto", titolo: tr("Venduto"), destra: true, classe: TH,
      aiuto: tr("Quota del venduto attribuita alla fase: scritto qui, o dalle righe del contratto collegate alla fase"),
      valore: (r: Riga) => (r.e.fonteVenduto !== null ? r.e.venduto : null) }] : []),
    ...(vedeCosti ? [
      { chiave: "previsto", titolo: tr("Costo previsto"), destra: true, classe: TH,
        aiuto: tr("Persone, ditte e costo d'acquisto delle righe della fase"), valore: (r: Riga) => r.e.costoPrevisto },
      { chiave: "consuntivo", titolo: tr("Costo consuntivo"), destra: true, classe: TH,
        aiuto: tr("Il costo sostenuto: ore e ditte registrate, acquisti emessi, scarichi di magazzino"), valore: (r: Riga) => r.e.costoConsuntivo },
    ] : []),
    ...(colMargine ? [{ chiave: "margine", titolo: tr("Margine"), destra: true, classe: TH,
      aiuto: tr("Sul consuntivo per le fasi chiuse o già oltre il previsto, altrimenti previsto"),
      valore: (r: Riga) => margine(r)?.pct ?? null }] : []),
  ]);
  if (!vedeVenduto && !vedeCosti) return null;
  const t = economia.totaleFasi;
  const fuori = economia.senzaFase;
  const sforato = vedeCosti && costoSforato(t);
  const contratto = vedeVenduto && importoContratto && importoContratto > 0 ? importoContratto : null;
  const daRipartire = contratto != null ? Math.round((contratto - t.venduto) * 100) / 100 : 0;
  const fuoriConta = fuori.fonteVenduto !== null || fuori.costoPrevisto > 0 || fuori.costoConsuntivo > 0;
  // Nessuna fase col venduto: un trattino, non «0,00 €».
  const vendutoTotale = t.fonteVenduto !== null ? eur.format(t.venduto) : "—";
  // Il margine del totale: solo se ogni fase ha il venduto (altrimenti i costi
  // di quelle senza lo abbasserebbero per finta), sul consuntivo solo a lavori finiti.
  const tutteChiuse = fasi.length > 0 && fasi.every((f) => f.status === "completata");
  const righe: Riga[] = fasi.flatMap((f) => {
    const e = economia.perFase.get(f.id);
    return e ? [{ f, e }] : [];
  });
  const avvisi = !vedeCosti ? [] : righe.flatMap(({ f, e }) => {
    const avanzamento = f.status === "completata" ? 100 : f.percentuale;
    if (avanzamento == null) return [];
    const dato = controlloFase(e.costoPrevisto, e.costoConsuntivo, avanzamento, e.costoIncompleto, soglia);
    return dato?.avviso ? [{ ...dato, f, avanzamento }] : [];
  });
  const margineTotale = economia.fasiSenzaVenduto === 0 && t.fonteVenduto !== null ? margineDaMostrare(t, tutteChiuse) : null;

  return (
    <details className="group rounded-lg border max-sm:hidden">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-5 gap-y-1 px-3 py-2 text-sm tabular-nums [&::-webkit-details-marker]:hidden">
        <span className="font-medium">
          <span aria-hidden="true" className="mr-1.5 inline-block text-muted-foreground transition-transform group-open:rotate-90">▸</span>
          {tr("Economia delle fasi")}
        </span>
        {vedeVenduto && <span className="text-muted-foreground">{tr("Venduto")} <b className="font-semibold text-foreground">{vendutoTotale}</b></span>}
        {vedeCosti && <span className="text-muted-foreground">{tr("Costo previsto")} <b className="font-semibold text-foreground">{eur.format(t.costoPrevisto)}</b></span>}
        {vedeCosti && (
          <span className="text-muted-foreground">
            {tr("Costo consuntivo")} <b className={cn("font-semibold", sforato ? "text-rose-700" : "text-foreground")}>{eur.format(t.costoConsuntivo)}</b>
          </span>
        )}
        {contratto != null && daRipartire > 0 && (
          <span className="font-medium text-amber-700">{tr("{importo} del contratto da ripartire", { importo: eur.format(daRipartire) })}</span>
        )}
        {avvisi.length > 0 && <span className="text-amber-800 dark:text-amber-300">{tr("Da verificare")} · {avvisi.length}</span>}
      </summary>
      {vedeCosti && <div className="border-t p-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span>{tr("Costi e impegni")} − {tr("Avanzamento")} ≥</span>
          <OfficeSelect label={tr("Costi e impegni")+" − "+tr("Avanzamento")+" ≥"} className="min-h-9 w-auto"
            value={String(soglia)} onValueChange={v=>impostaSoglia(Number(v))}
            options={[10,20,30,50].map(n=>({value:String(n),label:n+" "+tr("punti percentuali")}))} />
        </div>
        {avvisi.map(r => <p key={r.f.id} className="mt-2 text-amber-800 dark:text-amber-300">
          <b>{r.f.name}</b> · {tr("Costi e impegni")} {pct(r.spesaPct)} · {tr("Avanzamento")} {pct(r.avanzamento)} · {tr("Budget residuo")} {eur.format(r.residuo)}
        </p>)}
      </div>}

      <div className="flex justify-end border-t px-3 py-1.5">
        <SceltaColonne colonne={tab.scelta} compatto />
      </div>
      <div className="overflow-x-auto border-t">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-muted/40 text-[11px] text-muted-foreground">
            <tr>{tab.teste()}</tr>
          </thead>
          <tbody className="divide-y">
            {tab.ordina(righe).map((r) => {
              const { f, e } = r;
              const oltre = vedeCosti && costoSforato(e);
              const m = margine(r);
              return (
                <tr key={f.id}>
                  {tab.celle({
                    fase: <th scope="row" className="max-w-[18rem] truncate px-3 py-1.5 text-left font-normal">{f.name}</th>,
                    venduto: (
                      <td className={cn(TD, onSalvaVenduto && "py-1")}>
                        {onSalvaVenduto
                          ? <CampoVenduto economia={e} nomeFase={f.name} onSalva={(importo) => onSalvaVenduto(f.id, importo)} inTabella />
                          : e.fonteVenduto !== null ? eur.format(e.venduto) : <span className="text-muted-foreground">—</span>}
                      </td>
                    ),
                    previsto: <td className={TD} title={[dettaglioVoci(e.previsto), fontePrevistoTesto(e)].filter(Boolean).join(" — ")}>{eur.format(e.costoPrevisto)}</td>,
                    consuntivo: (
                      <td className={cn(TD, oltre && "text-rose-700")} title={dettaglioVoci(e.consuntivo)}>
                        {eur.format(e.costoConsuntivo)}
                        {oltre && <span className="ml-1.5 text-xs font-medium">+{eur.format(e.scostamento)}</span>}
                      </td>
                    ),
                    margine: (
                      <td className={cn(TD, m?.pct != null && m.pct < 0 && "text-rose-700")}>
                        {m?.pct != null ? <>{pct(m.pct)}{m.su === "previsto" && <span className="ml-1 text-[11px] text-muted-foreground">{tr("prev.")}</span>}</> : <span className="text-muted-foreground">—</span>}
                      </td>
                    ),
                  })}
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t bg-muted/20">
            <tr className="font-semibold">
              {tab.celle({
                fase: <th scope="row" className="px-3 py-1.5 text-left">{tr("Totale fasi")}</th>,
                venduto: <td className={TD}>{vendutoTotale}</td>,
                previsto: <td className={TD}>{eur.format(t.costoPrevisto)}</td>,
                consuntivo: <td className={cn(TD, sforato && "text-rose-700")}>{eur.format(t.costoConsuntivo)}</td>,
                margine: (
                  <td className={TD} title={economia.fasiSenzaVenduto > 0 ? tr("{n} fasi senza venduto", { n: economia.fasiSenzaVenduto }) : undefined}>
                    {margineTotale?.pct != null ? <>{pct(margineTotale.pct)}{margineTotale.su === "previsto" && <span className="ml-1 text-[11px] font-normal text-muted-foreground">{tr("prev.")}</span>}</> : "—"}
                  </td>
                ),
              })}
            </tr>
            {fuoriConta && (
              <tr className="text-muted-foreground">
                {tab.celle({
                  fase: <th scope="row" className="px-3 py-1.5 text-left font-normal">{tr("Fuori dalle fasi")}</th>,
                  venduto: <td className={TD}>{fuori.fonteVenduto !== null ? eur.format(fuori.venduto) : "—"}</td>,
                  previsto: <td className={TD}>{eur.format(fuori.costoPrevisto)}</td>,
                  consuntivo: <td className={TD}>{eur.format(fuori.costoConsuntivo)}</td>,
                  margine: <td className={TD} />,
                })}
              </tr>
            )}
          </tfoot>
        </table>
      </div>

      {vedeCosti && <p className="border-t px-3 py-2 text-xs text-muted-foreground">
        {tr("Questo consuntivo comprende manodopera, ditte e materiali. Altri costi, rimborsi, provvigioni ed errori/perdite restano nel conto economico complessivo della commessa, anche se una spesa è collegata a una fase. Il margine qui mostrato riguarda solo le categorie incluse.")}
      </p>}
      {contratto != null && (
        <p className="border-t px-3 py-2 text-xs text-muted-foreground tabular-nums">
          {tr("Contratto")} <b className="font-semibold text-foreground">{eur.format(contratto)}</b>
          {" · "}{tr("nelle fasi {importo}", { importo: eur.format(t.venduto) })}
          {" · "}
          {daRipartire > 0
            ? <span className="font-medium text-amber-700">{tr("da ripartire {importo}", { importo: eur.format(daRipartire) })}</span>
            : daRipartire < 0
              ? <span className="font-medium text-rose-700">{tr("oltre il contratto di {importo}", { importo: eur.format(-daRipartire) })}</span>
              : <span className="font-medium text-emerald-700">{tr("tutto ripartito")}</span>}
          {economia.fasiSenzaVenduto > 0 && <> · {economia.fasiSenzaVenduto === 1 ? tr("1 fase senza venduto") : tr("{n} fasi senza venduto", { n: economia.fasiSenzaVenduto })}</>}
        </p>
      )}
    </details>
  );
}
