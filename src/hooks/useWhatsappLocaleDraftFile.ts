import { useEffect, useRef, useState } from 'react';
import { leggiFileBozza, salvaFileBozza } from '@/lib/conversazioni/bozzaEmail';

/** A pending attachment stays on this device, scoped to the complete chat identity. */
export function useWhatsappLocaleDraftFile(key: string | undefined) {
  const [stored, setStored] = useState<{ key?: string; file: File | null; loading: boolean; error: boolean }>({ key, file: null, loading: !!key, error: false });
  const revision = useRef(0);
  useEffect(() => {
    let active = true;
    const version = revision.current;
    if (!key) return;
    void leggiFileBozza(key).then(files => {
      if (active && revision.current === version) setStored({ key, file: files[0] ?? null, loading: false, error: false });
    });
    return () => { active = false; };
  }, [key]);
  const setFile = (file: File | null) => {
    revision.current++;
    setStored({ key, file, loading: false, error: false });
    if (key) void salvaFileBozza(key, file ? [file] : []).catch(() => {
      setStored(previous => previous.key === key ? { ...previous, error: true } : previous);
    });
  };
  const current = stored.key === key;
  return { file: current ? stored.file : null, loading: !!key && (!current || stored.loading), error: current && stored.error, setFile };
}
