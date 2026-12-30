import { useCallback, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { flushSync } from "react-dom";
import { CloudDownload, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import ComputoNativoEditor from "./ComputoNativoEditor";
import { creaBackupComputo } from "@/lib/computo/backupComputo";
import { leggiCopieEmergenza, salvaCopiaEmergenza, togliCopiaEmergenza, type CopiaEmergenza } from "@/lib/computo/copiaEmergenza";
import { leggiBozzaComputo, type BozzaComputo } from "@/lib/computo/editorNativo";
import { confermaProgettoComputo, ConflittoComputoCloud, improntaComputo, leggiComputoCloud, preparaAllegatiCloud, salvaComputoCloud, type AggiornamentoProgettoComputo } from "@/lib/computo/cloudComputo";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type Props = Omit<ComponentProps<typeof ComputoNativoEditor>, "cloud"> & {
  companyId: string;
  draftId: string;
  completaDatiPianta?: (bozza: BozzaComputo) => Promise<BozzaComputo>;
  soloEsistente?: boolean;
  configurazioneInCaricamento?: boolean;
  children?: ReactNode;
};
type Stato = { pronto: boolean; errore: string; conflitto: boolean; epoch: number; serverJson: string | null; ripresaNonInviata?: boolean };
type Salvataggio = { stato: "fermo" | "in-corso" | "errore"; alle?: Date; errore?: string; tentativi?: number };

/** Dopo l'ultima modifica si aspetta un attimo: chi scrive una descrizione non salva a ogni lettera. */
const ATTESA_SALVATAGGIO_MS = 1500;
const VOCI_CONTROLLATE_SUBITO = 100;
/** La copia di emergenza segue le modifiche da vicino, ma non a ogni lettera. */
const ATTESA_EMERGENZA_MS = 700;
/** Dopo un salvataggio fallito si riprova da soli, sempre più di rado fino a una volta al minuto. */
const RIPROVA_MS = 10_000;
/** Oltre questo tempo senza riuscire a salvare, l'avviso non è più una scritta grigia. */
const ALLARME_MS = 45_000;

/**
 * Il computo si salva da solo nel gestionale, come gli altri preventivi.
 *
 * Fino al 29/10/2026 serviva un pulsante «Salva su Supabase»: un nome tecnico
 * che un titolare non deve vedere, e un passo che si dimentica. Ora si salva
 * da solo un secondo e mezzo dopo l'ultima modifica, senza mai bloccare
 * l'editor mentre salva. La copia nel browser resta: se la rete non risponde
 * non si perde niente, e al primo tentativo riuscito si allinea.
 *
 * Le protezioni restano quelle di prima: ogni salvataggio porta la revisione
 * letta, e se nel frattempo un altro dispositivo ha salvato la sua, il
 * salvataggio si ferma invece di sovrascriverla.
 *
 * Un salvataggio che non riesce si vede (14/12/2026: cinque lavorazioni perse dopo un'ora di «Non salvato»
 * scritto in grigio): si riprova da soli, dopo 45 secondi compare un avviso rosso col motivo, e una copia di
 * emergenza (`copiaEmergenza.ts`) resta su questo computer anche se la pagina si ricarica.
 */
export default function ComputoCloudEditor({ companyId, draftId, completaDatiPianta, soloEsistente = false, configurazioneInCaricamento = false, children, ...props }: Props) {
  const tr = useT();
  const { storageKey } = props;
  const [stato, setStato] = useState<Stato>({ pronto: false, errore: "", conflitto: false, epoch: 0, serverJson: null });
  const [corrente, setCorrente] = useState<BozzaComputo | null>(null);
  const [caricando, setCaricando] = useState(false);
  const [salvataggio, setSalvataggio] = useState<Salvataggio>({ stato: "fermo" });
  // Solo per avvisare l'elenco dei preventivi: l'editor funziona anche senza.
  const queryClient = useContext(QueryClientContext);
  const revision = useRef<number | null>(null);
  const inVolo = useRef(false);
  const inCoda = useRef<BozzaComputo | null>(null);
  const progettoInSalvataggio = useRef(false);
  /**
   * La bozza com'era all'apertura (l'editor la ripete appena montato). Un
   * computo NUOVO si salva solo quando qualcuno lo cambia: altrimenti ogni
   * clic su «nuovo computo» lascerebbe nel gestionale una riga vuota.
   */
  const aperta = useRef<string | null>(null);
  const markerKey = `${storageKey}:supabase`;
  /** La copia di emergenza di questa apertura, e quelle lasciate da aperture interrotte. */
  const miaCopia = useRef<string>(crypto.randomUUID());
  const [interrotte, setInterrotte] = useState<CopiaEmergenza[]>([]);
  const [erroreRipresa, setErroreRipresa] = useState("");
  /** Da quando si prova a salvare senza riuscirci. */
  const provaDa = useRef<number | null>(null);
  const [fermoDa, setFermoDa] = useState(0);
  const attesa = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(attesa.current), []);
  const accogli = useCallback((bozza: BozzaComputo) => {
    // The editor can append metadata in a different property order. Compare
    // the same validated/defaulted representation returned by persistence.
    let canonica=bozza;
    try {canonica=leggiBozzaComputo(JSON.stringify(bozza));} catch {/* Keep an incomplete invalid relationship editable; save shows its validation error. */}
    if (aperta.current === null) aperta.current = JSON.stringify(canonica);
    setCorrente(canonica);
  }, []);
  // Ricontrollare mille voci a ogni lettera ferma la scrittura: sui computi grandi si aspetta una pausa.
  const onChange = useCallback((bozza: BozzaComputo) => {
    clearTimeout(attesa.current);
    if (aperta.current === null || (bozza.voci?.length ?? 0) <= VOCI_CONTROLLATE_SUBITO) accogli(bozza);
    else attesa.current = setTimeout(() => accogli(bozza), 300);
  }, [accogli]);
  const marca = useCallback(async (bozza: BozzaComputo, rev: number) => {
    const digest = await improntaComputo(bozza);
    localStorage.setItem(markerKey, JSON.stringify({ revision: rev, digest }));
  }, [markerKey]);

  const carica = useCallback(async (forza = false, attivo: () => boolean = () => true) => {
    setCaricando(true);
    try {
      const remoto = await leggiComputoCloud(companyId, draftId);
      if (!attivo()) return;
      if (soloEsistente && !remoto) throw new Error("Il computo collegato non è più disponibile nel gestionale. Torna al preventivo e verifica il riferimento.");
      let locale: BozzaComputo | null = null;
      const raw = localStorage.getItem(storageKey);
      if (raw) locale = leggiBozzaComputo(raw);
      let marker: { revision?: number; digest?: string } = {};
      try { marker = JSON.parse(localStorage.getItem(markerKey) ?? "{}"); } catch { /* Una cache corrotta non autorizza una sovrascrittura. */ }
      const serverJson = remoto ? JSON.stringify(remoto.bozza) : null;
      const diversa = remoto && locale && JSON.stringify(locale) !== serverJson;
      const localeModificata = diversa && marker.digest !== await improntaComputo(locale!);
      if (!attivo()) return;
      const remotoInvariato = remoto && marker.revision === remoto.revision && marker.digest === await improntaComputo(remoto.bozza);
      if (!attivo()) return;
      if (localeModificata && remotoInvariato && !forza) {
        revision.current = remoto.revision;
        setStato(s => ({ pronto: true, errore: "", conflitto: false, serverJson, epoch: s.epoch + 1 }));
        return;
      }
      if (localeModificata && !forza) {
        revision.current = null;
        setStato(s => ({ ...s, pronto: true, conflitto: true, errore: "Su questo computer c'è una versione del computo diversa da quella salvata nel gestionale. Non ne è stata sovrascritta nessuna.", serverJson }));
        return;
      }
      if (remoto) {
        await preparaAllegatiCloud(companyId, draftId, storageKey, remoto.bozza);
        if (!attivo()) return;
        let bozza = remoto.bozza;
        if (completaDatiPianta && !bozza.contestoPiantaAcquisito && (bozza.fontePlanimetria || bozza.piantaOrigine)) {
          // Anche una pianta archiviata o non più accessibile deve lasciare aprire il documento salvato.
          try { bozza = await completaDatiPianta(bozza); } catch { /* Mantieni i dati salvati. */ }
        }
        if (!attivo()) return;
        localStorage.setItem(storageKey, JSON.stringify(bozza));
        await marca(remoto.bozza, remoto.revision);
      }
      if (!attivo()) return;
      revision.current = remoto?.revision ?? 0;
      aperta.current = null;
      setStato(s => ({ pronto: true, errore: "", conflitto: false, serverJson, epoch: s.epoch + 1, ripresaNonInviata: !remoto && !!locale?.voci.length }));
    } catch (e) {
      if (attivo()) setStato(s => ({ ...s, errore: e instanceof Error ? e.message : "Il gestionale non risponde.", conflitto: false }));
    } finally {
      if (attivo()) {
        // Una copia lasciata qui non è più «di questa apertura»: la bozza è stata riletta.
        miaCopia.current = crypto.randomUUID();
        setInterrotte(leggiCopieEmergenza(storageKey));
        setErroreRipresa("");
        setCaricando(false);
      }
    }
  }, [companyId, draftId, storageKey, markerKey, marca, soloEsistente, completaDatiPianta]);
  useEffect(() => { let attivo = true; void carica(false, () => attivo); return () => { attivo = false; }; }, [carica]);

  const salvaOra = useCallback(async (bozza: BozzaComputo): Promise<void> => {
    if (revision.current == null || progettoInSalvataggio.current) return;
    // Un salvataggio alla volta: quello che arriva nel frattempo aspetta e parte subito dopo, con la revisione nuova.
    if (inVolo.current) { inCoda.current = bozza; return; }
    inVolo.current = true;
    provaDa.current ??= Date.now();
    setSalvataggio(s => ({ ...s, stato: "in-corso" }));
    try {
      const salvata = await salvaComputoCloud(companyId, draftId, storageKey, bozza, revision.current);
      revision.current = salvata.revision;
      provaDa.current = null;
      void queryClient?.invalidateQueries({ queryKey: ["unified-prev-computi", companyId] });
      void queryClient?.invalidateQueries({ queryKey: ["scheda-cliente"] });
      void queryClient?.invalidateQueries({ queryKey: ["preventivi-committente"] });
      void queryClient?.invalidateQueries({ queryKey: ["contact_quotes"] });
      // Il salvataggio remoto è già riuscito: un problema della cache non lo annulla.
      try { await marca(salvata.bozza, salvata.revision); } catch { /* Al prossimo accesso sarà richiesto un confronto prudente delle copie. */ }
      setStato(s => ({ ...s, serverJson: JSON.stringify(salvata.bozza), errore: "", conflitto: false }));
      setSalvataggio({ stato: "fermo", alle: new Date() });
    } catch (e) {
      if (e instanceof ConflittoComputoCloud) {
        revision.current = null;
        setStato(s => ({ ...s, conflitto: true, errore: e.message }));
        setSalvataggio({ stato: "fermo" });
      } else setSalvataggio(s => ({ stato: "errore", errore: e instanceof Error ? e.message : "Salvataggio non riuscito.", tentativi: (s.tentativi ?? 0) + 1 }));
    } finally {
      inVolo.current = false;
      const prossima = inCoda.current; inCoda.current = null;
      if (prossima && revision.current != null) void salvaOra(prossima);
    }
  }, [companyId, draftId, storageKey, marca, queryClient]);

  const json = corrente ? JSON.stringify(corrente) : null;
  // Una bozza locale già compilata può essere stata chiusa prima del debounce:
  // riprendi il primo invio senza richiedere una modifica fittizia.
  const nuovoIntatto = !stato.ripresaNonInviata && stato.serverJson === null && (json === null || json === aperta.current);
  const sporca = !nuovoIntatto && json !== null && json !== stato.serverJson;
  const progettoPronto = !sporca && !stato.conflitto && !!revision.current && salvataggio.stato === "fermo";

  // Il lavoro interrotto che è già qui (o già salvato) non si propone: si riconosce e si segue come copia di questa apertura.
  useEffect(() => {
    if (!stato.pronto || json === null || !interrotte.length) return;
    const ritrovate = interrotte.filter(c => c.bozza === json || c.bozza === stato.serverJson);
    if (!ritrovate.length) return;
    for (const c of ritrovate) {
      if (c.bozza === json && sporca) miaCopia.current = c.id;
      else togliCopiaEmergenza(storageKey, c.id);
    }
    setInterrotte(cs => cs.filter(c => !ritrovate.includes(c)));
  }, [interrotte, json, sporca, stato.pronto, stato.serverJson, storageKey]);

  useEffect(() => {
    if (!stato.pronto || json === null) return;
    if (!sporca) { togliCopiaEmergenza(storageKey, miaCopia.current); return; }
    const t = setTimeout(() => salvaCopiaEmergenza(storageKey, { id: miaCopia.current, alle: new Date().toISOString(), bozza: json, revisione: revision.current }), ATTESA_EMERGENZA_MS);
    return () => clearTimeout(t);
  }, [json, sporca, stato.pronto, storageKey]);

  useEffect(() => {
    if (!sporca) provaDa.current = null;
    const misura = () => setFermoDa(provaDa.current === null ? 0 : Date.now() - provaDa.current);
    misura();
    if (!sporca) return;
    const t = setInterval(misura, 5000);
    return () => clearInterval(t);
  }, [sporca, salvataggio.alle]);
  const nonSiSalva = stato.pronto && !stato.conflitto && sporca && fermoDa > ALLARME_MS;

  useEffect(() => {
    if (!sporca) return;
    const uscita = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", uscita);
    return () => window.removeEventListener("beforeunload", uscita);
  }, [sporca]);

  async function salvaProgetto(aggiornamento: AggiornamentoProgettoComputo) {
    if (inVolo.current || !revision.current || !progettoPronto || JSON.stringify(aggiornamento.prima) !== stato.serverJson) {
      throw new Error("Attendi il salvataggio della bozza e rivedi le misure prima di confermare.");
    }
    inVolo.current = true;
    progettoInSalvataggio.current = true;
    setSalvataggio({ stato: "in-corso" });
    try {
      const esito = await confermaProgettoComputo(companyId, draftId, revision.current, aggiornamento);
      revision.current = esito.revision;
      setCorrente(esito.bozza);
      setStato(s => ({ ...s, serverJson: JSON.stringify(esito.bozza) }));
      try { await marca(esito.bozza, esito.revision); } catch { /* La transazione è già confermata. */ }
      setSalvataggio({ stato: "fermo", alle: new Date(esito.updatedAt) });
      return esito.bozza;
    } finally {
      inVolo.current = false;
      progettoInSalvataggio.current = false;
      setSalvataggio(s => s.stato === "in-corso" && !inVolo.current ? { stato: "fermo" } : s);
    }
  }

  useEffect(() => {
    // Mentre un salvataggio è in corso si aspetta il suo esito: allora questo effetto riparte con la bozza più recente.
    if (!stato.pronto || stato.conflitto || revision.current == null || !corrente || !sporca || salvataggio.stato === "in-corso") return;
    const pausa = salvataggio.stato === "errore" ? Math.min(RIPROVA_MS * (salvataggio.tentativi ?? 1), 60_000) : ATTESA_SALVATAGGIO_MS;
    const t = setTimeout(() => { void salvaOra(corrente); }, pausa);
    return () => clearTimeout(t);
  }, [corrente, sporca, stato.pronto, stato.conflitto, salvataggio.stato, salvataggio.tentativi, salvaOra]);

  const scaricaFile = (file: Blob, nome: string) => {
    const url = URL.createObjectURL(file), a = document.createElement("a");
    a.href = url; a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  /** Con gli allegati se si può; se ne manca uno (può essere il motivo del blocco) si scarica almeno il documento. */
  const scaricaCopia = async (bozza: BozzaComputo, nome: string) => {
    let copia: Blob;
    try { copia = await creaBackupComputo(storageKey, bozza); }
    catch { copia = new Blob([JSON.stringify(bozza)], { type: "application/json" }); }
    scaricaFile(copia, nome);
  };

  const interrotta = interrotte.at(-1);
  const superata = !!interrotta && interrotta.revisione !== revision.current;
  const scarta = (copia: CopiaEmergenza) => {
    togliCopiaEmergenza(storageKey, copia.id);
    setInterrotte(cs => cs.filter(c => c.id !== copia.id));
    setErroreRipresa("");
  };
  const riprendi = async (copia: CopiaEmergenza) => {
    let bozza: BozzaComputo;
    try { bozza = leggiBozzaComputo(copia.bozza); }
    catch { setErroreRipresa("Questo lavoro non si riapre nell'editor. Scarica il file e mandalo all'assistenza: non è perso."); return; }
    setErroreRipresa("");
    // Quello che si sta per sostituire non si perde: se è diverso da ciò da cui il lavoro partiva, prima si scarica.
    if (corrente && (superata || sporca)) await scaricaCopia(corrente, "computo-copia-prima-di-riprendere.bozza.json");
    // Prima si smonta l'editor, che uscendo scrive la sua copia; poi la si sostituisce.
    flushSync(() => setStato(s => ({ ...s, pronto: false })));
    try { localStorage.setItem(storageKey, JSON.stringify(bozza)); }
    catch {
      setErroreRipresa("Non c'è spazio su questo computer per riaprire il lavoro. Scarica il file: non è perso.");
      setStato(s => ({ ...s, pronto: true, epoch: s.epoch + 1 }));
      return;
    }
    togliCopiaEmergenza(storageKey, miaCopia.current);
    miaCopia.current = copia.id;
    setInterrotte(cs => cs.filter(c => c.id !== copia.id));
    setCorrente(bozza);
    setStato(s => ({ ...s, pronto: true, epoch: s.epoch + 1, ripresaNonInviata: true }));
  };

  const riapri = async () => {
    setCaricando(true);
    try {
      const raw = localStorage.getItem(storageKey);
      const daConservare = corrente ?? (raw ? leggiBozzaComputo(raw) : null);
      if (daConservare) {
        const copia = await creaBackupComputo(storageKey, daConservare);
        const url = URL.createObjectURL(copia), a = document.createElement("a");
        a.href = url; a.download = "computo-copia-prima-di-ricaricare.bozza.json"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      // Smonta e completa il salvataggio locale prima di sostituire la copia.
      flushSync(() => setStato(s => ({ ...s, pronto: false })));
      if (daConservare) togliCopiaEmergenza(storageKey, miaCopia.current);
      await carica(true);
    } catch (e) { setStato(s => ({ ...s, errore: e instanceof Error ? e.message : "Copia locale non conservata: caricamento annullato." })); }
    finally { setCaricando(false); }
  };

  const ora = (d: Date) => d.toLocaleTimeString(intlCampo(), { hour: "2-digit", minute: "2-digit" });
  const testoStato = stato.conflitto ? "Salvataggio fermo: versione diversa su un altro dispositivo"
    : revision.current == null ? "Non collegato al gestionale: le modifiche restano su questo computer"
      : salvataggio.stato === "in-corso" ? "Salvataggio…"
        : salvataggio.stato === "errore" ? `Non salvato: ${(salvataggio.errore ?? "il gestionale non risponde").replace(/\.$/, "")}. Riprovo da solo.`
          : nuovoIntatto ? "Si salva da solo alla prima modifica"
            : sporca ? "Modifiche da salvare…"
              : salvataggio.alle ? `Salvato alle ${ora(salvataggio.alle)}` : "Salvato";
  const pronto = stato.pronto && !configurazioneInCaricamento;

  return <div className="space-y-3 md:flex md:flex-1 md:flex-col">
    {pronto && children}
    {pronto && interrotta && json !== null && interrotta.bozza !== json && interrotta.bozza !== stato.serverJson && <div role="alert" className="space-y-2 rounded-md border border-allerta-300 bg-allerta-50 p-3 text-sm text-allerta-950">
      <p className="font-semibold">{tr("Su questo computer c'è del lavoro non salvato del {quando}.", { quando: new Date(interrotta.alle).toLocaleString(intlCampo(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) })}</p>
      <p>{superata ? tr("Dopo quel momento il computo è stato salvato di nuovo. Se riprendi quel lavoro, sostituisce la versione di adesso: prima ne scarichiamo una copia.")
        : tr("La pagina si è chiusa prima del salvataggio. Finché non scegli, resta qui.")}</p>
      {erroreRipresa && <p className="font-medium">{tr(erroreRipresa)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={caricando || stato.conflitto || salvataggio.stato === "in-corso"} onClick={() => void riprendi(interrotta)}>{tr("Riprendi questo lavoro")}</Button>
        <Button variant="outline" size="sm" onClick={() => scaricaFile(new Blob([interrotta.bozza], { type: "application/json" }), "computo-lavoro-non-salvato.bozza.json")}><CloudDownload className="mr-1 h-4 w-4" />{tr("Scarica il file")}</Button>
        <Button variant="ghost" size="sm" onClick={() => scarta(interrotta)}>{tr("Butta via")}</Button>
      </div>
    </div>}
    {nonSiSalva && <div role="alert" className="sticky top-0 z-20 space-y-2 rounded-md border border-destructive bg-white p-3 text-sm shadow-sm">
      <p className="flex items-center gap-2 font-semibold text-destructive"><TriangleAlert aria-hidden="true" className="h-4 w-4 shrink-0" />{tr("Il computo non si sta salvando. Non chiudere questa pagina.")}</p>
      <p>{tr(salvataggio.errore ?? "Il gestionale non ha ancora confermato il salvataggio.")} {tr("Riproviamo da soli.")}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={salvataggio.stato === "in-corso"} onClick={() => { if (corrente) void salvaOra(corrente); }}>{tr("Riprova adesso")}</Button>
        <Button variant="outline" size="sm" onClick={() => { if (corrente) void scaricaCopia(corrente, "computo-copia-di-sicurezza.bozza.json"); }}><CloudDownload className="mr-1 h-4 w-4" />{tr("Scarica una copia")}</Button>
      </div>
    </div>}
    {stato.errore && <div role="alert" className="space-y-2 rounded-md border border-allerta-300 bg-allerta-50 p-3 text-sm text-allerta-950">
      <p>{tr(stato.errore)}</p>
      <Button variant="outline" size="sm" disabled={caricando} onClick={() => {
        if (stato.conflitto) { void riapri(); return; }
        flushSync(() => setStato(s => ({ ...s, pronto: false })));
        void carica();
      }}><CloudDownload className="mr-1 h-4 w-4" />{stato.conflitto ? tr("Scarica la mia copia e riapri quella salvata") : tr("Riprova")}</Button>
      {!soloEsistente && !stato.pronto && <Button variant="ghost" size="sm" disabled={caricando} onClick={() => setStato(s => ({ ...s, pronto: true }))}>{tr("Continua con la copia su questo computer")}</Button>}
    </div>}
    {pronto ? <fieldset disabled={caricando} className="min-w-0 md:flex md:h-full md:flex-1 md:flex-col"><ComputoNativoEditor key={stato.epoch} {...props} companyId={companyId}
      cloud={{ onChange, status: testoStato, salvaProgetto, progettoPronto }} /></fieldset>
      : (!stato.errore || caricando) && <p role="status" className="flex items-center gap-2 py-6 text-sm"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />{tr("Apro il computo…")}</p>}
  </div>;
}
