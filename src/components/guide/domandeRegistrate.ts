import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { LIMITE, normalizza, proposte, type EsitoRicerca } from "@/lib/guide/ricerca";

/** Il tempo di finire di scrivere e, se la ricerca è incerta, di far arrivare la scelta dell'AI. */
const ATTESA = 2500;

type Registrata = { id: string; domanda: string; esito: string; guide: string[]; aperta?: string; utile?: boolean };
let corrente: Registrata | undefined;

export function tipoEsito(e: EsitoRicerca) {
  if (e.tipo !== "nessuna" || !e.chiedi) return e.tipo;
  return e.chiedi === LIMITE ? "vietata" : "chiarire";
}

/** Serve solo a migliorare le guide: se non si riesce a salvare, chi cerca non deve accorgersene. */
async function salva(r: Registrata) {
  try {
    await supabase.rpc("guida_domanda_registra", {
      p_id: r.id, p_domanda: r.domanda, p_esito: r.esito, p_guide: r.guide, p_aperta: r.aperta, p_utile: r.utile,
    });
  } catch { /* si perde una statistica, non la ricerca */ }
}

function segna(domanda: string, esito: EsitoRicerca) {
  const prima = corrente ? normalizza(corrente.domanda) : "", adesso = normalizza(domanda);
  // Chi riprende a scrivere completa la stessa domanda: non ne nasce una seconda.
  const stessa = !!corrente && (adesso === prima || (!corrente.aperta && (adesso.startsWith(prima) || prima.startsWith(adesso))));
  const nuova: Registrata = {
    ...(stessa && corrente ? corrente : { id: crypto.randomUUID() }),
    domanda, esito: tipoEsito(esito), guide: proposte(esito).slice(0, 5).map(g => g.id),
  };
  if (corrente && JSON.stringify(corrente) === JSON.stringify(nuova)) return;
  corrente = nuova;
  void salva(nuova);
}

/** Che cosa si chiede alle guide e che cosa è uscito. Senza il nome di chi scrive; email e telefoni li copre il database. */
export function useDomandaRegistrata(esito: EsitoRicerca | undefined, domanda: string, attiva: boolean) {
  useEffect(() => {
    if (!attiva || !esito || normalizza(domanda).length < 3) return;
    const timer = setTimeout(() => segna(domanda, esito), ATTESA);
    return () => clearTimeout(timer);
  }, [esito, domanda, attiva]);
  return (guida: string) => {
    if (!attiva || !esito) return;
    segna(domanda, esito);
    if (!corrente || corrente.aperta === guida) return;
    corrente = { ...corrente, aperta: guida };
    void salva(corrente);
  };
}

/** Il giudizio vale per la domanda solo se la guida è una di quelle uscite, o quella aperta da lì. */
export function giudizioSullaDomanda(guida: string, utile: boolean) {
  if (!corrente || (corrente.aperta !== guida && !corrente.guide.includes(guida))) return;
  corrente = { ...corrente, aperta: guida, utile };
  void salva(corrente);
}

// Segnalazione esplicita, senza testo libero né un secondo voto sulla ricerca.
export async function segnalaPasso(guida: string, passo: number, id: string) {
  const { error } = await supabase.rpc("guida_domanda_registra", {
    p_id: id, p_domanda: `Passaggio poco chiaro ${passo} · guida ${guida}`,
    p_esito: "trovata", p_guide: [guida], p_aperta: guida,
  });
  if (error) throw error;
}
