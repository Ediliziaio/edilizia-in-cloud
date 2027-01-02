import { useMetricheGuide } from "./statisticheGuide";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { LIMITE, normalizza, proposte, type EsitoRicerca } from "@/lib/guide/ricerca";

/** Il tempo di finire di scrivere e, se la ricerca è incerta, di far arrivare la scelta dell'AI. */
const ATTESA = 2500;

type Registrata = { id: string; domanda: string; esito: string; guide: string[]; aperta?: string; utile?: boolean };
// La domanda dura quanto la sessione dei conteggi. Spegnerli invalida anche gli invii pendenti.
const senzaContesto = {};
const domande = new WeakMap<object, Registrata>();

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

function segna(domanda: string, esito: EsitoRicerca, sessione: object) {
  const corrente = domande.get(sessione);
  const prima = corrente ? normalizza(corrente.domanda) : "", adesso = normalizza(domanda);
  // Chi riprende a scrivere completa la stessa domanda: non ne nasce una seconda.
  const stessa = !!corrente && (adesso === prima || (!corrente.aperta && (adesso.startsWith(prima) || prima.startsWith(adesso))));
  const nuova: Registrata = {
    ...(stessa && corrente ? corrente : { id: crypto.randomUUID() }),
    domanda, esito: tipoEsito(esito), guide: proposte(esito).slice(0, 5).map(g => g.id),
  };
  if (corrente && JSON.stringify(corrente) === JSON.stringify(nuova)) return;
  domande.set(sessione, nuova);
  void salva(nuova);
}

/** Che cosa si chiede alle guide e che cosa è uscito. Senza il nome di chi scrive; email e telefoni li copre il database. */
export function useDomandaRegistrata(esito: EsitoRicerca | undefined, domanda: string, attiva: boolean) {
  const metriche = useMetricheGuide();
  const sessione = metriche?.sessione() ?? senzaContesto;
  useEffect(() => {
    if (!attiva || !esito || normalizza(domanda).length < 3) return;
    const timer = setTimeout(() => {
      if (!metriche || (metriche.leggi().attivo && metriche.sessione() === sessione)) segna(domanda, esito, sessione);
    }, ATTESA);
    return () => clearTimeout(timer);
  }, [esito, domanda, attiva, metriche, sessione]);
  return (guida: string) => {
    if (!attiva || !esito || (metriche && (!metriche.leggi().attivo || metriche.sessione() !== sessione))) return;
    segna(domanda, esito, sessione);
    const corrente = domande.get(sessione);
    if (!corrente || corrente.aperta === guida) return;
    const nuova = { ...corrente, aperta: guida };
    domande.set(sessione, nuova);
    void salva(nuova);
  };
}

/** Il giudizio vale solo per una guida proposta o aperta nella stessa sessione. */
export function giudizioSullaDomanda(guida: string, utile: boolean, sessione: object = senzaContesto) {
  const corrente = domande.get(sessione);
  if (!corrente || (corrente.aperta !== guida && !corrente.guide.includes(guida))) return;
  const nuova = { ...corrente, aperta: guida, utile };
  domande.set(sessione, nuova);
  void salva(nuova);
}

// Segnalazione esplicita, senza testo libero né un secondo voto sulla ricerca.
export async function segnalaPasso(guida: string, passo: number, id: string) {
  const { error } = await supabase.rpc("guida_domanda_registra", {
    p_id: id, p_domanda: `Passaggio poco chiaro ${passo} · guida ${guida}`,
    p_esito: "trovata", p_guide: [guida], p_aperta: guida,
  });
  if (error) throw error;
}
