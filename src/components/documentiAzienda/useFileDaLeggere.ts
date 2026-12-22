/**
 * Il file scelto in una finestra che, mentre si compila, viene già letto.
 *
 * Per farlo leggere bisogna averlo caricato, quindi entra nell'archivio prima del salvataggio e
 * non è ancora di nessuna carta. Da qui la regola: se la finestra si chiude, o si cambia file,
 * quello caricato se ne va. Resta solo quando chi lo usa dice `tieni()`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { caricaFileDocumento, rimuoviFileDocumento } from '@/hooks/useDocumentiAzienda';
import { leggiCartaConAI, siPuoLeggere, type LetturaCarta } from '@/lib/documentiAzienda/letturaAI';

type Caricato = { path: string; name: string };
type Stato = 'niente' | 'leggo' | 'letto' | 'nonLeggibile' | 'errore';

const leggibile = (file: File) => siPuoLeggere(file.name) || siPuoLeggere(file.type);

export function useFileDaLeggere(companyId: string | null | undefined, iniziale?: File) {
  const [file, setFile] = useState<File | null>(iniziale ?? null);
  // L'esito porta con sé il file a cui si riferisce: cambiato file, quello di prima non vale più.
  const [esito, setEsito] = useState<{ file: File; lettura: LetturaCarta | null } | null>(null);
  const inArchivio = useRef<Promise<Caricato> | null>(null);
  const daTenere = useRef(false);

  // Un effetto e non il gestore del clic: il file può arrivare già scelto, e la pulizia deve
  // partire comunque si esca — Annulla, Esc, un'altra pagina.
  useEffect(() => {
    daTenere.current = false;
    // Un .doc non si legge: si carica solo alla conferma, come prima.
    inArchivio.current = file && companyId && leggibile(file) ? caricaFileDocumento(companyId, file) : null;
    let vivo = true;
    const leggi = async (caricamento: Promise<Caricato>, scelto: File, azienda: string) => {
      try {
        const c = await caricamento;
        if (!vivo) return;
        const lettura = await leggiCartaConAI({ companyId: azienda, path: c.path, nomeFile: c.name, mime: scelto.type || null });
        if (vivo) setEsito({ file: scelto, lettura });
      } catch {
        if (vivo) setEsito({ file: scelto, lettura: null });
      }
    };
    if (inArchivio.current && file && companyId) void leggi(inArchivio.current, file, companyId);
    return () => {
      vivo = false;
      if (daTenere.current) return;
      void inArchivio.current?.then((c) => rimuoviFileDocumento(c.path)).catch(() => {});
    };
  }, [file, companyId]);

  const suo = esito && esito.file === file ? esito : null;
  const stato: Stato = !file ? 'niente' : !leggibile(file) ? 'nonLeggibile' : !suo ? 'leggo' : suo.lettura ? 'letto' : 'errore';

  /** Il file nell'archivio: quello già caricato, o caricato adesso. Null se la rete non va. */
  const caricato = useCallback(async (): Promise<Caricato | null> => {
    if (!file || !companyId) return null;
    try {
      if (inArchivio.current) return await inArchivio.current;
    } catch { /* il primo caricamento non è andato: si riprova qui sotto */ }
    inArchivio.current = caricaFileDocumento(companyId, file);
    return inArchivio.current.catch((): null => null);
  }, [file, companyId]);

  const tieni = useCallback(() => { daTenere.current = true; }, []);

  return { file, scegli: setFile, stato, lettura: suo?.lettura ?? null, caricato, tieni };
}
