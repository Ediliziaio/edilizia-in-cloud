import { useRef, useState } from "react";
import { useBeforeUnload } from "./useBeforeUnload";
import { vuoto } from "@/lib/custom-fields/anagrafica";
import { serializeFieldValue, validateFieldValue } from "@/lib/custom-fields/values";

type Campo = { id: string; name: string; field_type: string; is_required?: boolean | null };
type Bozza = { chiave: string; valori: Record<string, string>; errore?: string };

export function useBozzaCampiContatto(chiave: string, campi: Campo[], letti: Map<string, unknown>) {
  const [bozza, setBozza] = useState<Bozza>({ chiave, valori: {} });
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  if (bozza.chiave !== chiave) setBozza({ chiave, valori: {} });
  const modifiche = Object.entries(bozza.valori);
  useBeforeUnload(modifiche.length > 0);

  function cambia(id: string, valore: unknown) {
    if (lock.current) return;
    setBozza(prev => {
      const valori = { ...prev.valori };
      const testo = serializeFieldValue(valore);
      if (testo === serializeFieldValue(letti.get(id))) delete valori[id];
      else valori[id] = testo;
      return { chiave, valori };
    });
  }

  async function salva(scrivi: (righe: { field_id: string; value: string }[]) => Promise<void>) {
    if (lock.current || !modifiche.length) return;
    for (const [id, valore] of modifiche) {
      const campo = campi.find(c => c.id === id);
      if (!campo || campo.field_type === "file") {
        setBozza({ ...bozza, errore: "Un campo è cambiato. Controlla la scheda prima di salvare." });
        return;
      }
      const problema = campo.is_required && vuoto(valore) ? "Compila questo campo." : validateFieldValue(campo.field_type, valore);
      if (problema) {
        setBozza({ ...bozza, errore: campo.name + " — " + problema });
        return;
      }
    }
    lock.current = true;
    setPending(true);
    try {
      await scrivi(modifiche.map(([field_id, value]) => ({ field_id, value })));
      setBozza(prev => prev === bozza ? { chiave, valori: {} } : prev);
    } catch {
      setBozza(prev => prev === bozza ? { ...prev, errore: "Salvataggio non confermato. Le modifiche restano qui. Riprova." } : prev);
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return {
    cambia, salva, pending, errore: bozza.errore, totale: modifiche.length,
    valore: (id: string) => bozza.valori[id] ?? letti.get(id) ?? "",
    annulla: () => { if (!lock.current) setBozza({ chiave, valori: {} }); },
  };
}
