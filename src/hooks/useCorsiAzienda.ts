import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { deletePortalCourse, listPortalCourses, savePortalCourse } from "@/lib/portalLearningApi";
import { perSalvataggio, type Corso } from "@/lib/formazione/corsi";

/** Quanto si aspetta dopo l'ultima lettera prima di salvare. */
const PAUSA = 600;
/** Oltre questo tempo il salvataggio si dà per fallito e si può riprovare. */
const MASSIMO = 15_000;

export type StatoSalvataggio = "salvato" | "salvo" | "errore";

interface InCoda {
  corso: Corso;
  timer: ReturnType<typeof setTimeout> | null;
  /** Il salvataggio che sta girando adesso, se c'è. */
  lavoro: Promise<void> | null;
}

/** I corsi dati da Edilizia in Cloud sono in sola lettura, e possono avere lo stesso codice di uno dell'azienda. */
const suo = (corso: Corso) => corso.sourceType !== "platform";

function entroIlMassimo<T>(lavoro: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limite = new Promise<never>((_, no) => {
    timer = setTimeout(() => no(new Error("tempo_scaduto")), MASSIMO);
  });
  return Promise.race([lavoro, limite]).finally(() => clearTimeout(timer));
}

/**
 * I corsi dell'azienda e il loro salvataggio.
 *
 * Le modifiche si salvano da sole. Ogni corso ha la sua coda: prima ce n'era una sola per tutti, e toccare un secondo
 * corso entro un terzo di secondo buttava via la modifica al primo. Uscendo dalla pagina quello che manca parte subito:
 * prima il conto alla rovescia si fermava e l'ultima modifica andava persa.
 */
export function useCorsiAzienda(companyId: string) {
  const t = useT();
  const qc = useQueryClient();
  const uscita = useRef(false);
  const chiave = useMemo(() => ["corsi-azienda", companyId] as const, [companyId]);
  const query = useQuery({
    queryKey: chiave,
    queryFn: () => listPortalCourses(companyId),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const coda = useRef(new Map<string, InCoda>());
  const [aperti, setAperti] = useState<Record<string, { corso: Corso; errore: boolean }>>({});

  const inElenco = useCallback((corso: Corso) => {
    qc.setQueryData<Corso[]>(chiave, (prima = []) =>
      prima.some((c) => c.id === corso.id && suo(c)) ? prima.map((c) => (c.id === corso.id && suo(c) ? corso : c)) : [corso, ...prima]);
    void qc.invalidateQueries({ queryKey: ["formazione-courses", companyId] });
  }, [qc, chiave, companyId]);

  const invia = useCallback(async (id: string) => {
    for (;;) {
      const voce = coda.current.get(id);
      if (!voce || voce.lavoro) return;
      if (voce.timer) clearTimeout(voce.timer);
      voce.timer = null;
      const inviato = voce.corso;
      try {
        voce.lavoro = savePortalCourse(companyId, perSalvataggio(inviato));
        await entroIlMassimo(voce.lavoro);
      } catch {
        voce.lavoro = null;
        setAperti((prima) => ({ ...prima, [id]: { corso: voce.corso, errore: true } }));
        if (uscita.current) toast.error(t("L'ultima modifica a «{title}» non è stata salvata.", { title: voce.corso.title }));
        return;
      }
      voce.lavoro = null;
      inElenco(inviato);
      if (voce.corso === inviato) {
        coda.current.delete(id);
        setAperti((prima) => Object.fromEntries(Object.entries(prima).filter(([altro]) => altro !== id)));
        return;
      }
      // Mentre partiva si è scritto altro: si salva anche quello.
    }
  }, [companyId, inElenco, t]);

  /** `cambia` riceve il corso com'è adesso: un file che finisce di caricarsi non riporta indietro il titolo scritto intanto. */
  const modifica = useCallback((id: string, cambia: (corso: Corso) => Corso) => {
    const attuale = coda.current.get(id)?.corso ?? qc.getQueryData<Corso[]>(chiave)?.find((c) => c.id === id && suo(c));
    if (!attuale) return;
    const corso = cambia(attuale);
    if (corso === attuale) return;
    const voce = coda.current.get(id) ?? { corso, timer: null, lavoro: null };
    if (voce.timer) clearTimeout(voce.timer);
    voce.corso = corso;
    voce.timer = setTimeout(() => { void invia(id); }, PAUSA);
    coda.current.set(id, voce);
    setAperti((prima) => ({ ...prima, [id]: { corso, errore: false } }));
  }, [invia, qc, chiave]);

  const salvaTutto = useCallback(() => {
    for (const id of coda.current.keys()) void invia(id);
  }, [invia]);

  useEffect(() => {
    const via = () => { if (document.visibilityState === "hidden") salvaTutto(); };
    document.addEventListener("visibilitychange", via);
    uscita.current = false;
    return () => {
      document.removeEventListener("visibilitychange", via);
      uscita.current = true;
      salvaTutto();
    };
  }, [salvaTutto]);

  const corsi = useMemo(() => (query.data ?? []).map((c) => (suo(c) && aperti[c.id]?.corso) || c), [query.data, aperti]);

  const crea = async (corso: Corso) => {
    await entroIlMassimo(savePortalCourse(companyId, perSalvataggio(corso)));
    inElenco(corso);
  };

  const elimina = async (id: string) => {
    // Un salvataggio ancora in viaggio ricreerebbe il corso appena eliminato: prima si ferma la coda e lo si aspetta.
    const voce = coda.current.get(id);
    if (voce?.timer) clearTimeout(voce.timer);
    coda.current.delete(id);
    await voce?.lavoro?.catch(() => { /* fallito o no, qui basta che sia finito */ });
    await entroIlMassimo(deletePortalCourse(companyId, id));
    qc.setQueryData<Corso[]>(chiave, (prima = []) => prima.filter((c) => c.id !== id || !suo(c)));
    void qc.invalidateQueries({ queryKey: ["portal-all-enrollments", companyId] });
    void qc.invalidateQueries({ queryKey: ["formazione-courses", companyId] });
  };

  const stato = (id: string): StatoSalvataggio => (!aperti[id] ? "salvato" : aperti[id].errore ? "errore" : "salvo");

  return { query, corsi, stato, modifica, salva: invia, crea, elimina };
}
