import { Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import type { DisegnoCommercialeFv } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { PASSO_APPOGGI_M, UID_FISSAGGI, materialiFissaggio, righeFissaggio, type RigaExtraFv } from "@/lib/fotovoltaico/fissaggiTetto";
import { CampoNumero } from "./tetto/CampoNumero";

/** Binari, ganci e morsetti contati dal disegno: una riga ciascuno, da mettere nel preventivo se serve. */
export function FvMaterialiFissaggio({ piano, extra, modificabile, onExtra }: {
  piano: DisegnoCommercialeFv; extra: RigaExtraFv[]; modificabile: boolean; onExtra: (r: RigaExtraFv[]) => void;
}) {
  const t = useT();
  const contati = righeFissaggio(materialiFissaggio(piano));
  const presenti = extra.filter((r) => r.uid?.startsWith(UID_FISSAGGI));
  if (!contati.length && !presenti.length) return null;
  const n = (v: number) => v.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });
  const righe = [...contati, ...presenti.filter((r) => !contati.some((c) => c.uid === r.uid)).map((r) => ({ ...r, quantita: 0 }))];
  const daAggiornare = presenti.length > 0 && righe.some((c) => (presenti.find((r) => r.uid === c.uid)?.quantita ?? 0) !== c.quantita);
  const cambia = (uid: string, patch: Partial<RigaExtraFv>) => onExtra(extra.map((r) => r.uid === uid ? { ...r, ...patch } : r));
  // I prezzi già scritti restano; cambiano solo le quantità.
  const metti = () => onExtra([
    ...extra.filter((r) => !r.uid?.startsWith(UID_FISSAGGI)),
    ...contati.map((c) => { const prima = presenti.find((r) => r.uid === c.uid); return prima ? { ...prima, quantita: c.quantita } : c; }),
  ]);
  const totale = presenti.reduce((s, r) => s + r.quantita * r.prezzo_vendita, 0);

  return <section className="rounded-xl border bg-white p-4 max-md:p-3" aria-label={t("Materiali di fissaggio")}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Wrench className="h-4 w-4 text-orange-500"/>{t("Materiali di fissaggio")}</h3>
      {modificabile && <div className="flex gap-2">
        {presenti.length > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => onExtra(extra.filter((r) => !r.uid?.startsWith(UID_FISSAGGI)))}>{t("Togli dal preventivo")}</Button>}
        {(!presenti.length || daAggiornare) && <Button type="button" size="sm" variant="outline" onClick={metti}>{presenti.length ? t("Aggiorna le quantità") : t("Aggiungi al preventivo")}</Button>}
      </div>}
    </div>
    <div className="mt-2 overflow-x-auto"><table className={cn("w-full text-left text-xs tabular-nums [&_input]:h-8 [&_input]:w-24 [&_input]:rounded-md [&_input]:border [&_input]:border-slate-300 [&_input]:px-2 [&_input]:text-right", presenti.length > 0 && "min-w-[460px]")}>
      <thead className="text-slate-500"><tr>
        <th className="py-1 pr-3 font-medium">{t("Materiale")}</th><th className="py-1 pr-3 text-right font-medium">{t("Dal disegno")}</th>
        {presenti.length > 0 && <><th className="py-1 pr-3 text-right font-medium">{t("Nel preventivo")}</th><th className="py-1 pr-3 text-right font-medium">{t("Prezzo unitario")}</th><th className="py-1 text-right font-medium">{t("Totale")}</th></>}
      </tr></thead>
      <tbody>{righe.map((c) => { const r = presenti.find((q) => q.uid === c.uid), nome = r?.descrizione ?? c.descrizione; return <tr key={c.uid} className="border-t border-slate-100">
        <td className="py-1.5 pr-3">{r ? nome : t(nome)}</td><td className="py-1.5 pr-3 text-right">{n(c.quantita)} {c.unita_misura}</td>
        {presenti.length > 0 && (r ? <>
          <td className="py-1.5 pr-3 text-right"><CampoNumero etichetta={t("Quantità di {nome}", { nome })} valore={r.quantita} min={.01} max={100000} passo={1} disabled={!modificabile} onCambia={(quantita) => cambia(c.uid!, { quantita })}/></td>
          <td className="py-1.5 pr-3 text-right"><CampoNumero etichetta={t("Prezzo di {nome}", { nome })} valore={r.prezzo_vendita} min={0} max={1000000} passo={.01} disabled={!modificabile} onCambia={(prezzo_vendita) => cambia(c.uid!, { prezzo_vendita })}/></td>
          <td className="py-1.5 text-right">{(r.quantita * r.prezzo_vendita).toLocaleString(intlCampo(), { style: "currency", currency: "EUR" })}</td>
        </> : <td colSpan={3} className="py-1.5 text-right text-slate-400">{t("Non inserito")}</td>)}
      </tr>; })}</tbody>
    </table></div>
    <p className="mt-2 text-xs text-slate-500">
      {presenti.length > 0 && totale === 0 && <strong className="font-medium text-orange-800">{t("Prezzi a zero: scrivili qui se li vendi a parte.")} </strong>}
      {t("Due binari per fila e un gancio ogni {n} m al massimo: conferma il passo con la scheda del sistema che usi.", { n: n(PASSO_APPOGGI_M) })}
    </p>
  </section>;
}
