import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useEffectiveCompanyId } from '@/hooks/useEffectiveCompanyId';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type {
  CartaDaLeggere, DatiDocumento, DocumentoAzienda, VersioneDocumento,
} from '@/types/documentiAzienda';
import { dataISO, documentoCambiato, salvataggioRifiutato, serveScadenza } from '@/lib/documentiAzienda/regole';
import { contaScadenze, type ConteggioScadenze } from '@/lib/documentiAzienda/rigaScadenze';

const BUCKET = 'azienda-documenti';

// Una chiave per forma di dato: la stessa chiave con select diversi avvelena la cache.
const chiavi = {
  elenco: (companyId: string | null) => ['documenti-azienda', 'elenco', companyId] as const,
  storico: (documentoId: string | undefined) => ['documenti-azienda', 'storico', documentoId] as const,
  avvio: (companyId: string | null) => ['documenti-azienda', 'avvio', companyId] as const,
  // Chiave sua: la stessa chiave dell'elenco con un select più corto
  // avvelenerebbe la cache dell'altra schermata.
  conteggio: (companyId: string | null | undefined) => ['documenti-azienda', 'conteggio', companyId ?? null] as const,
};

function invalidaDocumentiAzienda(qc: QueryClient, companyId: string | null) {
  void qc.invalidateQueries({ queryKey: chiavi.elenco(companyId) });
  void qc.invalidateQueries({ queryKey: chiavi.conteggio(companyId) });
}

// Il client tipizzato su tabelle con molte relazioni manda TypeScript in
// «instantiation excessively deep»: si passa dal client senza tipi e si
// ritipizza il risultato qui sotto, come in useMezzi.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Il messaggio vero del database (i trigger scrivono in italiano). */
function messaggio(e: unknown, riserva: string): string {
  if (e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string') {
    return (e as { message: string }).message || riserva;
  }
  return riserva;
}

/** Campi di testo e data: stringa vuota → null, così il database non rifiuta "". */
function pulisci(dati: DatiDocumento): Record<string, unknown> {
  const out: Record<string, unknown> = { ...dati };
  for (const campo of ['ente', 'numero', 'sede_id', 'data_documento', 'data_scadenza', 'note', 'file_path', 'file_name']) {
    if (out[campo] === '') out[campo] = null;
  }
  if (out.rinnovo_mesi === 0 || out.rinnovo_mesi === undefined) out.rinnovo_mesi = null;
  return out;
}

// ── Lettura ──────────────────────────────────────────────────────────────────

/** I documenti vivi dell'azienda, con lo stato già deciso dal database. */
export function useDocumentiAzienda() {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: chiavi.elenco(companyId),
    enabled: !!companyId,
    queryFn: async (): Promise<DocumentoAzienda[]> => {
      const { data, error } = await db
        .from('azienda_documenti_stato')
        .select('*')
        .eq('company_id', companyId)
        .order('data_scadenza', { ascending: true, nullsFirst: false });
      if (error) throw error;
      return (data ?? []) as DocumentoAzienda[];
    },
    staleTime: 30 * 1000,
  });
}

/**
 * Quante carte sono scadute e quante stanno per scadere: il conto della riga in
 * Attività.
 *
 * Legge solo la colonna dello stato, non tutto l'elenco: questa query parte a
 * ogni apertura di Attività, per ogni persona dell'azienda, mentre l'elenco
 * intero serve a chi apre la pagina.
 */
export function useConteggioScadenzeAzienda(companyId: string | null | undefined, abilitata = true) {
  return useQuery({
    queryKey: chiavi.conteggio(companyId),
    enabled: !!companyId && abilitata,
    queryFn: async (): Promise<ConteggioScadenze> => {
      const { data, error } = await db
        .from('azienda_documenti_stato')
        .select('stato')
        .eq('company_id', companyId)
        .in('stato', ['scaduto', 'in_scadenza']);
      if (error) throw error;
      return contaScadenze((data ?? []) as Array<{ stato: DocumentoAzienda['stato'] }>);
    },
    staleTime: 5 * 60 * 1000,
  });
}

/** Le versioni precedenti di un documento: la catena dei rinnovi, dalla più recente. */
export function useStoricoDocumento(documentoId: string | undefined) {
  return useQuery({
    queryKey: chiavi.storico(documentoId),
    enabled: !!documentoId,
    queryFn: async (): Promise<VersioneDocumento[]> => {
      const versioni: VersioneDocumento[] = [];
      let cercato: string | undefined = documentoId;
      // La catena è corta (un rinnovo all'anno): si risale finché c'è.
      for (let giro = 0; giro < 50 && cercato; giro++) {
        const { data, error } = await db
          .from('azienda_documenti')
          .select('id, titolo, numero, data_documento, data_scadenza, file_path, file_name, archiviato_il, sostituisce_id')
          .eq('id', cercato)
          .maybeSingle();
        if (error) throw error;
        if (!data) break;
        if (data.id !== documentoId) versioni.push(data as VersioneDocumento);
        cercato = (data as VersioneDocumento).sostituisce_id ?? undefined;
      }
      return versioni;
    },
    staleTime: 60 * 1000,
  });
}

/** Se l'azienda ha già chiuso l'elenco di partenza, non si ripresenta più. */
export function useElencoDiPartenzaDaMostrare() {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: chiavi.avvio(companyId),
    enabled: !!companyId,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await db
        .from('azienda_documenti_avvio')
        .select('company_id')
        .eq('company_id', companyId)
        .maybeSingle();
      if (error) throw error;
      return !data;
    },
    staleTime: 5 * 60 * 1000,
  });
}

// ── File ─────────────────────────────────────────────────────────────────────

/** Carica un file nel bucket privato: {company_id}/{uuid}-{nome}. */
export async function caricaFileDocumento(companyId: string, file: File): Promise<{ path: string; name: string }> {
  const sicuro = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
  const path = `${companyId}/${crypto.randomUUID()}-${sicuro}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false });
  if (error) throw error;
  return { path, name: file.name };
}

/** Toglie un file caricato che non serve più (il salvataggio non è andato). */
export async function rimuoviFileDocumento(path: string): Promise<void> {
  await supabase.storage.from(BUCKET).remove([path]);
}

type DocumentoPerAllegato = Pick<DocumentoAzienda, 'id' | 'file_path' | 'updated_at'>;

async function collegaFileDocumento(
  companyId: string,
  documento: DocumentoPerAllegato,
  caricato: { path: string; name: string },
  altro: Partial<DatiDocumento> = {},
) {
  const modifica = db.from('azienda_documenti')
    .update({ ...altro, file_path: caricato.path, file_name: caricato.name })
    .eq('company_id', companyId)
    .eq('id', documento.id)
    .is('archiviato_il', null)
    .eq('updated_at', documento.updated_at);
  const { data, error } = await (documento.file_path
    ? modifica.eq('file_path', documento.file_path)
    : modifica.is('file_path', null)
  ).select('id').maybeSingle();
  const problema = error ?? (data ? null : documentoCambiato());
  if (problema) {
    // Nessuna carta mostra il file appena caricato: se il no è certo si toglie, o resta lì per sempre.
    if (salvataggioRifiutato(problema)) await rimuoviFileDocumento(caricato.path).catch(() => {});
    throw problema;
  }
  if (documento.file_path) await rimuoviFileDocumento(documento.file_path).catch(() => {});
}

/** Scrive solo la scadenza, se la carta è ancora quella che si vedeva. */
async function mettiScadenza(companyId: string, documento: DocumentoPerAllegato, scadenza: string) {
  const { data, error } = await db.from('azienda_documenti')
    .update({ data_scadenza: scadenza })
    .eq('company_id', companyId)
    .eq('id', documento.id)
    .is('archiviato_il', null)
    .eq('updated_at', documento.updated_at)
    .select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw documentoCambiato();
}

/** Il file caricato come rinnovo diventa la versione nuova della carta, o il file che le mancava. */
async function registraFileRinnovato(
  companyId: string | null,
  documentoId: string,
  dati: Partial<DatiDocumento>,
  file: NonNullable<LetturaConfermata['file']>,
) {
  if (!companyId) throw new Error('Azienda non trovata');
  if (file.modo === 'allega') {
    await collegaFileDocumento(companyId, { id: documentoId, file_path: file.fileAttuale, updated_at: file.vistaIl }, file);
    return;
  }
  const { error } = await db.rpc('azienda_documento_rinnova', {
    p_documento_id: documentoId,
    p_data_documento: dati.data_documento || dataISO(new Date()),
    p_data_scadenza: dati.data_scadenza || null,
    p_file_path: file.path,
    p_file_name: file.name,
    // Vuoto = cancellato da chi ha confermato; null rimetterebbe quello di prima.
    p_numero: dati.numero ?? null,
  });
  if (error) {
    if (salvataggioRifiutato(error)) await rimuoviFileDocumento(file.path).catch(() => {});
    throw error;
  }
}

/** Link temporaneo (un'ora) per aprire un file. */
export async function linkFileDocumento(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error) return null;
  return data?.signedUrl ?? null;
}

/** Il contenuto di un file, per metterlo in uno ZIP. */
export async function scaricaFileDocumento(path: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) throw error ?? new Error('File non disponibile');
  return data;
}

// ── Scritture ────────────────────────────────────────────────────────────────

export function useSalvaDocumentoAzienda() {
  const companyId = useEffectiveCompanyId();
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, dati, precedente }: {
      id?: string;
      dati: DatiDocumento;
      /** La carta com'era all'apertura della finestra: se intanto è cambiata non si sovrascrive. */
      precedente?: DocumentoPerAllegato;
    }) => {
      const riga = pulisci(dati);
      if (id) {
        let modifica = db.from('azienda_documenti').update(riga)
          .eq('company_id', companyId).eq('id', id).is('archiviato_il', null);
        if (precedente) modifica = modifica.eq('updated_at', precedente.updated_at);
        const { data, error } = await modifica.select('id').maybeSingle();
        if (error) throw error;
        // Nessuna riga toccata non è un errore per il database: prima si leggeva «Documento
        // aggiornato» anche quando un collega l'aveva appena rinnovato.
        if (!data) throw documentoCambiato();
        // Il file di prima non lo mostra più nessuno.
        if (dati.file_path && precedente?.file_path && precedente.file_path !== dati.file_path) {
          await rimuoviFileDocumento(precedente.file_path).catch(() => {});
        }
        return id;
      }
      const { data, error } = await db
        .from('azienda_documenti')
        .insert({ ...riga, company_id: companyId, created_by: user?.id ?? null })
        .select('id')
        .single();
      if (error) throw error;
      return (data as { id: string }).id;
    },
    onSuccess: (_id, { id }) => {
      invalidaDocumentiAzienda(qc, companyId);
      toast.success(id ? 'Documento aggiornato' : 'Documento aggiunto');
    },
    onError: (e) => toast.error(messaggio(e, 'Non è riuscito a salvare il documento')),
  });
}

/**
 * Attacca (o sostituisce) il file di un documento senza passare dalla finestra di modifica.
 *
 * È il gesto più frequente della pagina — le scadenze arrivano da un import, i file no — e
 * farlo costare l'apertura di un modulo con dodici campi vuol dire che i file non li carica
 * nessuno. Il file vecchio se ne va dall'archivio: resterebbe lì senza che nulla lo mostri.
 */
export function useAllegaFileDocumento() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ documento, file }: {
      documento: DocumentoPerAllegato;
      file: File;
    }) => {
      if (!companyId) throw new Error('Azienda non trovata');
      const caricato = await caricaFileDocumento(companyId, file);
      await collegaFileDocumento(companyId, documento, caricato);
      // Chi chiama ne ha bisogno per far leggere la scadenza dal file appena entrato.
      return caricato;
    },
    onSuccess: () => {
      invalidaDocumentiAzienda(qc, companyId);
      toast.success('File caricato');
    },
    onError: (e) => toast.error(messaggio(e, 'Non è riuscito a caricare il file')),
  });
}

/** Un file trascinato e la carta a cui va: una che c'è già, oppure una nuova. */
export interface FileDaCaricare {
  /** Manca solo in «Completa le carte», dove si può scrivere la data e basta. */
  file?: File;
  /** La scadenza scritta a mano per `documento`, insieme al file o da sola. */
  scadenza?: string;
  /** Il documento a cui attaccarlo. */
  documento?: DocumentoAzienda;
  /** Il file è la versione rinnovata di `documento`: si carica, ma il rinnovo aspetta la data. */
  rinnovo?: boolean;
  /** Oppure: un documento nuovo, da creare con questo titolo. */
  titoloNuovo?: string;
}

export interface EsitoCaricamento {
  caricati: number;
  creati: number;
  /** Le scadenze scritte a mano, con o senza file. */
  date: number;
  errori: Array<{ nome: string; motivo: string; documentoId?: string }>;
  /**
   * Le carte dove la scadenza manca ancora: su quelle si può leggere dal file.
   * Chi ha già una data non entra qui — quella l'ha scritta una persona.
   */
  daLeggere: CartaDaLeggere[];
}

/**
 * Carica una pila di file in un colpo: l'archivio della ditta che entra tutto insieme.
 *
 * Uno per volta, non tutti in parallelo: venti caricamenti insieme da un cantiere con
 * mezza tacca di rete si strozzano a vicenda, e la barra di avanzamento mentirebbe.
 * Un file che va male **non ferma gli altri**: viene segnato e si va avanti, perché chi
 * ha trascinato venti PDF non vuole ricominciare da capo per uno.
 */
export function useAllegaFileInBlocco() {
  const companyId = useEffectiveCompanyId();
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ righe, onProgresso }: {
      righe: FileDaCaricare[];
      onProgresso?: (fatti: number, totale: number) => void;
    }): Promise<EsitoCaricamento> => {
      if (!companyId) throw new Error('Azienda non trovata');
      const esito: EsitoCaricamento = { caricati: 0, creati: 0, date: 0, errori: [], daLeggere: [] };

      for (let i = 0; i < righe.length; i++) {
        const riga = righe[i];
        try {
          if (!riga.file) {
            if (riga.documento && riga.scadenza) {
              await mettiScadenza(companyId, riga.documento, riga.scadenza);
              esito.date++;
            }
            onProgresso?.(i + 1, righe.length);
            continue;
          }
          const caricato = await caricaFileDocumento(companyId, riga.file);
          if (riga.documento && riga.rinnovo) {
            const d = riga.documento;
            esito.daLeggere.push({
              documentoId: d.id, nomeFile: caricato.name, path: caricato.path, mime: riga.file.type || null,
              titolo: d.titolo, ente: d.ente, categoria: d.categoria, titoloDalNome: false,
              // Numero e data sono quelli della versione vecchia: vanno riletti sul file nuovo.
              numero: null, data_documento: null,
              rinnovo: {
                scadenzaAttuale: d.data_scadenza, fileAttuale: d.file_path, vistaIl: d.updated_at,
                numeroAttuale: d.numero, serveScadenza: serveScadenza(d),
              },
            });
            // Non è ancora «caricato»: lo diventa quando qualcuno conferma la data.
            onProgresso?.(i + 1, righe.length);
            continue;
          }
          if (riga.documento) {
            await collegaFileDocumento(companyId, riga.documento, caricato, riga.scadenza ? { data_scadenza: riga.scadenza } : {});
            if (riga.scadenza) esito.date++;
            if (!riga.documento.data_scadenza && !riga.scadenza) {
              esito.daLeggere.push({
                documentoId: riga.documento.id,
                nomeFile: caricato.name,
                path: caricato.path,
                mime: riga.file.type || null,
                titolo: riga.documento.titolo,
                ente: riga.documento.ente,
                numero: riga.documento.numero,
                data_documento: riga.documento.data_documento,
                categoria: riga.documento.categoria,
                titoloDalNome: false,
              });
            }
          } else {
            const titolo = riga.titoloNuovo || riga.file.name;
            const { data, error } = await db.from('azienda_documenti').insert({
              company_id: companyId,
              created_by: user?.id ?? null,
              categoria: 'altro',
              titolo,
              file_path: caricato.path,
              file_name: caricato.name,
            }).select('id').single();
            if (error) {
              if (salvataggioRifiutato(error)) await rimuoviFileDocumento(caricato.path).catch(() => {});
              throw error;
            }
            esito.creati++;
            esito.daLeggere.push({
              documentoId: (data as { id: string }).id,
              nomeFile: caricato.name,
              path: caricato.path,
              mime: riga.file.type || null,
              titolo,
              ente: null,
              numero: null,
              data_documento: null,
              categoria: 'altro',
              // Il titolo è il nome del file: quello scritto sul documento è meglio.
              titoloDalNome: true,
            });
          }
          esito.caricati++;
        } catch (e) {
          esito.errori.push({
            nome: riga.file?.name ?? riga.documento?.titolo ?? '',
            motivo: messaggio(e, 'non caricato'),
            documentoId: riga.documento?.id,
          });
        }
        onProgresso?.(i + 1, righe.length);
      }

      return esito;
    },
    onSuccess: (esito, { righe }) => {
      invalidaDocumentiAzienda(qc, companyId);
      if (esito.caricati > 0) {
        const quanti = esito.caricati === 1 ? '1 file caricato' : `${esito.caricati} file caricati`;
        const nuovi = esito.creati === 1 ? '1 documento nuovo' : `${esito.creati} documenti nuovi`;
        toast.success(esito.creati > 0 ? `${quanti}, ${nuovi}` : quanti);
      }
      if (esito.date > 0) toast.success(esito.date === 1 ? '1 scadenza messa' : `${esito.date} scadenze messe`);
      if (esito.errori.length > 0) {
        toast.error(
          righe.some((r) => !r.file)
            ? (esito.errori.length === 1 ? 'Una carta non si è aggiornata' : `${esito.errori.length} carte non si sono aggiornate`)
            : (esito.errori.length === 1 ? 'Un file non è andato' : `${esito.errori.length} file non sono andati`),
          { description: esito.errori.slice(0, 3).map((e) => `${e.nome}: ${e.motivo}`).join(' · ') },
        );
      }
    },
    onError: (e) => toast.error(messaggio(e, 'Non è riuscito a caricare i file')),
  });
}

/** Una carta e i campi che la lettura del file le mette dentro, già confermati. */
export interface LetturaConfermata {
  documentoId: string;
  dati: Partial<DatiDocumento>;
  /** Il file è un rinnovo: si registra la versione nuova, o si allega se era la carta di adesso. */
  file?: { modo: 'rinnova' | 'allega'; path: string; name: string; fileAttuale: string | null; vistaIl: string };
}

/**
 * Scrive le date (e i dati) lette dai file, dopo che qualcuno le ha viste.
 *
 * Arriva qui solo quello che è stato confermato: la lettura da sola non scrive
 * niente. Una carta che va male non ferma le altre — chi ha confermato dieci
 * date non vuole ricominciare per una.
 */
export function useApplicaLettureDocumenti() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (righe: LetturaConfermata[]): Promise<{ messe: number; rinnovate: number; errori: number }> => {
      let messe = 0;
      let rinnovate = 0;
      let errori = 0;
      for (const riga of righe) {
        if (riga.file) {
          try {
            await registraFileRinnovato(companyId, riga.documentoId, riga.dati, riga.file);
            if (riga.file.modo === 'rinnova') rinnovate++; else messe++;
          } catch {
            errori++;
          }
          continue;
        }
        if (Object.keys(riga.dati).length === 0) continue;
        const { data, error } = await db
          .from('azienda_documenti')
          .update(pulisci(riga.dati as DatiDocumento))
          .eq('id', riga.documentoId)
          .is('archiviato_il', null)
          .select('id')
          .maybeSingle();
        if (error || !data) errori++;
        else messe++;
      }
      return { messe, rinnovate, errori };
    },
    onSuccess: ({ messe, rinnovate, errori }) => {
      invalidaDocumentiAzienda(qc, companyId);
      if (rinnovate > 0) toast.success(rinnovate === 1 ? 'Rinnovo registrato' : `${rinnovate} rinnovi registrati`);
      if (messe > 0) toast.success(messe === 1 ? 'Scadenza messa' : `${messe} carte aggiornate`);
      if (errori > 0) toast.error(errori === 1 ? 'Una carta non si è aggiornata' : `${errori} carte non si sono aggiornate`);
    },
    onError: (e) => toast.error(messaggio(e, 'Non è riuscito a salvare le date')),
  });
}

export function useEliminaDocumentoAzienda() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (documento: Pick<DocumentoAzienda, 'id' | 'file_path'>) => {
      // Si butta via tutta la catena, non solo l'ultima versione: le vecchie sono archiviate e
      // nessuna schermata le mostra più, quindi resterebbero nel database per sempre, coi loro
      // file nell'archivio, senza che nessuno possa arrivarci.
      const ids: string[] = [];
      const files: string[] = [];
      let cercato: string | undefined = documento.id;
      for (let giro = 0; giro < 50 && cercato; giro++) {
        const { data, error } = await db
          .from('azienda_documenti')
          .select('id, file_path, sostituisce_id')
          .eq('id', cercato)
          .maybeSingle();
        if (error) throw error;
        if (!data) break;
        ids.push(data.id as string);
        if (data.file_path) files.push(data.file_path as string);
        cercato = (data.sostituisce_id as string | null) ?? undefined;
      }
      if (ids.length === 0) ids.push(documento.id);

      const { data: tolti, error } = await db.from('azienda_documenti').delete().in('id', ids).select('id');
      if (error) throw error;
      // Zero righe tolte = non era permesso: i file restano dove sono.
      if (!tolti?.length) throw new Error('Il documento non si è eliminato. Ricarica la pagina e riprova.');
      for (const path of files) await rimuoviFileDocumento(path).catch(() => {});
    },
    onSuccess: () => {
      invalidaDocumentiAzienda(qc, companyId);
      toast.success('Documento eliminato');
    },
    onError: (e) => toast.error(messaggio(e, 'Non è riuscito a eliminare il documento')),
  });
}

/**
 * «Rinnovato il …»: la riga nuova prende il posto della vecchia, che scivola
 * nello storico col suo file. Lo fa il database in una transazione sola.
 */
export function useRinnovaDocumentoAzienda() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: {
      documentoId: string;
      dataDocumento: string;
      dataScadenza?: string | null;
      filePath?: string | null;
      fileName?: string | null;
      numero?: string | null;
    }) => {
      const { data, error } = await db.rpc('azienda_documento_rinnova', {
        p_documento_id: p.documentoId,
        p_data_documento: p.dataDocumento,
        p_data_scadenza: p.dataScadenza || null,
        p_file_path: p.filePath || null,
        p_file_name: p.fileName || null,
        // Vuoto non è null: con null il database rimette il numero di prima, e un numero
        // cancellato apposta ricompariva sulla versione nuova.
        p_numero: p.numero ?? null,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: (_nuovo, p) => {
      invalidaDocumentiAzienda(qc, companyId);
      qc.invalidateQueries({ queryKey: chiavi.storico(p.documentoId) });
      toast.success('Rinnovo registrato');
    },
    onError: (e) => toast.error(messaggio(e, 'Non è riuscito a registrare il rinnovo')),
  });
}

/** Aggiunge in blocco le voci spuntate nell'elenco di partenza e lo chiude. */
export function useAggiungiDaElencoDiPartenza() {
  const companyId = useEffectiveCompanyId();
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (righe: DatiDocumento[]) => {
      if (righe.length > 0) {
        const { error } = await db.from('azienda_documenti').insert(
          righe.map((r) => ({ ...pulisci(r), company_id: companyId, created_by: user?.id ?? null })),
        );
        if (error) throw error;
      }
      const { error: erroreAvvio } = await db
        .from('azienda_documenti_avvio')
        .upsert({ company_id: companyId, chiuso_da: user?.id ?? null }, { onConflict: 'company_id' });
      if (erroreAvvio) throw erroreAvvio;
      return righe.length;
    },
    onSuccess: (quante) => {
      invalidaDocumentiAzienda(qc, companyId);
      qc.invalidateQueries({ queryKey: chiavi.avvio(companyId) });
      if (quante > 0) toast.success(quante === 1 ? 'Documento aggiunto' : `${quante} documenti aggiunti`);
    },
    onError: (e) => toast.error(messaggio(e, 'Non è riuscito ad aggiungere i documenti')),
  });
}
