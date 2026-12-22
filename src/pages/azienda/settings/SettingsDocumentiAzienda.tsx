/**
 * /azienda/impostazioni/documenti-azienda
 *
 * Le carte della ditta: ISO, SOA, DURC, visura, polizze, iscrizioni, contatori,
 * estintori. Quelle che se scadono fermano una gara o un cantiere.
 *   - In cima tre numeri cliccabili: scaduti, in scadenza, a posto. Sono anche i filtri.
 *   - L'elenco è raggruppato per categoria; una riga si apre e mostra i dettagli e lo storico.
 *   - Un documento può non avere scadenza (statuto, organigramma): si carica e basta.
 *     Se invece si rinnova e la data manca, è una carta da completare: non è «a posto»,
 *     perché senza data non parte nessun avviso.
 *   - «Rinnovato»: si mette la data nuova, la scadenza si calcola da sola e la versione
 *     vecchia resta nello storico col suo file.
 *   - La prima volta la pagina propone le carte che ha quasi ogni impresa edile: si spunta
 *     quello che si ha, il resto sparisce e non torna più. Nessun obbligo.
 *   - «Cartella per la gara»: le carte scelte in uno ZIP, controllate sul giorno della consegna.
 *   - In sola lettura non compare nessun comando che cambi le carte.
 */

import { useMemo, useRef, useState, type DragEvent } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle, CalendarX2, CheckCircle2, ChevronDown, ChevronRight, Clock, FileText, FolderDown, FolderUp, ListChecks, Loader2, Lock, Paperclip,
  Pencil, Plus, RotateCw, Search, Trash2, Upload, X,
} from 'lucide-react';

import { usePermissions } from '@/hooks/usePermissions';
import { apriDocumentoDopoAttesa } from '@/lib/campo/apriDocumento';
import { useEffectiveCompanyId } from '@/hooks/useEffectiveCompanyId';
import { useSediList } from '@/hooks/useSediAnalytics';
import { useCompanyStaffUsers } from '@/hooks/useCompanyStaffUsers';
import {
  caricaFileDocumento, linkFileDocumento, rimuoviFileDocumento,
  useAggiungiDaElencoDiPartenza, useAllegaFileDocumento, useAllegaFileInBlocco,
  useDocumentiAzienda, useEliminaDocumentoAzienda,
  useElencoDiPartenzaDaMostrare, useRinnovaDocumentoAzienda, useSalvaDocumentoAzienda,
  useStoricoDocumento, type FileDaCaricare,
} from '@/hooks/useDocumentiAzienda';
import { abbinaFile, titoloDaNomeFile } from '@/lib/documentiAzienda/abbinaFile';
import CartellaGara from '@/components/documentiAzienda/CartellaGara';
import CompletaCarte from '@/components/documentiAzienda/CompletaCarte';
import SceltaFile, { fileVaBene } from '@/components/documentiAzienda/SceltaFile';
import { useFileDaLeggere } from '@/components/documentiAzienda/useFileDaLeggere';
import ConfermaDateLette from '@/components/documentiAzienda/ConfermaDateLette';
import { daFarLeggere, siPuoLeggere } from '@/lib/documentiAzienda/letturaAI';
import {
  daCompletare, dataFinita, dataISO, fileDiSistema, mancaScadenza, MASSIMO_MB, MESI_DURC, motivoRifiuto, salvataggioRifiutato, scadenzaDaRinnovo,
  sembraUnRinnovo, serveScadenza, TIPI_AMMESSI,
} from '@/lib/documentiAzienda/regole';
import {
  CATEGORIE_DOCUMENTO, ELENCO_DI_PARTENZA, ETICHETTA_CATEGORIA, PREAVVISO_PREDEFINITO,
  type CartaDaLeggere, type CategoriaDocumento, type DatiDocumento, type DocumentoAzienda,
  type StatoDocumento,
} from '@/types/documentiAzienda';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useT, sostituisci } from "@/lib/campo/lingua/LinguaCampo";

// ── Aiutanti ─────────────────────────────────────────────────────────────────

const OGGI = () => dataISO(new Date());

/**
 * Da quanti documenti in su hanno senso i tre contatori e il filtro.
 *
 * Sotto, l'elenco si legge tutto in una schermata e tre riquadroni con «1», «0», «3» sono solo
 * rumore. Stessa scelta delle Sedi (`SEDI_PER_FILTRARE`).
 */
const DOCUMENTI_PER_FILTRARE = 8;

function dataItaliana(iso: string | null): string {
  if (!iso) return '—';
  const [a, m, g] = iso.split('-');
  return `${g}/${m}/${a}`;
}

/**
 * «fra 12 giorni», «scaduto da 3 mesi», «scade oggi».
 *
 * Oltre l'anno non si conta più: «fra 1005 giorni» non dice niente a nessuno, e la data da sola
 * basta. Sopra i due mesi si passa ai mesi, che è come si parla di queste scadenze.
 */
function quantoManca(giorni: number | null, t: (testo: string, valori?: Record<string, string | number>) => string = sostituisci): string {
  if (giorni === null) return '';
  if (giorni === 0) return t("scade oggi");
  if (giorni > 365) return '';
  if (giorni > 0) {
    if (giorni <= 60) return giorni === 1 ? t("fra 1 giorno") : t("fra {n} giorni", { n: giorni });
    const m = Math.round(giorni / 30);
    return m === 1 ? t("fra 1 mese") : t("fra {n} mesi", { n: m });
  }
  const passati = Math.abs(giorni);
  if (passati <= 60) return passati === 1 ? t("scaduto da 1 giorno") : t("scaduto da {n} giorni", { n: passati });
  if (passati <= 365) {
    const m = Math.round(passati / 30);
    return m === 1 ? t("scaduto da 1 mese") : t("scaduto da {n} mesi", { n: m });
  }
  const anni = Math.floor(passati / 365);
  return anni === 1 ? t("scaduto da oltre un anno") : t("scaduto da oltre {n} anni", { n: anni });
}

/** Il semaforo: rosso scaduto, giallo in scadenza, verde a posto, grigio senza scadenza. */
const COLORE_PALLINO: Record<StatoDocumento, string> = {
  scaduto: 'bg-destructive',
  in_scadenza: 'bg-warning',
  valido: 'bg-success',
  senza_scadenza: 'bg-muted-foreground/40',
};

/** La riga porta lo stesso colore sul bordo sinistro: si legge di sbieco, senza cercare il pallino. */
const BORDO_RIGA: Record<StatoDocumento, string> = {
  scaduto: 'border-l-destructive',
  in_scadenza: 'border-l-warning',
  valido: 'border-l-success/60',
  senza_scadenza: 'border-l-transparent',
};

function mesiLeggibili(mesi: number | null, t: (testo: string, valori?: Record<string, string | number>) => string = sostituisci): string {
  if (!mesi) return t("Non si rinnova da solo");
  if (mesi === 12) return t("Ogni anno");
  if (mesi === 6) return t("Ogni sei mesi");
  if (mesi === 3) return t("Ogni tre mesi");
  if (mesi === MESI_DURC) return t("Ogni 120 giorni (DURC)");
  if (mesi % 12 === 0) return t("Ogni {n} anni", { n: mesi / 12 });
  return t("Ogni {n} mesi", { n: mesi });
}

const SCELTE_RINNOVO = [
  { valore: '0', etichetta: 'Non si rinnova da solo' },
  { valore: '3', etichetta: 'Ogni tre mesi' },
  { valore: '4', etichetta: 'Ogni 120 giorni (DURC)' },
  { valore: '6', etichetta: 'Ogni sei mesi' },
  { valore: '12', etichetta: 'Ogni anno' },
  { valore: '24', etichetta: 'Ogni due anni' },
  { valore: '36', etichetta: 'Ogni tre anni' },
  { valore: '60', etichetta: 'Ogni cinque anni' },
];

/**
 * Apre il file in una scheda nuova.
 *
 * La scheda si apre subito, nello stesso istante del clic, e il link firmato ci arriva dopo:
 * se si aspetta prima di aprirla, il browser la prende per una finestra che non ha chiesto
 * nessuno e la blocca (Safari sempre, Chrome a volte), e all'utente non succede niente.
 */
async function apriFile(path: string | null, t: (testo: string) => string = (testo) => testo) {
  if (!path) return;
  const aperto = await apriDocumentoDopoAttesa(() => linkFileDocumento(path), path.split('/').pop());
  if (!aperto) toast.error(t("Non è riuscito ad aprire il file"));
}

// ── Pagina ───────────────────────────────────────────────────────────────────

/** Quanti file si prendono in un colpo: oltre, chi ha trascinato ha sbagliato cartella. */
const MASSIMO_FILE = 100;

/** Una cartella può avere molto altro dentro: se ne leggono di più, poi si scarta quello che non serve. */
const MASSIMO_LETTI = 1000;

/**
 * I file di un trascinamento, aprendo le cartelle.
 *
 * Trascinare una cartella dà **una voce sola**, non i file dentro: senza aprirla non si
 * carica niente e sembra che la pagina non funzioni. Le voci vanno lette subito, prima di
 * qualunque attesa, perché dopo il gestore dell'evento il browser le butta.
 */
async function fileDalTrascinamento(dt: DataTransfer): Promise<File[]> {
  const voci = Array.from(dt.items ?? [])
    .filter((i) => i.kind === 'file')
    .map((i) => (typeof i.webkitGetAsEntry === 'function' ? i.webkitGetAsEntry() : null));

  if (!voci.some((v) => v?.isDirectory)) return Array.from(dt.files ?? []);

  const trovati: File[] = [];

  const leggiCartella = (cartella: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> =>
    new Promise((risolvi) => {
      const lettore = cartella.createReader();
      const tutte: FileSystemEntry[] = [];
      // readEntries ne dà cento per volta: si richiama finché non risponde vuoto.
      const giro = () => lettore.readEntries(
        (parte) => (parte.length === 0 ? risolvi(tutte) : (tutte.push(...parte), giro())),
        () => risolvi(tutte),
      );
      giro();
    });

  const apri = async (voce: FileSystemEntry | null, profondita: number): Promise<void> => {
    if (!voce || trovati.length >= MASSIMO_LETTI || profondita > 4) return;
    if (voce.isFile) {
      const file = await new Promise<File | null>((risolvi) =>
        (voce as FileSystemFileEntry).file((f) => risolvi(f), () => risolvi(null)));
      if (file && !fileDiSistema(file.name)) trovati.push(file);
      return;
    }
    for (const dentro of await leggiCartella(voce as FileSystemDirectoryEntry)) {
      await apri(dentro, profondita + 1);
    }
  };

  for (const voce of voci) await apri(voce, 0);
  return trovati;
}

type Filtro = 'tutti' | 'scaduto' | 'in_scadenza' | 'valido' | 'senza_data' | 'senza_file';

/** Valida, oppure davvero senza scadenza: una carta a cui manca la data non è a posto. */
function aPosto(d: DocumentoAzienda): boolean {
  return d.stato === 'valido' || (d.stato === 'senza_scadenza' && !mancaScadenza(d));
}

export default function SettingsDocumentiAzienda() {
  const t = useT();
  const permissions = usePermissions();
  const puoModificare = permissions.isAdmin || permissions.canEditSettingsProfile;

  const { data: documenti = [], isLoading, isError, refetch } = useDocumentiAzienda();
  const { data: mostraPartenza = false } = useElencoDiPartenzaDaMostrare();

  const bulkInputRef = useRef<HTMLInputElement>(null);

  const [filtro, setFiltro] = useState<Filtro>('tutti');
  const [cerca, setCerca] = useState('');
  const [aperto, setAperto] = useState<string | null>(null);
  const [inModifica, setInModifica] = useState<DocumentoAzienda | null>(null);
  const [nuovo, setNuovo] = useState(false);
  const [daRinnovare, setDaRinnovare] = useState<{ documento: DocumentoAzienda; file?: File } | null>(null);
  const [daEliminare, setDaEliminare] = useState<DocumentoAzienda | null>(null);
  const [cartella, setCartella] = useState(false);
  const [completa, setCompleta] = useState(false);
  const [daAbbinare, setDaAbbinare] = useState<File[] | null>(null);
  const [sottoIlFile, setSottoIlFile] = useState(false);
  // dragenter e dragleave scattano anche passando da un figlio all'altro: senza contarli
  // il riquadro sfarfalla a ogni riga che il mouse attraversa.
  const quantiTrascinamenti = useRef(0);

  const conti = useMemo(() => ({
    scaduto: documenti.filter((d) => d.stato === 'scaduto').length,
    in_scadenza: documenti.filter((d) => d.stato === 'in_scadenza').length,
    valido: documenti.filter(aPosto).length,
    senzaData: documenti.filter(mancaScadenza).length,
    senzaFile: documenti.filter((d) => !d.file_path).length,
    daCompletare: documenti.filter(daCompletare).length,
  }), [documenti]);

  const visibili = useMemo(() => {
    const testo = cerca.trim().toLowerCase();
    return documenti.filter((d) => {
      if (filtro === 'valido' && !aPosto(d)) return false;
      if (filtro === 'senza_data' && !mancaScadenza(d)) return false;
      if (filtro === 'senza_file' && d.file_path) return false;
      if ((filtro === 'scaduto' || filtro === 'in_scadenza') && d.stato !== filtro) return false;
      if (!testo) return true;
      return [d.titolo, d.ente, d.numero, d.sede_nome, d.file_name, d.note, t(ETICHETTA_CATEGORIA[d.categoria])]
        .some((v) => (v ?? '').toLowerCase().includes(testo));
    });
  }, [documenti, filtro, cerca, t]);

  const perCategoria = useMemo(() => {
    const gruppi = new Map<CategoriaDocumento, DocumentoAzienda[]>();
    for (const categoria of CATEGORIE_DOCUMENTO) {
      const righe = visibili.filter((d) => d.categoria === categoria);
      if (righe.length > 0) gruppi.set(categoria, righe);
    }
    return gruppi;
  }, [visibili]);

  // Il trascinamento vale su tutta la pagina: con venti PDF in mano, mirare un riquadro
  // piccolo è un lavoro in più.
  const portaFile = (e: DragEvent<HTMLDivElement>) =>
    puoModificare && Array.from(e.dataTransfer?.types ?? []).includes('Files');
  // Le finestre stanno fuori da questo riquadro ma i loro eventi arrivano lo stesso fin qui: un
  // PDF lasciato sopra «Aggiungi un documento» apriva una seconda finestra sopra la prima.
  const sullaPagina = (e: DragEvent<HTMLDivElement>) => e.currentTarget.contains(e.target as Node);

  /** Tiene i file che si possono caricare e dice, senza tacere, quali restano fuori. */
  const prendiFile = (tutti: File[]) => {
    const buoni = tutti.filter((f) => motivoRifiuto(f) !== 'tipo');
    const scartati = tutti.length - buoni.length;
    if (scartati > 0) {
      toast.warning(scartati === 1
        ? t("Un file resta fuori: si caricano PDF, foto e Word.")
        : t("{n} file restano fuori: si caricano PDF, foto e Word.", { n: scartati }));
    }
    if (buoni.length > MASSIMO_FILE) {
      toast.warning(t("Ne carico {massimo} per volta: gli altri {n} trascinali dopo.", { massimo: MASSIMO_FILE, n: buoni.length - MASSIMO_FILE }));
    }
    if (buoni.length > 0) setDaAbbinare(buoni.slice(0, MASSIMO_FILE));
  };

  const entraTrascinamento = (e: DragEvent<HTMLDivElement>) => {
    if (!portaFile(e) || !sullaPagina(e)) return;
    quantiTrascinamenti.current += 1;
    setSottoIlFile(true);
  };
  const esceTrascinamento = (e: DragEvent<HTMLDivElement>) => {
    if (!sullaPagina(e)) return;
    quantiTrascinamenti.current = Math.max(0, quantiTrascinamenti.current - 1);
    if (quantiTrascinamenti.current === 0) setSottoIlFile(false);
  };
  const sopraTrascinamento = (e: DragEvent<HTMLDivElement>) => {
    // Senza preventDefault il browser apre il PDF in una scheda e il lavoro è perso.
    if (portaFile(e)) e.preventDefault();
  };
  const lasciaFile = async (e: DragEvent<HTMLDivElement>) => {
    if (!portaFile(e)) return;
    e.preventDefault();
    quantiTrascinamenti.current = 0;
    setSottoIlFile(false);
    if (!sullaPagina(e)) return;
    const file = await fileDalTrascinamento(e.dataTransfer);
    if (file.length === 0) {
      toast.error(t("Non ho trovato nessun file da caricare"));
      return;
    }
    prendiFile(file);
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const conUnFile = documenti.some((d) => d.file_path);
  const partenza = !isError && mostraPartenza && puoModificare && documenti.length === 0;

  return (
    <div
      className="relative max-w-6xl space-y-6"
      onDragEnter={entraTrascinamento}
      onDragLeave={esceTrascinamento}
      onDragOver={sopraTrascinamento}
      onDrop={lasciaFile}
    >
      {sottoIlFile && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-6 backdrop-blur-sm">
          <div className="rounded-xl border-2 border-dashed border-primary bg-card px-10 py-8 text-center shadow-lg">
            <FolderUp className="mx-auto h-9 w-9 text-primary" />
            <p className="mt-3 font-medium">{t("Lascia qui i file")}</p>
            <p className="text-sm text-muted-foreground">
              {t("Guardo il nome e ti dico a quale carta va ciascuno")}
            </p>
          </div>
        </div>
      )}

      {isError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            <p>{t("Impossibile caricare i documenti aziendali. Eventuali documenti già visibili risalgono all’ultimo caricamento riuscito.")}</p>
            <Button variant="outline" size="sm" className="mt-2" onClick={() => refetch()}>{t("Riprova caricamento")}</Button>
          </AlertDescription>
        </Alert>
      )}

      {!puoModificare && (
        <Alert>
          <Lock className="h-4 w-4" />
          <AlertDescription>
            {t("Stai consultando i documenti della ditta: li cambia chi ha il permesso «Profilo aziendale» in modifica.")}
          </AlertDescription>
        </Alert>
      )}

      {documenti.length >= DOCUMENTI_PER_FILTRARE && (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <Contatore
            etichetta={t("Scaduti")} valore={conti.scaduto} icona={<AlertTriangle className="h-4 w-4" />}
            tono="text-destructive" rail="bg-destructive" attivo={filtro === 'scaduto'}
            onClick={() => setFiltro(filtro === 'scaduto' ? 'tutti' : 'scaduto')}
          />
          <Contatore
            etichetta={t("In scadenza")} valore={conti.in_scadenza} icona={<Clock className="h-4 w-4" />}
            tono="text-warning" rail="bg-warning" attivo={filtro === 'in_scadenza'}
            onClick={() => setFiltro(filtro === 'in_scadenza' ? 'tutti' : 'in_scadenza')}
          />
          <Contatore
            etichetta={t("A posto")} valore={conti.valido} icona={<CheckCircle2 className="h-4 w-4" />}
            tono="text-success" rail="bg-success" attivo={filtro === 'valido'}
            onClick={() => setFiltro(filtro === 'valido' ? 'tutti' : 'valido')}
          />
        </div>
      )}
      {filtro !== 'tutti' && (
        <button
          type="button"
          onClick={() => setFiltro('tutti')}
          className="-mt-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
          {t("Mostra tutti i documenti")}
        </button>
      )}

      {/* In cima alla pagina c'è già la ricerca delle impostazioni: questa, larga uguale e appena
          sotto, sembrava la stessa cosa due volte. Piccola e accanto al comando si capisce che
          filtra l'elenco qui sotto, non la pagina. */}
      {(puoModificare || conUnFile || documenti.length >= DOCUMENTI_PER_FILTRARE) && (
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
        {documenti.length >= DOCUMENTI_PER_FILTRARE && (
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={cerca}
            onChange={(e) => setCerca(e.target.value)}
            placeholder={t("Filtra: nome, ente, numero…")}
            className="pl-9"
          />
          {cerca && (
            <button
              type="button"
              onClick={() => setCerca('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label={t("Pulisci la ricerca")}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        )}
        {/* Anche per chi consulta soltanto: prepara la cartella, non cambia le carte. */}
        {conUnFile && (
          <Button type="button" variant="outline" className="shrink-0" onClick={() => setCartella(true)}>
            <FolderDown className="mr-2 h-4 w-4" />
            {t("Cartella per la gara")}
          </Button>
        )}
        {/* Anche a elenco vuoto: chi ha la cartella dei PDF in mano parte da lì, e ogni file
            diventa una carta nuova col suo nome. */}
        {puoModificare && (
          <>
            <input
              id="carica-in-blocco"
              ref={bulkInputRef}
              type="file"
              multiple
              className="hidden"
              accept={TIPI_AMMESSI}
              onChange={(e) => {
                const scelti = Array.from(e.target.files ?? []);
                if (scelti.length > 0) prendiFile(scelti);
                e.target.value = '';
              }}
            />
            <Button type="button" variant="outline" className="shrink-0" onClick={() => bulkInputRef.current?.click()}>
              <FolderUp className="mr-2 h-4 w-4" />
              {t("Carica più file")}
            </Button>
          </>
        )}
        {puoModificare && (
          <Button onClick={() => setNuovo(true)} className="shrink-0">
            <Plus className="mr-2 h-4 w-4" />
            {t("Aggiungi documento")}
          </Button>
        )}
      </div>
      )}

      {/* Prima la data: senza, l'avviso non parte. Poi il file: le carte arrivano da un import o
          dall'elenco di partenza, e quasi ogni azienda parte con l'elenco pieno e l'archivio vuoto. */}
      {documenti.length > 0 && (conti.senzaData > 0 || (puoModificare && conti.senzaFile > 0)) && (
        <div className="divide-y rounded-lg border text-sm">
          {conti.senzaData > 0 && (
            <DaCompletare
              icona={<CalendarX2 className="h-4 w-4 text-amber-700 dark:text-amber-400" />}
              attivo={filtro === 'senza_data'}
              onMostra={() => setFiltro(filtro === 'senza_data' ? 'tutti' : 'senza_data')}
            >
              <span className="font-medium">
                {conti.senzaData === 1
                  ? t("A una carta manca la scadenza.")
                  : t("A {n} carte manca la scadenza.", { n: conti.senzaData })}
              </span>
              {' '}{t("Finché non c’è la data, nessun avviso può partire.")}
            </DaCompletare>
          )}
          {puoModificare && conti.senzaFile > 0 && (
            <DaCompletare
              icona={<Paperclip className="h-4 w-4 text-muted-foreground" />}
              attivo={filtro === 'senza_file'}
              onMostra={() => setFiltro(filtro === 'senza_file' ? 'tutti' : 'senza_file')}
            >
              <span className="font-medium">
                {conti.senzaFile === 1
                  ? t("Una carta non ha il file.")
                  : t("{senzaFile} carte non hanno il file.", { senzaFile: String(conti.senzaFile ?? "") })}
              </span>
              {' '}{t("Trascina qui i PDF: guardo il nome e li abbino io.")}
            </DaCompletare>
          )}
          {puoModificare && conti.daCompletare > 0 && (
            <div className="flex flex-col gap-2 bg-muted/30 px-4 py-2.5 sm:flex-row sm:items-center">
              <p className="min-w-0 flex-1 text-muted-foreground">{t("Date e file si mettono tutti insieme, da una finestra sola.")}</p>
              <Button size="sm" className="shrink-0" onClick={() => setCompleta(true)}>
                <ListChecks className="mr-2 h-4 w-4" />
                {t("Completa le carte")}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Il suggerimento sta sotto il comando: chi sa già cosa caricare non deve scavalcarlo. */}
      {partenza && <ElencoDiPartenza />}

      {visibili.length === 0 ? (isError || partenza ? null : (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <FileText className="h-8 w-8 text-muted-foreground" />
            <p className="font-medium">
              {documenti.length === 0 ? t("Non c’è ancora nessun documento") : t("Nessun documento con questi filtri")}
            </p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {documenti.length === 0
                ? t("Aggiungi la prima carta della ditta: il DURC, la visura, una polizza.")
                : t("Prova a togliere la ricerca o a cambiare filtro.")}
            </p>
          </CardContent>
        </Card>
      )) : (
        <div className="space-y-6">
          {[...perCategoria.entries()].map(([categoria, righe]) => (
            <div key={categoria} className="space-y-2">
              <div className="flex items-center gap-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t(ETICHETTA_CATEGORIA[categoria])}
                </h3>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                  {righe.length}
                </span>
                <span className="h-px flex-1 bg-border" aria-hidden />
              </div>
              <Card className="overflow-hidden">
                <CardContent className="divide-y p-0">
                  {righe.map((d) => (
                    <Riga
                      key={d.id}
                      documento={d}
                      aperta={aperto === d.id}
                      onApri={() => setAperto(aperto === d.id ? null : d.id)}
                      puoModificare={puoModificare}
                      onModifica={() => setInModifica(d)}
                      onRinnova={(file) => setDaRinnovare({ documento: d, file })}
                      onElimina={() => setDaEliminare(d)}
                    />
                  ))}
                </CardContent>
              </Card>
            </div>
          ))}
        </div>
      )}

      {(nuovo || inModifica) && (
        <ModuloDocumento
          documento={inModifica}
          onChiudi={() => { setNuovo(false); setInModifica(null); }}
        />
      )}
      {daRinnovare && (
        <ModuloRinnovo documento={daRinnovare.documento} fileIniziale={daRinnovare.file} onChiudi={() => setDaRinnovare(null)} />
      )}
      {cartella && (
        <CartellaGara
          documenti={documenti}
          onCompleta={puoModificare ? () => { setCartella(false); setCompleta(true); } : undefined}
          onChiudi={() => setCartella(false)}
        />
      )}
      {completa && <CompletaCarte documenti={documenti} onChiudi={() => setCompleta(false)} />}
      {daAbbinare && (
        <CaricaInBlocco
          file={daAbbinare}
          documenti={documenti}
          onChiudi={() => setDaAbbinare(null)}
        />
      )}
      <AlertDialog open={!!daEliminare} onOpenChange={(v) => !v && setDaEliminare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Elimino «{titolo}»?", { titolo: String(daEliminare?.titolo ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Sparisce dall’elenco insieme ai file che hai caricato, anche quelli delle versioni precedenti. Non si torna indietro.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Lascia stare")}</AlertDialogCancel>
            <BottoneElimina documento={daEliminare} onFatto={() => setDaEliminare(null)} />
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ── Pezzi ────────────────────────────────────────────────────────────────────

function Contatore({ etichetta, valore, icona, tono, rail, attivo, onClick }: {
  etichetta: string; valore: number; icona: React.ReactNode; tono: string; rail: string;
  attivo: boolean; onClick: () => void;
}) {
  const spento = valore === 0;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={attivo}
      className={`relative overflow-hidden rounded-lg border px-3 py-3 text-left transition-all sm:px-4
        ${attivo ? 'border-foreground/20 bg-muted shadow-sm' : 'hover:border-foreground/15 hover:bg-muted/40'}
        ${spento && !attivo ? 'opacity-60' : ''}`}
    >
      <span className={`absolute inset-y-0 left-0 w-1 ${spento ? 'bg-muted-foreground/20' : rail}`} aria-hidden />
      {/* Sul telefono l'etichetta va a capo invece di tagliarsi: «In scad…» non vuol dire niente. */}
      <span className={`flex items-start gap-1.5 ${spento ? 'text-muted-foreground' : tono}`}>
        <span className="mt-px shrink-0">{icona}</span>
        <span className="min-w-0 text-[11px] font-medium uppercase leading-tight tracking-wide sm:text-sm sm:normal-case sm:tracking-normal">
          {etichetta}
        </span>
      </span>
      <p className="mt-1 text-3xl font-semibold tabular-nums leading-none">{valore}</p>
    </button>
  );
}

/** Cosa manca alle carte in elenco, in una riga sola, col comando per vederle. */
function DaCompletare({ icona, attivo, onMostra, children }: {
  icona: React.ReactNode; attivo: boolean; onMostra: () => void; children: React.ReactNode;
}) {
  const t = useT();
  return (
    <div className="flex items-start gap-3 px-4 py-2.5 sm:items-center">
      <span className="mt-0.5 shrink-0 sm:mt-0">{icona}</span>
      <p className="min-w-0 flex-1 text-muted-foreground [&>span]:text-foreground">{children}</p>
      <Button variant="ghost" size="sm" className="shrink-0" aria-pressed={attivo} onClick={onMostra}>
        {attivo ? t("Mostra tutte") : t("Mostrale")}
      </Button>
    </div>
  );
}

function Riga({ documento, aperta, onApri, puoModificare, onModifica, onRinnova, onElimina }: {
  documento: DocumentoAzienda;
  aperta: boolean;
  onApri: () => void;
  puoModificare: boolean;
  onModifica: () => void;
  /** Col file già scelto, quando chi lo sostituiva aveva in mano la versione rinnovata. */
  onRinnova: (file?: File) => void;
  onElimina: () => void;
}) {
  const t = useT();
  const { data: storico = [], isError: storicoRotto } = useStoricoDocumento(aperta ? documento.id : undefined);
  const dettagli = [documento.ente, documento.numero, documento.sede_nome].filter(Boolean).join(' · ');
  // «Rinnovato» sta in riga solo dove è la mossa del giorno. Sugli altri si trova aprendo la riga:
  // ventiquattro righe con tre comandi ciascuna sono un muro, e nessuno rinnova una SOA del 2028.
  const daRinnovare = sembraUnRinnovo(documento);
  const senzaData = mancaScadenza(documento);

  return (
    <div className={`border-l-[3px] transition-colors ${senzaData ? 'border-l-warning/60' : BORDO_RIGA[documento.stato]} ${aperta ? 'bg-muted/20' : ''}`}>
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={onApri}
          className="group flex min-w-0 flex-1 items-start gap-3 text-left"
          aria-expanded={aperta}
        >
          {aperta ? <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
                  : <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />}
          <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${senzaData ? 'border-2 border-warning' : COLORE_PALLINO[documento.stato]}`} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="truncate font-medium group-hover:underline group-hover:underline-offset-4">
                {documento.titolo}
              </span>
              {documento.versioni_precedenti > 0 && (
                <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">{t("{versioni_precedenti}ª versione", { versioni_precedenti: documento.versioni_precedenti + 1 })}</span>
              )}
            </span>
            {dettagli && (
              <span className="mt-0.5 block truncate text-sm text-muted-foreground">{dettagli}</span>
            )}
          </span>
        </button>

        {/* «Rinnovato» sta a sinistra della data: così date e comandi restano in colonna. */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 pl-[2.9rem] sm:flex-nowrap sm:pl-0">
          {puoModificare && daRinnovare && (
            <Button variant="outline" size="sm" className="order-last sm:order-none" onClick={() => onRinnova()} title={t("Segna il documento come rinnovato")}>
              <RotateCw className="h-4 w-4" />
              <span className="ml-1">{t("Rinnovato")}</span>
            </Button>
          )}
          <div className="flex-1 text-sm sm:min-w-[9rem] sm:flex-none sm:text-right">
            {documento.data_scadenza ? (
              <>
                <p className="font-medium tabular-nums">{dataItaliana(documento.data_scadenza)}</p>
                <p className={
                  documento.stato === 'scaduto' ? 'text-destructive'
                  : documento.stato === 'in_scadenza' ? 'text-amber-700 dark:text-amber-400'
                  : 'text-muted-foreground'
                }>
                  {quantoManca(documento.giorni_mancanti, t)}
                </p>
              </>
            ) : senzaData ? (
              puoModificare ? (
                <button
                  type="button"
                  onClick={onModifica}
                  className="font-medium text-amber-700 underline-offset-4 hover:underline dark:text-amber-400"
                >
                  {t("Metti la scadenza")}
                </button>
              ) : <p className="font-medium text-amber-700 dark:text-amber-400">{t("Manca la scadenza")}</p>
            ) : (
              <p className="text-muted-foreground">{t("Senza scadenza")}</p>
            )}
          </div>
          {/* Il gesto di ogni giorno è mandare il DURC a qualcuno: il file si apre da qui. */}
          {documento.file_path ? (
            <Button variant="ghost" size="icon" onClick={() => apriFile(documento.file_path, t)} aria-label={t("Apri il file di {titolo}", { titolo: documento.titolo })}>
              <Paperclip className="h-4 w-4" />
            </Button>
          ) : <span className="hidden w-10 shrink-0 sm:block" aria-hidden />}
          {puoModificare && (
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" onClick={onModifica} aria-label={t("Modifica documento {titolo}", { titolo: String(documento.titolo ?? "") })}>
                <Pencil className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" onClick={onElimina} aria-label={t("Elimina documento {valore}", { valore: String(documento.titolo ?? "") })}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </div>

      {aperta && (
        <div className="space-y-3 border-t bg-muted/30 px-4 py-3 text-sm">
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            <Dato etichetta={t("Data del documento")} valore={dataItaliana(documento.data_documento)} />
            <Dato etichetta={t("Rinnovo")} valore={mesiLeggibili(documento.rinnovo_mesi, t)} />
            <Dato
              etichetta={t("Avvisa")}
              valore={
                documento.data_scadenza
                  ? `${t("{n} giorni prima", { n: documento.alert_giorni_prima ?? "" })} · ${
                      documento.alert_destinatari.length > 0
                        ? t(documento.alert_destinatari.length === 1 ? "{n} persona" : "{n} persone", { n: documento.alert_destinatari.length })
                        : t("gli amministratori")
                    }`
                  : senzaData ? t("Non avvisa: manca la data") : t("Non avvisa")
              }
            />
            <Dato etichetta={t("Sede")} valore={documento.sede_nome ?? t("Tutta l’azienda")} />
          </div>
          {documento.note && <p className="whitespace-pre-wrap text-muted-foreground">{documento.note}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {documento.file_path ? (
              <Button variant="outline" size="sm" onClick={() => apriFile(documento.file_path, t)}>
                <Paperclip className="mr-2 h-4 w-4" />
                {documento.file_name ?? t("Apri il file")}
              </Button>
            ) : (
              !puoModificare && <span className="text-muted-foreground">{t("Nessun file caricato")}</span>
            )}
            {puoModificare && (
              <CaricaQui documento={documento} ha={!!documento.file_path} onRinnova={onRinnova} />
            )}
            {puoModificare && !daRinnovare && (
              <Button variant="outline" size="sm" onClick={() => onRinnova()}>
                <RotateCw className="mr-2 h-4 w-4" />
                {t("Rinnovato")}
              </Button>
            )}
          </div>
          {storicoRotto && <p className="text-destructive">{t("Le versioni precedenti non si sono caricate.")}</p>}
          {storico.length > 0 && (
            <div className="space-y-1 pt-1">
              <p className="font-medium">{t("Versioni precedenti")}</p>
              <ul className="space-y-1">
                {storico.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center gap-2 text-muted-foreground">
                    <span className="tabular-nums">
                      {dataItaliana(v.data_documento)} → {dataItaliana(v.data_scadenza)}
                    </span>
                    {v.numero && <span>· {v.numero}</span>}
                    {v.file_path && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
                        onClick={() => apriFile(v.file_path, t)}
                      >
                        <Paperclip className="h-3 w-3" />
                        {v.file_name ?? t("file")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** La carta da far leggere: quello che ha già, così la lettura propone solo sui campi vuoti. */
function cartaDaLeggere(
  documento: DocumentoAzienda,
  caricato: { path: string; name: string },
  mime: string | null,
): CartaDaLeggere {
  return {
    documentoId: documento.id,
    nomeFile: caricato.name,
    path: caricato.path,
    mime,
    titolo: documento.titolo,
    ente: documento.ente,
    numero: documento.numero,
    data_documento: documento.data_documento,
    categoria: documento.categoria,
    titoloDalNome: false,
  };
}

/**
 * «Carica il file» dentro la riga aperta.
 *
 * Senza questo, per allegare un PDF bisogna aprire la finestra di modifica, che ha dodici campi
 * già pieni e un bottone Salva: troppo per un gesto che si fa cento volte. Qui si sceglie il
 * file e parte, senza conferme.
 *
 * La conferma c'è solo se un file c'è già: quello di prima si cancella per davvero, e chi ha in
 * mano il DURC nuovo preme «Sostituisci» pensando di rinnovare. Glielo si chiede.
 */
function CaricaQui({ documento, ha, onRinnova }: {
  documento: DocumentoAzienda; ha: boolean; onRinnova: (file: File) => void;
}) {
  const t = useT();
  const campo = useRef<HTMLInputElement>(null);
  const allega = useAllegaFileDocumento();
  const [daConfermare, setDaConfermare] = useState<File | null>(null);
  // Il file è entrato e la carta non ha una scadenza: sul documento c'è scritta.
  const [daLeggere, setDaLeggere] = useState<CartaDaLeggere[]>([]);

  const carica = (file: File) => allega.mutate({ documento, file }, {
    onSuccess: (caricato) => {
      if (documento.data_scadenza || !caricato) return;
      setDaLeggere(daFarLeggere([cartaDaLeggere(documento, caricato, file.type)]));
    },
  });

  return (
    <>
      {daLeggere.length > 0 && (
        <ConfermaDateLette carte={daLeggere} onChiudi={() => setDaLeggere([])} />
      )}
      <input
        ref={campo}
        type="file"
        className="hidden"
        aria-label={t("Carica il file")}
        accept={TIPI_AMMESSI}
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Così lo stesso file si può riscegliere subito, se il caricamento va storto.
          e.target.value = '';
          if (!file || !fileVaBene(file, t)) return;
          if (ha) setDaConfermare(file);
          else carica(file);
        }}
      />
      <Button type="button" variant={ha ? 'ghost' : 'outline'} size="sm" disabled={allega.isPending} onClick={() => campo.current?.click()}>
        <Upload className="mr-2 h-4 w-4" />
        {allega.isPending ? t("Carico…") : ha ? t("Sostituisci") : t("Carica il file")}
      </Button>
      <AlertDialog open={!!daConfermare} onOpenChange={(v) => !v && setDaConfermare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("«{titolo}» ha già un file", { titolo: documento.titolo })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Se è la versione rinnovata, registra il rinnovo: quella di prima resta nello storico. Se correggi un file sbagliato, sostituiscilo: quello di adesso si cancella.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <Button variant="outline" onClick={() => { const f = daConfermare; setDaConfermare(null); if (f) carica(f); }}>
              {t("Sostituisci il file")}
            </Button>
            <Button onClick={() => { const f = daConfermare; setDaConfermare(null); if (f) onRinnova(f); }}>
              {t("È il rinnovo")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const NUOVO = '__nuovo__';
const SALTA = '__salta__';

function pesoLeggibile(byte: number): string {
  if (byte < 1024 * 1024) return `${Math.max(1, Math.round(byte / 1024))} kB`;
  return `${(byte / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

/**
 * Tutto l'archivio in un colpo: si trascinano i PDF sulla pagina e si conferma una volta.
 *
 * Il collaudo su Impresa Vulcano ha trovato ventitré scadenze dentro e **zero file**: la
 * pagina ricordava le date, l'archivio era vuoto. Allegare un PDF per volta costa un giro
 * a testa, e chi ha le carte in una cartella del server non le travasa mai.
 *
 * Gli abbinamenti si propongono e si vedono tutti prima di partire: nessun file si attacca
 * da solo a una carta. Quello che il nome non dice diventa un documento nuovo col nome del
 * file — una riga in più la cancelli, un DURC che in realtà è la polizza incendio te lo
 * scopri in gara.
 *
 * Su una carta scaduta, o che sta per scadere, si propone il rinnovo invece della sostituzione:
 * sostituire cancellava il file vecchio e lasciava la scadenza vecchia. Il rinnovo si registra
 * dopo, quando la data letta dal file è confermata (`ConfermaDateLette`).
 */
function CaricaInBlocco({ file, documenti, onChiudi }: {
  file: File[];
  documenti: DocumentoAzienda[];
  onChiudi: () => void;
}) {
  const t = useT();
  const carica = useAllegaFileInBlocco();
  const [fatti, setFatti] = useState(0);
  const [daLeggere, setDaLeggere] = useState<CartaDaLeggere[]>([]);

  const troppoGrandi = useMemo(() => file.filter((f) => f.size > MASSIMO_MB * 1024 * 1024), [file]);
  const buoni = useMemo(() => file.filter((f) => f.size <= MASSIMO_MB * 1024 * 1024), [file]);

  // Abbinamenti e ordine si decidono all'apertura e non si muovono più: l'elenco dei
  // documenti si aggiorna da sé ogni mezzo minuto, e vedere le righe saltare di posto
  // mentre le stai controllando è il modo di confermare la riga sbagliata.
  const [iniziale] = useState(() => {
    const proposte = abbinaFile(buoni.map((f) => f.name), documenti);
    // Gli abbinati in cima, chi non ha trovato casa in fondo: lì sotto c'è da lavorare.
    const ordine = buoni.map((_, i) => i).sort((a, b) => proposte[b].punteggio - proposte[a].punteggio);
    return { proposte, ordine };
  });
  const { proposte, ordine } = iniziale;
  const [scelte, setScelte] = useState<string[]>(() => proposte.map((p) => p.documentoId ?? NUOVO));

  // La scelta vale per quel file su quella carta: cambiando carta si riparte dalla proposta.
  const [modi, setModi] = useState<Record<string, boolean>>({});
  const eRinnovo = (i: number, bersaglio: DocumentoAzienda | undefined) =>
    !!bersaglio && (modi[`${i}:${bersaglio.id}`] ?? sembraUnRinnovo(bersaglio));

  const perCategoria = useMemo(() => {
    const gruppi: Array<[CategoriaDocumento, DocumentoAzienda[]]> = [];
    for (const categoria of CATEGORIE_DOCUMENTO) {
      const righe = documenti.filter((d) => d.categoria === categoria);
      if (righe.length > 0) gruppi.push([categoria, righe]);
    }
    return gruppi;
  }, [documenti]);

  // Due file sulla stessa carta: il secondo cancellerebbe il primo senza dirlo.
  const doppioni = useMemo(() => {
    const quante = new Map<string, number>();
    for (const s of scelte) {
      if (s === NUOVO || s === SALTA) continue;
      quante.set(s, (quante.get(s) ?? 0) + 1);
    }
    return new Set([...quante.entries()].filter(([, n]) => n > 1).map(([id]) => id));
  }, [scelte]);

  const daCaricare = scelte.filter((s) => s !== SALTA).length;
  const nuovi = scelte.filter((s) => s === NUOVO).length;
  const abbinati = daCaricare - nuovi;
  const rinnovi = scelte.filter((s, i) => eRinnovo(i, documenti.find((d) => d.id === s))).length;

  const avvia = () => {
    const righe: FileDaCaricare[] = [];
    buoni.forEach((f, i) => {
      const scelta = scelte[i];
      if (scelta === SALTA) return;
      if (scelta === NUOVO) {
        righe.push({ file: f, titoloNuovo: titoloDaNomeFile(f.name) });
        return;
      }
      const documento = documenti.find((d) => d.id === scelta);
      if (documento) righe.push({ file: f, documento, rinnovo: eRinnovo(i, documento) });
    });
    if (righe.length === 0) return;
    setFatti(0);
    carica.mutate({ righe, onProgresso: (n) => setFatti(n) }, {
      onSuccess: (esito) => {
        // I file sono dentro. Le date mancanti stanno scritte sui documenti: le
        // si legge adesso, finché chi ha caricato è ancora qui a confermarle.
        const leggibili = daFarLeggere(esito.daLeggere);
        if (leggibili.length > 0) setDaLeggere(leggibili);
        else onChiudi();
      },
    });
  };

  if (daLeggere.length > 0) {
    return <ConfermaDateLette carte={daLeggere} onChiudi={onChiudi} />;
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !carica.isPending) onChiudi(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {file.length === 1 ? t("Un file da caricare") : t("{n} file da caricare", { n: file.length })}
          </DialogTitle>
          <DialogDescription>
            {t("Ho provato a capire dal nome a quale carta va ciascuno. Controlla prima di partire: quello che non ho riconosciuto diventa un documento nuovo.")}
          </DialogDescription>
        </DialogHeader>

        {carica.isPending ? (
          <div className="space-y-3 py-6">
            <Progress value={daCaricare > 0 ? (fatti / daCaricare) * 100 : 0} />
            <p className="text-center text-sm text-muted-foreground tabular-nums">{t("{n} di {totale}", { n: String(fatti ?? ""), totale: String(daCaricare ?? "") })}</p>
          </div>
        ) : (
          <>
            {troppoGrandi.length > 0 && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>
                  {troppoGrandi.length === 1
                    ? t("«{name}» pesa troppo", { name: String(troppoGrandi[0].name ?? "") })
                    : t("{n} file pesano troppo", { n: troppoGrandi.length })}{t(": oltre {mb} MB non si carica. Riscansionali più leggeri.", { mb: MASSIMO_MB })}
                </AlertDescription>
              </Alert>
            )}

            <ScrollArea className="max-h-[52vh] pr-3">
              <div className="divide-y">
                {ordine.map((i) => {
                  const f = buoni[i];
                  const scelta = scelte[i];
                  const proposto = proposte[i].documentoId !== null;
                  const bersaglio = documenti.find((d) => d.id === scelta);
                  return (
                    <div key={`${f.name}-${i}`} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{f.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {pesoLeggibile(f.size)}
                          {proposto && ` ${t("· riconosciuto dal nome")}`}
                          {bersaglio?.file_path && !eRinnovo(i, bersaglio) && (
                            <span className="text-amber-700 dark:text-amber-400">{` ${t("· sostituisce il file che c’è adesso")}`}</span>
                          )}
                        </p>
                      </div>
                      <div className="sm:w-80">
                        <Select
                          value={scelta}
                          onValueChange={(v) => setScelte((prima) => prima.map((s, k) => (k === i ? v : s)))}
                        >
                          <SelectTrigger
                            className={doppioni.has(scelta) ? 'border-destructive text-destructive' : undefined}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NUOVO}>{t("Documento nuovo con questo nome")}</SelectItem>
                            <SelectItem value={SALTA}>{t("Non caricarlo")}</SelectItem>
                            {perCategoria.map(([categoria, righe]) => (
                              <SelectGroup key={categoria}>
                                <SelectLabel>{t(ETICHETTA_CATEGORIA[categoria])}</SelectLabel>
                                {righe.map((d) => (
                                  <SelectItem key={d.id} value={d.id}>{d.titolo}</SelectItem>
                                ))}
                              </SelectGroup>
                            ))}
                          </SelectContent>
                        </Select>
                        {bersaglio && (sembraUnRinnovo(bersaglio) || bersaglio.file_path) && (
                          <div className="mt-1.5 grid grid-cols-2 gap-1" role="group" aria-label={t("Che file è, per {titolo}", { titolo: bersaglio.titolo })}>
                            {[true, false].map((rinnovo) => (
                              <Button
                                key={String(rinnovo)}
                                type="button"
                                size="sm"
                                variant={eRinnovo(i, bersaglio) === rinnovo ? 'secondary' : 'ghost'}
                                aria-pressed={eRinnovo(i, bersaglio) === rinnovo}
                                className="h-8 px-2 text-xs"
                                onClick={() => setModi((prima) => ({ ...prima, [`${i}:${bersaglio.id}`]: rinnovo }))}
                              >
                                {rinnovo ? t("È il rinnovo") : bersaglio.file_path ? t("Sostituisci il file") : t("È la carta di adesso")}
                              </Button>
                            ))}
                          </div>
                        )}
                        {doppioni.has(scelta) && (
                          <p className="mt-1 text-xs text-destructive">
                            {t("Due file su questa carta: scegline uno.")}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </ScrollArea>

            <p className="text-sm text-muted-foreground">
              {abbinati > 0 && t("{abbinati} su carte che hai già", { abbinati: String(abbinati ?? "") })}
              {abbinati > 0 && nuovi > 0 && ', '}
              {nuovi > 0 && t(nuovi === 1 ? "{n} documento nuovo" : "{n} documenti nuovi", { n: nuovi })}
              {rinnovi > 0 && ` · ${t(rinnovi === 1 ? "{n} rinnovo: la data la confermi dopo" : "{n} rinnovi: le date le confermi dopo", { n: rinnovi })}`}
              {daCaricare === 0 && t("Non hai scelto niente da caricare")}
            </p>
          </>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onChiudi} disabled={carica.isPending}>
            {t("Lascia stare")}
          </Button>
          <Button onClick={avvia} disabled={carica.isPending || daCaricare === 0 || doppioni.size > 0}>
            <Upload className="mr-2 h-4 w-4" />
            {carica.isPending ? t("Carico…") : t("Carica {n} file", { n: String(daCaricare ?? "") })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Dato({ etichetta, valore }: { etichetta: string; valore: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{etichetta}</p>
      <p>{valore}</p>
    </div>
  );
}

function BottoneElimina({ documento, onFatto }: { documento: DocumentoAzienda | null; onFatto: () => void }) {
  const t = useT();
  const elimina = useEliminaDocumentoAzienda();
  return (
    <AlertDialogAction
      disabled={elimina.isPending}
      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
      onClick={(e) => {
        // Da solo il bottone chiuderebbe la finestra subito, anche se poi l'eliminazione fallisce.
        e.preventDefault();
        if (documento) elimina.mutate({ id: documento.id, file_path: documento.file_path }, { onSuccess: onFatto });
      }}
    >
      {elimina.isPending ? t("Elimino…") : t("Elimina")}
    </AlertDialogAction>
  );
}

// ── L'elenco di partenza ─────────────────────────────────────────────────────

function ElencoDiPartenza() {
  const t = useT();
  const aggiungi = useAggiungiDaElencoDiPartenza();
  const [scelte, setScelte] = useState<Set<string>>(new Set());

  const cambia = (chiave: string) => {
    setScelte((prima) => {
      const dopo = new Set(prima);
      if (dopo.has(chiave)) dopo.delete(chiave); else dopo.add(chiave);
      return dopo;
    });
  };

  const conferma = async () => {
    const righe: DatiDocumento[] = ELENCO_DI_PARTENZA
      .filter((v) => scelte.has(v.chiave))
      .map((v) => ({
        categoria: v.categoria,
        titolo: v.titolo,
        ente: v.ente ?? null,
        rinnovo_mesi: v.rinnovo_mesi ?? null,
        alert_giorni_prima: PREAVVISO_PREDEFINITO[v.categoria],
      }));
    await aggiungi.mutateAsync(righe);
  };

  return (
    <Card className="border-dashed">
      <CardContent className="space-y-4 p-4 sm:p-6">
        <div className="space-y-1">
          <p className="text-base font-semibold">{t("Quali di queste carte ha la tua azienda?")}</p>
          <p className="text-sm text-muted-foreground">
            {t("Spunta quelle che hai: le aggiungiamo all’elenco e tu ci metti le scadenze. Quelle che non spunti non le vedrai più.")}
          </p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {ELENCO_DI_PARTENZA.map((v) => {
            const scelta = scelte.has(v.chiave);
            return (
              <label
                key={v.chiave}
                className={`flex cursor-pointer items-start gap-3 rounded-md border bg-background p-3 transition-colors
                  ${scelta ? 'border-foreground/25 bg-muted/60' : 'hover:bg-muted/30'}`}
              >
                <Checkbox
                  checked={scelta}
                  onCheckedChange={() => cambia(v.chiave)}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{t(v.titolo)}</span>
                  <span className="block text-xs text-muted-foreground">{t(v.spiegazione)}</span>
                </span>
              </label>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={conferma} disabled={aggiungi.isPending || scelte.size === 0}>
            {t("Aggiungi")} {scelte.size > 0 ? `(${scelte.size})` : ''}
          </Button>
          <Button
            variant="ghost"
            disabled={aggiungi.isPending}
            onClick={() => aggiungi.mutate([])}
          >
            {t("Non mi serve, li metto io")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ── Aggiungi e modifica ──────────────────────────────────────────────────────

/** Carica il file, oppure dice perché no: prima la finestra restava lì, senza una parola. */
async function caricaODillo(companyId: string | null | undefined, file: File, t: (testo: string) => string) {
  try {
    if (!companyId) throw new Error('azienda');
    return await caricaFileDocumento(companyId, file);
  } catch {
    toast.error(t("Il file non si è caricato, e non ho salvato niente. Controlla la rete e riprova."));
    return null;
  }
}

/** Sotto «Scade il»: cosa vuol dire lasciarla vuota, o cosa non torna nella data scritta. */
function NotaScadenza({ dataDocumento, dataScadenza, siRinnova, siLegge }: {
  dataDocumento: string; dataScadenza: string; siRinnova: boolean; siLegge: boolean;
}) {
  const t = useT();
  const attenzione = 'text-xs text-amber-700 dark:text-amber-400';
  if (dataScadenza && dataDocumento && dataScadenza < dataDocumento) {
    return <p className={attenzione}>{t("Scade prima della data del documento: controlla.")}</p>;
  }
  if (dataScadenza) return null;
  if (siLegge) return <p className="text-xs text-muted-foreground">{t("Se la lasci vuota, la leggo dal file e te la propongo.")}</p>;
  if (siRinnova) return <p className={attenzione}>{t("Si rinnova: senza la data non parte nessun avviso.")}</p>;
  return <p className="text-xs text-muted-foreground">{t("Lascialo vuoto se non scade mai.")}</p>;
}

function ModuloDocumento({ documento, onChiudi }: {
  documento: DocumentoAzienda | null;
  onChiudi: () => void;
}) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const salva = useSalvaDocumentoAzienda();
  const { data: sedi = [] } = useSediList();

  const [categoria, setCategoria] = useState<CategoriaDocumento>(documento?.categoria ?? 'certificazioni');
  const [titolo, setTitolo] = useState(documento?.titolo ?? '');
  const [ente, setEnte] = useState(documento?.ente ?? '');
  const [numero, setNumero] = useState(documento?.numero ?? '');
  const [sedeId, setSedeId] = useState(documento?.sede_id ?? 'nessuna');
  const [dataDocumento, setDataDocumento] = useState(documento?.data_documento ?? '');
  const [dataScadenza, setDataScadenza] = useState(documento?.data_scadenza ?? '');
  const [rinnovo, setRinnovo] = useState(String(documento?.rinnovo_mesi ?? 0));
  const [preavviso, setPreavviso] = useState(
    String(documento?.alert_giorni_prima ?? PREAVVISO_PREDEFINITO[documento?.categoria ?? 'certificazioni']),
  );
  const [destinatari, setDestinatari] = useState<string[]>(documento?.alert_destinatari ?? []);
  const [note, setNote] = useState(documento?.note ?? '');
  const [file, setFile] = useState<File | null>(null);
  // Una data scritta da una persona non si tocca più; quella calcolata segue data e rinnovo.
  const [scadenzaAMano, setScadenzaAMano] = useState(() => !!documento?.data_scadenza
    && documento.data_scadenza !== scadenzaDaRinnovo(documento.data_documento ?? '', documento.rinnovo_mesi));
  const [inCorso, setInCorso] = useState(false);
  const richiestaInCorso = useRef(false);
  // Salvato con un file e senza scadenza: la scadenza sta scritta sul documento.
  const [daLeggere, setDaLeggere] = useState<CartaDaLeggere[]>([]);

  const { data: persone = [] } = useCompanyStaffUsers(companyId);

  const cambiaCategoria = (nuova: CategoriaDocumento) => {
    setCategoria(nuova);
    if (!documento) setPreavviso(String(PREAVVISO_PREDEFINITO[nuova]));
  };

  const ricalcola = (data: string, mesi: number) => {
    if (scadenzaAMano) return;
    const nuova = scadenzaDaRinnovo(data, mesi);
    // Togliere il rinnovo non cancella la data che c'è: la si cancella dal suo campo.
    if (nuova) setDataScadenza(nuova);
  };

  const salvaTutto = async () => {
    if (richiestaInCorso.current) return;
    if (!titolo.trim()) {
      toast.error(t("Dai un nome al documento"));
      return;
    }
    const giorniPreavviso = preavviso.trim() === '' ? 30 : Number(preavviso);
    if (!Number.isInteger(giorniPreavviso) || giorniPreavviso < 0 || giorniPreavviso > 365) {
      toast.error(t("Scegli un preavviso intero tra 0 e 365 giorni"));
      return;
    }
    richiestaInCorso.current = true;
    setInCorso(true);
    let caricato: { path: string; name: string } | null = null;
    try {
      if (file) caricato = await caricaODillo(companyId, file, t);
      if (file && !caricato) return;
      const salvato = await salva.mutateAsync({
        id: documento?.id,
        precedente: documento ?? undefined,
        dati: {
          categoria,
          titolo: titolo.trim(),
          ente: ente.trim() || null,
          numero: numero.trim() || null,
          sede_id: sedeId === 'nessuna' ? null : sedeId,
          data_documento: dataDocumento || null,
          data_scadenza: dataScadenza || null,
          rinnovo_mesi: Number(rinnovo) || null,
          alert_giorni_prima: giorniPreavviso,
          alert_destinatari: destinatari,
          note: note.trim() || null,
          ...(caricato ? { file_path: caricato.path, file_name: caricato.name } : {}),
        },
      });
      // Il file c'è, la scadenza no: invece di farla battere a mano, si legge dal
      // documento e si propone. La finestra prende il posto di questa.
      if (caricato && !dataScadenza && salvato) {
        const carte = daFarLeggere([{
          documentoId: salvato,
          nomeFile: caricato.name,
          path: caricato.path,
          mime: file?.type ?? null,
          titolo: titolo.trim(),
          ente: ente.trim() || null,
          numero: numero.trim() || null,
          data_documento: dataDocumento || null,
          categoria,
          titoloDalNome: false,
        }]);
        if (carte.length > 0) {
          setDaLeggere(carte);
          return;
        }
      }
      onChiudi();
    } catch (e) {
      // L'errore lo ha già detto il salvataggio. Il file senza la sua riga resterebbe orfano.
      if (caricato && salvataggioRifiutato(e)) await rimuoviFileDocumento(caricato.path);
    } finally {
      richiestaInCorso.current = false;
      setInCorso(false);
    }
  };

  if (daLeggere.length > 0) {
    return <ConfermaDateLette carte={daLeggere} onChiudi={onChiudi} />;
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !richiestaInCorso.current) onChiudi(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{documento ? t("Modifica il documento") : t("Aggiungi un documento")}</DialogTitle>
          <DialogDescription>
            {t("Bastano il nome e, se ce l’ha, la scadenza. Il resto puoi metterlo dopo.")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={inCorso} aria-label={t("Dati del documento")} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="titolo">{t("Nome del documento")}</Label>
            <Input
              id="titolo" value={titolo} onChange={(e) => setTitolo(e.target.value)}
              placeholder={t("DURC, SOA, polizza RC…")}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="documento-categoria">{t("Dove lo metto")}</Label>
            <Select value={categoria} onValueChange={(v) => cambiaCategoria(v as CategoriaDocumento)}>
              <SelectTrigger id="documento-categoria"><SelectValue /></SelectTrigger>
              <SelectContent>
                {CATEGORIE_DOCUMENTO.map((c) => (
                  <SelectItem key={c} value={c}>{t(ETICHETTA_CATEGORIA[c])}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ente">{t("Chi lo rilascia")}</Label>
              <Input id="ente" value={ente} onChange={(e) => setEnte(e.target.value)} placeholder={t("INAIL, Helvetia…")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="numero">{t("Numero")}</Label>
              <Input id="numero" value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="50937496" />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="data-doc">{t("Data del documento")}</Label>
              <Input
                id="data-doc" type="date" value={dataDocumento}
                onChange={(e) => {
                  setDataDocumento(e.target.value);
                  ricalcola(e.target.value, Number(rinnovo));
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="data-scad">{t("Scade il")}</Label>
              <Input
                id="data-scad" type="date" value={dataScadenza}
                onChange={(e) => { setDataScadenza(e.target.value); setScadenzaAMano(!!e.target.value); }}
              />
              <NotaScadenza dataDocumento={dataDocumento} dataScadenza={dataScadenza} siRinnova={Number(rinnovo) > 0} siLegge={!!file && siPuoLeggere(file.name)} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="documento-rinnovo">{t("Si rinnova")}</Label>
              <Select value={rinnovo} onValueChange={(mesi) => { setRinnovo(mesi); ricalcola(dataDocumento, Number(mesi)); }}>
                <SelectTrigger id="documento-rinnovo"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SCELTE_RINNOVO.map((s) => (
                    <SelectItem key={s.valore} value={s.valore}>{t(s.etichetta)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="preavviso">{t("Avvisami (giorni prima)")}</Label>
              <Input
                id="preavviso" type="number" min={0} max={365} value={preavviso}
                onChange={(e) => setPreavviso(e.target.value)}
                disabled={!dataScadenza}
              />
            </div>
          </div>

          {dataScadenza && persone.length > 0 && (
            <div className="space-y-2">
              <Label>{t("Chi avvisare")}</Label>
              <div className="max-h-32 space-y-1 overflow-y-auto rounded-md border p-2">
                {persone.map((p) => {
                  const nome = [p.first_name, p.last_name].filter(Boolean).join(' ') || p.email || t("Senza nome");
                  const scelto = destinatari.includes(p.id);
                  return (
                    <label
                      key={p.id}
                      className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm
                        ${scelto ? 'bg-muted' : 'hover:bg-muted/50'}`}
                    >
                      <Checkbox
                        checked={scelto}
                        onCheckedChange={(v) =>
                          setDestinatari((prima) =>
                            v === true ? [...prima, p.id] : prima.filter((id) => id !== p.id),
                          )
                        }
                      />
                      <span className="truncate">{nome}</span>
                    </label>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                {destinatari.length === 0
                  ? t("Se non scegli nessuno avvisiamo gli amministratori.")
                  : destinatari.length === 1 ? t("L’avviso arriva a una persona, nella campanella e per email.") : t("L’avviso arriva a {n} persone, nella campanella e per email.", { n: destinatari.length })}
                {' '}{t("Il primo {n} giorni prima, poi uno a settimana finché non lo rinnovi.", { n: preavviso.trim() || 30 })}
              </p>
            </div>
          )}

          {sedi.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="documento-sede">{t("Vale per")}</Label>
              <Select value={sedeId} onValueChange={setSedeId}>
                <SelectTrigger id="documento-sede"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="nessuna">{t("Tutta l’azienda")}</SelectItem>
                  {sedi.map((s: { id: string; nome: string }) => (
                    <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="file">{t("Il file")}</Label>
            <SceltaFile id="file" file={file} nomeAttuale={documento?.file_name} onFile={setFile} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="note">{t("Note")}</Label>
            <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          </div>
        </fieldset>

        <DialogFooter>
          <Button variant="outline" onClick={onChiudi} disabled={inCorso}>{t("Annulla")}</Button>
          <Button onClick={salvaTutto} disabled={inCorso || !titolo.trim()}>
            {inCorso ? t("Salvo…") : t("Salva")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Rinnovo ──────────────────────────────────────────────────────────────────

/** Sotto il file del rinnovo: a che punto è la lettura, e cosa ne è venuto fuori. */
function EsitoLettura({ stato, lettura }: Pick<ReturnType<typeof useFileDaLeggere>, 'stato' | 'lettura'>) {
  const t = useT();
  const grigio = 'text-xs text-muted-foreground';
  if (stato === 'niente') return <p className={grigio}>{t("Scegli il file: leggo io data, scadenza e numero.")}</p>;
  if (stato === 'leggo') {
    return (
      <p className={`flex items-center gap-1.5 ${grigio}`} role="status">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> {t("Leggo il documento… Se hai fretta, scrivi tu la scadenza.")}
      </p>
    );
  }
  if (stato === 'nonLeggibile') return <p className={grigio}>{t("Questo non so leggerlo: la data va messa a mano.")}</p>;
  if (stato === 'errore') return <p className={grigio}>{t("Non sono riuscito a leggerlo: controlla tu le date.")}</p>;
  return (
    <p className={lettura?.data_scadenza ? grigio : 'text-xs text-amber-700 dark:text-amber-400'} role="status">
      {lettura?.data_scadenza
        ? t("Scadenza letta dal file: controllala prima di registrare.")
        : t("Sul documento non ho trovato una scadenza.")}
    </p>
  );
}

function ModuloRinnovo({ documento, fileIniziale, onChiudi }: {
  documento: DocumentoAzienda; fileIniziale?: File; onChiudi: () => void;
}) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const rinnova = useRinnovaDocumentoAzienda();

  const [dataDocumento, setDataDocumento] = useState(OGGI());
  const [dataScadenza, setDataScadenza] = useState(
    documento.rinnovo_mesi ? scadenzaDaRinnovo(OGGI(), documento.rinnovo_mesi) : '',
  );
  const [numero, setNumero] = useState(documento.numero ?? '');
  // Da dove viene la scadenza: quella scritta a mano non la tocca più nessuno, quella letta sul
  // file non la ricalcola il rinnovo.
  const [origine, setOrigine] = useState<'calcolo' | 'file' | 'mano'>('calcolo');
  // Data e numero partono già pieni (oggi, il numero di prima): il file li corregge finché non li tocca chi scrive.
  const [toccati, setToccati] = useState({ data: false, numero: false });
  const scelta = useFileDaLeggere(companyId, fileIniziale);
  const { file, lettura } = scelta;
  const [applicata, setApplicata] = useState<typeof lettura>(null);
  // La lettura appena arrivata riempie i campi una volta sola, durante il render: niente lampo coi valori vecchi.
  if (lettura !== applicata) {
    setApplicata(lettura);
    const emesso = !toccati.data && lettura?.data_documento;
    if (emesso) setDataDocumento(emesso);
    if (!toccati.numero && lettura?.numero) setNumero(lettura.numero);
    if (origine !== 'mano' && lettura?.data_scadenza) {
      setDataScadenza(lettura.data_scadenza);
      setOrigine('file');
    } else if (origine === 'calcolo' && emesso) {
      setDataScadenza(scadenzaDaRinnovo(emesso, documento.rinnovo_mesi));
    }
  }
  // Finché legge si aspetta: registrare adesso salverebbe la data calcolata, non quella del file.
  // Chi ha fretta scrive la data e va avanti.
  const aspetta = scelta.stato === 'leggo' && origine !== 'mano';
  // Una carta che non è mai scaduta (la visura, un organigramma) si aggiorna senza inventare una data.
  const obbligatoria = serveScadenza(documento);
  const [inCorso, setInCorso] = useState(false);
  const richiestaInCorso = useRef(false);

  const conferma = async () => {
    if (richiestaInCorso.current) return;
    if (!dataDocumento) {
      toast.error(t("Metti la data del rinnovo"));
      return;
    }
    if (obbligatoria && !dataScadenza) {
      toast.error(t("Metti la nuova scadenza"));
      return;
    }
    richiestaInCorso.current = true;
    setInCorso(true);
    try {
      const caricato = file ? await scelta.caricato() : null;
      if (file && !caricato) {
        toast.error(t("Il file non si è caricato, e non ho salvato niente. Controlla la rete e riprova."));
        return;
      }
      await rinnova.mutateAsync({
        documentoId: documento.id,
        dataDocumento,
        dataScadenza,
        filePath: caricato?.path ?? null,
        fileName: caricato?.name ?? null,
        // Cancellato apposta → stringa vuota: con null il database rimette quello di prima.
        numero: numero.trim() || (documento.numero ? '' : null),
      });
      scelta.tieni();
      onChiudi();
    } catch (e) {
      // Con la risposta persa il rinnovo può essere riuscito: il file resta anche se si annulla.
      // Se il no è certo resta pronto per un altro tentativo, e se ne va chiudendo.
      if (!salvataggioRifiutato(e)) scelta.tieni();
    } finally {
      richiestaInCorso.current = false;
      setInCorso(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !richiestaInCorso.current) onChiudi(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Hai rinnovato «{titolo}»", { titolo: String(documento.titolo ?? "") })}</DialogTitle>
          <DialogDescription>
            {t("La versione di prima resta nello storico col suo file. Non devi rifare la scheda.")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={inCorso} aria-label={t("Dati del rinnovo")} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="rin-data">{t("Rinnovato il")}</Label>
              <Input
                id="rin-data" type="date" value={dataDocumento}
                onChange={(e) => {
                  setDataDocumento(e.target.value);
                  setToccati((prima) => ({ ...prima, data: true }));
                  const nuova = scadenzaDaRinnovo(e.target.value, documento.rinnovo_mesi);
                  if (nuova && origine === 'calcolo') setDataScadenza(nuova);
                }}
              />
              {lettura && !lettura.data_documento && !toccati.data && (
                <p className="text-xs text-amber-700 dark:text-amber-400">{t("Non letta: ho messo oggi.")}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="rin-scad">{obbligatoria ? t("Nuova scadenza") : t("Nuova scadenza (se ce l’ha)")}</Label>
              <Input
                id="rin-scad" type="date" value={dataScadenza}
                onChange={(e) => { setDataScadenza(e.target.value); setOrigine(e.target.value ? 'mano' : 'calcolo'); }}
              />
            </div>
          </div>
          {dataScadenza && dataDocumento && dataScadenza < dataDocumento ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">{t("Scade prima della data del documento: controlla.")}</p>
          ) : dataFinita(dataScadenza) && documento.data_scadenza && dataScadenza <= documento.data_scadenza ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">{t("Non va oltre la scadenza di adesso: non sembra il rinnovo. Correggi la data o lascia tutto com’è.")}</p>
          ) : !!documento.rinnovo_mesi && origine === 'calcolo' && (
            <p className="text-xs text-muted-foreground">{t("Calcolata da sola: {valore}. Puoi cambiarla.", { valore: mesiLeggibili(documento.rinnovo_mesi, t).toLowerCase() })}</p>
          )}
          <div className="space-y-2">
            <Label htmlFor="rin-numero">{t("Numero nuovo")}</Label>
            <Input
              id="rin-numero" value={numero}
              onChange={(e) => { setNumero(e.target.value); setToccati((prima) => ({ ...prima, numero: true })); }}
            />
            {lettura && !lettura.numero && !toccati.numero && numero && (
              <p className="text-xs text-amber-700 dark:text-amber-400">{t("Non letto: è quello di prima.")}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="rin-file">{t("Il file nuovo")}</Label>
            <SceltaFile id="rin-file" file={file} onFile={scelta.scegli} />
            <EsitoLettura stato={scelta.stato} lettura={lettura} />
          </div>
        </fieldset>

        <DialogFooter>
          <Button variant="outline" onClick={onChiudi} disabled={inCorso}>{t("Annulla")}</Button>
          <Button onClick={conferma} disabled={inCorso || aspetta || !dataDocumento || (obbligatoria && !dataScadenza)}>
            <Upload className="mr-2 h-4 w-4" />
            {inCorso ? t("Salvo…") : t("Registra il rinnovo")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
