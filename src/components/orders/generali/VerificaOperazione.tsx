import { lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { useGeneraleInvestitori } from "@/hooks/useGeneraleInvestitori";
import { useUnitaGenerale } from "@/hooks/useGeneraleUnita";
import { useChecklistGenerale } from "@/hooks/useGeneraleDocumenti";
import { useCassaOperazione } from "@/hooks/useCassaOperazione";
import { eImmobiliare, type RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { verificheVendite } from "@/lib/orders/generali/verificaOperazione";
import { previsione13Settimane } from "@/lib/orders/generali/decisioniOperazione";
import { euroPreciso as euro } from "./unita/aspetto";

const AttivitaVerifica = lazy(() => import("./AttivitaVerifica"));

export default function VerificaOperazione({ r, telefono, puoModificare = false }: { r: RiepilogoGenerale; telefono: boolean; puoModificare?: boolean }) {
  if (!r.permessi.margini || !r.permessi.costi || !r.permessi.importi || !eImmobiliare(r.generale.modello)) return null;
  return <Controlli r={r} telefono={telefono} modifica={puoModificare} />;
}

function Controlli({ r, telefono, modifica }: { r: RiepilogoGenerale; telefono: boolean; modifica: boolean }) {
  const u = useUnitaGenerale(r.generale.id);
  const d = useChecklistGenerale(r);
  const i = useGeneraleInvestitori(r);
  const c = useCassaOperazione(r);
  const query = [u, d, i, c];
  if (query.some(q => q.isLoading)) return <p role="status">Controllo dei dati in corso…</p>;
  if (query.some(q => q.isError) || !u.data || !d.checklist) return <p role="alert">
    Verifica incompleta. <button type="button" className="underline" onClick={() => query.forEach(q => void q.refetch())}>Riprova</button>
  </p>;
  if (!u.data.permessi.importi) return <p>Importi delle unità non disponibili per questo profilo.</p>;
  const vendite = verificheVendite(u.data, i.oggi, d.checklist);
  const aperte = vendite.filter(v => v.stato === "compromesso");
  const prenotate = vendite.filter(v => v.stato === "prenotata");
  const affittate = u.data.unita.filter(x => !x.divisaIl && x.stato === "libera" && x.affitto);
  const libere = vendite.filter(v => v.stato === "libera").length - affittate.length;
  const attenzione = vendite.filter(v => v.azioni.length);
  const saldi = vendite.filter(v => v.stato === "rogitata");
  const residuo = saldi.some(v => v.saldo === null) ? null : saldi.reduce((n, v) => n + Math.max(0, v.saldo!), 0);
  const doc = d.checklist.conteggi;
  const p = previsione13Settimane(i.oggi, c.previsti, 0, 0);
  const sviluppo = r.generale.modello === "sviluppo";
  const ritardo = sviluppo ? null : previsione13Settimane(i.oggi, c.previsti, 0, 3);
  const uscite = p.giorni.reduce((n, g) => n + g.uscite, 0);
  const incerto = c.avvisi.length > 0 || p.esclusi > 0;
  const link = (scheda: string) => "/azienda/ordini/" + r.generale.id + "?scheda=" + scheda;
  const righe = [
    ["unita", "Vendite e rogiti", vendite.length ? [saldi.length + " rogitate", aperte.length + " da rogitare", prenotate.length + " prenotate", libere + " libere", affittate.length + " in locazione", "Residui dopo rogito " + euro(residuo)].join(" · ") : "Nessuna unità attiva"],
    ["documenti", "Fascicolo", doc.richiesti ? [doc.mancanti + " mancanti", doc.scaduti + " scaduti", doc.senzaData + " senza data", doc.inScadenza + " in scadenza"].join(" · ") : "Requisiti documentali da verificare"],
    ["piano&vista-piano=cassa", "Cassa operativa a 13 settimane", incerto ? "Scadenze da verificare" : "Uscite " + euro(uscite / 100) + (sviluppo ? " · Apri scadenze e simulazioni" : " · Fabbisogno con saldo zero " + euro(p.scoperto / 100))],
    ["cantiere&vista-cantiere=controllo", "Cantiere e pagamenti", "Verifica ordini, bolle e fatture · " + c.pagateSenzaMovimento + " pagate senza movimento · " + c.abbinamentiPresunti + " abbinamenti presunti"],
    ["investitori", "Banca e soci", i.fonti.length ? "Capitale ancora investito " + euro(i.conti.totali.dentro) + " · Impegni da versare " + euro(i.conti.totali.daVersare) : "Nessuna fonte registrata"],
    ["piano&vista-piano=voci", "Risultato stimato", i.conti.haPiano && i.fonti.length ? (i.pianoInBozza ? "Bozza · " : "") + "Utile stimato " + euro(i.conti.utile.stima) : "Verifica piano, calendario e fonti"],
  ];
  return <div className="mt-3 space-y-3">
    <div className="grid gap-2 sm:grid-cols-2">{righe.map(([scheda, titolo, testo]) =>
      telefono && scheda === "investitori" ?
        <div key={scheda} className="rounded-md border p-3"><strong className="block">{titolo}</strong>{testo}
          <p className="text-xs">Dettaglio disponibile da tablet o computer.</p>
        </div> :
      <Link key={scheda} to={link(scheda)} className="rounded-md border p-3 hover:bg-muted/50">
        <strong className="block">{titolo} →</strong>{testo}
      </Link>)}</div>
    {!incerto && ritardo && <details className="rounded-md border p-3">
      <summary className="cursor-pointer">Se gli incassi slittano di tre mesi</summary>
      <p className="mt-2">Fabbisogno a 13 settimane con saldo iniziale zero · {euro(p.scoperto / 100)} oggi in previsione, {euro(ritardo.scoperto / 100)} con ritardo.</p>
      {ritardo.picco && <p>Picco previsto il {ritardo.picco.split("-").reverse().join("/")}</p>}
      <p className="text-xs text-muted-foreground">Solo scadenze operative disponibili. Pagamenti invariati, finanziamenti esclusi. Le date stimate possono cambiare.</p>
    </details>}
    {attenzione.length > 0 && <div>
      <strong>Verifiche per unità · {attenzione.length}</strong>
      <ul className="max-h-60 divide-y overflow-auto">{attenzione.map(v =>
        <li key={v.id} className="py-2"><Link className="font-medium underline" to={link("unita&unita=" + encodeURIComponent(v.id))}>{v.nome}</Link> · {v.azioni.join(" · ")}</li>)}</ul>
    </div>}
    {sviluppo && modifica && <Suspense fallback={<p role="status">Lettura attività…</p>}>
      <AttivitaVerifica generale={r.generale} oggi={i.oggi} anomalie={[
        ...(i.verifichePiano ?? []),
        ...attenzione.flatMap(v => v.azioni.map(azione => v.nome + " · " + azione)),
        ...(doc.mancanti || doc.scaduti ? ["Fascicolo · completare documenti mancanti o scaduti"] : []),
        ...(incerto ? ["Cassa · controllare le scadenze escluse"] : []),
        ...(c.pagateSenzaMovimento ? ["Pagamenti · verificare le fatture senza movimento"] : []),
        ...(c.abbinamentiPresunti ? ["Pagamenti · confermare gli abbinamenti presunti"] : []),
        ...(i.conti.avvisi.length ? ["Verificare i movimenti di banca e soci"] : []),
      ]} />
    </Suspense>}
    {i.conti.avvisi.map((a, k) => <p key={k} className="text-amber-800">{a}</p>)}
    <p className="text-xs text-muted-foreground">Prima della chiusura confronta saldi, permute, debiti e distribuzioni con banca e contabilità. La presenza dei file richiede comunque la verifica del contenuto. Nessuna chiusura automatica.</p>
  </div>;
}
