import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronLeft, ChevronRight, List, RotateCcw } from "lucide-react";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import type { VerificaLettura, ZonaFotoDocumento } from "../../../shared/planimetrie/letturaTipi.ts";
import { confermaVerifica, controlloPrimaDellUso, quotaLontana, revocaVerifica, valoreSulDisegno, verificaConfermata, verificheDelDocumento } from "../../../shared/planimetrie/verificaDocumento.ts";
import { applicaQuotaDocumento } from "@/lib/planimetrie/confermaQuoteDocumento";
import type { ArchivioRicalco } from "@/lib/planimetrie/ricalco";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { domandaVerifica } from "@/lib/planimetrie/domandaVerifica";
import { ScalaPrimoPasso } from "./ScalaPrimoPasso";
import { VerificaSuperficie } from "./VerificaSuperficie";
import { FotoDocumentoVerifica } from "./FotoDocumentoVerifica";
import { RispostaSigla } from "./RispostaSigla";
import { daPlanimetria } from "./editor/adattatore";
import { impostaZoneFoto } from "@/lib/planimetrie/zoneFotoDocumento";
import { StatoVerificaDocumento } from "./ControlloPrimaDellUso";
import { useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export interface SorgenteDocumentoPianta { file: Blob; nome: string; foglio?: ZonaFotoDocumento }
const num = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });

export function ConfrontoDocumentoPianta({ documento, verificaIniziale, livelloId, sorgente, archivio, onAggiorna, onSeleziona, onVerificaScala, solaLettura }: {
  documento: Planimetria; verificaIniziale?: string; livelloId?: string; sorgente?: SorgenteDocumentoPianta; archivio?: ArchivioRicalco;
  onAggiorna: (d: Planimetria, scalaPiano?: boolean) => void; onSeleziona?: (v: VerificaLettura, aggiornato?: Planimetria) => void; onVerificaScala?: () => void; solaLettura?: boolean;
}) {
  const t = useT();
  const [attivaId, setAttivaId] = useState<string>(verificaIniziale);
  // La scala viene prima, a meno che non si arrivi qui per una voce precisa.
  const [suScala, setSuScala] = useState(!verificaIniziale);
  const [elenco, setElenco] = useState(false);
  const [indicata, setIndicata] = useState(verificaIniziale);
  if (verificaIniziale !== indicata) { setIndicata(verificaIniziale); if (verificaIniziale) { setAttivaId(verificaIniziale); setSuScala(false); } }
  const [ricerca, setRicerca] = useState("");
  const [fotoGrande, setFotoGrande] = useState(false);
  const verifiche = useMemo(() => verificheDelDocumento(documento), [documento]);
  const attiva = verifiche.find(v => v.id === attivaId) ?? verifiche.find(v => !verificaConfermata(documento, v)) ?? verifiche[0];
  const idFoto = attiva?.riferimento?.livelloId ?? livelloId;
  const livello = documento.livelli.find(l => l.id === idFoto) ?? documento.livelli[0];
  const percorso = documento.letturaDocumento?.sorgente?.percorso ?? livello?.ricalco?.percorso;
  const nomeFoto = sorgente?.nome ?? documento.letturaDocumento?.sorgente?.nome ?? percorso?.split("/").at(-1);
  const foto = useQuery({ queryKey: ["documento-pianta-foto", percorso], enabled: !!percorso && !!archivio && !sorgente, queryFn: () => archivio!.url(percorso!), staleTime: 60 * 60_000 });
  const aperte = verifiche.filter(v => !verificaConfermata(documento, v));
  const fatte = verifiche.length - aperte.length;
  const controllo = useMemo(() => controlloPrimaDellUso(documento, "computo"), [documento]);
  const totale = verifiche.length + controllo.correzioni.length;
  const conFoto = !!sorgente || !!percorso;
  const scale = controllo.correzioni.filter(c => c.scala);
  const altreCorrezioni = controllo.correzioni.filter(c => !c.scala);
  const pianoScala = (scale.find(c => c.livelloId === livelloId) ?? scale[0])?.livelloId;
  const mostraScala = !!pianoScala && (suScala || !attiva);
  // Le voci in fila: la scala, se manca, è la numero uno.
  const primaVoce = pianoScala ? 1 : 0;
  const posizione = mostraScala ? 0 : verifiche.indexOf(attiva) + primaVoce;
  const quante = verifiche.length + primaVoce;
  const nomeVoce = (v: VerificaLettura) => [
    documento.livelli.length > 1 && documento.livelli.find(l => l.id === v.riferimento?.livelloId)?.nome,
    domandaVerifica(documento, v, t).titolo,
  ].filter(Boolean).join(" · ");
  const filtro = ricerca.trim().toLocaleLowerCase();
  const risultati = filtro ? verifiche.filter(v => `${nomeVoce(v)} ${v.descrizione}`.toLocaleLowerCase().includes(filtro)) : verifiche;
  const piantaFoto = useMemo(() => daPlanimetria(documento, idFoto), [documento, idFoto]);
  const seleziona = (v: VerificaLettura) => { setSuScala(false); setElenco(false); setRicerca(""); setAttivaId(v.id); onSeleziona?.(v); };
  const vai = (n: number) => { if (n < primaVoce) { setSuScala(true); setElenco(false); } else if (verifiche[n - primaVoce]) seleziona(verifiche[n - primaVoce]); };
  const confermaEAvanza = (d: Planimetria, id: string) => {
    setRicerca("");
    onAggiorna(d);
    const tutte = verificheDelDocumento(d);
    const indice = tutte.findIndex(v => v.id === id);
    const prossima = [...tutte.slice(indice + 1), ...tutte.slice(0, indice)].find(v => !verificaConfermata(d, v));
    if (prossima) { setAttivaId(prossima.id); setSuScala(false); onSeleziona?.(prossima, d); }
  };
  // Ogni domanda parte dall'inizio; se lo schermo è basso si scorre quanto basta a vedere la risposta, mai oltre il titolo.
  // Se titolo e risposta insieme non ci stanno, lo spazio che manca lo cede la foto: fino a 48 px, gliene restano almeno 80.
  const pannello = useRef<HTMLElement>(null);
  const zona = useRef<HTMLDivElement>(null);
  const conImmagine = !!sorgente || !!foto.data;
  useLayoutEffect(() => {
    const area = zona.current;
    if (!area) return;
    area.scrollTop = 0;
    pannello.current?.style.removeProperty("--foto-cede");
    const risposta = area.querySelector("[data-risposta]"), scheda = risposta?.closest("section");
    if (!risposta || !scheda) return;
    const bordo = area.getBoundingClientRect(), manca = risposta.getBoundingClientRect().bottom + 8 - bordo.bottom, titolo = scheda.getBoundingClientRect().top - bordo.top;
    if (manca > titolo) pannello.current?.style.setProperty("--foto-cede", `${Math.min(48, Math.ceil(manca - titolo))}px`);
    if (manca > 0) area.scrollTop = Math.min(manca, titolo);
  }, [attiva?.id, mostraScala, conImmagine]);
  // Sotto i 1024 px foto e domande stanno sopra il disegno: all'apertura la pagina si sposta quanto basta a vederle (sul telefono, anche fuori da dietro al menu in fondo).
  // Poi non si muove più da sola: chi tocca un oggetto sul disegno resta lì (senza overflow-anchor il browser rincorrerebbe la scheda che cambia).
  const sopraIlDisegno = useSottoLarghezza(1024);
  useEffect(() => { if (sopraIlDisegno) pannello.current?.scrollIntoView?.({ block: "nearest" }); }, [sopraIlDisegno, conImmagine]);
  return <aside ref={pannello} aria-label={t("Confronto foto e pianta")} className="flex min-h-0 w-full shrink-0 flex-col overflow-hidden border-b bg-slate-50 [overflow-anchor:none] scroll-mb-4 max-md:scroll-mb-[calc(6rem+env(safe-area-inset-bottom))] lg:w-[330px] lg:border-b-0 lg:border-r xl:w-[360px]">
    {sorgente || foto.data ? <FotoDocumentoVerifica file={sorgente?.file} url={foto.data} verifiche={verifiche} attiva={mostraScala ? undefined : attiva} pianta={piantaFoto} grandeAperta={fotoGrande} onGrande={setFotoGrande}
      fotoRaddrizzata={nomeFoto?.endsWith("-raddrizzato.png")} onSeleziona={seleziona}
      onZone={(id, zone) => { if (!solaLettura) onAggiorna(impostaZoneFoto(documento, id, zone)); }} solaLettura={solaLettura} /> : conFoto && <div className="border-b p-3"><h3 className="text-sm font-semibold">{t("Documento originale")}</h3><p className="mt-2 text-xs text-muted-foreground">{foto.isLoading ? t("Carico la foto di riferimento…") : foto.error ? t("Foto non disponibile: riprova riaprendo il progetto.") : t("La foto originale non è allegata a questa versione. Confronta le quote con il documento in tuo possesso.")}</p></div>}
    <div ref={zona} className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2 max-lg:max-h-[calc(16rem+var(--foto-cede,0px))]">
      <div className="flex flex-wrap items-center gap-1 text-xs">
        <h3 className={quante > 1 ? "sr-only" : "text-sm font-semibold"}>{t("Verifica una voce alla volta")}</h3>
        {quante > 1 && <>
          <Button type="button" size="icon" variant="outline" className="h-8 w-8 shrink-0" aria-label={t("Voce precedente")} disabled={posizione <= 0} onClick={() => vai(posizione - 1)}><ChevronLeft /></Button>
          <span className="min-w-12 text-center tabular-nums" aria-live="polite">{t("{n} di {tot}", { n: posizione + 1, tot: quante })}</span>
          <Button type="button" size="icon" variant="outline" className="h-8 w-8 shrink-0" aria-label={t("Voce successiva")} disabled={posizione >= quante - 1} onClick={() => vai(posizione + 1)}><ChevronRight /></Button>
        </>}
        {verifiche.length > 0 && <progress className="mx-1 h-1.5 w-0 min-w-4 flex-1 accent-emerald-600" aria-label={t("Verifiche completate")} max={totale} value={fatte} />}
        <span className="ml-auto inline-flex items-center gap-0.5 tabular-nums text-emerald-800" title={t("Verifiche completate")}><Check className="h-3 w-3" aria-hidden />{fatte}/{totale}</span>
        {quante > 1 && <Button type="button" size="sm" variant={elenco ? "secondary" : "ghost"} className="h-8 px-2 text-xs" aria-expanded={elenco} onClick={() => setElenco(!elenco)}><List className="mr-1 h-3.5 w-3.5" />{t("Vedi tutte")}</Button>}
      </div>
      {!conFoto && <p className="text-xs text-muted-foreground">{t("La foto originale non è allegata a questa versione. Confronta le quote con il documento in tuo possesso.")}</p>}
      {altreCorrezioni.length > 0 && <ul className="space-y-1 rounded-lg border border-orange-200 bg-orange-50 p-3 text-xs text-orange-950">{altreCorrezioni.map((c, i) => <li key={i}>{c.descrizione}</li>)}</ul>}
      {elenco && <div className="rounded-md border bg-white text-xs">
        {verifiche.length > 8 && <Input type="search" className="h-8 rounded-b-none border-0 border-b text-xs" aria-label={t("Cerca controllo")} placeholder={t("Cerca piano o misura…")} value={ricerca} onChange={e => setRicerca(e.target.value)} />}
        <ul aria-label={t("Tutte le verifiche")} className="max-h-64 divide-y overflow-auto">
          {pianoScala && !filtro && <li><button type="button" aria-current={mostraScala || undefined} className="block w-full p-2 text-left hover:bg-slate-100 aria-[current]:bg-slate-100 aria-[current]:font-medium" onClick={() => vai(0)}>{t("Prima cosa: la scala")}</button></li>}
          {!risultati.length && <li role="status" className="p-2">{t("Nessun controllo trovato")}</li>}
          {risultati.map(v => <li key={v.id}><button type="button" aria-current={!mostraScala && v === attiva || undefined} className="block w-full p-2 text-left hover:bg-slate-100 aria-[current]:bg-slate-100 aria-[current]:font-medium" onClick={() => seleziona(v)}>
            {verificaConfermata(documento, v) && "✓ "}{nomeVoce(v)}
          </button></li>)}
        </ul>
      </div>}
      {mostraScala && <ScalaPrimoPasso key={pianoScala} documento={documento} livelloId={pianoScala} solaLettura={solaLettura} onAggiorna={d => { onAggiorna(d, true); setSuScala(false); }} onVerificaScala={onVerificaScala} />}
      {attiva && !mostraScala && <VoceVerifica key={attiva.id} verifica={attiva} documento={documento} solaLettura={solaLettura} onConferma={confermaEAvanza} onAggiorna={onAggiorna} onSeleziona={seleziona} evidenziata={attiva.id === attivaId} conFoto={conFoto} onIndica={sorgente || foto.data ? () => setFotoGrande(true) : undefined} />}
      <p className="text-xs text-muted-foreground">{t("Conferma solo le misure verificate. Puoi salvare la bozza con i controlli ancora aperti.")}</p>
      {!!documento.letturaDocumento?.avvisiIniziali.length && <details className="rounded-lg border bg-white p-3 text-xs"><summary className="cursor-pointer font-medium">{t("Osservazioni della lettura iniziale")} <ChevronDown className="inline h-3 w-3" /></summary><ul className="mt-2 list-disc space-y-2 pl-4">{documento.letturaDocumento.avvisiIniziali.map((s, i) => <li key={i}>{s}</li>)}</ul></details>}
      {controllo.ok ? <StatoVerificaDocumento documento={documento} /> : <p className="text-xs text-muted-foreground">{controllo.prontoPerRender
        ? t("Vista 3D e render pronti. Completa i controlli tecnici per computo e PDF definitivo.")
        : t("Completa le verifiche per 3D, render, computo e PDF definitivo. Puoi modificare la pianta e scaricare il fascicolo come bozza preliminare.")}</p>}
    </div>
  </aside>;
}

function VoceVerifica({ verifica: v, documento, onAggiorna, onConferma, onSeleziona, onIndica, solaLettura, evidenziata, conFoto }: {
  verifica: VerificaLettura; documento: Planimetria; onConferma: (d: Planimetria, id: string) => void; onAggiorna: (d: Planimetria, scalaPiano?: boolean) => void; onSeleziona?: (v: VerificaLettura) => void; onIndica?: () => void; solaLettura?: boolean; evidenziata?: boolean; conFoto?: boolean;
}) {
  const t = useT();
  const [valore, setValore] = useState("");
  const [nota, setNota] = useState("");
  const [errore, setErrore] = useState<string | null>(null);
  const confermata = verificaConfermata(documento, v);
  const attuale = valoreSulDisegno(documento, v);
  const domanda = domandaVerifica(documento, v, t);
  // Prima la risposta, poi la spiegazione: su un portatile sotto la foto restano meno di 300 pixel.
  const sigla = !!v.sigla && !confermata;
  const conMisura = v.tipo === "quota" && attuale !== null;
  const conNota = v.tipo === "nota" || (v.tipo === "quota" && attuale === null);
  // Un bottone che darebbe solo un errore non si mostra: la misura resta scritta nella spiegazione.
  const lette = (v.valoriLettiCm ?? []).filter(n => !quotaLontana(documento, v, n));
  const conLegenda = !!v.superficieLegenda || !!(v.riferimento && documento.letturaDocumento?.superficiScritteMq[v.riferimento.oggettoId]);
  const superficie = v.riferimento?.campo === "contorno" && <VerificaSuperficie documento={documento} verifica={v} solaLettura={solaLettura} onAggiorna={d => onAggiorna(d, true)} onEvidenzia={() => onSeleziona?.(v)} />;
  const conferma = () => {
    try {
      setErrore(null);
      if (v.tipo === "quota" && attuale !== null && !/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(valore.trim())) {
        setErrore(t("Inserisci una misura in centimetri, ad esempio 87,5."));
        return;
      }
      const n = Number(valore.trim().replace(",", "."));
      const nuova = v.tipo === "quota" && attuale !== null ? applicaQuotaDocumento(documento, v.id, n, nota) : confermaVerifica(documento, v.id, { nota });
      onConferma(nuova, v.id);
    } catch (e) { setErrore(e instanceof Error ? e.message : t("Verifica non registrata.")); }
  };
  return <section aria-label={v.descrizione} className={`space-y-2 rounded-lg border bg-white p-3 ${evidenziata ? "border-orange-500 ring-2 ring-orange-200" : confermata ? "border-emerald-200" : "border-orange-200"}`}>
    <p className="text-sm font-semibold leading-snug">{confermata && <Check className="mr-1 inline h-3.5 w-3.5 text-emerald-700" />}{domanda.titolo}</p>
    {domanda.dettaglio && !sigla && <p className="text-xs text-muted-foreground">{domanda.dettaglio}</p>}
    {conLegenda && superficie}
    {confermata ? <><p className="text-xs text-emerald-800">{t("Verificata")}{v.conferma?.valoreCm !== undefined ? `: ${num(v.conferma.valoreCm)} cm` : ""}{v.conferma?.nota ? ` · ${v.conferma.nota}` : ""}</p>{!solaLettura && <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => onAggiorna(revocaVerifica(documento, v.id))}><RotateCcw className="mr-1 h-3 w-3" />{t("Riapri controllo")}</Button>}</> : <>
      {sigla && <><div data-risposta><RispostaSigla verifica={v} documento={documento} disabilitata={solaLettura} onRisposta={d => onConferma(d, v.id)} /></div>
        {domanda.dettaglio && <p className="text-[11px] text-muted-foreground">{domanda.dettaglio}</p>}</>}
      {v.conferma && <p className="text-xs text-orange-800">{t("Il disegno è cambiato: verifica di nuovo questa voce.")}</p>}
      {(attuale !== null || !!lette.length) && <div className="flex flex-wrap items-center gap-1">
        {attuale !== null && <span className="text-[11px] text-muted-foreground">{t("Sul disegno ora: {attuale} cm", { attuale: num(attuale) })}</span>}
        {lette.map((n) => attuale === null ? <Button type="button" size="sm" key={n} aria-pressed={nota === t("Misura giusta: {n} cm", { n: num(n) })} variant={nota === t("Misura giusta: {n} cm", { n: num(n) }) ? "secondary" : "outline"} disabled={solaLettura} className="h-8 px-2 text-xs" onClick={() => setNota(t("Misura giusta: {n} cm", { n: num(n) }))}>{num(n)} cm</Button> : <Button type="button" size="sm" aria-pressed={valore === String(n).replace(".", ",")} variant={valore === String(n).replace(".", ",") ? "secondary" : "outline"} disabled={solaLettura} className="h-7 px-2 text-xs" key={n} onClick={() => setValore(String(n).replace(".", ","))}>{num(n)} cm</Button>)}
      </div>}
      {!v.sigla && <div data-risposta className="flex flex-wrap items-center gap-1">
        {conMisura && <Input aria-label={t("Quota verificata in cm: {descrizione}", { descrizione: String(v.descrizione ?? "") })} value={valore} onChange={(e) => setValore(e.target.value)} inputMode="decimal" placeholder={t("Misura verificata (cm)")} disabled={solaLettura} className="h-8 w-0 min-w-24 flex-1 px-2 text-xs" />}
        {conNota && <Input aria-label={t("Nota di verifica: {descrizione}", { descrizione: String(v.descrizione ?? "") })} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={1000} placeholder={t("Cosa hai verificato o corretto?")} disabled={solaLettura} className="h-8 w-0 min-w-28 flex-1 px-2 text-xs" />}
        {!solaLettura && <Button type="button" size="sm" className="h-8 text-xs" onClick={conferma}>{conMisura ? t("Usa questa misura") : t("Conferma")}</Button>}
      </div>}
      {errore && <p role="alert" className="text-xs text-red-700">{errore}</p>}
      {conNota && !solaLettura && <div className="flex flex-wrap gap-1">{(["Uguale al foglio", "Misurato in cantiere", "Corretto sul disegno"] as const).map(f => <Button key={f} type="button" size="sm" variant={nota === t(f) ? "secondary" : "ghost"} className="h-6 px-2 text-[11px]" onClick={() => setNota(t(f))}>{t(f)}</Button>)}</div>}
      {v.tipo === "quota" && !conMisura && <p className="text-[11px] text-muted-foreground">{t("Qui si annota la risposta: se il disegno è diverso, correggilo sulla pianta.")}</p>}
      {superficie && !conLegenda && <details className="text-xs"><summary className="cursor-pointer text-muted-foreground">{t("Superficie e scala della stanza")}</summary>{superficie}</details>}
      <div className="flex flex-wrap items-center gap-1">
        {onSeleziona && <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" aria-pressed={!!evidenziata} onClick={() => onSeleziona(v)}>{conFoto ? t("Evidenzia foto e pianta") : t("Mostra sulla pianta")}</Button>}
        {onIndica && !solaLettura && !v.zoneFoto?.length && <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={onIndica}>{t("Indica dove si legge sulla foto")}</Button>}
      </div>
    </>}
  </section>;
}
