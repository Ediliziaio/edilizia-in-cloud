import { UniformSelect } from "@/components/ui/uniform-select";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Loader2, PenLine, ScanLine, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { cn } from "@/lib/utils";
import { useSalvaVersionePlanimetria } from "@/lib/planimetrie/archivio";
import { aggiungiTracciaSullaTavola, aggiornaLarghezzaTavolaIndicativa, esaminaPropostaTavola, ETICHETTE_TAVOLA, leggiTavolaArchiviata, localePerSuperficie, trascriviSuperficieTavola, type TipoTracciaTavola } from "@/lib/planimetrie/letturaAssistita";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import { TIPI_TAVOLA, type ElementoLetturaTavola, type PuntoTavola, type TipoTavola } from "../../../shared/planimetrie/letturaAssistita.ts";
import type { Livello, Planimetria } from "../../../shared/planimetrie/modello.ts";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { RicostruzioneTavolaDialog } from "./RicostruzioneTavolaDialog";

const FILTRI: Record<TipoTavola, string> = { muro: "Muri", porta: "Porte", finestra: "Finestre", scala: "Scale", locale: "Locali", terrazzo: "Terrazzi", superficie: "Superfici" };
const nomeProposta = (p: ElementoLetturaTavola) => p.tipo === "superficie" ? `${p.nome ? p.nome+" · " : ""}${p.superficieMq?.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²` : p.nome ?? `${ETICHETTE_TAVOLA[p.tipo]} ${p.id.split("-").at(-1)}`;
const STRUMENTI_TRACCIA = [{ tipo: "muro", nome: "Traccia muro" }, { tipo: "porta", nome: "Segna porta" }, { tipo: "finestra", nome: "Segna finestra" }] as const;

export function LetturaAssistitaTavola({ documento, livello, tavola, id, versione, puoScrivere, onCorrezioni }: {
  documento: Planimetria;
  livello: Livello;
  tavola: string;
  id: string;
  versione: number;
  puoScrivere: boolean;
  onCorrezioni?: () => void;
}) {
  const t = useT();
  const [bozza, setBozza] = useState(documento);
  const [propostaSuperficie, setPropostaSuperficie] = useState("");
  const [attiva, setAttiva] = useState<string>();
  const [filtro, setFiltro] = useState<TipoTavola | "tutti">("tutti");
  const [ingrandita, setIngrandita] = useState(false);
  const [inCorso, setInCorso] = useState(false);
  const [avviso, setAvviso] = useState("");
  const [errore, setErrore] = useState("");
  const [propostaBozza, setPropostaBozza] = useState(false);
  const [bozzaIndicativa, setBozzaIndicativa] = useState(false);
  const [larghezzaTavola, setLarghezzaTavola] = useState(String((livello.ricalco?.larghezzaCm ?? 1000) / 100));
  const [spessore, setSpessore] = useState("15");
  const [strumento, setStrumento] = useState<TipoTracciaTavola | "superficie" | null>(null);
  const [mqTrascritti, setMqTrascritti] = useState("");
  const [primoPunto, setPrimoPunto] = useState<PuntoTavola | null>(null);
  const [ricostruzione, setRicostruzione] = useState(false);
  const [ultimaRicostruzione, setUltimaRicostruzione] = useState<{ prima: Planimetria; dopo: Planimetria }>();
  const controller = useRef<AbortController | undefined>(undefined);
  const scrittura = useRef(false);
  const salvaVersione = useSalvaVersionePlanimetria();
  const piano = bozza.livelli.find((p) => p.id === livello.id) ?? livello;
  const lettura = piano.letturaAssistita?.percorso === piano.ricalco?.percorso ? piano.letturaAssistita : undefined;
  const elementi = lettura?.elementi ?? [];
  const riprovaScritte = !!lettura && !lettura.superficiLette;
  const visibili = elementi.filter((e) => e.stato !== "scartato" && (filtro === "tutti" || e.tipo === filtro));
  const selezionata = visibili.find((e) => e.id === attiva);
  const localeSuperficie = selezionata?.tipo === "superficie" ? localePerSuperficie(piano, selezionata, selezionata.stato === "inserito" ? selezionata.propostaId : propostaSuperficie || undefined) : undefined;
  const daVerificare = elementi.filter((e) => e.stato === "da_verificare").length;
  const inseriti = elementi.filter((e) => e.stato === "inserito").length;
  const calibrata = piano.ricalco?.calibrata === true;
  const puoTracciare = puoScrivere && !!piano.ricalco && (calibrata || bozzaIndicativa);
  const occupato = inCorso || salvaVersione.isPending;
  const modifica = bozza !== documento;
  useSettingsDraftGuard(modifica);
  useEffect(() => () => controller.current?.abort(), []);

  const analizza = async () => {
    if (controller.current || !piano.ricalco?.percorso || !puoScrivere) return;
    const percorso = piano.ricalco.percorso;
    const avvio = new AbortController();
    controller.current = avvio;
    setInCorso(true);
    setErrore("");
    setAvviso("");
    try {
      const esito = await leggiTavolaArchiviata(tavola, avvio.signal);
      if (avvio.signal.aborted) return;
      if (!lettura && !esito.elementi.length) { setAvviso(t("Non ho trovato elementi leggibili. Puoi ricalcare la tavola nell’editor.")); return; }
      setAvviso([...(!esito.etichetteLette ? [t("Il lettore locale delle scritte non ha risposto. Le proposte grafiche sono disponibili.")] : []), ...esito.avvisi.map(a=>t(a))].join(" "));
      const soloManuali = lettura?.elementi.every(e => e.puntoTrascritto || e.id.includes("-traccia-"));
      const rilevate = lettura ? [...lettura.elementi, ...esito.elementi.filter((e) => (soloManuali || e.tipo === "locale" || e.tipo === "terrazzo" || e.tipo === "superficie") && !lettura.elementi.some((p) => p.id === e.id)).slice(0, Math.max(0, 400 - lettura.elementi.length))] : esito.elementi;
      setBozza((d) => ({ ...d, livelli: d.livelli.map((l) => l.id === livello.id ? {
        ...l, letturaAssistita: { percorso, elementi: rilevate, etichetteLette: esito.etichetteLette, superficiLette: esito.etichetteLette },
      } : l) }));
    } catch (e) {
      if (!avvio.signal.aborted) setErrore(e instanceof Error ? e.message : t("Lettura della tavola non riuscita."));
    } finally {
      controller.current = undefined;
      if (!avvio.signal.aborted) setInCorso(false);
    }
  };

  const esamina = (esito: "inserito" | "scartato") => {
    if (!selezionata || occupato || !puoScrivere) return;
    try {
      setBozza(esaminaPropostaTavola(bozza, livello.id, selezionata.id, esito, bozzaIndicativa, propostaSuperficie || undefined));
      setErrore("");
      if (esito === "scartato") setAttiva(undefined);
    } catch (e) { setErrore(e instanceof Error ? e.message : t("Proposta non applicata.")); }
  };

  const salva = async () => {
    if (!modifica || !puoScrivere || occupato || scrittura.current) return;
    scrittura.current = true;
    setErrore("");
    try {
      await salvaVersione.mutateAsync({ planimetriaId: id, documento: bozza, versioneAttesa: versione, nota: `Lettura assistita · ${livello.nome}` });
      toast.success(t("Verifiche salvate"));
    } catch (e) { setErrore(e instanceof Error ? e.message : t("Verifiche non salvate.")); }
    finally { scrittura.current = false; }
  };

  const iniziaBozza = () => {
    if (!piano.ricalco || !puoScrivere || occupato) return;
    try {
      const metri = Number(larghezzaTavola.trim().replace(",", "."));
      if (Math.abs(metri * 100 - piano.ricalco.larghezzaCm) > 0.01 || !Number.isFinite(metri)) {
        setBozza(aggiornaLarghezzaTavolaIndicativa(bozza, livello.id, metri));
      }
      setBozzaIndicativa(true);
      setPropostaBozza(false);
      setErrore("");
    } catch (e) {
      setErrore(e instanceof Error ? e.message : t("La scala di lavoro non è disponibile."));
    }
  };

  const tracciaPunto = (punto: PuntoTavola) => {
    if (!strumento || !puoScrivere || occupato) return;
    if (strumento === "superficie") { setPrimoPunto(punto); setErrore(""); return; }
    if (!puoTracciare) return;
    if (!primoPunto) { setPrimoPunto(punto); setErrore(""); return; }
    try {
      const traccia = aggiungiTracciaSullaTavola(bozza, livello.id, strumento, primoPunto, punto,
        strumento === "muro" ? Number(spessore.trim().replace(",", ".")) : 2);
      setBozza(traccia.documento);
      setAttiva(traccia.id);
      setFiltro("tutti");
      setErrore("");
      setPrimoPunto(null);
    } catch (e) {
      setErrore(e instanceof Error ? e.message : t("Il tratto non si può aggiungere."));
      setPrimoPunto(null);
    }
  };

  const trascrivi = () => {
    if (!primoPunto || !puoScrivere || occupato) return;
    try {
      const risultato = trascriviSuperficieTavola(bozza, piano.id, primoPunto, mqTrascritti);
      setBozza(risultato.documento);
      setAttiva(risultato.id);
      setFiltro("superficie");
      setStrumento(null);
      setPrimoPunto(null);
      setMqTrascritti("");
      setErrore("");
    } catch (e) { setErrore(e instanceof Error ? e.message : t("Trascrizione non riuscita.")); }
  };

  const seleziona = (elemento: ElementoLetturaTavola) => { setAttiva(elemento.id); setErrore(""); };
  const larghezzaImmagine = Math.round(560 / (livello.ricalco?.proporzione || 1));

  return <section aria-label={t("Lettura assistita della tavola")} className="overflow-hidden rounded-2xl border bg-card shadow-sm">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">{t("Verifica tavola · {nome}", { nome: String(livello.nome ?? "") })}</h2>
          <span className={cn("rounded-full px-2 py-0.5 text-xs", calibrata ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-950")}>{calibrata ? t("Scala impostata") : bozzaIndicativa || piano.riscontroScala?.stato === "da_verificare" ? t("Scala indicativa") : t("Scala da impostare")}</span>
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">{lettura ? t("{daVerificare} da verificare · {inseriti} aggiunti al disegno", { daVerificare, inseriti })
          : t("Evidenzia possibili muri, aperture, scale ed etichette sulla tavola originale.")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {onCorrezioni && <Button type="button" size="sm" variant="outline" disabled={modifica || occupato} onClick={onCorrezioni}>{t("Correzioni della pianta")}</Button>}
        {puoScrivere && <Button asChild size="sm" variant="outline"><Link to={percorsiPlanimetrie.modifica(id, livello.id)}>{t("Apri l’editor")}</Link></Button>}
        {puoScrivere && (!lettura || riprovaScritte) && <Button type="button" size="sm" variant={lettura ? "outline" : "default"} className="gap-1.5" onClick={() => void analizza()} disabled={occupato}>
          {inCorso ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> : <ScanLine className="h-4 w-4" aria-hidden="true" />}
          {inCorso ? t("Analisi in corso…") : lettura ? t("Riprova lettura scritte") : t("Riconosci elementi")}
        </Button>}
        {puoScrivere && (lettura || modifica) && <Button type="button" size="sm" onClick={() => void salva()} disabled={!modifica || occupato}>{inseriti ? t("Salva modello modificabile") : t("Salva verifiche")}</Button>}
        {puoScrivere && !!daVerificare && <Button type="button" size="sm" variant="outline" disabled={!puoTracciare || occupato} onClick={()=>setRicostruzione(true)}>{t("Ricostruisci selezione")}</Button>}
        {ultimaRicostruzione && bozza===ultimaRicostruzione.dopo && <Button type="button" size="sm" variant="ghost" disabled={occupato || !puoScrivere}
          onClick={()=>{setBozza(ultimaRicostruzione.prima);setUltimaRicostruzione(undefined);setAvviso(t("Ricostruzione annullata. Le letture restano disponibili."));}}>{t("Annulla ricostruzione")}</Button>}
      </div>
    </header>

    {ricostruzione && <RicostruzioneTavolaDialog documento={bozza} livelloId={livello.id} scalaIndicativa={bozzaIndicativa} tavola={tavola} onClose={()=>setRicostruzione(false)}
      onApplica={esito=>{setUltimaRicostruzione({prima:bozza,dopo:esito.documento});setBozza(esito.documento);setAvviso(t("Anteprima applicata alla bozza. Controlla i contorni e salva il modello modificabile."));setErrore("");}}/>}

    {puoScrivere && piano.ricalco && <section className="space-y-2 border-b bg-muted/25 p-3" aria-label={t("Ricostruzione modificabile")}>
      <Button type="button" variant={strumento === "superficie" ? "secondary" : "outline"} size="sm" aria-pressed={strumento === "superficie"} disabled={occupato}
        onClick={() => { setStrumento(strumento === "superficie" ? null : "superficie"); setPrimoPunto(null); setMqTrascritti(""); setErrore(""); }}>{t("Indica superficie")}</Button>
      {strumento === "superficie" && <div className="flex flex-wrap items-end gap-2">
        <p aria-live="polite" className="w-full text-xs text-muted-foreground">{primoPunto ? t("Trascrivi la superficie indicata in questo punto della tavola.") : t("Tocca il centro della scritta sulla tavola. Da tastiera puoi posizionare il punto con le frecce.")}</p>
        <label className="grid gap-1 text-xs font-medium">{t("Superficie sulla tavola (m²)")}
          <Input inputMode="decimal" className="h-8 w-28" value={mqTrascritti} disabled={!primoPunto || occupato} onChange={e => setMqTrascritti(e.target.value)} />
        </label>
        <Button type="button" size="sm" onClick={trascrivi} disabled={!primoPunto || !mqTrascritti.trim() || occupato}>{t("Verifica trascrizione")}</Button>
      </div>}
      {!puoTracciare && !propostaBozza && <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => setPropostaBozza(true)}>
        <PenLine className="h-4 w-4" aria-hidden="true" />{t("Crea una bozza modificabile")}
      </Button>}
      {!puoTracciare && propostaBozza && <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1 text-xs font-medium" htmlFor="larghezza-tavola-indicativa">{t("Larghezza di lavoro del foglio (m)")}
          <Input id="larghezza-tavola-indicativa" inputMode="decimal" className="h-8 w-36" value={larghezzaTavola} onChange={(e) => setLarghezzaTavola(e.target.value)} />
        </label>
        <Button size="sm" type="button" disabled={occupato} onClick={iniziaBozza}>{t("Usa scala indicativa")}</Button>
        <p className="w-full text-xs text-muted-foreground">{t("La bozza si può modificare nell’editor. Verifica le quote prima del computo.")}</p>
      </div>}
      {puoTracciare && <>
        <div className="flex flex-wrap items-end gap-2">
          {STRUMENTI_TRACCIA.map(({ tipo, nome }) => <Button type="button" key={tipo} variant={strumento === tipo ? "secondary" : "outline"} size="sm"
            aria-pressed={strumento === tipo} disabled={occupato} onClick={() => { setStrumento(tipo); setPrimoPunto(null); setErrore(""); }}>{t(nome)}</Button>)}
          {strumento === "muro" && <label className="flex flex-wrap items-center gap-2 text-xs font-medium" htmlFor="spessore-muro-tavola">{t("Spessore (cm)")}
            <Input id="spessore-muro-tavola" inputMode="decimal" className="h-8 w-20" value={spessore} onChange={e => setSpessore(e.target.value)} />
          </label>}
          {strumento && strumento !== "superficie" && <Button type="button" size="sm" variant="ghost" onClick={() => { setStrumento(null); setPrimoPunto(null); }}>{t("Termina ricalco")}</Button>}
        </div>
        {strumento !== "superficie" && <p aria-live="polite" className="text-xs text-muted-foreground">{strumento ? primoPunto ? t("Seleziona il secondo estremo.") : t("Seleziona il primo estremo sulla tavola.")
          : t("Traccia gli assi delle pareti, poi posiziona porte e finestre sulle pareti disegnate.")}</p>}
      </>}
    </section>}
    {avviso && <p role="status" className="border-b bg-muted/30 px-4 py-2 text-sm">{avviso}</p>}
    <div className={cn(lettura && "grid lg:grid-cols-[minmax(0,1fr)_19rem]")}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card px-3 py-2">
          <span className="text-xs text-muted-foreground">{lettura ? t("Arancione da verificare · Verde aggiunto") : t("Tavola originale")}</span>
          <Button type="button" size="sm" variant="ghost" className="h-7 gap-1.5" onClick={() => setIngrandita((v) => !v)}>
            {ingrandita ? <ZoomOut className="h-4 w-4" aria-hidden="true" /> : <ZoomIn className="h-4 w-4" aria-hidden="true" />} {ingrandita ? t("Adatta tavola") : t("Ingrandisci tavola")}
          </Button>
        </div>
        <div className="max-h-[65vh] overflow-auto bg-slate-50 p-3 dark:bg-muted/25">
          <figure className="relative mx-auto" style={{ width: ingrandita ? `${larghezzaImmagine * 1.7}px` : `min(100%, ${larghezzaImmagine}px)` }}>
            <img src={tavola} alt={t("Tavola originale · {nome}", { nome: String(livello.nome ?? "") })} className="block h-auto w-full" draggable={false}/>
            {visibili.filter(e => !strumento || e.stato === "inserito").map((e) => <button key={e.id} type="button" onClick={() => seleziona(e)} aria-label={t("Mostra sulla tavola {e}", { e: String(nomeProposta(e) ?? "") })} aria-pressed={e.id === attiva} tabIndex={strumento ? -1 : undefined}
              className={cn("absolute min-h-2 min-w-2 rounded-sm border transition-colors focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
                e.stato === "inserito" ? "border-emerald-700 bg-emerald-400/15 hover:bg-emerald-400/40" : "border-amber-700/80 bg-amber-300/20 hover:bg-amber-400/45",
                e.id === attiva && "z-10 border-2 ring-2 ring-blue-700 ring-offset-1", strumento && "pointer-events-none")}
              style={{ left: `${e.zona.x * 100}%`, top: `${e.zona.y * 100}%`, width: `${e.zona.larghezza * 100}%`, height: `${e.zona.altezza * 100}%` }} />)}
            {strumento && <button type="button" className="absolute inset-0 z-30 cursor-crosshair focus-visible:outline focus-visible:outline-primary"
              aria-label={t("Seleziona un punto sul foglio")}
              onKeyDown={e => {
                if (strumento !== "superficie" || !["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Enter", " "].includes(e.key)) return;
                e.preventDefault();
                const p = primoPunto ?? { x: .5, y: .5 };
                const passo = e.shiftKey ? .001 : .01;
                tracciaPunto({ x: Math.max(0, Math.min(1, p.x + passo * (Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft")))),
                  y: Math.max(0, Math.min(1, p.y + passo * (Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp")))) });
              }}
              onClick={(e) => {
                if (e.detail === 0) return;
                const r = e.currentTarget.getBoundingClientRect();
                tracciaPunto({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
              }}>
              {primoPunto && <span className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-white"
                style={{ left: `${primoPunto.x * 100}%`, top: `${primoPunto.y * 100}%` }} />}
            </button>}
          </figure>
        </div>
      </div>
      {lettura && <aside aria-label={t("Elementi da verificare")} className="min-w-0 space-y-3 border-t p-3 lg:border-l lg:border-t-0">
        <div className="flex flex-wrap gap-1.5" aria-label={t("Filtra gli elementi")}>
          <Button type="button" size="sm" className="h-7 px-2 text-xs" variant={filtro === "tutti" ? "default" : "outline"} aria-pressed={filtro === "tutti"} onClick={() => setFiltro("tutti")}>{t("Tutti")}</Button>
          {TIPI_TAVOLA.map((tipo) => {
            const quanti = elementi.filter((e) => e.tipo === tipo && e.stato !== "scartato").length;
            return <Button key={tipo} type="button" size="sm" className="h-7 px-2 text-xs" variant={filtro === tipo ? "default" : "outline"} aria-pressed={filtro === tipo} disabled={!quanti}
              onClick={() => setFiltro(tipo)}>{t(FILTRI[tipo])} {quanti}</Button>;
          })}
        </div>
        {!calibrata && puoScrivere && <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-950">{bozzaIndicativa
          ? t("Per usare le quantità, prima verifica la scala della bozza.")
          : t("Puoi impostare una quota nota nell’editor o iniziare una bozza in scala indicativa.")}</p>}
        {selezionata && <div className="space-y-2 rounded-lg border bg-muted/35 p-2.5">
          <p className="break-words text-sm font-semibold">{nomeProposta(selezionata)}</p>
          {selezionata.puntoTrascritto && <p className="text-xs text-muted-foreground">{t("Trascritta a mano dalla tavola")}</p>}
          {selezionata.stato === "inserito" ? <p className="text-xs text-emerald-700">{localeSuperficie ? t("Associata a {nome}", { nome: localeSuperficie.nome }) : t("Aggiunto al disegno")}</p> : <>
            {selezionata.tipo === "superficie" && piano.proposte.length > 0 && <label className="grid gap-1 text-xs font-medium">
              {t("Associa nel disegno")}
              <UniformSelect className="h-8 rounded-md border bg-background px-2 text-sm" value={propostaSuperficie} onChange={e => { setPropostaSuperficie(e.target.value); setErrore(""); }}>
                <option value="">{t("Stato di fatto")}</option>
                {piano.proposte.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}
              </UniformSelect>
            </label>}
            <p className="text-xs text-muted-foreground">{selezionata.tipo === "superficie"
              ? localeSuperficie ? t("Associa la superficie indicata a {nome}.", { nome: localeSuperficie.nome }) : t("Verifica il perimetro nell’editor. La scritta deve ricadere in un solo locale.")
              : selezionata.tipo === "locale" ? t("La scritta diventa il nome della stanza se il perimetro è chiuso, oppure un’etichetta sul disegno.")
              : selezionata.tipo === "terrazzo" ? t("Controlla che il contorno delimiti uno spazio esterno praticabile. Confermandolo aggiungi un terrazzo modificabile alla pianta.")
              : selezionata.tipo === "scala" ? t("Verifica rampa, verso e dislivello sul disegno.")
              : t("Verifica posizione e dimensioni rispetto alla tavola.")}</p>
            {localeSuperficie?.superficieDichiarataMq != null && localeSuperficie.superficieDichiarataMq !== selezionata.superficieMq && <p className="text-xs text-amber-800">{t("Sostituisce la superficie indicata di {mq} m².", { mq: localeSuperficie.superficieDichiarataMq.toLocaleString("it-IT") })}</p>}
            {puoScrivere && <div className="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" onClick={() => esamina("inserito")} disabled={(selezionata.tipo === "superficie" ? !localeSuperficie : !puoTracciare) || occupato}>{selezionata.tipo === "superficie" ? t("Conferma superficie") : bozzaIndicativa ? t("Aggiungi alla bozza") : t("Conferma e aggiungi")}</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => esamina("scartato")} disabled={occupato}>{t("Scarta")}</Button>
            </div>}
          </>}
        </div>}
        <ul className="max-h-64 space-y-1 overflow-y-auto" aria-label={t("Proposte sulla tavola")}>
          {visibili.map((e) => <li key={e.id}>
            <Button type="button" size="sm" variant={attiva === e.id ? "secondary" : "ghost"} className="h-auto min-h-8 w-full justify-start gap-2 whitespace-normal px-2 py-1.5 text-left" onClick={() => seleziona(e)} aria-pressed={attiva === e.id}>
              {e.stato === "inserito" ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" /> : <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />}
              {nomeProposta(e)}
            </Button>
          </li>)}
        </ul>
      </aside>}
    </div>
    {errore && <p role="alert" className="border-t bg-destructive/5 px-4 py-3 text-sm text-destructive">{errore}</p>}
  </section>;
}
