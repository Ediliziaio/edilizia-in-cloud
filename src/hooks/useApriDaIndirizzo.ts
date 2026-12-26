/**
 * Il «+» della barra in basso porta alla pagina giusta e le dice cosa aprire (`?nuova=1`, `?arrivo=1`, `?scrivi=1`). Si apre
 * una volta sola e l'indirizzo torna pulito: tornando indietro o ricaricando non deve riaprirsi da sé.
 */
import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";

export function useApriDaIndirizzo(chiave: string, pronto: boolean, apri: () => void) {
  const [parametri, cambia] = useSearchParams();
  const chiesto = parametri.get(chiave) === "1";
  const ultima = useRef(apri);
  useEffect(() => { ultima.current = apri; });
  useEffect(() => {
    if (!chiesto || !pronto) return;
    // Fuori dal disegno della pagina: chi apre può voler mettere subito il cursore nel campo.
    const attesa = setTimeout(() => {
      cambia((prima) => { const p = new URLSearchParams(prima); p.delete(chiave); return p; }, { replace: true });
      ultima.current();
    });
    return () => clearTimeout(attesa);
  }, [chiave, chiesto, pronto, cambia]);
}
