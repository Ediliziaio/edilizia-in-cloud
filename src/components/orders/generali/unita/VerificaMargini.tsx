import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ScenariMargine } from "./ScenariMargine";
import { Calculator, CheckCircle2, ChevronDown, Download, RotateCcw, Sparkles, AlertTriangle, ArrowUpRight } from "lucide-react";
import "./verificaMargini.css";
import { useState } from "react";
import { apriChatSilvio } from "@/components/silvio/SilvioAiuto";
import { Link } from "react-router-dom";
import { stimaMancante } from "@/lib/orders/generali/budgetCompletezza";
import { percentuale, type RigaEconomica } from "@/lib/orders/generali/confrontoUnita";
import { CATEGORIE_PIANO, isCategoriaPiano } from "@/lib/orders/generali/pianoCategorie";
import type { Confronto } from "@/lib/orders/generali/pianoConti";
import { obiettivoResiduo, controlloMargini, simulaMargini, type Metodo } from "@/lib/orders/generali/verificaMargini";
import { csvReportMensile } from "@/lib/orders/generali/reportMensileCsv";
import { euroPreciso as euro } from "./aspetto";

export interface RipartoPiano {
  chiaveScenari?: string;
  criteri?: Record<string,Metodo>;
  salvaRiparto?: (scelta: Record<string,Metodo>) => Promise<void>;
}
interface Props extends RipartoPiano { righe: RigaEconomica[]; piano: Confronto; origine: string; generaleId: string }
const input = "mt-1 block w-full rounded-md border bg-background px-2 py-1.5";
const iniziali = { sconto: "0", aumento: "0", obiettivo: "20" };
const numero = (s: string) => /^\d{1,3}([.,]\d{1,2})?$/.test(s) ? Number(s.replace(",", ".")) : NaN;
const categoria = (k: string) => isCategoriaPiano(k) ? CATEGORIE_PIANO[k].nome : k;

export function VerificaMargini(props: Props) {
  const tr = useT();
  const [aperto, apri] = useState(false);
  return <details className="eic-scenario border-t bg-card text-sm" onToggle={e => apri(e.currentTarget.open)}>
    <summary className="flex items-center gap-2 px-4 py-3 font-semibold hover:bg-muted/40">
      <Calculator size={17} className="shrink-0 text-primary" />
      <span>{tr("Verifica margini e simula prezzi")}</span>
      <span className="hidden text-xs font-normal text-muted-foreground sm:inline">{tr("Intera operazione")} · {props.righe.length} unità</span>
      <ChevronDown size={16} className="ml-auto shrink-0" />
    </summary>
    {aperto && <Analisi {...props} />}
  </details>;
}

function Analisi({ chiaveScenari, criteri: base = {}, salvaRiparto, righe, piano, origine, generaleId }: Props) {
  const [valori, cambia] = useState(iniziali);
  const [criteri, riparti] = useState<Record<string,Metodo>>(base);
  const [inCorso, scrivi] = useState(false);
  const [errore, avvisa] = useState("");
  const cambiato = [...new Set([...Object.keys(base),...Object.keys(criteri)])].some(k=>(base[k] ?? "attuale") !== (criteri[k] ?? "attuale"));
  const [copiato, copia] = useState("");
  const [personalizza, pers] = useState(false);
  const [id, scegli] = useState("");
  const tr = useT();
  const verifica = controlloMargini(righe, piano);
  const stime = piano.costi.filter(r => r.voce && stimaMancante(r.voce));
  const gruppi = [...new Set(piano.costi.filter(r => r.aFinire && !r.voce?.figliaId).map(r => r.categoria))];
  const ip = { sconto: numero(valori.sconto), aumento: numero(valori.aumento), obiettivo: numero(valori.obiettivo), criteri };
  const sim = simulaMargini(righe, piano, ip);
  const aperte = righe.filter(r => r.vendita == null);
  const confermati = righe.reduce((s,r) => s + (r.vendita == null ? 0 : Math.round((r.prezzo ?? 0)*100)),0)/100;
  const residuo = sim.risultati ? obiettivoResiduo(sim.costo, ip.obiettivo, confermati) : null;
  const mqResidui = aperte.reduce((s,r) => s + ((r.u.mq ?? 0)>0 ? r.u.mq! : NaN),0);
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
      ["Unità","Stato","Netto","Costo registrato","Costo stimato","Margine stimato","Margine %","Netto simulato","Costo simulato","Margine simulato","Netto obiettivo inclusi i lavori extra"],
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
  const negativi = righe.filter(r => r.margine != null && r.margine < 0).length;
  const metodi = gruppi.map(k => criteri[k] ?? "attuale");
  const comune = metodi.length > 0 && metodi.every(v => v === metodi[0]) ? metodi[0] : metodi.length ? "misto" : "attuale";
  const opzioniMetodo = <>
    <option value="attuale">{tr("Pesi della tabella")}</option><option value="prezzo">{tr("Prezzo")}</option>
    <option value="mq" disabled={!!mq}>{tr("Superficie")}</option><option value="millesimi" disabled={righe.some(r=>!r.u.millesimi)}>{tr("Millesimi")}</option>
    <option value="uguale">{tr("Parti uguali")}</option>
  </>;
  const conPrezzo = righe.filter(r => r.vendita != null).length;
  return <div className="space-y-4 px-4 pb-4 tabular-nums">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
      <span className="text-muted-foreground">{origine} · {righe.length} unità anche fuori filtro</span>
      {verifica.coerente && <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 size={14} /> {tr("Totali allineati al centesimo")}
      </span>}
      {negativi > 0 && <span className="text-destructive">{tr("Margini stimati negativi")} · {negativi}</span>}
      <button type="button" className="ml-auto inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-medium hover:bg-muted disabled:opacity-50"
        disabled={!sim.risultati} onClick={esporta}><Download size={14}/> {tr("Esporta CSV")}</button>
    </div>
    {(mq > 0 || minimi > 0) && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-950 dark:border-orange-800 dark:bg-orange-950/30 dark:text-orange-200">
      <span className="inline-flex items-center gap-1.5 font-medium"><AlertTriangle size={14} className="shrink-0"/> {tr("Dati mancanti: la simulazione si regge su stime")}</span>
      {mq > 0 && <span>{tr("Superfici mancanti")} · <b>{mq}</b> di {righe.length}</span>}
      {minimi > 0 && <span>{tr("Prezzi minimi mancanti")} · <b>{minimi}</b> di {righe.length}</span>}
      <span className="text-orange-900/80 dark:text-orange-200/80">{tr("Vendite confermate con prezzo")} · {conPrezzo} di {righe.length}</span>
    </div>}
    {!verifica.coerente && <div role="alert" className="rounded-md border border-destructive/40 p-3 text-destructive">
      <strong>{tr("Quadratura da verificare")}</strong> · {tr("Differenze tra unità e piano")}
      {Object.entries(verifica.differenze).map(([k,v]) => <p key={k}>{k} · {euro(v)}</p>)}
      {verifica.incoerenti.map(r => r.u.sigla).join(", ")}
    </div>}
    {stime.length > 0 && <details className="rounded-md border border-orange-200 bg-orange-50 text-orange-950 dark:border-orange-800 dark:bg-orange-950/30 dark:text-orange-200">
      <summary className="flex items-center gap-2 px-3 py-2 text-xs font-medium">
        <AlertTriangle size={15} className="shrink-0"/> {tr("Stima provvisoria")} · {stime.length === 1 ? "1 costo da verificare" : stime.length + " costi da verificare"}
        <ChevronDown size={15} className="ml-auto shrink-0"/>
      </summary>
      <div className="px-3 pb-2">{stime.map(r => <Link key={r.chiave}
        className="flex items-center justify-between gap-2 border-t border-orange-500/20 py-2 text-sm hover:underline"
        to={`/azienda/ordini/${generaleId}?scheda=piano&vista-piano=voci&categorie-costo=${encodeURIComponent(r.categoria)}`}>{r.etichetta}<ArrowUpRight size={14}/></Link>)}</div>
    </details>}
    {residuo !== null && <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
      <span>{residuo < 0 ? tr("Eccedenza") : residuo === 0 ? tr("Obiettivo raggiunto") : aperte.length ? tr("Ricavi netti ancora necessari") : tr("Divario a vendite concluse")}</span>
      <strong>{euro(Math.abs(residuo))}</strong>
      <span>· {ip.obiettivo}% · {tr("Confermati")} {euro(confermati)}</span>
      {residuo > 0 && mqResidui > 0 && <span>· {euro(Math.ceil(residuo*100/mqResidui)/100)}/m²</span>}
    </div>}
    {sim.risultati && <div className="scenario-totali rounded-lg bg-muted/50 p-4" aria-live="polite">
      <div><span>{tr("Ricavi netti")}</span><b>{euro(sim.ricavo)}</b></div>
      <div><span>{tr("Costi finali")}</span><b>{euro(sim.costo)}</b></div>
      <div><span>{tr("Margine simulato")}</span>
        <div className={"flex flex-wrap items-center gap-2 " + (sim.margine < 0 ? "text-destructive" : "text-primary")}>
          <strong className="text-xl">{euro(sim.margine)}</strong>
          <span className="rounded-md bg-background px-2 py-0.5 text-sm font-semibold">{percentuale(sim.margine,sim.ricavo) || "—"}</span>
        </div>
      </div>
    </div>}
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">{tr("Simulazione")} <span className="text-xs font-normal text-muted-foreground">· {tr("Ipotesi temporanee")}</span></h4>
        <button type="button" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => { cambia(iniziali); riparti(base); avvisa(""); }}>
          <RotateCcw size={13}/> {tr("Ripristina")}
        </button>
      </div>
      <div className="scenario-campi">
        {(["sconto","aumento","obiettivo"] as const).map((k,i) => <label key={k} className="flex flex-col justify-end gap-1.5 text-xs text-muted-foreground">
          {[tr("Sconto su vendite non confermate"),tr("Aumento costi a finire"),tr("Margine obiettivo")][i]}
          <span className="relative">
            <input className="h-9 w-full rounded-md border bg-background pl-3 pr-9 text-sm font-medium text-foreground focus:border-primary"
              inputMode="decimal" value={valori[k]} onChange={e => cambia({...valori,[k]:e.target.value})} />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">%</span>
          </span>
        </label>)}
      </div>
    </div>
    {sim.risultati && unita ? <div className="scenario-unita rounded-lg border p-3">
      <label className="min-w-0 text-xs text-muted-foreground">{tr("Unità da analizzare")}
        <select className={input + " h-9 text-sm font-medium text-foreground"} value={unita.id} onChange={e=>scegli(e.target.value)}>
          {righe.map(r => <option key={r.u.orderId} value={r.u.orderId}>{r.u.sigla}</option>)}
        </select>
      </label>
      <div><span>{tr("Prezzo netto")}</span><b>{euro(unita.ricavo)}</b></div>
      <div><span>{tr("Costo simulato")}</span><b>{euro(unita.costo)}</b></div>
      <div><span>{tr("Margine unità")}</span><b className={unita.margine < 0 ? "text-destructive" : ""}>{euro(unita.margine)}</b></div>
      <div aria-live="polite"><span>{tr("Prezzo netto per il")} {valori.obiettivo}%</span><b className="text-primary">{euro(unita.minimo)}</b></div>
    </div> : <p role="alert" className="text-destructive">{sim.errore && tr(sim.errore)}</p>}
    <div className="divide-y border-t text-xs">
      <details>
        <summary>{tr("Costi e criteri di calcolo")} <ChevronDown size={15}/></summary>
        <div className="space-y-2 pb-3 leading-relaxed text-muted-foreground">
          <p>{tr("Costi registrati")} {euro(t.reale)}{t.pagato > 0 && <> (di cui pagati {euro(t.pagato)})</>} + a finire {euro(t.aFinire)} = <b>{euro(t.stima)}</b>. Scostamento dal budget <span className={t.scostamento > 0 ? "font-medium text-destructive" : t.scostamento < 0 ? "font-medium text-emerald-700 dark:text-emerald-400" : ""}>{t.scostamento > 0 ? "+" : ""}{euro(t.scostamento)}</span>{t.scostamento > 0 ? " (costi oltre il budget)" : t.scostamento < 0 ? " (costi sotto il budget)" : ""}.</p>
          <p>Il prezzo obiettivo include i lavori extra e assume pesi invariati. Con il riparto per prezzo, a parità di condizioni il margine percentuale è uguale per tutte le unità.</p>
          <p>Gli importi sono netti. Restano fissi i costi registrati, i lavori extra e le vendite confermate. I residui specifici seguono la commessa collegata. Le modifiche ai criteri simulano una nuova distribuzione dei soli costi comuni residui.</p>
        </div>
      </details>
      <details>
        <summary>{tr("Riparto dei costi comuni a finire per categoria")} {cambiato && "· Simulazione"} <ChevronDown size={15}/></summary>
        <div className="scenario-campi pb-2">
          <label>{tr("Per tutte le categorie")}
            <select disabled={inCorso} className={input} value={comune} onChange={e => riparti({ ...criteri, ...Object.fromEntries(gruppi.map(k => [k, e.target.value as Metodo])) })}>
              {comune === "misto" && <option value="misto" disabled>{tr("Diverso per categoria")}</option>}
              {opzioniMetodo}
            </select>
          </label>
        </div>
        {gruppi.length > 1 && <button type="button" className="mb-2 text-xs font-medium text-primary hover:underline" aria-expanded={personalizza || comune === "misto"}
          onClick={() => pers(!personalizza)}>{personalizza || comune === "misto" ? tr("Nascondi le categorie") : tr("Personalizza per categoria") + " (" + gruppi.length + ")"}</button>}
        {(personalizza || comune === "misto") && <div className="scenario-campi pb-3">{gruppi.map(k => <label key={k}>{categoria(k)}
          <select disabled={inCorso} className={input} value={criteri[k] ?? "attuale"} onChange={e => riparti({...criteri,[k]:e.target.value as Metodo})}>
            {opzioniMetodo}
          </select>
        </label>)}</div>}
        {salvaRiparto && cambiato && <button type="button" disabled={inCorso || !sim.risultati}
          className="mb-3 rounded-md bg-gradient-to-br from-orange-500 to-eic-amber px-3 py-2 text-white disabled:opacity-50" onClick={async () => {
            if (!window.confirm(tr("Applicare i criteri alla stima di tutte le unità della bozza? Sconti e aumenti restano temporanei."))) return;
            scrivi(true); avvisa("");
            try { await salvaRiparto(Object.fromEntries(Object.entries(criteri).filter(([,v])=>v !== "attuale"))); }
            catch (e) { avvisa(e instanceof Error ? e.message : "Impossibile salvare il riparto."); }
            finally { scrivi(false); }
          }}>{tr("Applica solo i criteri alla bozza")}</button>}
        {errore && <p role="alert" className="text-destructive">{tr(errore)}</p>}
      </details>
      {chiaveScenari && <ScenariMargine key={chiaveScenari} chiave={chiaveScenari} piano={piano} righe={righe} ip={ip}
        valido={!!sim.risultati} applica={v=>{
          cambia({sconto:String(v.sconto),aumento:String(v.aumento),obiettivo:String(v.obiettivo)});
          riparti(v.criteri as Record<string,Metodo>);
        }} />}
      {sim.risultati && unita && <details>
        <summary><span className="inline-flex items-center gap-2"><Sparkles size={14} className="text-primary"/>{tr("Prepara una domanda per Silvio AI")}</span><ChevronDown size={15}/></summary>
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
        }}>{tr("Apri bozza in Silvio")}</button>
        <button type="button" className="underline" onClick={async e => {
          const campo = e.currentTarget.parentElement?.querySelector("textarea");
          if (!campo) return;
          try { await navigator.clipboard.writeText(campo.value); copia("Bozza copiata"); }
          catch { campo.select(); copia("Testo selezionato. Copialo manualmente."); }
        }}>{tr("Copia domanda")}</button> <span role="status">{copiato}</span>
      </details>}
    </div>
  </div>;
}
