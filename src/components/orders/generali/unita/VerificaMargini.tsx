import { useState } from "react";
import { apriChatSilvio } from "@/components/silvio/SilvioAiuto";
import { Link } from "react-router-dom";
import { stimaMancante } from "@/lib/orders/generali/budgetCompletezza";
import { percentuale, type RigaEconomica } from "@/lib/orders/generali/confrontoUnita";
import { CATEGORIE_PIANO, isCategoriaPiano } from "@/lib/orders/generali/pianoCategorie";
import type { Confronto } from "@/lib/orders/generali/pianoConti";
import { controlloMargini, simulaMargini, type Metodo } from "@/lib/orders/generali/verificaMargini";
import { csvReportMensile } from "@/lib/orders/generali/reportMensileCsv";
import { euroPreciso as euro } from "./aspetto";

interface Props { righe: RigaEconomica[]; piano: Confronto; origine: string; generaleId: string }
const input = "mt-1 block w-full rounded-md border bg-background px-2 py-1.5";
const iniziali = { sconto: "0", aumento: "0", obiettivo: "20" };
const numero = (s: string) => /^\d{1,3}([.,]\d{1,2})?$/.test(s) ? Number(s.replace(",", ".")) : NaN;
const categoria = (k: string) => isCategoriaPiano(k) ? CATEGORIE_PIANO[k].nome : k;

export function VerificaMargini(props: Props) {
  const [aperto, apri] = useState(false);
  return <details className="border-t px-4 py-3 text-sm" onToggle={e => apri(e.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">Verifica margini e simula prezzi · intera operazione</summary>
    {aperto && <Analisi {...props} />}
  </details>;
}

function Analisi({ righe, piano, origine, generaleId }: Props) {
  const [valori, cambia] = useState(iniziali);
  const [criteri, riparti] = useState<Record<string,Metodo>>({});
  const [copiato, copia] = useState("");
  const [id, scegli] = useState("");
  const verifica = controlloMargini(righe, piano);
  const stime = piano.costi.filter(r => r.voce && stimaMancante(r.voce));
  const gruppi = [...new Set(piano.costi.filter(r => r.aFinire && !r.voce?.figliaId).map(r => r.categoria))];
  const ip = { sconto: numero(valori.sconto), aumento: numero(valori.aumento), obiettivo: numero(valori.obiettivo), criteri };
  const sim = simulaMargini(righe, piano, ip);
  const attiva = righe.find(r => r.u.orderId === id) ?? righe[0];
  const unita = sim.risultati?.find(r => r.id === attiva?.u.orderId);
  const mq = righe.filter(r => !r.u.mq).length;
  const minimi = righe.filter(r => r.u.minimo == null).length;
  const t = piano.totali.costi;
  const esporta = () => {
    if (!sim.risultati) return;
    const perId = new Map(sim.risultati.map(r => [r.id, r]));
    const csv = csvReportMensile([
      [origine, "Intera operazione", new Date().toLocaleDateString("it-IT")],
      ["Sconto %",ip.sconto,"Aumento residuo %",ip.aumento,"Margine obiettivo %",ip.obiettivo],
      ...gruppi.map(k => [categoria(k), criteri[k] ?? "attuale"]),
      ...Object.entries(verifica.differenze).map(([k,v]) => ["Scarto unità meno piano",k,v]),
      ...stime.map(r => ["Da stimare",r.etichetta]),
      ["Unità","Stato","Netto","Costo registrato","Costo stimato","Margine stimato","Margine %","Netto simulato","Costo simulato","Margine simulato","Netto obiettivo incluse varianti"],
      ...righe.map(r => {
        const s = perId.get(r.u.orderId)!;
        return [r.u.sigla,r.u.stato,r.prezzo,r.registrato,r.stimato,r.margine,r.prezzo && r.margine != null ? 100*r.margine/r.prezzo : null,s.ricavo,s.costo,s.margine,s.minimo];
      }),
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "margini-simulazione.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <div className="mt-3 space-y-3">
    <p><strong>{verifica.coerente ? "Totali allineati al centesimo" : "Quadratura da verificare"}</strong> · {origine} · {righe.length} unità, anche fuori filtro</p>
    {!verifica.coerente && <div role="alert">Differenze tra unità e piano
      {Object.entries(verifica.differenze).map(([k,v]) => <p key={k}>{k} · {euro(v)}</p>)}
      {verifica.incoerenti.map(r => r.u.sigla).join(", ")}
    </div>}
    <p>Costi registrati {euro(t.reale)} + a finire {euro(t.aFinire)} = <b>{euro(t.stima)}</b>. Scostamento dal budget {euro(t.scostamento)}.</p>
    <p>Vendite confermate con prezzo {righe.filter(r => r.vendita != null).length} di {righe.length} · Margini stimati negativi {righe.filter(r => r.margine != null && r.margine < 0).length}.</p>
    <p className="text-muted-foreground">Superfici mancanti {mq} · Prezzi minimi mancanti {minimi}. Con il riparto per prezzo, a parità di condizioni il margine percentuale è uguale per tutte le unità.</p>
    {stime.length > 0 && <div className="rounded-md bg-amber-50 p-3 text-amber-950">
      <b>Stima provvisoria · {stime.length} costi da verificare</b>
      {stime.map(r => <Link key={r.chiave} className="block underline" to={`/azienda/ordini/${generaleId}?scheda=piano&vista-piano=voci&categorie-costo=${encodeURIComponent(r.categoria)}`}>{r.etichetta}</Link>)}
    </div>}
    <div className="flex items-center justify-between border-t pt-3">
      <strong>Quanto resta se cambiano i prezzi?</strong>
      <button type="button" className="underline" onClick={() => { cambia(iniziali); riparti({}); }}>Ripristina</button>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      {(["sconto","aumento","obiettivo"] as const).map((k,i) => <label key={k}>{["Sconto su vendite non confermate (%)","Aumento costi a finire (%)","Margine obiettivo (%)"][i]}
        <input className={input} inputMode="decimal" value={valori[k]} onChange={e => cambia({...valori,[k]:e.target.value})} />
      </label>)}
    </div>
    <details>
      <summary className="cursor-pointer">Riparto dei costi comuni a finire per categoria</summary>
      <div className="grid gap-2 py-2 sm:grid-cols-3">{gruppi.map(k => <label key={k}>{categoria(k)}
        <select className={input} value={criteri[k] ?? "attuale"} onChange={e => riparti({...criteri,[k]:e.target.value as Metodo})}>
          <option value="attuale">Pesi della tabella</option><option value="prezzo">Prezzo</option>
          <option value="mq" disabled={!!mq}>Superficie</option><option value="millesimi" disabled={righe.some(r=>!r.u.millesimi)}>Millesimi</option>
          <option value="uguale">Parti uguali</option>
        </select>
      </label>)}</div>
    </details>
    <p className="text-xs text-muted-foreground">Simulazione temporanea, importi netti. Restano fissi i costi registrati, le varianti e le vendite confermate. I residui specifici seguono la commessa collegata. La tabella principale ripartisce l’intero piano. In presenza di costi specifici le quote simulate possono quindi differire.</p>
    {sim.risultati && unita ? <>
      <p aria-live="polite">Ricavi {euro(sim.ricavo)} − costi {euro(sim.costo)} = <strong>{euro(sim.margine)} · {percentuale(sim.margine,sim.ricavo) || "—"}</strong></p>
      <label className="block max-w-sm">Quale prezzo copre il margine obiettivo?
        <select className={input} value={unita.id} onChange={e=>scegli(e.target.value)}>
          {righe.map(r => <option key={r.u.orderId} value={r.u.orderId}>{r.u.sigla}</option>)}
        </select>
      </label>
      <p>Netto simulato {euro(unita.ricavo)} − costo {euro(unita.costo)} = <strong>{euro(unita.margine)}</strong>. Netto necessario incluse varianti, a pesi invariati <b>{euro(unita.minimo)}</b>.</p>
      <button type="button" className="font-medium text-primary underline" onClick={esporta}>Esporta verifica e simulazione CSV</button>
      <details className="border-t pt-2">
        <summary className="cursor-pointer">Prepara una domanda per Silvio AI</summary>
        <p className="my-2 text-xs">Solo dati economici della simulazione. Controlla la bozza prima di inviarla. La chat si apre senza invio automatico.</p>
        <textarea readOnly aria-label="Domanda per Silvio" className={input + " min-h-32"} value={[
          "Spiega il margine di questa operazione immobiliare e segnala le verifiche necessarie. Non inventare dati e non eseguire azioni.",
          origine + ". Costi registrati " + euro(t.reale) + ", a finire " + euro(t.aFinire) + ". Voci di costo da stimare " + stime.length + ".",
          "Quadratura unità e piano " + (verifica.coerente ? "verificata" : "da verificare") + ".",
          "Scenario temporaneo con sconto " + ip.sconto + "% sulle vendite aperte e aumento del " + ip.aumento + "% sui costi residui. Margine simulato " + euro(sim.margine) + ".",
          "Unità selezionata, ricavo netto simulato " + euro(unita.ricavo) + ", costo simulato " + euro(unita.costo) + ", netto necessario per il " + ip.obiettivo + "% a pesi invariati " + euro(unita.minimo) + ". Distingui sempre previsioni, contratti e incassi."
        ].join(" ")} />
        <button type="button" className="mr-4 font-medium text-primary underline" onClick={e => {
          const campo = e.currentTarget.parentElement?.querySelector("textarea");
          if (campo) apriChatSilvio(campo.value);
        }}>Apri bozza in Silvio</button>
        <button type="button" className="underline" onClick={async e => {
          const campo = e.currentTarget.parentElement?.querySelector("textarea");
          if (!campo) return;
          try { await navigator.clipboard.writeText(campo.value); copia("Bozza copiata"); }
          catch { campo.select(); copia("Testo selezionato. Copialo manualmente."); }
        }}>Copia domanda</button> <span role="status">{copiato}</span>
      </details>
    </> : <p role="alert">{sim.errore}</p>}
  </div>;
}
