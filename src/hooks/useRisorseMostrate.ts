/**
 * Persone, mezzi e squadre esterne di una giornata come vanno mostrati, compresi quelli usciti dagli elenchi (24/12/2026).
 *
 * Gli elenchi danno solo chi è attivo. Chi era già in giornata quando è stato disattivato spariva dalla scheda, ma
 * restava contato («Squadra · 2» e un nome solo) e fermava pubblicazione e copie senza che si potesse togliere.
 * Qui si legge come si chiama, così la scheda lo mostra per quello che è, col motivo in `fuoriElenco`.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { tipoErrore } from "@/lib/programmazione/errori";
import type { EsternoGiorno, Giornata, MezzoGiorno, PersonaGiorno } from "@/lib/programmazione/giornata";

export interface Risorse {
  personaDi: Map<string, PersonaGiorno>;
  mezzoDi: Map<string, MezzoGiorno>;
  esternoDi: Map<string, EsternoGiorno>;
}

interface Elenchi {
  /** C'è tutto il personale attivo, non solo gli operai del giorno. */
  completo: boolean;
  /** Le fonti che non rispondono, per nome. */
  fermi: string[];
  /** Può essere qualcuno appena aggiunto da un collega: prima di dire che non è più attivo si rileggono gli elenchi vecchi. */
  aggiorna?: () => Promise<unknown>;
}

const GRIGIO = "#94A3B8";

/** Un permesso che manca è una risposta («non lo può sapere»), una lettura caduta no: quella si rifà. */
function righe<T>(risposta: { data: T[] | null; error: unknown } | null): T[] {
  if (risposta?.error && tipoErrore(risposta.error) !== "permesso") throw risposta.error;
  return risposta?.data ?? [];
}

/** `uscito` lo dice la sua riga; se non si legge (il personale lo vede solo chi lo amministra) decide l'elenco. */
function motivo(uscito: boolean | undefined, elenco: "completo" | "parziale" | "fermo", testo: string): string {
  if (uscito ?? (elenco === "completo")) return testo;
  return uscito === undefined && elenco === "parziale" ? "non nel tuo elenco" : "da verificare";
}

export function useRisorseMostrate(companyId: string | null, giornata: Giornata | null, { personaDi, mezzoDi, esternoDi }: Risorse, { completo, fermi, aggiorna }: Elenchi): Risorse {
  const interventi = giornata?.interventi;
  const mancanti = useMemo(() => {
    const fuori = (ids: string[], elenco: Map<string, unknown>) => [...new Set(ids)].filter((id) => !elenco.has(id)).sort();
    const tutti = interventi ?? [];
    return {
      persone: fuori(tutti.flatMap((i) => i.persone), personaDi),
      mezzi: fuori(tutti.flatMap((i) => i.mezzi), mezzoDi),
      esterni: fuori(tutti.flatMap((i) => i.esterni ?? []), esternoDi),
    };
  }, [interventi, personaDi, mezzoDi, esternoDi]);

  const { data: letti } = useQuery({
    queryKey: ["programmazione", "fuori-elenco", companyId, mancanti],
    enabled: !!companyId && (mancanti.persone.length + mancanti.mezzi.length + mancanti.esterni.length) > 0,
    queryFn: async () => {
      const [persone, mezzi, esterni] = await Promise.all([
        mancanti.persone.length ? supabase.from("hr_profili").select("id, nome, cognome, attivo, colore_avatar, mansione").eq("company_id", companyId!).in("id", mancanti.persone) : null,
        mancanti.mezzi.length ? supabase.from("mezzi").select("id, nome, targa, classe, deleted_at").eq("company_id", companyId!).in("id", mancanti.mezzi) : null,
        mancanti.esterni.length ? supabase.from("external_teams").select("id, name, color, is_active").eq("company_id", companyId!).in("id", mancanti.esterni) : null,
        aggiorna?.(),
      ]);
      return { chiesti: [...mancanti.persone, ...mancanti.mezzi, ...mancanti.esterni], persone: righe(persone), mezzi: righe(mezzi), esterni: righe(esterni) };
    },
    // Togliendone uno cambia la chiave: gli altri tengono nome e motivo mentre si rilegge.
    placeholderData: (prima, letta) => letta?.queryKey[2] === companyId ? prima : undefined,
    staleTime: 5 * 60_000,
    retry: false,
    meta: { silent: true },
  });

  const personeFerme = fermi.includes("persone") || fermi.includes("elenco del personale");
  const mezziFermi = fermi.includes("mezzi"), esterniFermi = fermi.includes("subappaltatori");
  return useMemo(() => {
    const elenco = (id: string, fermo: boolean, tutti: boolean) => fermo || !letti?.chiesti.includes(id) ? "fermo" : tutti ? "completo" : "parziale";
    const persone = mancanti.persone.map((id): PersonaGiorno => {
      const r = letti?.persone.find((x) => x.id === id);
      return {
        id, nome: r?.nome ?? "Persona", cognome: r?.cognome ?? "", colore: r?.colore_avatar ?? GRIGIO, mansione: r?.mansione ?? null,
        operaio: true, ruolo: "operaio", squadraId: null, previstoOrderId: null, assenza: null,
        fuoriElenco: motivo(r && r.attivo === false, elenco(id, personeFerme, completo), "non più attivo"),
      };
    });
    const mezzi = mancanti.mezzi.map((id): MezzoGiorno => {
      const r = letti?.mezzi.find((x) => x.id === id);
      return {
        id, nome: r?.nome ?? "Mezzo", targa: r?.targa ?? null, orderId: null, attrezzatura: r?.classe === "attrezzatura",
        // Con l'elenco vuoto non si sa: può essere che questa persona i mezzi non li veda affatto.
        fuoriElenco: motivo(r && !!r.deleted_at, elenco(id, mezziFermi, mezzoDi.size > 0), "non più in uso"),
      };
    });
    const esterni = mancanti.esterni.map((id): EsternoGiorno => {
      const r = letti?.esterni.find((x) => x.id === id);
      return { id, nome: r?.name ?? "Squadra esterna", colore: r?.color ?? GRIGIO, telefono: null, fuoriElenco: motivo(r && r.is_active === false, elenco(id, esterniFermi, true), "non più attiva") };
    });
    const unisci = <T extends { id: string }>(noti: Map<string, T>, altri: T[]) => altri.length ? new Map([...noti, ...altri.map((x) => [x.id, x] as const)]) : noti;
    return { personaDi: unisci(personaDi, persone), mezzoDi: unisci(mezzoDi, mezzi), esternoDi: unisci(esternoDi, esterni) };
  }, [letti, mancanti, personaDi, mezzoDi, esternoDi, completo, personeFerme, mezziFermi, esterniFermi]);
}
