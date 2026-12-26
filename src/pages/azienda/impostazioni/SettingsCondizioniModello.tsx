import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * Un modello di «Contratti e condizioni», a pagina intera (07/11/2026).
 *
 * Florin, sul popup di prima: «a livello di design è un casino, e l'anteprima non rispecchia il PDF reale».
 * Quindi una pagina, come gli altri editor del gestionale:
 *   · in alto una riga sola — nome, per quale documento, predefinito, Salva;
 *   · a sinistra l'elenco stretto delle clausole, nell'ordine in cui escono;
 *   · al centro UN editor, quello della clausola scelta (grassetto, dimensione, carattere, elenchi);
 *   · a destra il PDF vero, disegnato dallo stesso componente dei preventivi (`anteprimaCondizioniUrl`).
 *
 * Salvando, la versione sale e quella di prima resta fotografata: i documenti già partiti non cambiano.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import DOMPurify from "dompurify";
import { ArrowLeft, ChevronDown, ChevronUp, Copy, Eye, EyeOff, History, Plus, Save, SplitSquareVertical, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useCondizioniAuthorization } from "@/hooks/useCondizioniAuthorization";
import { useCondizioniArchivio } from "@/hooks/useCondizioniArchivio";
import {
  AMBITI_COLLEGATI, AMBITI_CONDIZIONI, DOVE_SI_USA, NOMI_AMBITI, testoPiano,
  type AmbitoCondizioni, type Clausola, type ModelloCondizioni,
} from "@/lib/condizioni/archivio";
import { PAGINA_CONDIZIONI } from "@/lib/condizioni/indirizzi";
import { anteprimaCondizioniUrl, aziendaPerAnteprima } from "@/lib/condizioni/anteprimaPdf";
import { htmlPerEditorContratto } from "@/lib/preventivi/contrattoEditor";
import { PdfBlobLivePreviewPanel } from "@/components/shared/PdfBlobLivePreviewPanel";
import { RichTextEditor, type RichTextEditorHandle } from "@/components/ui/rich-text-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { InserisciCampo, PuntiDaCompilare } from "@/components/condizioni/CampiNelModello";
import { CronologiaModello } from "@/components/condizioni/CronologiaModello";
import { useBozzaRecuperabile } from "@/hooks/useBozzaRecuperabile";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { campiContratto, nomeDelSegnaposto } from "@/lib/condizioni/campi";
import { dividiInArticoli } from "@/lib/condizioni/dividiArticoli";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

/** Il testo di prima (Markdown importato) diventa HTML una volta sola, all'apertura. */
const comeHtml = (testo: string | null | undefined): string => DOMPurify.sanitize(htmlPerEditorContratto(String(testo ?? "")));

const PDF_NASCOSTO = "condizioni-pdf-nascosto";

interface Bozza {
  nome: string; ambito: AmbitoCondizioni; predefinito: boolean; clausole: Clausola[];
  /** La versione da cui si è partiti: se nel frattempo un collega ha salvato, il database lo dice. */
  versione: number | null;
}

export default function SettingsCondizioniModello() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const [parametri] = useSearchParams();
  const navigate = useNavigate();
  const { effectiveCompany } = useAuth();
  const permessi = usePermissions();
  const nativoGestisce = !permessi.isLoading && (!!permessi.isAdmin || !!permessi.canManageCondizioni);
  // I «nega» (20290914210000): un modello nuovo chiede «creare», uno esistente «modificare».
  const azioni = useCondizioniAuthorization();
  const archivio = useCondizioniArchivio();
  const nuovo = id === "nuovo";
  const puoGestire = nativoGestisce && (nuovo ? azioni.crea : azioni.modifica);
  const salvato = useMemo(() => archivio.modelli.find((m) => m.id === id) ?? null, [archivio.modelli, id]);

  // La bozza nasce una volta, quando il modello è arrivato (o subito, se è nuovo).
  const [bozza, setBozza] = useState<Bozza | null>(null);
  const [scelta, setScelta] = useState(0);
  const [appena, setAppena] = useState<{ id: string; prima: ModelloCondizioni | null; bozza: Bozza } | null>(null);
  /** Cambia quando le clausole si spostano: l'editor riparte, e «Annulla» non riporta il testo di un'altra. */
  const [giro, setGiro] = useState(0);
  const [conflitto, setConflitto] = useState(false);
  const [cronologia, setCronologia] = useState(false);
  const [pdfAperto, setPdfAperto] = useState(false);
  // Da computer il PDF si può chiudere per scrivere più largo, e resta come lo si è lasciato.
  const [pdfNascosto, setPdfNascosto] = useState(() => { try { return localStorage.getItem(PDF_NASCOSTO) === "1"; } catch { return false; } });
  const alternaPdf = () => setPdfNascosto((v) => { try { localStorage.setItem(PDF_NASCOSTO, v ? "0" : "1"); } catch { /* resta per questa volta */ } return !v; });
  const editor = useRef<RichTextEditorHandle>(null);
  const base: Bozza | null = useMemo(() => {
    if (nuovo) {
      const ambito = (parametri.get("ambito") as AmbitoCondizioni | null) ?? "preventivo";
      const valido = AMBITI_CONDIZIONI.includes(ambito) ? ambito : "preventivo";
      return { nome: "", ambito: valido, predefinito: !archivio.modelli.some((m) => m.attivo && m.ambito === valido && m.predefinito), clausole: [], versione: null };
    }
    // Appena salvato: finché l'elenco non si rilegge vale quello che si è mandato, senza far lampeggiare il testo di prima.
    if (appena && appena.id === id && appena.prima === salvato) return appena.bozza;
    if (!salvato) return null;
    return {
      nome: salvato.nome, ambito: salvato.ambito, predefinito: salvato.predefinito,
      clausole: (salvato.clausole ?? []).map((c) => ({ ...c, testo: comeHtml(c.testo) })),
      versione: salvato.versione,
    };
  }, [nuovo, parametri, archivio.modelli, salvato, appena, id]);
  const attiva = bozza ?? base;
  const cambia = useCallback((patch: Partial<Bozza>) => setBozza((b) => ({ ...(b ?? base!), ...patch })), [base]);

  // Chi esce con modifiche non salvate se ne accorge; e se esce lo stesso (o preme Indietro) le ritrova.
  const modificato = bozza !== null;
  useSettingsDraftGuard(modificato);
  const recupero = useBozzaRecuperabile<Bozza>(`condizioni-bozza:${effectiveCompany?.id ?? ""}:${id ?? ""}${nuovo ? `:${parametri.get("ambito") ?? ""}` : ""}`, bozza);
  // ⌘S / Ctrl+S salva, come in ogni editor: è lo stesso pulsante, coi suoi stessi divieti.
  const pulsanteSalva = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const tasto = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); pulsanteSalva.current?.click(); }
    };
    window.addEventListener("keydown", tasto);
    return () => window.removeEventListener("keydown", tasto);
  }, []);

  const anteprima = useCallback(() => anteprimaCondizioniUrl(
    { id: salvato?.id ?? "nuovo", nome: attiva?.nome || "Nuovo modello", ambito: attiva?.ambito ?? "preventivo", attivo: true, versione: salvato?.versione ?? 1, clausole: attiva?.clausole ?? [] },
    aziendaPerAnteprima(effectiveCompany),
  ), [attiva, salvato, effectiveCompany]);
  const chiaveAnteprima = JSON.stringify(attiva?.clausole ?? []) + (attiva?.nome ?? "");

  const daDividere = attiva?.clausole[scelta];
  const pezzi = useMemo(() => (daDividere ? dividiInArticoli(daDividere) : null), [daDividere]);

  if (archivio.inCaricamento) return <p role="status" className="p-4 text-sm text-muted-foreground">{t("Apro il modello…")}</p>;
  if (!attiva) {
    return (
      <div className="space-y-2 p-4">
        <p role="alert" className="text-sm">{t("Questo modello non c'è più: forse è stato archiviato.")}</p>
        <Button asChild variant="outline" size="sm"><Link to={PAGINA_CONDIZIONI}>{t("Torna a Contratti e condizioni")}</Link></Button>
      </div>
    );
  }

  const dentro = attiva.clausole;
  const corrente = dentro[scelta] ?? null;
  const cambiaClausola = (i: number, patch: Partial<Clausola>) =>
    cambia({ clausole: dentro.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const sposta = (i: number, di: number) => {
    const j = i + di;
    if (j < 0 || j >= dentro.length) return;
    const copia = [...dentro];
    [copia[i], copia[j]] = [copia[j], copia[i]];
    cambia({ clausole: copia });
    setScelta(j);
    setGiro((g) => g + 1);
  };
  const aggiungi = (c: Clausola) => { cambia({ clausole: [...dentro, c] }); setScelta(dentro.length); };
  const togli = (i: number) => { cambia({ clausole: dentro.filter((_, j) => j !== i) }); setScelta(Math.max(0, Math.min(i, dentro.length - 2))); setGiro((g) => g + 1); };

  const dividi = () => {
    if (!pezzi) return;
    cambia({ clausole: dentro.flatMap((c, j) => (j === scelta ? pezzi : [c])) });
    setGiro((g) => g + 1);
    toast.success(t("Diviso in {n} parti: il testo è rimasto uguale. Premi Salva per tenerlo.", { n: pezzi.length }));
  };

  const valido = attiva.nome.trim().length > 0 && dentro.some((c) => testoPiano(c.testo) || c.titolo.trim());
  const salva = (sopra = false) => {
    if (!puoGestire || !valido || !bozza || archivio.salvaModello.isPending) return;
    const inviata = bozza;
    archivio.salvaModello.mutate(
      { id: nuovo ? undefined : id, nome: inviata.nome, ambito: inviata.ambito, clausole: inviata.clausole, predefinito: inviata.predefinito,
        note: salvato?.note ?? null, versioneAttesa: sopra ? null : inviata.versione },
      {
        onSuccess: (m) => {
          setConflitto(false);
          recupero.dimentica();
          if (m?.id) setAppena({ id: m.id, prima: salvato, bozza: { ...inviata, versione: m.versione ?? inviata.versione } });
          // Quello che si è scritto mentre il salvataggio viaggiava resta da salvare: prima andava perso.
          setBozza((b) => (b === inviata || !b ? null : { ...b, versione: m?.versione ?? b.versione }));
          if (nuovo && m?.id) navigate(`${PAGINA_CONDIZIONI}/modello/${m.id}`, { replace: true });
        },
        onError: (e) => { if ((e as { code?: string }).code === "EC409") setConflitto(true); },
      },
    );
  };

  const campiDelModello = campiContratto(...dentro.map((c) => c.testo));
  const collegato = AMBITI_COLLEGATI.has(attiva.ambito);

  return (
    <div className="space-y-3 p-3 sm:p-4">
      {/* ── La riga in alto: tutto quello che riguarda il modello intero ── */}
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="sm" className="h-9 px-2"><Link to={PAGINA_CONDIZIONI} aria-label={t("Torna a Contratti e condizioni")}><ArrowLeft className="h-4 w-4" /></Link></Button>
        <Input aria-label={t("Nome del modello")} className="h-9 min-w-[12rem] flex-1" value={attiva.nome} disabled={!puoGestire}
          placeholder={t("Es. Condizioni standard 2026")} onChange={(e) => cambia({ nome: e.target.value })} />
        <UniformSelect aria-label={t("Per quale documento")} className="h-9 rounded-md border bg-background px-2 text-sm" value={attiva.ambito} disabled={!puoGestire}
          onChange={(e) => cambia({ ambito: e.target.value as AmbitoCondizioni })}>
          {AMBITI_CONDIZIONI.map((a) => <option key={a} value={a}>{t(NOMI_AMBITI[a])}</option>)}
        </UniformSelect>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={attiva.predefinito} disabled={!puoGestire} onCheckedChange={(v) => cambia({ predefinito: v })} aria-label={t("Modello predefinito")} />
          {t("Predefinito")}
        </label>
        {!nuovo && (
          <Button variant="outline" size="sm" className="h-9" onClick={() => setCronologia(true)}><History className="mr-1.5 h-4 w-4" />{t("Cronologia")}</Button>
        )}
        <Button variant="outline" size="sm" className="h-9 lg:hidden" aria-expanded={pdfAperto} onClick={() => setPdfAperto((v) => !v)}>
          <Eye className="mr-1.5 h-4 w-4" />{pdfAperto ? t("Torna al testo") : t("Vedi il PDF")}
        </Button>
        <Button variant="outline" size="sm" className="h-9 max-lg:hidden" aria-pressed={!pdfNascosto} onClick={alternaPdf}>
          {pdfNascosto ? <Eye className="mr-1.5 h-4 w-4" /> : <EyeOff className="mr-1.5 h-4 w-4" />}{pdfNascosto ? t("Mostra il PDF") : t("Nascondi il PDF")}
        </Button>
        {puoGestire && (
          <Button ref={pulsanteSalva} size="sm" className="h-9" disabled={!valido || archivio.salvaModello.isPending || !bozza} onClick={() => salva()}>
            <Save className="mr-1.5 h-4 w-4" />{archivio.salvaModello.isPending ? t("Salvo…") : bozza ? t("Salva") : t("Salvato")}
            {bozza && !archivio.salvaModello.isPending && <kbd className="ml-2 hidden rounded bg-primary-foreground/20 px-1 text-[10px] sm:inline">⌘S</kbd>}
          </Button>
        )}
        {modificato && <span role="status" className="text-xs font-medium text-orange-700">{t("Modifiche non salvate")}</span>}
      </div>
      <p className="text-xs text-muted-foreground">
        {collegato ? t("{valore}. I documenti già partiti non cambiano.", { valore: t(DOVE_SI_USA[attiva.ambito]) })
          : t("Per ora questo testo si conserva qui: su questo tipo di documento non esce ancora da solo.")}
      </p>

      {recupero.trovata && !bozza && puoGestire && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950">
          <span className="min-w-0 flex-1">{t("C'è una bozza non salvata del {quando}.", { quando: new Date(recupero.trovata.quando).toLocaleString(intlCampo(), { dateStyle: "short", timeStyle: "short" }) })}</span>
          <Button size="sm" onClick={() => { setBozza(recupero.trovata!.dati); setScelta(0); setGiro((g) => g + 1); }}>{t("Riprendi la bozza")}</Button>
          <Button size="sm" variant="ghost" onClick={recupero.dimentica}>{t("Buttala")}</Button>
        </div>
      )}
      {conflitto && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-sm text-orange-950">
          <span className="min-w-0 flex-1">{t("Qualcun altro ha salvato questo modello mentre scrivevi. Il tuo testo è ancora qui; il suo resta in Cronologia.")}</span>
          <Button size="sm" onClick={() => salva(true)}>{t("Salva il mio")}</Button>
          <Button size="sm" variant="outline" onClick={() => { setBozza(null); setAppena(null); setConflitto(false); recupero.dimentica(); setGiro((g) => g + 1); }}>{t("Carica il suo")}</Button>
        </div>
      )}
      {cronologia && id && !nuovo && (
        <CronologiaModello modelloId={id} attuale={salvato?.versione ?? 0} puoRipristinare={puoGestire} onChiudi={() => setCronologia(false)}
          onRipristina={(v) => {
            cambia({ nome: v.nome, clausole: v.clausole.map((c) => ({ ...c, testo: comeHtml(c.testo) })) });
            setScelta(0); setGiro((g) => g + 1); setCronologia(false);
            toast.info(t("Versione {n} rimessa nell'editor: premi Salva per usarla.", { n: v.versione }));
          }} />
      )}

      <div className={cn("grid gap-3", pdfNascosto ? "lg:grid-cols-[16rem_minmax(0,1fr)]" : "lg:grid-cols-[14rem_minmax(0,1.35fr)_minmax(0,1fr)]")}>
        {/* ── Le clausole, nell'ordine in cui escono ── */}
        <nav aria-label={t("Clausole del modello")} className={cn("space-y-1", pdfAperto && "max-lg:hidden")}>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Clausole ({n})", { n: dentro.length })}</p>
          {dentro.map((c, i) => (
            <div key={i} className={cn("group flex items-center gap-1 rounded-md border px-2 py-1.5 text-sm",
              i === scelta ? "border-primary bg-primary/5" : "hover:bg-muted/50")}>
              <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{i + 1}.</span>
              <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => setScelta(i)} aria-current={i === scelta}>
                {c.titolo.trim() || <span className="italic text-muted-foreground">{testoPiano(c.testo).slice(0, 60) || t("Senza titolo")}</span>}
                {c.vessatoria && <span className="ml-1 text-[10px] font-medium text-orange-700">{t("· a parte")}</span>}
              </button>
              {puoGestire && (
                <span className="flex shrink-0 opacity-60 group-hover:opacity-100">
                  <button type="button" aria-label={t("Sposta su {titolo}", { titolo: String(c.titolo ?? "") })} disabled={i === 0} onClick={() => sposta(i, -1)} className="p-0.5 disabled:opacity-30"><ChevronUp className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label={t("Sposta giù {titolo}", { titolo: String(c.titolo ?? "") })} disabled={i === dentro.length - 1} onClick={() => sposta(i, 1)} className="p-0.5 disabled:opacity-30"><ChevronDown className="h-3.5 w-3.5" /></button>
                </span>
              )}
            </div>
          ))}
          {puoGestire && (
            <div className="space-y-1 pt-1">
              <Button variant="outline" size="sm" className="w-full justify-start" onClick={() => aggiungi({ titolo: "", testo: "" })}>
                <Plus className="mr-1.5 h-3.5 w-3.5" />{t("Scrivi una clausola")}
              </Button>
              {archivio.clausole.length > 0 && (
                <UniformSelect aria-label={t("Aggiungi dalla libreria")} className="h-9 w-full rounded-md border bg-background px-2 text-sm" value=""
                  onChange={(e) => {
                    const c = archivio.clausole.find((x) => x.id === e.target.value);
                    if (c) aggiungi({ clausola_id: c.id, titolo: c.titolo, testo: comeHtml(c.testo), vessatoria: c.vessatoria });
                  }}>
                  <option value="">{t("+ Dalla libreria…")}</option>
                  {archivio.clausole.filter((c) => c.attiva).map((c) => <option key={c.id} value={c.id}>{c.titolo}</option>)}
                </UniformSelect>
              )}
            </div>
          )}
        </nav>

        {/* ── La clausola scelta: un editor solo ── */}
        <section aria-label={t("Clausola scelta")} className={cn("min-w-0 space-y-2", pdfAperto && "max-lg:hidden")}>
          {corrente ? (
            <>
              <div className="flex items-center gap-2">
                <Input aria-label={t("Titolo della clausola")} className="h-9 flex-1 font-medium" value={corrente.titolo} disabled={!puoGestire}
                  placeholder={t("Es. Modalità di pagamento")} onChange={(e) => cambiaClausola(scelta, { titolo: e.target.value })} />
                {puoGestire && (
                  <>
                    <Button variant="ghost" size="sm" className="h-9 px-2" aria-label={t("Duplica la clausola")}
                      onClick={() => aggiungi({ ...corrente, clausola_id: null })}><Copy className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="sm" className="h-9 px-2" aria-label={t("Togli la clausola")} onClick={() => togli(scelta)}><X className="h-4 w-4" /></Button>
                  </>
                )}
              </div>
              {puoGestire && pezzi && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">{t("Qui dentro ci sono {n} parti. Divise, le ritrovi e le correggi una per una; il PDF resta uguale.", { n: pezzi.length })}</span>
                  <Button size="sm" variant="outline" onClick={dividi}><SplitSquareVertical className="mr-1.5 h-4 w-4" />{t("Dividi in articoli")}</Button>
                </div>
              )}
              {puoGestire && <InserisciCampo esistenti={campiDelModello} onInserisci={(campo) => editor.current?.insertContent(campo)} />}
              {/* `key`: cambiando clausola l'editor riparte dal suo testo, senza portarsi dietro il cursore dell'altra. */}
              <RichTextEditor key={`${scelta}:${giro}`} ref={editor} campi={(tag) => t(nomeDelSegnaposto(tag))} senzaFont value={corrente.testo} readOnly={!puoGestire} minHeight={420}
                placeholder={t("Il testo della clausola, come lo vuoi sul documento.")}
                onChange={(html) => cambiaClausola(scelta, { testo: html })} />
              <PuntiDaCompilare key={`punti-${scelta}:${giro}`} testo={corrente.testo} disabled={!puoGestire} onTesto={(testo) => cambiaClausola(scelta, { testo })} />
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={!!corrente.vessatoria} disabled={!puoGestire} onCheckedChange={(v) => cambiaClausola(scelta, { vessatoria: v })} />
                {t("Il cliente la approva a parte, con una seconda firma (art. 1341 c.c.)")}
              </label>
            </>
          ) : (
            <div className="space-y-3 rounded-lg border border-dashed p-6 text-center">
              <p className="text-sm font-medium">{t("Incolla il tuo contratto o scrivilo qui")}</p>
              <p className="mx-auto max-w-md text-sm text-muted-foreground">{t("Puoi incollarlo tutto in una clausola o dividerlo in più parti. I punti vuoti, come «____», diventano campi da riempire su ogni documento.")}</p>
              {puoGestire && <Button size="sm" onClick={() => aggiungi({ titolo: "", testo: "" })}><Plus className="mr-1.5 h-4 w-4" />{t("Inizia a scrivere")}</Button>}
            </div>
          )}
        </section>

        {/* ── Il PDF vero ── */}
        <aside aria-label={t("Come esce sul documento")} className={cn("min-w-0 lg:sticky lg:top-4 lg:self-start", !pdfAperto && "max-lg:hidden", pdfNascosto && "lg:hidden")}>
          <p className="mb-1 text-xs text-muted-foreground">{campiDelModello.length > 0
            ? t("Come esce, con dati d'esempio. I {n} campi da compilare escono come righe vuote.", { n: campiDelModello.length }) : t("Come esce, con dati d'esempio.")}</p>
          <div className="h-[70dvh] min-h-[420px]">
            <PdfBlobLivePreviewPanel renderBlobUrl={anteprima} depsKey={chiaveAnteprima} debounceMs={700}
              enabled={dentro.length > 0} downloadFileName={`${(attiva.nome || "condizioni").replace(/[^\w-]+/g, "-")}.pdf`} headerLabel={t("Anteprima")} />
          </div>
        </aside>
      </div>
    </div>
  );
}

