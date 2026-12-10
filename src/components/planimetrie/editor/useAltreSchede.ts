import { useEffect, useRef, useState } from "react";

/** Presenza locale e versione scritta. Il confronto atomico in archivio copre anche browser diversi. */
export function useAltreSchede(companyId: string, id: string | undefined, versione: React.MutableRefObject<number | undefined>, conflitto: () => void) {
  const [altraScheda, setAltraScheda] = useState(false);
  const inviaVersione = useRef<(() => void) | undefined>(undefined);
  const avvisa = useRef(conflitto);
  useEffect(() => { avvisa.current = conflitto; }, [conflitto]);
  useEffect(() => {
    if (!id || typeof BroadcastChannel === "undefined") return;
    const bc = new BroadcastChannel("planimetria-editor:" + companyId + ":" + id);
    const scheda = crypto.randomUUID();
    const presenti = new Map<string, number>();
    const invia = (tipo: string) => bc.postMessage({ tipo, scheda, versione: versione.current });
    inviaVersione.current = () => invia("salvata");
    bc.onmessage = ({ data }) => {
      if (!data || typeof data.scheda !== "string" || data.scheda === scheda) return;
      if (data.tipo === "uscita") presenti.delete(data.scheda);
      else {
        presenti.set(data.scheda, Date.now());
        if (data.tipo === "aperta") invia("presente");
        if (Number.isSafeInteger(data.versione) && data.versione > (versione.current ?? 0)) avvisa.current();
      }
      setAltraScheda(presenti.size > 0);
    };
    invia("aperta");
    const battito = window.setInterval(() => {
      for (const [k, t] of presenti) if (Date.now() - t > 180000) presenti.delete(k);
      setAltraScheda(presenti.size > 0);
      invia("presente");
    }, 30000);
    const esci = () => invia("uscita");
    const rientra = () => invia("aperta");
    window.addEventListener("pagehide", esci);
    window.addEventListener("pageshow", rientra);
    return () => {
      window.clearInterval(battito);
      window.removeEventListener("pagehide", esci);
      window.removeEventListener("pageshow", rientra);
      esci();
      bc.close();
      inviaVersione.current = undefined;
    };
  }, [companyId, id, versione]);
  return { altraScheda, pubblica: () => inviaVersione.current?.() };
}
