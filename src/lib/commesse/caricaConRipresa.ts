import { supabase } from "@/integrations/supabase/client";
import { caricaAPezzi, PEZZO, PezziRifiutati } from "@/lib/caricamenti/aPezzi";
import { tornaLaRete } from "@/lib/caricamenti/rete";
import { caricaAllegatoConProgresso, oggettoGiaCaricato } from "@/lib/commesse/caricaAllegatoConProgresso";

const TENTATIVI = 3;

async function intestazioni() {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session) throw new PezziRifiutati("Sessione assente");
  return { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${session.access_token}` };
}

/**
 * Se il dispositivo perde la rete a metà, aspetta che torni e riprende da solo, sullo stesso percorso: sopra i 6 MB dal
 * punto in cui era arrivato, sotto da capo. Ogni altro errore (permessi, server) passa a chi chiama, che offre «Riprova».
 */
export async function caricaConRipresa(bucket: string, percorso: string, file: File, opzioni: {
  progresso: (percentuale: number) => void; inAttesaDiRete?: () => void; segnale?: AbortSignal;
}) {
  let forseArrivato = false;
  if (file.size > PEZZO) {
    try {
      return await caricaAPezzi({ base: import.meta.env.VITE_SUPABASE_URL.replace(/\/$/, ""), bucket, percorso, file, intestazioni, ...opzioni });
    } catch (errore) {
      // Rifiutato a pezzi (file già presente, permessi, servizio spento): decide l'invio normale.
      if (!(errore instanceof PezziRifiutati)) throw errore;
      forseArrivato = errore.forseArrivato;
    }
  }
  for (let tentativo = 1; ; tentativo++) {
    try {
      return await caricaAllegatoConProgresso(bucket, percorso, file, opzioni.progresso, opzioni.segnale);
    } catch (errore) {
      // Il giro prima può essere arrivato in fondo senza che ne tornasse la risposta.
      if ((tentativo > 1 || forseArrivato) && oggettoGiaCaricato(errore)) return;
      if (opzioni.segnale?.aborted || navigator.onLine || tentativo >= TENTATIVI) throw errore;
      opzioni.inAttesaDiRete?.();
      if (!(await tornaLaRete(opzioni.segnale))) throw errore;
    }
  }
}
