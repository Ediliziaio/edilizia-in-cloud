import { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { FEASessionePubblica, FEAClausolaVessatoria } from '@/types/fea';
import { AlertCircle, CheckCircle2, Clock, Download, FileText, Link2Off, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { AnteprimaDocumento, apriDocumento } from '@/components/fea/AnteprimaDocumento';
import { IdentificazioneFirmatario } from '@/components/fea/IdentificazioneFirmatario';
import { ContattiAzienda, CorniceFirma, EsitoFirma, useAziendaFirma, type AziendaFirma } from '@/components/fea/CorniceFirma';
import { corpoErroreEdge } from '@/lib/fea/erroreEdge';
import { esitoLink, giorniAllaScadenza, messaggioCodice, quantoManca } from '@/lib/fea/paginaFirma';
import { ETICHETTA_PASSO, passiFirma } from '@/lib/fea/passiFirma';
import { format } from 'date-fns';
import { it } from 'date-fns/locale';

// Dall'11/11/2026 si accetta una volta sola, prima del codice; col codice giusto il documento è firmato.
// 'firmando' è l'attesa della registrazione; 'firma' resta solo per riprovare se la registrazione non riesce.
type Step = 'loading' | 'errore' | 'riepilogo' | 'otp' | 'identificazione' | 'firmando' | 'firma' | 'successo' | 'gia_firmato' | 'rifiutato';

// Testo di recesso di fallback (14 giorni, art. 52 Cod. Consumo): usato quando
// l'azienda non ha una riga fea_configurazione con b2c_testo_recesso.
const RECESSO_FALLBACK =
  'Hai diritto di recedere dal presente contratto entro 14 giorni senza dover fornire alcuna motivazione. Il periodo di recesso scade dopo 14 giorni dalla conclusione del contratto. Per esercitare il diritto di recesso sei tenuto a informare l\'azienda della tua decisione mediante una dichiarazione esplicita (ad es. una lettera inviata per posta o un\'email).';

// Su risposta non-2xx, supabase.functions.invoke restituisce un FunctionsHttpError
// SENZA body parsato: error.message è il generico inglese "Edge Function returned a
// non-2xx status code". Il corpo reale (con il nostro { error } in italiano) è
// leggibile da error.context. Questa helper lo estrae; se non c'è, torna al
// fallback italiano generico passato dal chiamante.
async function messaggioErroreEdge(error: unknown, fallback: string): Promise<string> {
  try {
    const ctx = (error as { context?: { json?: () => Promise<unknown>; clone?: () => { json: () => Promise<unknown> } } })?.context;
    if (ctx?.json) {
      // Una copia: chi chiama può rileggere il corpo (i tentativi rimasti).
      const data = (await (ctx.clone ? ctx.clone() : { json: () => ctx.json!() }).json()) as { error?: string } | null;
      if (data?.error) return data.error;
    }
  } catch {
    // corpo non leggibile o già consumato: usa il fallback
  }
  return fallback;
}

/** Le clausole da approvare a parte: per tutti i contratti (il vecchio campo è dei soli privati). */
function clausoleDaApprovare(s: FEASessionePubblica | null): FEAClausolaVessatoria[] {
  return ((s?.clausole_1341 ?? s?.b2c_clausole ?? []) as FEAClausolaVessatoria[]);
}

/** «Art. 5 – Pagamenti»: il nome della clausola, senza il testo. */
function titoloClausola(c: FEAClausolaVessatoria): string {
  const prima = c.testo.split(':')[0].trim();
  return prima.length <= 80 ? prima : `${c.testo.slice(0, 60).trim()}…`;
}

/** Secondi che mancano alla scadenza di un OTP (0 se assente o passata). */
function secondiRestanti(iso?: string | null): number {
  if (!iso) return 0;
  return Math.max(0, Math.floor((new Date(iso).getTime() - Date.now()) / 1000));
}

function scadenzaTra(secondi: number): number {
  return Date.now() + secondi * 1000;
}

function secondiCodice(scadenza: number): number {
  return Math.max(0, Math.ceil((scadenza - Date.now()) / 1000));
}

const BOTTONE_PRINCIPALE = 'h-14 w-full text-base font-bold bg-orange-700 text-white hover:bg-orange-800 disabled:bg-slate-200 disabled:text-slate-700 disabled:opacity-100';

export default function FirmaDocumento() {
  const { token } = useParams<{ token: string }>();
  const [step, setStep] = useState<Step>('loading');
  const [sessione, setSessione] = useState<FEASessionePubblica | null>(null);
  const aziendaDaLink = useAziendaFirma(token);
  const [erroreMsg, setErroreMsg] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [otpTimer, setOtpTimer] = useState(600);
  const otpScadenza = useRef(0);
  // Tentativi che restano sul codice in corso, come li conta il server; null finché non se ne sbaglia uno.
  const [tentativiRimasti, setTentativiRimasti] = useState<number | null>(null);
  const [otpError, setOtpError] = useState('');
  // L'unico consenso: documento, clausole 1341, recesso e privacy, prima che parta il codice.
  const [accettato, setAccettato] = useState(false);
  const [invioOtpInCorso, setInvioOtpInCorso] = useState(false);
  const [verificaOtpInCorso, setVerificaOtpInCorso] = useState(false);
  const [firmaInCorso, setFirmaInCorso] = useState(false);
  const [firmaTimestamp, setFirmaTimestamp] = useState('');
  const [altriFirmatari, setAltriFirmatari] = useState<Array<{ nome: string; firmato: boolean }>>([]);
  const [manca, setManca] = useState(false);
  const [pdfFirmatoUrl, setPdfFirmatoUrl] = useState<string | null>(null);
  const [recuperoPdfInCorso, setRecuperoPdfInCorso] = useState(false);
  const [rifiutoDialogAperto, setRifiutoDialogAperto] = useState(false);
  const [rifiutoMotivo, setRifiutoMotivo] = useState('');
  const [rifiutoInCorso, setRifiutoInCorso] = useState(false);
  // Chiave data dal server dopo il codice giusto: senza, non si firma. Solo in memoria.
  const [sessioneFirma, setSessioneFirma] = useState<string | null>(null);
  // Quando scade la sessione aperta dal codice (15 minuti): chi firma lo vede, non lo scopre al bottone.
  const [sessioneScadenza, setSessioneScadenza] = useState<string | null>(null);
  const [secondiSessione, setSecondiSessione] = useState(0);
  const [geo, setGeo] = useState<{ lat: number; lng: number } | null>(null);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Carica sessione al mount
  useEffect(() => {
    if (!token) { setStep('errore'); setErroreMsg('Link non valido'); return; }
    caricaSessione();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Titolo della scheda: il cliente apre il link dal telefono e deve capire
  // subito cos'è, non leggere lo slogan del sito.
  useEffect(() => {
    const prima = document.title;
    if (sessione) document.title = `Firma ${sessione.documento_titolo} · ${sessione.azienda_nome}`;
    return () => { document.title = prima; };
  }, [sessione]);

  // Usa l'orario di scadenza anche se il telefono torna da una scheda in secondo piano.
  useEffect(() => {
    if (step !== 'otp') return;
    const intervallo = setInterval(() => setOtpTimer(secondiCodice(otpScadenza.current)), 1000);
    return () => clearInterval(intervallo);
  }, [step]);

  // Geolocation silenzioso
  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      pos => setGeo({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      err => console.warn('Geolocalizzazione non disponibile:', err?.message ?? err), // niente toast: la firma procede comunque
      { timeout: 5000 }
    );
  }, []);

  async function caricaSessione() {
    try {
      const { data, error } = await supabase.functions.invoke('fea-documento-pubblico', {
        body: { token },
      });
      if (error) throw new Error(await messaggioErroreEdge(error, 'Controlla la connessione e riprova tra qualche istante.'));
      if (!data) throw new Error('Link non valido');
      if (data.error) throw new Error(data.error);
      // Documento già firmato: solo schermata di conferma, niente flusso di firma
      setAltriFirmatari(Array.isArray(data.altri_firmatari) ? data.altri_firmatari : []);
      if (data.already_signed || data.status === 'signed') {
        setPdfFirmatoUrl(data.pdf_firmato_url ?? null);
        setFirmaTimestamp(data.signed_at ?? '');
        setStep('gia_firmato');
        return;
      }
      setSessione(data.tipo_documento === "verbale_sub" ? { ...data, documento_titolo: "Verbale SAL di subappalto" } : data as FEASessionePubblica);
      if (['expired', 'cancelled'].includes(data.status)) { setStep('errore'); setErroreMsg('Questo link è scaduto o è stato annullato.'); return; }
      setStep('riepilogo');
    } catch (err) {
      setStep('errore');
      setErroreMsg(err instanceof Error ? err.message : 'Errore nel caricamento del documento');
    }
  }

  const recuperaCopiaFirmata = async (silenzioso = false) => {
    setRecuperoPdfInCorso(true);
    try {
      const { data, error } = await supabase.functions.invoke('fea-documento-pubblico', { body: { token } });
      if (error) throw new Error(await messaggioErroreEdge(error, 'Copia firmata non disponibile'));
      if (!data?.already_signed) throw new Error('La firma non risulta ancora registrata. Ricarica il documento.');
      setPdfFirmatoUrl(data.pdf_firmato_url ?? null);
      if (!data.pdf_firmato_url && !silenzioso) toast.error('La copia firmata è in preparazione. Riprova tra qualche istante; se non arriva, contatta l’azienda.');
    } catch (err) {
      if (!silenzioso) toast.error(err instanceof Error ? err.message : 'Copia firmata non disponibile');
    } finally { setRecuperoPdfInCorso(false); }
  };

  const copiaFirmata = <div className="w-full space-y-2">
    {pdfFirmatoUrl ? <Button asChild className="h-14 w-full gap-2 bg-slate-900 text-base font-bold text-white hover:bg-slate-800">
      <a href={pdfFirmatoUrl} target="_blank" rel="noopener noreferrer"><Download className="size-5" />Scarica copia firmata</a>
    </Button> : <Button variant="outline" className="h-14 w-full border-slate-300 bg-white text-base" disabled={recuperoPdfInCorso} onClick={() => void recuperaCopiaFirmata()}>
      {recuperoPdfInCorso ? <><Loader2 className="mr-2 size-4 animate-spin" />Preparo la copia firmata…</> : 'Recupera copia firmata'}
    </Button>}
  </div>;

  // Il fuoco ritardato appartiene ai campi OTP. Se si cambia schermata o si esce, va annullato.
  useEffect(() => {
    if (step !== 'otp' || invioOtpInCorso || verificaOtpInCorso) return;
    const id = setTimeout(() => {
      // Chi ha già iniziato a digitare deve restare sulla cifra corrente.
      if (!inputRefs.current.includes(document.activeElement as HTMLInputElement)) inputRefs.current[0]?.focus();
    }, 100);
    return () => clearTimeout(id);
  }, [step, invioOtpInCorso, verificaOtpInCorso, otpError]);

  const inviaOtp = async () => {
    setInvioOtpInCorso(true);
    setOtpError('');
    try {
      const { data, error } = await supabase.functions.invoke('fea-genera-otp', {
        body: { request_id: sessione!.request_id, token, azienda_nome: sessione!.azienda_nome },
      });
      if (error) throw new Error(await messaggioErroreEdge(error, 'Codice non inviato. Riprova.'));
      if (data?.error) throw new Error(data.error);
      if (data?.success !== true) throw new Error('Invio del codice non confermato. Riprova.');
      const limiteLocale = scadenzaTra(600);
      const scadenzaServer = Date.parse(data.otp_valido_fino ?? "");
      otpScadenza.current = Number.isFinite(scadenzaServer) ? Math.min(scadenzaServer, limiteLocale) : limiteLocale;
      setOtpTimer(secondiCodice(otpScadenza.current));
      setTentativiRimasti(null);
      setOtpDigits(['', '', '', '', '', '']);
      setStep('otp');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Codice non inviato. Riprova.');
    } finally {
      setInvioOtpInCorso(false);
    }
  };

  const compilaCodice = (cifre: string) => {
    const nuove = Array.from({ length: 6 }, (_, i) => cifre[i] ?? '');
    setOtpDigits(nuove);
    inputRefs.current[Math.min(cifre.length, 5)]?.focus();
    if (cifre.length === 6) void verificaOtp(cifre);
  };

  const handleOtpInput = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    if (value.length > 1) { compilaCodice(value.slice(0, 6)); return; }
    const newDigits = [...otpDigits];
    newDigits[index] = value.slice(-1);
    setOtpDigits(newDigits);
    // Subito, non al giro dopo: su un telefono lento la cifra seguente finiva ancora nella casella di prima.
    if (value && index < 5) inputRefs.current[index + 1]?.focus();
    if (newDigits.every(d => d !== '') && newDigits.join('').length === 6) {
      verificaOtp(newDigits.join(''));
    }
  };

  const continuaVersoOtp = async () => {
    // Il codice parte quando chi firma lo chiede (dal 22/10/2026 non più insieme
    // all'invito): se ce n'è uno ancora valido si va dritti ai 6 campi, altrimenti
    // se ne manda uno nuovo.
    const validita = sessione?.otp_valido_fino;
    const restanti = secondiRestanti(validita);
    if (validita && restanti > 30) {
      otpScadenza.current = Math.min(Date.parse(validita), scadenzaTra(600));
      setOtpTimer(Math.min(600, restanti));
      setOtpDigits(['', '', '', '', '', '']);
      setOtpError('');
      setStep('otp');
      return;
    }
    await inviaOtp();
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const cifre = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    if (cifre.length < 2) return; // una cifra sola: comportamento normale
    e.preventDefault();
    compilaCodice(cifre);
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const verificaOtp = async (otp?: string) => {
    if (verificaOtpInCorso || invioOtpInCorso) return;
    if (otpTimer === 0) { setOtpError('Richiedi un nuovo codice per continuare.'); return; }
    const otpValue = otp ?? otpDigits.join('');
    if (otpValue.length !== 6) { setOtpError('Inserisci il codice a 6 cifre'); return; }
    setVerificaOtpInCorso(true);
    setOtpError('');
    try {
      const { data, error } = await supabase.functions.invoke('fea-verifica-otp', {
        body: { token, otp: otpValue },
      });
      if (error) {
        const messaggio = await messaggioErroreEdge(error, 'Non riesco a verificare il codice. Controlla la connessione e riprova.');
        const { tentativi_rimanenti: rimasti } = (await corpoErroreEdge(error)) as { tentativi_rimanenti?: number };
        setTentativiRimasti(typeof rimasti === 'number' ? rimasti : null);
        throw new Error(messaggioCodice(messaggio, rimasti));
      }
      if (data?.error) throw new Error(data.error);
      if (data?.success !== true || typeof data?.sessione_firma !== 'string') throw new Error('Verifica del codice non confermata. Riprova.');
      setSessioneFirma(data.sessione_firma);
      setSessioneScadenza(typeof data?.sessione_scadenza === 'string' ? data.sessione_scadenza : new Date(scadenzaTra(15 * 60)).toISOString());
      // Firma avanzata: al primo documento con l'azienda chi firma si identifica.
      if ((sessione?.identificazione_richiesta || sessione?.dichiarazione_richiesta) && sessione.dichiarazione_fea) {
        setStep('identificazione');
        return;
      }
      // Codice giusto: il documento è firmato, nessun altro passaggio.
      await completaFirma(data.sessione_firma);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Codice non corretto';
      setOtpError(msg);
      setOtpDigits(['', '', '', '', '', '']);
      (document.activeElement as HTMLElement | null)?.blur?.();
    } finally {
      setVerificaOtpInCorso(false);
    }
  };

  /** Il tempo per firmare (15 minuti dal codice) è finito: si richiede un codice nuovo. */
  const sessioneScaduta = () => {
    setSessioneFirma(null);
    setSessioneScadenza(null);
    toast.error('Il tempo per firmare è scaduto: ti mandiamo un nuovo codice.');
    void inviaOtp();
  };

  const completaFirma = async (chiave: string | null = sessioneFirma) => {
    setFirmaInCorso(true);
    setStep('firmando');
    // Il consenso è stato dato prima del codice: si manda quel consenso, per tutto ciò che il server pretende.
    const idClausole = clausoleDaApprovare(sessione).map((c) => c.id);
    let riuscita = false;
    try {
      const { data, error } = await supabase.functions.invoke('fea-completa-firma', {
        body: {
          token,
          sessione_firma: chiave,
          lat: geo?.lat ?? null,
          lng: geo?.lng ?? null,
          b2c_recesso_accettato: sessione?.tipo_firmatario === 'b2c' ? accettato : null,
          b2c_clausole_approvate: sessione?.tipo_firmatario === 'b2c' ? idClausole : null,
          clausole_approvate: idClausole,
          privacy_accettata: sessione?.informativa_privacy ? accettato : null,
        },
      });
      if (error) {
        const corpo = await corpoErroreEdge(error);
        if (corpo.code === 'sessione_scaduta') { riuscita = true; sessioneScaduta(); return; }
        if (corpo.code === 'identificazione_richiesta' && sessione?.dichiarazione_fea) { riuscita = true; setStep('identificazione'); return; }
        throw new Error(corpo.error ?? 'Errore nella firma');
      }
      if (data?.error) throw new Error(data.error);
      if (data?.success !== true) throw new Error('Registrazione della firma non confermata. Riprova.');
      setFirmaTimestamp(data.firma_timestamp ?? new Date().toISOString());
      // Preventivo cointestato: manca ancora la firma dell'altro intestatario?
      setManca(data.completo === false);
      riuscita = true;
      setStep('successo');
      void recuperaCopiaFirmata(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Errore nella firma');
    } finally {
      setFirmaInCorso(false);
      if (!riuscita) setStep('firma');
    }
  };

  const confermaRifiuto = async () => {
    setRifiutoInCorso(true);
    try {
      const { data, error } = await supabase.functions.invoke('fea-rifiuta-firma', {
        body: {
          token,
          motivo: rifiutoMotivo.trim() || null,
        },
      });
      if (error) throw new Error(await messaggioErroreEdge(error, 'Errore nel rifiuto del documento'));
      if (data?.error) throw new Error(data.error);
      if (data?.success !== true) throw new Error('Registrazione del rifiuto non confermata. Riprova.');
      setRifiutoDialogAperto(false);
      setStep('rifiutato');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Errore nel rifiuto del documento');
    } finally {
      setRifiutoInCorso(false);
    }
  };

  useEffect(() => {
    if (!sessioneScadenza) { setSecondiSessione(0); return; }
    setSecondiSessione(secondiRestanti(sessioneScadenza));
    const id = setInterval(() => setSecondiSessione(secondiRestanti(sessioneScadenza)), 1000);
    return () => clearInterval(id);
  }, [sessioneScadenza]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  /** Dopo il codice si hanno 15 minuti: chi deve ancora identificarsi li vede scorrere. */
  const tempoPerFirmare = sessioneScadenza && (secondiSessione > 0 ? (
    <p role="status" className={`text-sm ${secondiSessione < 300 ? 'font-semibold text-orange-800' : 'text-slate-600'}`}>
      Tempo per completare la firma: {formatTimer(secondiSessione)}{secondiSessione < 300 ? ' — completa prima che scada' : ''}
    </p>
  ) : (
    <div role="alert" className="flex flex-col gap-3 rounded-lg bg-red-50 p-3 text-base text-red-800">
      <span>Il tempo per firmare è scaduto. Le scelte fatte restano: chiedi un nuovo codice e continua da qui.</span>
      <Button variant="outline" className="h-12 self-start border-red-300 bg-white text-red-800" disabled={invioOtpInCorso} onClick={sessioneScaduta}>
        {invioOtpInCorso ? 'Invio…' : 'Ricevi un nuovo codice'}
      </Button>
    </div>
  ));

  // ── RENDER ──────────────────────────────────────────────────────────────
  const azienda: AziendaFirma = {
    nome: sessione?.azienda_nome ?? aziendaDaLink?.nome, logo: aziendaDaLink?.logo, colore: aziendaDaLink?.colore,
    telefono: sessione?.azienda_telefono ?? aziendaDaLink?.telefono, email: sessione?.azienda_email ?? aziendaDaLink?.email,
  };
  const passiCodice = passiFirma(sessione).map((p) => ETICHETTA_PASSO[p]);
  const passi = ['Leggi', ...passiCodice, 'Fatto'];
  const daFirmare = altriFirmatari.filter((f) => !f.firmato).map((f) => f.nome).join(' e ');

  const dialogoRifiuto = (
    <Dialog open={rifiutoDialogAperto} onOpenChange={(aperto) => { if (!rifiutoInCorso) setRifiutoDialogAperto(aperto); }}>
      <DialogContent className="max-w-md bg-white text-slate-900">
        <DialogTitle className="text-xl">Vuoi rifiutare il documento?</DialogTitle>
        <DialogDescription className="text-base text-slate-700">
          {azienda.nome || "L'azienda"} riceve subito il rifiuto e questo link non funzionerà più.
          {azienda.telefono ? <> Se c&apos;è solo qualcosa da correggere, prima chiama il {azienda.telefono}.</> : null}
        </DialogDescription>
        <div>
          <label htmlFor="rifiuto-motivo" className="text-base font-medium">Motivo (facoltativo)</label>
          <textarea
            id="rifiuto-motivo"
            value={rifiutoMotivo}
            onChange={e => setRifiutoMotivo(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="Es. l'importo non è quello concordato"
            className="mt-1 w-full resize-none rounded-lg border border-slate-400 bg-white p-3 text-base outline-none placeholder:text-slate-500 focus:border-blue-700 focus:ring-2 focus:ring-blue-200"
          />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button variant="destructive" className="h-12 bg-red-700 text-base font-bold text-white hover:bg-red-800 sm:flex-1" disabled={rifiutoInCorso} onClick={confermaRifiuto}>
            {rifiutoInCorso ? <><Loader2 className="mr-2 size-4 animate-spin" />Invio il rifiuto…</> : 'Conferma rifiuto'}
          </Button>
          <Button variant="outline" className="h-12 border-slate-300 bg-white text-base sm:flex-1" disabled={rifiutoInCorso} onClick={() => setRifiutoDialogAperto(false)}>
            Torna al documento
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );

  if (step === 'loading') return (
    <CorniceFirma azienda={azienda}>
      <div className="flex flex-col items-center gap-3 py-8" role="status">
        <Loader2 className="size-8 animate-spin text-orange-700" />
        <p className="text-base text-slate-700">Apro il documento…</p>
      </div>
    </CorniceFirma>
  );

  if (step === 'errore') {
    const esito = esitoLink(erroreMsg);
    return (
      <CorniceFirma azienda={azienda}>
        <EsitoFirma tono={esito.tipo === 'scaduto' ? 'attenzione' : esito.tipo === 'rifiutato' ? 'neutro' : 'errore'} icona={esito.tipo === 'scaduto' ? Clock : esito.tipo === 'altro' ? AlertCircle : Link2Off} titolo={esito.titolo}>
          <p className="max-w-sm">{esito.testo}</p>
          {esito.riprova
            ? <Button className={BOTTONE_PRINCIPALE} onClick={() => { setStep('loading'); void caricaSessione(); }}><RefreshCw className="mr-2 size-5" />Riprova</Button>
            : <ContattiAzienda azienda={azienda} titolo={azienda.nome ? `Contatta ${azienda.nome}` : undefined} />}
        </EsitoFirma>
      </CorniceFirma>
    );
  }

  if (step === 'riepilogo' && sessione) {
    const clausole = clausoleDaApprovare(sessione);
    const b2c = sessione.tipo_firmatario === 'b2c';
    const giorni = giorniAllaScadenza(sessione.expires_at);
    const manca = quantoManca(giorni);
    // Da /stima (?avvia=1) il documento è appena stato letto: si resta sul consenso, senza riproporlo.
    const mostraDocumento = !!sessione.pdf_url && new URLSearchParams(window.location.search).get('avvia') !== '1';
    return (
      <CorniceFirma azienda={azienda} passi={passi} passo={0} largo>
        <div className="space-y-6">
          <div className="space-y-1">
            {sessione.signer_name && <p className="text-base text-slate-700">Ciao {sessione.signer_name},</p>}
            <h1 className="text-2xl font-bold leading-tight">{sessione.azienda_nome} ti chiede di firmare questo documento</h1>
          </div>

          <div className="border-y border-slate-200 py-4">
            <p className="text-lg font-bold">{sessione.documento_titolo}</p>
            {sessione.titolo && <p className="break-words text-base text-slate-700">{sessione.titolo}</p>}
            {sessione.importo_totale != null && (
              <p className="mt-2 text-3xl font-bold tabular-nums">
                {new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions).format(sessione.importo_totale)}
                <span className="ml-1.5 whitespace-nowrap text-base font-normal text-slate-700">IVA inclusa</span>
              </p>
            )}
            <p className={`mt-2 flex items-start gap-2 text-base ${giorni !== null && giorni <= 2 ? 'font-semibold text-orange-800' : 'text-slate-700'}`}>
              <Clock className="mt-1 size-4 shrink-0" aria-hidden="true" />
              <span>Puoi firmare fino al {format(new Date(sessione.expires_at), 'd MMMM yyyy', { locale: it })}{manca ? ` (${manca})` : ''}</span>
            </p>
          </div>

          {sessione.pdf_url ? (
            <section className="space-y-2" aria-label="Documento">
              {mostraDocumento && <h2 className="text-lg font-bold">1. Leggi il documento</h2>}
              {mostraDocumento && <AnteprimaDocumento url={sessione.pdf_url} conLettore />}
              <a
                href={sessione.pdf_url} onClick={(e) => apriDocumento(e, sessione.pdf_url)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-11 items-center justify-center gap-2 text-base font-medium text-blue-800 underline underline-offset-4"
              >
                <FileText className="size-4" aria-hidden="true" />Apri il documento in un&apos;altra scheda
              </a>
            </section>
          ) : (
            <p className="flex items-start gap-2 rounded-lg bg-orange-50 p-3 text-base text-orange-900">
              <AlertCircle className="mt-1 size-4 shrink-0" aria-hidden="true" />
              Il documento non si può aprire da qui. Se non l&apos;hai già letto, chiedilo all&apos;azienda prima di firmare: la copia firmata ti arriva via email.
            </p>
          )}

          <section className="space-y-3">
            <h2 className="text-lg font-bold">{mostraDocumento ? '2. Accetta' : 'Accetta'}</h2>
            <div className={`space-y-3 rounded-xl border-2 p-4 ${accettato ? 'border-emerald-700 bg-emerald-50' : 'border-orange-700 bg-white'}`}>
              <div className="flex items-start gap-3">
                <Checkbox id="accetto" className="mt-0.5 size-6 shrink-0 border-2 border-slate-600 bg-white data-[state=checked]:border-emerald-700 data-[state=checked]:bg-emerald-700 data-[state=checked]:text-white" checked={accettato} onCheckedChange={v => setAccettato(!!v)} />
                <label htmlFor="accetto" className="cursor-pointer text-base text-slate-900">
                  <strong>Ho letto il documento e lo accetto in ogni sua parte.</strong>
                  {clausole.length > 0 && <> Approvo specificamente, ai sensi degli artt. 1341 e 1342 c.c.: {clausole.map(titoloClausola).join('; ')}.</>}
                  {b2c && <> Ho letto il diritto di recesso di 14 giorni.</>}
                  {sessione.informativa_privacy && <> Ho letto l&apos;informativa privacy.</>}
                </label>
              </div>
              {(clausole.length > 0 || b2c || sessione.informativa_privacy) && <div className="divide-y divide-slate-200 border-t border-slate-200 text-base text-slate-800 [&_summary]:cursor-pointer [&_summary]:py-3 [&_summary]:font-medium [&_summary]:text-blue-800">
                {clausole.length > 0 && (
                  <details>
                    <summary>Leggi il testo delle clausole</summary>
                    <div className="space-y-2 pb-3">{clausole.map((c) => <p key={c.id}>{c.testo}</p>)}</div>
                  </details>
                )}
                {b2c && (
                  <details>
                    <summary>Leggi il diritto di recesso</summary>
                    <p className="pb-3">{sessione.b2c_testo_recesso ?? RECESSO_FALLBACK}</p>
                  </details>
                )}
                {sessione.informativa_privacy && (
                  <details>
                    <summary>Leggi l&apos;informativa privacy</summary>
                    <p className="whitespace-pre-line pb-3">{sessione.informativa_privacy}</p>
                  </details>
                )}
              </div>}
            </div>
            <Button className={BOTTONE_PRINCIPALE} onClick={continuaVersoOtp} disabled={invioOtpInCorso || !accettato}>
              {invioOtpInCorso ? <><Loader2 className="mr-2 size-5 animate-spin" />Invio il codice…</> : 'Accetto e ricevo il codice'}
            </Button>
            <p className="text-center text-base text-slate-700">
              {!accettato && <strong className="block text-slate-900">Per continuare metti la spunta qui sopra.</strong>}
              Il codice a 6 cifre arriva via email{sessione.signer_email_mascherata ? <> a <span className="[overflow-wrap:anywhere]">{sessione.signer_email_mascherata}</span></> : ''}{sessione.signer_telefono_mascherato ? ` e via SMS al ${sessione.signer_telefono_mascherato}` : ''}. {sessione.identificazione_richiesta
                ? 'Essendo il primo documento con questa azienda, ti chiederemo anche una foto del tuo documento d\'identità.'
                : 'Quando lo inserisci, il documento è firmato.'}
            </p>
          </section>

          <ContattiAzienda azienda={azienda} />
          <div className="text-center">
            <Button
              variant="ghost"
              className="min-h-11 text-base text-red-800 hover:bg-red-50 hover:text-red-800"
              disabled={invioOtpInCorso}
              onClick={() => { setRifiutoMotivo(''); setRifiutoDialogAperto(true); }}
            >
              Rifiuta il documento
            </Button>
            <p className="mt-2 text-sm text-slate-600">
              La tua firma elettronica ha valore legale ai sensi del CAD e del Regolamento eIDAS
            </p>
          </div>
        </div>
        {dialogoRifiuto}
      </CorniceFirma>
    );
  }

  if (step === 'otp' && sessione) {
    // Il server non manda un altro codice nel primo minuto: si dice quanto manca, invece di un bottone spento e muto.
    const attesa = Math.max(0, otpTimer - 540);
    const codiceFinito = otpTimer === 0 || tentativiRimasti === 0;
    return (
      <CorniceFirma azienda={azienda} passi={passi} passo={1}>
        <div className="space-y-5">
          <div>
            <h1 className="text-2xl font-bold">Inserisci il codice</h1>
            <p className="mt-1 text-base text-slate-700">
              Abbiamo mandato 6 cifre {sessione.signer_email_mascherata ? <>a <strong className="[overflow-wrap:anywhere] text-slate-900">{sessione.signer_email_mascherata}</strong></> : 'alla tua email'}
              {sessione.signer_telefono_mascherato ? <> e via SMS al <strong className="whitespace-nowrap text-slate-900">{sessione.signer_telefono_mascherato}</strong></> : null}.
              {!sessione.identificazione_richiesta && !sessione.dichiarazione_richiesta && ' Con il codice giusto il documento è firmato.'}
            </p>
          </div>
          <div role="group" aria-label="Codice di 6 cifre" className="mx-auto grid w-full max-w-[24rem] grid-cols-6 gap-1.5 sm:gap-2">
            {otpDigits.map((digit, i) => (
              <input
                key={i}
                ref={el => { inputRefs.current[i] = el; }}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete={i === 0 ? 'one-time-code' : 'off'}
                maxLength={i === 0 ? 6 : 1}
                aria-label={`Cifra ${i + 1} di 6`}
                aria-invalid={!!otpError}
                value={digit}
                disabled={codiceFinito || verificaOtpInCorso}
                onChange={e => handleOtpInput(i, e.target.value)}
                onKeyDown={e => handleOtpKeyDown(i, e)}
                onPaste={handleOtpPaste}
                className={`h-14 w-full min-w-0 rounded-xl border-2 bg-white text-center text-2xl font-bold outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-200 disabled:bg-slate-100 sm:h-16 ${otpError ? 'border-red-600' : 'border-slate-400'}`}
                autoFocus={i === 0}
              />
            ))}
          </div>
          {otpError && (
            <div role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-base text-red-800">
              <AlertCircle className="mt-1 size-4 shrink-0" aria-hidden="true" />
              <span>{otpError}</span>
            </div>
          )}
          {codiceFinito ? (
            <Button type="button" className={BOTTONE_PRINCIPALE} onClick={inviaOtp} disabled={invioOtpInCorso || attesa > 0}>
              {invioOtpInCorso ? <><Loader2 className="mr-2 size-5 animate-spin" />Invio il codice…</> : attesa > 0 ? `Nuovo codice tra ${attesa} secondi` : 'Ricevi un nuovo codice'}
            </Button>
          ) : (
            <Button className={BOTTONE_PRINCIPALE} onClick={() => verificaOtp()} disabled={verificaOtpInCorso || invioOtpInCorso || otpDigits.some(d => !d)}>
              {verificaOtpInCorso ? <><Loader2 className="mr-2 size-5 animate-spin" />Controllo il codice…</> : 'Firma il documento'}
            </Button>
          )}
          <div className="space-y-1 border-t border-slate-200 pt-4 text-base text-slate-700">
            <p className={`tabular-nums ${otpTimer < 60 ? 'font-semibold text-red-800' : ''}`}>
              {otpTimer > 0 ? `Codice valido: ${formatTimer(otpTimer)}` : 'Il codice è scaduto: richiedine uno nuovo.'}
            </p>
            {!codiceFinito && <>
              <p>Non è arrivato? Può servire un minuto. Guarda anche nella posta indesiderata.</p>
              <Button type="button" variant="link" className="h-11 px-0 text-base text-blue-800 tabular-nums disabled:text-slate-700 disabled:opacity-100"
                onClick={inviaOtp} disabled={invioOtpInCorso || verificaOtpInCorso || attesa > 0}>
                {invioOtpInCorso ? 'Invio…' : attesa > 0 ? `Puoi chiederne un altro tra ${attesa} secondi` : 'Invia un nuovo codice'}
              </Button>
            </>}
          </div>
          {(tentativiRimasti !== null || otpTimer < 540) && <ContattiAzienda azienda={azienda} titolo={`Problemi con il codice? Contatta ${sessione.azienda_nome}`} />}
        </div>
      </CorniceFirma>
    );
  }

  if (step === 'identificazione' && sessione?.dichiarazione_fea && sessioneFirma) return (
    <CorniceFirma azienda={azienda} passi={passi} passo={2} largo>
      <div className="mb-4">{tempoPerFirmare}</div>
      <IdentificazioneFirmatario
        token={token!}
        sessioneFirma={sessioneFirma}
        nomeFirmatario={sessione.signer_name ?? ''}
        aziendaNome={sessione.azienda_nome}
        dichiarazione={sessione.dichiarazione_fea}
        soloDichiarazione={!sessione.identificazione_richiesta}
        onFatto={() => {
          setSessione({ ...sessione, identificazione_richiesta: false, dichiarazione_richiesta: false });
          void completaFirma();
        }}
        onSessioneScaduta={sessioneScaduta}
      />
    </CorniceFirma>
  );

  if (step === 'firmando') return (
    <CorniceFirma azienda={azienda} passi={passi} passo={passi.length - 2}>
      <div className="flex flex-col items-center gap-3 py-8 text-center" role="status">
        <Loader2 className="size-8 animate-spin text-orange-700" />
        <p className="text-base text-slate-700">Registro la firma… Non chiudere la pagina.</p>
      </div>
    </CorniceFirma>
  );

  // Il codice era giusto ma la registrazione non è riuscita: si riprova, senza rifare nulla.
  if (step === 'firma' && sessione) return (
    <CorniceFirma azienda={azienda} passi={passi} passo={passi.length - 2}>
      <EsitoFirma tono="attenzione" icona={AlertCircle} titolo="Firma non registrata">
        <p>Il codice è giusto, ma la firma non si è registrata. Riprova: non serve rifare nulla.</p>
        {tempoPerFirmare}
        <Button className={BOTTONE_PRINCIPALE} disabled={firmaInCorso} onClick={() => void completaFirma()}>Riprova a firmare</Button>
        <ContattiAzienda azienda={azienda} />
      </EsitoFirma>
    </CorniceFirma>
  );

  if (step === 'rifiutato') return (
    <CorniceFirma azienda={azienda}>
      <EsitoFirma tono="neutro" icona={XCircle} titolo="Documento rifiutato">
        <p className="max-w-sm">Abbiamo avvisato {azienda.nome || "l'azienda"}. Non devi fare altro: puoi chiudere questa pagina.</p>
        <ContattiAzienda azienda={azienda} titolo={azienda.nome ? `Vuoi parlarne? Contatta ${azienda.nome}` : undefined} />
      </EsitoFirma>
    </CorniceFirma>
  );

  if (step === 'gia_firmato') return (
    <CorniceFirma azienda={azienda}>
      <EsitoFirma tono="ok" icona={CheckCircle2} titolo="Documento già firmato">
        <p>
          {firmaTimestamp
            ? `La firma è stata registrata il ${format(new Date(firmaTimestamp), "d MMMM yyyy 'alle' HH:mm", { locale: it })}.`
            : 'La firma è già stata registrata.'}{' '}
          Non devi fare altro.
        </p>
        {copiaFirmata}
        {daFirmare && <p className="max-w-sm font-medium text-orange-800">In attesa della firma di {daFirmare}.</p>}
        <ContattiAzienda azienda={azienda} />
      </EsitoFirma>
    </CorniceFirma>
  );

  if (step === 'successo') return (
    <CorniceFirma azienda={azienda} passi={passi} passo={passi.length}>
      <EsitoFirma tono="ok" icona={CheckCircle2} titolo="Documento firmato!">
        <p>
          {sessione?.documento_titolo && <strong className="block text-slate-900">{sessione.documento_titolo}</strong>}
          {firmaTimestamp && <>Firmato il {format(new Date(firmaTimestamp), "d MMMM yyyy 'alle' HH:mm", { locale: it })}. </>}
          {azienda.nome || "L'azienda"} ha ricevuto la tua firma.
        </p>
        {copiaFirmata}
        {sessione?.tipo_firmatario === 'b2c' && <p className="max-w-sm">Riceverai una copia via email.</p>}
        {manca && altriFirmatari.length > 0 && (
          <p className="max-w-sm font-medium text-orange-800">
            Manca ancora la firma di {daFirmare || 'del cointestatario'}: quando firma, riceverai il documento con tutte e due le firme.
          </p>
        )}
        {sessione?.pdf_url && (
          <a href={sessione.pdf_url} onClick={(e) => apriDocumento(e, sessione.pdf_url)} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-2 text-base font-medium text-blue-800 underline underline-offset-4">
            <FileText className="size-4" aria-hidden="true" />Apri documento originale
          </a>
        )}
        <ContattiAzienda azienda={azienda} />
      </EsitoFirma>
    </CorniceFirma>
  );

  return null;
}
