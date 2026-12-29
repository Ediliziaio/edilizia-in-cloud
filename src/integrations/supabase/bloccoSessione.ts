import { navigatorLock } from "@supabase/supabase-js";

/**
 * Il lucchetto della sessione fra le schede aperte (30/12/2026).
 *
 * Supabase fa passare una scheda alla volta: chi legge o rinnova la sessione prende un Web Lock comune. Se quella
 * scheda si ferma mentre lo tiene (sospesa dal browser o dal telefono, ferma su una finestra di conferma o di stampa)
 * non lo lascia più, e supabase-js 2.106 non passa un tempo massimo: tutte le altre restano sul caricamento per sempre.
 *
 * Qui chi aspetta da un po' chiede «ci sei?» a chi tiene il lucchetto:
 *  - risponde: sta lavorando (un rinnovo con rete lenta), si continua ad aspettare. Mai due rinnovi insieme;
 *  - non risponde: è ferma. Il lucchetto si toglie e chi era in coda passa, uno alla volta e in ordine.
 * Quando la scheda ferma riparte, `rinnovoUnico` le impedisce di riportare indietro la sessione.
 */
export const TEMPI_BLOCCO = {
  /** Prima domanda: un passaggio normale dura millesimi di secondo. */
  attesaMs: 4_000,
  /** Quanto si aspetta la risposta. Il messaggio arriva anche alle schede in secondo piano. */
  rispostaMs: 3_000,
  /** Oltre, si toglie comunque: nessuna operazione dura tanto (rinnovo: 30 s di tentativi, ultima richiesta 25 s). */
  massimoMs: 75_000,
};

type Tempi = typeof TEMPI_BLOCCO;
type Messaggio = { tipo: "ci-sei" | "ci-sono"; blocco: string; domanda: string };

const pausa = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

export function creaBloccoSessione(tempi: Tempi = TEMPI_BLOCCO) {
  const miei = new Map<string, number>();
  const sorveglianze = new Set<string>();
  const inAttesa = new Map<string, number>();
  const risposte = new Map<string, () => void>();
  let canale: BroadcastChannel | null = null;

  function apriCanale(): BroadcastChannel | null {
    if (canale || typeof BroadcastChannel === "undefined") return canale;
    canale = new BroadcastChannel("eic-blocco-sessione");
    canale.addEventListener("message", ({ data }: MessageEvent<Messaggio>) => {
      if (data?.tipo === "ci-sono") risposte.get(data.domanda)?.();
      else if (data?.tipo === "ci-sei" && miei.get(data.blocco)) {
        canale?.postMessage({ ...data, tipo: "ci-sono" } satisfies Messaggio);
      }
    });
    return canale;
  }

  async function risponde(blocco: string): Promise<boolean> {
    const c = apriCanale();
    if (!c) return false;
    const domanda = `${Date.now()}-${Math.random()}`;
    try {
      return await new Promise<boolean>((esito) => {
        const scade = setTimeout(() => esito(false), tempi.rispostaMs);
        risposte.set(domanda, () => { clearTimeout(scade); esito(true); });
        c.postMessage({ tipo: "ci-sei", blocco, domanda } satisfies Messaggio);
      });
    } finally {
      risposte.delete(domanda);
    }
  }

  const chiLoTiene = async (blocco: string) =>
    (await navigator.locks.query()).held?.find((l) => l.name === blocco)?.clientId ?? null;

  /** Una scheda alla volta decide, e solo se a tenerlo è ancora la stessa di prima: non si toglie a chi è appena passato. */
  async function togli(blocco: string, fermo: string, comunque: boolean): Promise<void> {
    const libera = async () => {
      if (await chiLoTiene(blocco) !== fermo) return;
      // Preso e lasciato subito: chi aspetta resta in coda, al suo posto.
      await navigator.locks.request(blocco, { steal: true }, (): void => undefined).catch((): void => undefined);
    };
    await navigator.locks.request(`${blocco}:sblocco`, { ifAvailable: true }, async (mio) => {
      if (mio || comunque) await libera();
    });
  }

  /** Una sola sorveglianza per scheda, finché qui c'è qualcuno in coda. */
  async function sorveglia(blocco: string): Promise<void> {
    if (sorveglianze.has(blocco)) return;
    sorveglianze.add(blocco);
    let fermo: string | null = null;
    let da = Date.now();
    try {
      for (;;) {
        await pausa(tempi.attesaMs);
        if (!inAttesa.get(blocco)) return;
        const tiene = await chiLoTiene(blocco);
        if (!tiene || tiene !== fermo) {
          // È passato qualcuno: il conto riparte.
          fermo = tiene;
          da = Date.now();
          if (!tiene) continue;
        }
        const troppo = Date.now() - da > tempi.massimoMs;
        if (!troppo && (miei.get(blocco) || await risponde(blocco))) continue;
        if (inAttesa.get(blocco)) await togli(blocco, tiene, troppo);
      }
    } catch {
      // `locks.query` negato: si resta al comportamento di prima.
    } finally {
      sorveglianze.delete(blocco);
    }
  }

  return async function bloccoSessione<R>(nome: string, attesa: number, lavoro: () => Promise<R>): Promise<R> {
    if (typeof navigator === "undefined" || !navigator.locks) return lavoro();
    apriCanale();
    let inCorso: Promise<R> | undefined;
    const lavora = async () => {
      miei.set(nome, (miei.get(nome) ?? 0) + 1);
      try {
        inCorso = lavoro();
        return await inCorso;
      } finally {
        miei.set(nome, (miei.get(nome) ?? 1) - 1);
      }
    };
    // Il controllo periodico del rinnovo non aspetta mai: se è occupato riprova da solo al giro dopo.
    if (attesa === 0) return navigatorLock(nome, 0, lavora);

    inAttesa.set(nome, (inAttesa.get(nome) ?? 0) + 1);
    let fuori = false;
    const esci = () => {
      if (fuori) return;
      fuori = true;
      inAttesa.set(nome, (inAttesa.get(nome) ?? 1) - 1);
    };
    void sorveglia(nome);
    try {
      return await navigator.locks.request(nome, { mode: "exclusive" }, () => { esci(); return lavora(); }) as R;
    } catch (errore) {
      // Tolto a noi, che eravamo fermi: il lavoro continua e chi l'ha chiesto ne riceve l'esito.
      if (inCorso && (errore as { name?: string } | null)?.name === "AbortError") return await inCorso;
      throw errore;
    } finally {
      esci();
    }
  };
}

export const bloccoSessione = creaBloccoSessione();
