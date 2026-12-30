import { useGeneralePianoNumeri } from "@/hooks/useGeneralePiano";
import { useMovimentiFonti } from "@/hooks/useGeneraleInvestitori";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { consuntivoSviluppo } from "@/lib/orders/generali/consuntivoSviluppo";
import { euro, percento } from "./formato";

export function ConsuntivoSviluppo({ r, verifica = false }: {r: RiepilogoGenerale; verifica?: boolean}) {
  if (!r.permessi.importi || !r.permessi.costi || !r.permessi.margini || r.generale.modello !== "sviluppo") return null;
  return <Dettaglio r={r} verifica={verifica} />;
}

function Dettaglio({ r, verifica }: {r: RiepilogoGenerale; verifica: boolean}) {
  const n = useGeneralePianoNumeri(r);
  const fonti = useMovimentiFonti(r.generale.id);
  if (n.isLoading || fonti.isLoading) return <p role="status">Verifica dei saldi in corso…</p>;
  if (!n.reale?.permessi.importi || !n.reale.permessi.costi || !n.piano || n.isError || !fonti.data || fonti.isError)
    return <p role="alert">Controllo economico non disponibile. Verifica piano e movimenti.</p>;
  const t = n.piano.confronto.totali;
  const c = consuntivoSviluppo(n.reale.righe, fonti.data, n.reale.oggi);
  const picco = Math.max(1,...c.serie.map(x=>Math.abs(x.valore)));
  const avvisi = [
    !n.piano.pagatoNoto && "Pagamenti da verificare",
    n.piano.pagatoNoto && t.costi.daPagare > 0 && "Costi da saldare",
    n.piano.pagatoNoto && t.ricavi.daPagare > 0 && "Crediti aperti",
    c.capitale !== 0 && "Capitale da riconciliare",
    c.differenza !== 0 && "Oneri diversi dai movimenti finanziari",
    !n.piano.chiusa && t.costi.aFinire !== 0 && "Costi a finire ancora presenti",
    !n.piano.chiusa && t.ricavi.aFinire !== 0 && "Ricavi a finire ancora presenti",
    r.figlie.some(f=>!f.divisa && (f.statoVendita !== "rogitata" || f.residuoUnita == null || Math.abs(f.residuoUnita)>=0.005)) && "Unità da rogitare o saldare",
  ].filter(Boolean);
  return <section className="my-3 space-y-3 rounded-xl border bg-card p-4 text-sm tabular-nums">
    <strong>{verifica ? "Verifica economica" : "Rendiconto finale"} · senza IVA · prima delle imposte</strong>
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Object.entries({
        "Ricavi registrati": euro(t.ricavi.reale),
        "Costi prima degli oneri delle fonti": euro(t.costi.reale-c.oneri),
        "Interessi e spese delle fonti": euro(c.oneri),
        "Margine consuntivo": euro(c.margine),
        "Incassato − pagato": euro(n.piano.pagatoNoto ? t.margine.pagato : null),
        "Capitale non rimborsato": euro(c.capitale),
        "Rendimento sui costi": percento(t.costi.reale>0 ? c.margine/t.costi.reale : null),
        "Margine sui ricavi": percento(t.ricavi.reale>0 ? c.margine/t.ricavi.reale : null),
      }).map(([nome,valore])=><div key={nome}><dt className="text-xs text-muted-foreground">{nome}</dt><dd className="font-semibold">{valore}</dd></div>)}
    </dl>
    <p className="text-xs text-muted-foreground">Il saldo operativo esclude versamenti, rimborsi e distribuzioni. Non rappresenta il saldo bancario.</p>
    {!!avvisi.length && <p role="alert" className="text-orange-800">{avvisi.join(" · ")}</p>}
    {!verifica && <details><summary className="piano-apri cursor-pointer">Margine progressivo per mese</summary>
      {c.serie.map(x=><div key={x.mese} className="mt-2 grid grid-cols-[5rem_1fr_8rem] items-center">
        <time>{x.mese}</time><div className="relative h-3 border-x bg-muted">
          <div className="absolute left-1/2 h-full border-l border-foreground"/>
          <div className={x.valore<0?"absolute right-1/2 h-full bg-orange-600":"absolute left-1/2 h-full bg-emerald-600"}
            style={{width:Math.abs(x.valore)/picco*50+"%"}}/></div><span className="text-right">{euro(x.valore)}</span></div>)}
      {c.senzaData!==0 && <p>Rettifiche senza data escluse dal grafico · {euro(c.senzaData)}</p>}
    </details>}
  </section>;
}
