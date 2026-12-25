import { RETI_ENERGIA } from "../../../../shared/planimetrie/energiaVilla";
import { useMemo, useState } from "react";
import { Route, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { UniformSelect } from "@/components/ui/uniform-select";
import { DATI_CIRCUITO, chiaveTratto, percorsiImpianti, type AttraversamentoImpianto, type Percorso } from "../../../../shared/planimetrie/impianti.ts";
import { LINEE_IMPIANTO, type CollettoreRadiante, type Elemento, type LineaImpianto, type Punto, type StatoPianta, type TracciatoImpianto,
  type ZonaRadiante } from "../../../../shared/planimetrie/modello.ts";
import { predisponiImpianti, type OpzioniPredisposizione } from "../../../../shared/planimetrie/predisponiImpianti.ts";
import { CATALOGO } from "./catalogo";
import { PavimentoRadiantePanel } from "./PavimentoRadiantePanel";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export const NOMI_LINEE: Record<LineaImpianto, string> = { ...RETI_ENERGIA,
  elettrica: "Elettrico", acqua: "Acqua", scarico: "Scarichi", frigorifera: "Rame clima", condensa: "Condensa", riscaldamento: "Riscaldamento",
};
const nomiSimbolo = new Map(CATALOGO.map(v => [String(v.tipo), v.nome]));
const metri = new Intl.NumberFormat(intlCampo(), { maximumFractionDigits: 2 });

const SCENARI_CLIMA = [
  { id: "pdc-split", nome: "PDC con split", generatore: "pompa_calore", distribuzioneClima: "split" },
  { id: "caldaia-split", nome: "Caldaia con split", generatore: "caldaia", distribuzioneClima: "split" },
  { id: "pdc-canali", nome: "PDC con canalizzazione", generatore: "pompa_calore", distribuzioneClima: "canalizzata" },
] as const;

type Props = {
  rete?: LineaImpianto;
  onCambiaRete: (rete: LineaImpianto) => void;
  percorsi: Percorso[];
  daRicollegare: TracciatoImpianto[];
  elementi: Elemento[];
  selezionato?: Percorso;
  anteprima?: Percorso;
  vertici: Punto[] | null;
  sposta: number | null;
  attraversamenti: AttraversamentoImpianto[];
  scalaIncerta: boolean;
  stato: StatoPianta;
  soloRadiante: boolean;
  tetto?: OpzioniPredisposizione["tetto"];
  onPredisponi?: (proposta: ReturnType<typeof predisponiImpianti>) => void;
  onCambiaRadiante: (localeId: string, zona: ZonaRadiante | null) => void;
  posaCollettore: boolean;
  onPosaCollettore: (impostazioni: Omit<CollettoreRadiante, "posizione"> | null) => void;
  onCambiaCollettore: (collettore: CollettoreRadiante | null) => void;
  onScegli: (chiave: string) => void;
  onModifica: () => void;
  onSposta: (indice: number | null) => void;
  onTogliUltimo: () => void;
  onAzzera: () => void;
  onAnnulla: () => void;
  onApplica: () => void;
  onRipristina: (chiave: string) => void;
  onChiudi: () => void;
};

export function TracciatiImpianti({ rete, onCambiaRete, percorsi, daRicollegare, elementi, selezionato, anteprima, vertici, sposta, attraversamenti,
  scalaIncerta, stato, tetto, soloRadiante, onPredisponi, onCambiaRadiante, posaCollettore, onPosaCollettore, onCambiaCollettore,
  onScegli, onModifica, onSposta, onTogliUltimo, onAzzera, onAnnulla, onApplica, onRipristina, onChiudi }: Props) {
  const tr = useT();
  const [prepara, setPrepara] = useState(false);
  const [generatore, setGeneratore] = useState<NonNullable<OpzioniPredisposizione["generatore"]>>("pompa_calore");
  const [climatizzazione, setClimatizzazione] = useState(true);
  const [impiantiVilla, setImpiantiVilla] = useState<OpzioniPredisposizione>({});
  const opziona = <K extends keyof OpzioniPredisposizione>(k: K,v: OpzioniPredisposizione[K]) => setImpiantiVilla(prima=>({...prima,[k]:v}));
  const numero = (etichetta:string, campo:"potenzaGeneratoreKw"|"potenzaClimaKw"|"quotaSboccoCm") =>
    <label className="block text-xs">{tr(etichetta)}
      <input type="number" min="0.01" step="any" className="block h-8 w-full rounded border bg-background px-2" value={impiantiVilla[campo] ?? ""}
        onChange={e=>{const n=e.currentTarget.valueAsNumber; opziona(campo,Number.isFinite(n) && n>0 ? n : undefined);}}/>
    </label>;
  const abilitata = !!onPredisponi;
  const proposta = useMemo(() => prepara && abilitata ? predisponiImpianti(stato, { ...impiantiVilla, tetto, generatore, climatizzazione }) : null, [prepara, stato, abilitata, generatore, climatizzazione, impiantiVilla, tetto]);
  const [confrontoAperto, setConfrontoAperto] = useState(false);
  const confronto = useMemo(() => {
    if (!prepara || !abilitata || !confrontoAperto) return [];
    return SCENARI_CLIMA.map(scenario => {
      const anteprima = predisponiImpianti(stato, { ...impiantiVilla, tetto, climatizzazione: true,
        generatore: scenario.generatore, distribuzioneClima: scenario.distribuzioneClima });
      const tipi = anteprima.stato.elementi.filter(e => e.stato !== "da_demolire").map(e => e.tipo);
      const apparecchi = tipi.filter(tipo => ["pompa_calore","caldaia","unita_canalizzata","split","unita_esterna"].includes(tipo)).length;
      const metriAria = percorsiImpianti(anteprima.stato).percorsi.filter(p => p.linea === "aria_mandata" || p.linea === "aria_ripresa")
        .reduce((metri, p) => metri + p.lunghezzaCm / 100, 0);
      const realizzato = tipi.includes(scenario.generatore) && tipi.includes(scenario.distribuzioneClima === "split" ? "split" : "unita_canalizzata");
      return { ...scenario, apparecchi, metriAria, realizzato };
    });
  }, [prepara, abilitata, confrontoAperto, stato, tetto, impiantiVilla]);
  const dotazioniScenario = useMemo(() => {
    const conteggi = new Map<string, number>();
    const servizi = new Set(["pompa_calore","caldaia","split","unita_esterna","inverter","batteria_accumulo","wallbox",
      "campo_fotovoltaico","unita_canalizzata","bocchetta_mandata","bocchetta_ripresa","terminale_fumi"]);
    for (const elemento of proposta?.aggiunti ?? []) {
      if (servizi.has(elemento.tipo) || elemento.tipo.startsWith("camino_")) {
        conteggi.set(elemento.tipo,(conteggi.get(elemento.tipo) ?? 0) + 1);
      }
    }
    return Array.from(conteggi);
  }, [proposta]);
  const sviluppoScenario = useMemo(() => {
    if (!proposta) return [];
    const metriPerRete = new Map<LineaImpianto, number>();
    for (const p of percorsiImpianti(proposta.stato).percorsi) {
      metriPerRete.set(p.linea, (metriPerRete.get(p.linea) ?? 0) + p.lunghezzaCm / 100);
    }
    return Array.from(metriPerRete);
  }, [proposta]);
  const modifiche = proposta && (proposta.aggiunti.length > 0 || proposta.zoneAggiunte.length > 0 || proposta.collettoreAggiunto);
  const [sezione, setSezione] = useState<"tracciati" | "radiante">(stato.pavimentoRadiante?.length || !percorsi.length ? "radiante" : "tracciati");
  const radiante = soloRadiante || (sezione === "radiante" && !selezionato);
  const reti = LINEE_IMPIANTO.filter(rete => percorsi.some(p => p.linea === rete));
  const simboli = new Map(elementi.map(e => [e.id, e.etichetta ?? nomiSimbolo.get(e.tipo) ?? e.tipo]));
  const nome = (t: Pick<TracciatoImpianto, "daId" | "aId" | "circuito">) => `${simboli.get(t.daId) ?? t.daId} → ${t.circuito ? DATI_CIRCUITO[t.circuito].nome : simboli.get(t.aId) ?? t.aId}`;
  const chiave = selezionato ? chiaveTratto(selezionato) : "";
  const corrente = anteprima ?? selezionato;
  return <aside aria-label={soloRadiante ? tr("Pavimento radiante") : tr("Percorsi impianti")} className="z-[1] max-h-[44dvh] min-h-0 space-y-3 overflow-y-auto border-t bg-background p-3 lg:max-h-none lg:w-[19rem] lg:shrink-0 lg:border-l lg:border-t-0">
    <div className="flex items-center gap-2">
      <Route className="size-4 text-primary" aria-hidden="true" />
      <h3 className="flex-1 text-sm font-semibold">{soloRadiante ? tr("Pavimento radiante") : tr("Percorsi impianti")}</h3>
      <Button variant="ghost" size="icon" className="size-7 max-sm:-my-1 max-sm:size-10" aria-label={tr("Chiudi tracciati impianti")} onClick={onChiudi}><X className="size-4" /></Button>
    </div>
    {!soloRadiante && onPredisponi && <section className="space-y-2">
      {proposta ? <>
        <Button size="sm" variant="outline" aria-expanded={confrontoAperto} onClick={() => setConfrontoAperto(v => !v)}>
          {tr(confrontoAperto ? "Chiudi confronto impianti" : "Confronta soluzioni impiantistiche")}
        </Button>
        {confrontoAperto && <div className="space-y-1 text-xs" aria-label={tr("Scenari a confronto")}>
          {confronto.map(s => <button key={s.id} type="button" className="block w-full rounded border p-2 text-left"
            aria-pressed={climatizzazione && generatore === s.generatore && (impiantiVilla.distribuzioneClima ?? "split") === s.distribuzioneClima}
            onClick={() => { setGeneratore(s.generatore); setClimatizzazione(true); opziona("distribuzioneClima",s.distribuzioneClima); }}>
            <strong>{tr(s.nome)}</strong><span className="block">{tr("{n} apparecchi termici e clima", {n:s.apparecchi})}
            {s.metriAria > 0 && " · " + metri.format(s.metriAria) + " m " + tr("di canali")}</span>
            {!s.realizzato && <span className="text-orange-800">{tr("Posa parziale o configurazione esistente da verificare")}</span>}
          </button>)}
        </div>}
        <label className="block space-y-1 text-xs font-medium"><span>{tr("Generatore di riscaldamento")}</span>
          <UniformSelect value={generatore} onChange={e => setGeneratore(e.target.value as typeof generatore)}>
            <option value="pompa_calore">{tr("Pompa di calore esterna")}</option>
            <option value="caldaia">{tr("Caldaia")}</option>
            <option value="nessuno">{tr("Mantieni la situazione attuale")}</option>
          </UniformSelect>
        </label>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={climatizzazione}
          onChange={e => setClimatizzazione(e.target.checked)} />{tr(impiantiVilla.distribuzioneClima==="canalizzata" ? "Predisponi clima canalizzato e unità esterna" : "Predisponi split e unità esterna clima")}</label>
        <details className="space-y-2 rounded border p-2 text-xs"><summary className="cursor-pointer font-medium">{tr("Scenari impianti ed energia")}</summary>
          <label className="flex gap-2"><input type="checkbox" checked={!!impiantiVilla.accumuloSanitario} onChange={e=>opziona("accumuloSanitario",e.target.checked)}/>{tr("Accumulo per acqua calda sanitaria con serpentina")}</label>
          <label className="flex gap-2"><input type="checkbox" checked={!!impiantiVilla.termoregolazione} onChange={e=>opziona("termoregolazione",e.target.checked)}/>{tr("Termostati nelle stanze riscaldate")}</label>
          <label className="flex gap-2"><input type="checkbox" checked={!!impiantiVilla.ventilazione} onChange={e=>opziona("ventilazione",e.target.checked)}/>{tr("VMC con recupero, terminali e reti separate")}</label>
          {generatore !== "nessuno" && numero("Potenza termica dichiarata del generatore (kW)", "potenzaGeneratoreKw")}
          {climatizzazione && <>
            <label className="block">{tr("Distribuzione climatizzazione")}<UniformSelect value={impiantiVilla.distribuzioneClima ?? "split"}
              onChange={e=>opziona("distribuzioneClima",e.target.value as "split"|"canalizzata")}>
              <option value="split">{tr("Split a parete")}</option><option value="canalizzata">{tr("Canalizzata con mandata e ripresa")}</option>
            </UniformSelect></label>
            {numero("Potenza frigorifera dichiarata (kW)", "potenzaClimaKw")}
          </>}
          <label className="flex gap-2"><input type="checkbox" checked={!!impiantiVilla.fotovoltaico} onChange={e=>opziona("fotovoltaico",e.target.checked)}/>{tr("Collega il fotovoltaico del tetto all’inverter e al quadro")}</label>
          {impiantiVilla.fotovoltaico && <label className="flex gap-2"><input type="checkbox" checked={!!impiantiVilla.accumulo} onChange={e=>opziona("accumulo",e.target.checked)}/>{tr("Inverter ibrido con accumulo DC")}</label>}
          <label className="flex gap-2"><input type="checkbox" checked={!!impiantiVilla.ricaricaAuto} onChange={e=>opziona("ricaricaAuto",e.target.checked)}/>{tr("Wallbox in autorimessa")}</label>
          <label className="block">{tr("Camino")}<UniformSelect value={impiantiVilla.camino ?? ""} onChange={e=>opziona("camino",e.target.value as OpzioniPredisposizione["camino"] || undefined)}>
            <option value="">{tr("Nessuna aggiunta")}</option>
            {(["camino_legna","camino_pellet","camino_gas","camino_elettrico"] as const).map(tipo=><option key={tipo} value={tipo}>{tr(nomiSimbolo.get(tipo)!)}</option>)}
          </UniformSelect></label>
          {impiantiVilla.camino && impiantiVilla.camino!=="camino_elettrico" && numero("Quota sbocco da pavimento del livello (cm)", "quotaSboccoCm")}
        </details>
        <p role="status" className="text-xs">{modifiche
          ? tr("{punti} punti impianto e {zone} nuove zone radianti.", { punti: proposta.aggiunti.length, zone: proposta.zoneAggiunte.length })
          : stato.locali.length ? tr("Nessuna dotazione da aggiungere.") : tr("Disegna un locale interno per iniziare.")}</p>
        {dotazioniScenario.length > 0 && <ul className="space-y-0.5 text-xs">{dotazioniScenario.map(([tipo,n]) =>
          <li key={tipo}>{tr(nomiSimbolo.get(tipo) ?? tipo)} · {n}</li>)}</ul>}
        {sviluppoScenario.length > 0 && <details className="text-xs"><summary>{tr("Metri stimati per rete nello scenario")}</summary>
          <dl>{sviluppoScenario.map(([linea, misura]) => <div key={linea} className="flex justify-between gap-2">
            <dt>{tr(NOMI_LINEE[linea])}</dt><dd>{metri.format(misura)} m</dd></div>)}</dl>
        </details>}
        {proposta.collettoreAggiunto && <p className="text-xs">{tr("Incluso il collettore del pavimento radiante.")}</p>}
        {modifiche && <p className="text-xs text-muted-foreground">{tr("Posizioni e collegamenti sono preliminari. Verifica gli allacci, il recapito e la pendenza della condensa sul posto.")}</p>}
        {!!proposta.avvisi.length && <ul className="list-disc pl-4 text-xs">{proposta.avvisi.map(a => <li key={a}>{a}</li>)}</ul>}
        <div className="flex gap-1.5">
          {modifiche && <Button size="sm" onClick={() => { onPredisponi(proposta); setPrepara(false); }}>{tr("Applica al progetto")}</Button>}
          <Button size="sm" variant="outline" onClick={() => setPrepara(false)}>{modifiche ? tr("Annulla") : tr("Chiudi anteprima")}</Button>
        </div>
      </> : <Button size="sm" disabled={vertici !== null || posaCollettore} onClick={() => setPrepara(true)}>{tr("Predisponi impianti")}</Button>}
    </section>}
    {!soloRadiante && <div className="flex gap-1.5">
      <Button type="button" size="sm" variant={radiante ? "outline" : "secondary"} aria-pressed={!radiante}
        onClick={() => { onPosaCollettore(null); setSezione("tracciati"); }}>{tr("Percorsi")}</Button>
      <Button type="button" size="sm" variant={radiante ? "secondary" : "outline"} aria-pressed={radiante} onClick={() => { onScegli(""); setSezione("radiante"); }}>{tr("Pavimento radiante")}</Button>
    </div>}
    {scalaIncerta && <p className="rounded-md bg-orange-50 p-2 text-xs text-orange-900">{tr("Riscontra la scala prima di usare i metri nel computo.")}</p>}
    {radiante ? <PavimentoRadiantePanel stato={stato} scalaIncerta={scalaIncerta} inPosa={posaCollettore} onCambia={onCambiaRadiante}
      onPosa={onPosaCollettore} onCollettore={onCambiaCollettore} /> : <>
    {rete ? <>
      <label className="block space-y-1 text-xs font-medium"><span>{tr("Rete")}</span>
        <UniformSelect value={rete} onChange={e => onCambiaRete(e.target.value as LineaImpianto)}>
          {reti.map(r => <option key={r} value={r}>{tr(NOMI_LINEE[r])}</option>)}
        </UniformSelect>
      </label>
      <label className="block space-y-1 text-xs font-medium"><span>{tr("Tratto")}</span>
        <UniformSelect value={chiave} onChange={e => onScegli(e.target.value)}>
          <option value="">{tr("Seleziona un tratto")}</option>
          {percorsi.filter(p => p.linea === rete).map((p, i) => <option key={chiaveTratto(p)} value={chiaveTratto(p)}>
            {i + 1} · {nome(p)} · {metri.format(p.lunghezzaCm / 100)} m
          </option>)}
        </UniformSelect>
      </label>
    </> : <p className="text-xs text-muted-foreground">{tr("Posa punti impianto e la relativa partenza sulla pianta per iniziare.")}</p>}
    {corrente && <div className="space-y-2 rounded-md border p-2.5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium">{nome(corrente)}</p>
        <output aria-label={tr("Lunghezza del tratto")} className="shrink-0 text-sm font-semibold tabular-nums">{metri.format(corrente.lunghezzaCm / 100)} m</output>
      </div>
      <p className="text-xs text-muted-foreground">{tr("Sviluppo senza sfrido, con calate stimate.")}</p>
      {corrente.circuito && <p className="text-xs text-muted-foreground">
        {tr("Sezione indicativa {sezione} mm². Da verificare con carico, percorso, posa e protezioni prima di installare.", { sezione: metri.format(DATI_CIRCUITO[corrente.circuito].sezioneIndicativa) })}
      </p>}
      {vertici === null ? <div className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" onClick={onModifica}>{corrente.vertici ? tr("Modifica percorso") : tr("Disegna percorso")}</Button>
        {corrente.vertici && <Button type="button" size="sm" variant="ghost" onClick={() => onRipristina(chiave)}>{tr("Ripristina stima")}</Button>}
      </div> : <>
        <p className="text-xs text-muted-foreground">
          {sposta !== null ? tr("Tocca la nuova posizione del punto {sposta}.", { sposta: sposta + 1 }) : vertici.length
            ? tr("Tocca la pianta per aggiungere un vertice o scegli quale spostare.")
            : tr("Percorso diretto in anteprima. Tocca la pianta per aggiungere una svolta.")}
        </p>
        {!!vertici.length && <div className="flex flex-wrap gap-1" aria-label={tr("Vertici del percorso")}>
          {vertici.map((_, i) => <Button key={i} size="sm" variant={sposta === i ? "secondary" : "outline"} className="h-7 px-1.5 text-xs"
            aria-pressed={sposta === i} onClick={() => onSposta(sposta === i ? null : i)}>{tr("Punto {i}", { i: i + 1 })}</Button>)}
        </div>}
        {!!vertici.length && <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" className="h-7 px-1.5 text-xs" onClick={onTogliUltimo}>{tr("Togli ultimo punto")}</Button>
          {vertici.length>1 && <Button size="sm" variant="ghost" className="h-7 px-1.5 text-xs" onClick={onAzzera}>{tr("Azzera punti")}</Button>}
        </div>}
        <div className="flex flex-wrap gap-1.5">
          <Button type="button" size="sm" onClick={onApplica}>{tr("Applica tracciato")}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={onAnnulla}>{tr("Annulla tracciato")}</Button>
        </div>
      </>}
    </div>}
    {!!attraversamenti.length && <section aria-label={tr("Interferenze in pianta")} className="space-y-1 rounded-md border border-orange-200 bg-orange-50 p-2.5 text-xs text-orange-950">
      <p className="font-medium">{tr(attraversamenti.length === 1 ? "{n} interferenza da verificare" : "{n} interferenze da verificare", { n: attraversamenti.length })}</p>
      <ul className="space-y-1">{attraversamenti.map((a, i) => <li key={i}>
        {a.aperturaId ? tr("Apertura {aperturaId}", { aperturaId: String(a.aperturaId ?? "") }) : a.tipoMuro === "portante" ? tr("Parete indicata come portante") : a.tipoMuro === "esterno" ? tr("Parete esterna") : tr("Tramezzo")}
      </li>)}</ul>
      <p>{tr("Controlla la quota di posa sul progetto.")}</p>
    </section>}
    {!!daRicollegare.length && <div className="space-y-1 rounded-md border p-2.5 text-xs">
      <p className="font-medium">{tr("Tratti da ricollegare")}</p>
      <p className="text-muted-foreground">{tr("I simboli di questi tratti formano ora collegamenti diversi. Ridisegna il nuovo tratto.")}</p>
      {daRicollegare.map(t => <div key={chiaveTratto(t)} className="flex items-center justify-between gap-1">
        <span>{nome(t)}</span>
        <Button variant="ghost" size="sm" className="h-7" onClick={() => onRipristina(chiaveTratto(t))}>{tr("Rimuovi")}</Button>
      </div>)}
    </div>}
    </>}
  </aside>;
}
