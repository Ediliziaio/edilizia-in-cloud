import { caricaAllegatoConProgresso, oggettoGiaCaricato } from "@/lib/commesse/caricaAllegatoConProgresso";

const TENTATIVI = 3;
const ATTESA_RETE_MS = 120_000;

function tornaLaRete(segnale?: AbortSignal) {
  return new Promise<boolean>((resolve) => {
    const fine = (tornata: boolean) => {
      clearTimeout(limite);
      window.removeEventListener("online", online);
      segnale?.removeEventListener("abort", ferma);
      resolve(tornata);
    };
    const online = () => fine(true);
    const ferma = () => fine(false);
    const limite = setTimeout(ferma, ATTESA_RETE_MS);
    window.addEventListener("online", online);
    segnale?.addEventListener("abort", ferma);
    if (segnale?.aborted) ferma();
    else if (navigator.onLine) online();
  });
}

/**
 * Se il dispositivo perde la rete a metà, aspetta che torni e rifà da solo l'invio, sullo stesso percorso.
 * Ogni altro errore (permessi, server, rete instabile ma presente) passa subito a chi chiama, che offre «Riprova».
 */
export async function caricaConRipresa(bucket: string, percorso: string, file: File, opzioni: {
  progresso: (percentuale: number) => void; inAttesaDiRete?: () => void; segnale?: AbortSignal;
}) {
  for (let tentativo = 1; ; tentativo++) {
    try {
      return await caricaAllegatoConProgresso(bucket, percorso, file, opzioni.progresso, opzioni.segnale);
    } catch (errore) {
      // Il giro prima può essere arrivato in fondo senza che ne tornasse la risposta.
      if (tentativo > 1 && oggettoGiaCaricato(errore)) return;
      if (opzioni.segnale?.aborted || navigator.onLine || tentativo >= TENTATIVI) throw errore;
      opzioni.inAttesaDiRete?.();
      if (!(await tornaLaRete(opzioni.segnale))) throw errore;
    }
  }
}
