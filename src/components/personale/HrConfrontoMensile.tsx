import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { ConfrontoOreMensili, DifferenzaOreMensili } from "@/lib/personale/hrMensileConfronto";
import { orePresenze } from "@/lib/personale/presenze";

const misura = (n: number | null) => n == null ? "—" : orePresenze(n);
const differenza = (n: number | null) => n == null ? "—" : `${n > 0 ? "+" : ""}${n.toLocaleString("it-IT", { maximumFractionDigits: Math.abs(n) > 0 && Math.abs(n) < .01 ? 6 : 2 })} h`;

function Metrica({ label, valore }: { label: string; valore: string }) {
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold tabular-nums">{valore}</dd></div>;
}

type Apri = (personaId: string, giorno: string, origine: HTMLElement) => void;
function TabellaDifferenze({ differenze, onApri }: { differenze: readonly DifferenzaOreMensili[]; onApri?: Apri }) {
  const t = useT();
  const [limite, setLimite] = useState(12);
  const righe = useMemo(() => [...differenze].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) ||
    a.nome.localeCompare(b.nome, "it") || a.data.localeCompare(b.data) || a.personaId.localeCompare(b.personaId)), [differenze]);
  return <>
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-xs">
        <caption className="sr-only">{t("Differenze HR e cantiere sulle stesse giornate")}</caption>
        <thead className="bg-slate-50 text-left"><tr>{["Persona", "Giorno", "Ore HR", "Ore cantiere", "Differenza"].map(label =>
          <th key={label} scope="col" className="whitespace-nowrap px-3 py-2 font-medium">{t(label)}</th>)}</tr></thead>
        <tbody className="divide-y">{righe.slice(0, limite).map(r => <tr key={`${r.personaId}:${r.data}`}>
          <th scope="row" className="px-3 py-2 text-left font-medium">{onApri ? <button type="button" title={t("Apri giornata")}
            className="min-h-6 text-left text-primary underline underline-offset-4" onClick={event => onApri(r.personaId, r.data, event.currentTarget)}>{r.nome}</button> : r.nome}</th>
          <td className="whitespace-nowrap px-3 py-2">{r.data.split("-").reverse().join("/")}</td>
          <td className="whitespace-nowrap px-3 py-2 tabular-nums">{misura(r.hr)}</td>
          <td className="whitespace-nowrap px-3 py-2 tabular-nums">{misura(r.cantiere)}</td>
          <td className="whitespace-nowrap px-3 py-2 tabular-nums">{differenza(r.delta)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {righe.length > limite && <Button variant="ghost" size="sm" className="min-h-11" onClick={() => setLimite(n => n + 12)}>{t("Mostra altre differenze")}</Button>}
  </>;
}

export function HrConfrontoMensile({ confronto, caricamento, errore, cantieriAutorizzati, cantieriDisponibili, filtriCantiere, oreNonAttribuite, onApri }: {
  /** Apre la giornata, dove le ore si correggono. */
  onApri?: Apri;
  confronto: ConfrontoOreMensili | null;
  caricamento: boolean;
  errore: boolean;
  cantieriAutorizzati: boolean;
  cantieriDisponibili: boolean;
  filtriCantiere: boolean;
  oreNonAttribuite: number;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const mostraCantieri = cantieriAutorizzati && cantieriDisponibili;
  return <details open={aperto} aria-label={t("Confronto delle ore del mese")} className="border-b pb-2">
    <summary onClick={event => { event.preventDefault(); setAperto(v => !v); }} className="cursor-pointer py-2 text-sm font-medium text-slate-700">
      <span>{t("Confronto ore")}</span>
      <span className="mt-1 block text-xs font-normal text-muted-foreground">{t("Solo stesse persone e giornate. Le differenze non sono automaticamente errori.")}</span>
    </summary>
    {aperto && (caricamento ? <p role="status" className="py-2 text-sm">{t("Caricamento ore del mese…")}</p> : errore || !confronto ?
      <p role="status" className="py-2 text-sm">{t("Le fonti HR non sono complete. Ricaricale per confrontare le ore.")}</p> : <div className="space-y-3 pb-2 pt-1 text-sm">
      {mostraCantieri ? <>
        <dl aria-label={t("Ore sulle giornate abbinate")} className="grid grid-cols-3 gap-2 sm:gap-3">
          <Metrica label={t("Ore HR")} valore={misura(confronto.oreHrConfrontabili)} />
          <Metrica label={t("Ore di cantiere")} valore={misura(confronto.oreCantiereConfrontabili)} />
          <Metrica label={t("Differenza")} valore={differenza(confronto.delta)} />
        </dl>
        {confronto.differenze.length > 0 ? <TabellaDifferenze differenze={confronto.differenze} onApri={onApri} /> :
          <p className="text-xs text-muted-foreground">{confronto.confrontabili ? t("Nessuna differenza sulle giornate abbinate.") : t("Nessuna giornata confrontabile.")}</p>}
      </> : <p role="status" className="text-xs text-muted-foreground">{cantieriAutorizzati ? t("Ore dei cantieri non disponibili o in aggiornamento.") : t("Le ore dei cantieri non sono disponibili con i permessi attuali.")}</p>}
      <details className="text-xs text-muted-foreground">
        <summary className="w-fit cursor-pointer py-2 font-medium text-slate-700">{t("Come leggere il confronto")}</summary>
        <div className="space-y-2 pb-1">
          <p>{t("Le ore previste si riferiscono alle {n} giornate HR registrate.", { n: confronto.giornateHr })}</p>
          <dl aria-label={t("Ore delle giornate HR registrate")} className="grid grid-cols-3 gap-2 sm:gap-3">
            <Metrica label={t("Previste sui giorni registrati")} valore={misura(confronto.orePreviste)} />
            <Metrica label={t("Ore HR registrate")} valore={misura(confronto.oreHr)} />
            <Metrica label={t("HR meno previste")} valore={differenza(confronto.oreHr != null && confronto.orePreviste != null ? confronto.oreHr - confronto.orePreviste : null)} />
          </dl>
          {mostraCantieri && <>
            <p>{t("La differenza è calcolata sottraendo le ore HR dalle ore di cantiere nelle {n} giornate abbinate. Il lavoro d’ufficio può spiegare uno scarto.", { n: confronto.confrontabili })}</p>
            <p>{t("{hr} giornate solo HR · {cantiere} solo cantiere · {attesa} con rapportini in attesa", { hr: confronto.hrSenzaCantiere, cantiere: confronto.cantiereSenzaHr, attesa: confronto.giorniInAttesa })}</p>
            {filtriCantiere && <p>{t("I filtri cantiere e squadra selezionano le persone. Le ore HR includono tutte le loro giornate registrate.")}</p>}
            {oreNonAttribuite > 0 && <p>{t("{ore} senza nominativo restano nel registro Cantieri.", { ore: misura(oreNonAttribuite) })}</p>}
            {confronto.giorniDatiNonValidi > 0 && <p>{t("{n} giornate presentano misure mancanti o incoerenti.", { n: confronto.giorniDatiNonValidi })}</p>}
          </>}
        </div>
      </details>
    </div>)}
  </details>;
}
