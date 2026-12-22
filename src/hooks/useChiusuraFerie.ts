import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import type { ConfigurazioneContratto } from "@/hooks/useContrattiPersonale";
import { useHrAssenzePeriodo } from "@/hooks/useHrAssenze";
import { useHrFestivita } from "@/hooks/useHrFestivita";
import { oggiRoma } from "@/hooks/useOperai";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { assertNoOverlappingRequest, dopoDecisione, updateRichiestaStatoRpc, useRichieste, type RichiestaWithProfilo } from "@/hooks/useRichieste";
import { supabase } from "@/integrations/supabase/client";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { notaChiusura, type DatiChiusura } from "@/lib/personale/chiusuraFerie";
import type { Holiday } from "@/lib/personale/calendarioLavorativo";
import { readAllPages } from "@/lib/personale/readAllPages";
import { inFila } from "@/lib/personale/registraInsieme";
import { leggiRegistroPersonale } from "@/lib/personale/registroApi";
import type { RigaRegistro } from "@/lib/personale/registroEdile";

/** Tutto quello che serve per sapere a chi una chiusura può scalare le ferie. */
export function useDatiChiusura(dal: string, al: string) {
  const companyId = useEffectiveCompanyId();
  const oggi = oggiRoma();
  const profili = useAllHrProfili(), richieste = useRichieste(), festivita = useHrFestivita(), assenze = useHrAssenzePeriodo(companyId, dal, al);
  const lavorato = useQuery({
    queryKey: ["hr-giornate", companyId, "chiusura", dal, al], enabled: !!companyId && dal <= oggi, staleTime: 30_000,
    queryFn: ({ signal }) => readAllPages<{ profilo_id: string }>((da, a) => supabase.from("hr_giornate").select("profilo_id").eq("company_id", companyId!)
      .gte("data", dal).lte("data", al).gt("ore_lavorate", 0).order("id").range(da, a).abortSignal(signal)),
  });
  // Il registro si legge solo per chi ha il saldo a ore: agli altri basta la scheda, e non servono cinquanta letture.
  const aOre = useQuery({
    queryKey: ["hr-registro-personale", companyId, "chiusura"], enabled: !!companyId, staleTime: 30_000, retry: false,
    queryFn: async ({ signal }) => {
      const aperture = await readAllPages<{ profilo_id: string }>((da, a) => supabase.from("hr_personale_registro" as never).select("profilo_id").eq("company_id", companyId!)
        .eq("tipo", "movimento").eq("dati->>causale", "ferie").eq("dati->>tipo", "saldo_iniziale").order("id").range(da, a).abortSignal(signal) as never);
      const ids = [...new Set(aperture.map((r) => r.profilo_id))], fila = inFila(4);
      if (!ids.length) return { registri: {} as Record<string, RigaRegistro[]>, contratti: [] as ConfigurazioneContratto[] };
      const [contratti, ...registri] = await Promise.all([
        readAllPages<ConfigurazioneContratto>((da, a) => supabase.from("hr_contratti_configurati" as never).select("*").eq("company_id", companyId!).order("id").range(da, a).abortSignal(signal) as never),
        ...ids.map((id) => fila(async () => [id, await leggiRegistroPersonale(companyId!, id, false, signal)] as const)),
      ]);
      return { registri: Object.fromEntries(registri), contratti };
    },
  });
  const letture = [profili, richieste, festivita, assenze, lavorato, aOre];
  const pronti = !!companyId && letture.every((q) => q.isSuccess || (q === lavorato && dal > oggi));
  const dati: Omit<DatiChiusura, "nome"> | null = !pronti ? null : {
    dal, al, oggi, profili: profili.data!, richieste: richieste.data!, assenze: assenze.data!, festivita: festivita.data!,
    lavorato: new Set(lavorato.data?.map((r) => r.profilo_id)), ...aOre.data!,
  };
  return { dati, isError: letture.some((q) => q.isError), rileggi: () => letture.filter((q) => q.isError).forEach((q) => void q.refetch()) };
}

/** Una persona alla volta: se una non passa le altre restano fatte, e di quella si sa il motivo. */
function useUnaAllaVolta<T>(lavoro: (companyId: string, voce: T) => Promise<void>, chi: (voce: T) => string, ripiego: string) {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  const [fatte, setFatte] = useState(0);
  const mutazione = useMutation({
    mutationFn: async ({ voci, prima }: { voci: readonly T[]; prima?: (companyId: string) => Promise<void> }) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      const errori: Record<string, string> = {};
      setFatte(0);
      await prima?.(companyId);
      for (const v of voci) {
        try { await lavoro(companyId, v); } catch (e) { errori[chi(v)] = messaggioErrore(e, ripiego); }
        setFatte((n) => n + 1);
      }
      return { riuscite: voci.length - Object.keys(errori).length, errori };
    },
    onSettled: async () => {
      dopoDecisione(qc);
      // Si aspetta l'elenco nuovo: chi è già stato fatto non deve restare da scegliere.
      await Promise.all([["hr-festivita", companyId], ["hr-richieste"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
    },
  });
  return { ...mutazione, fatte };
}

async function decidi(id: string, stato: "approvata" | "revocata", nota: string | null) {
  if (!await updateRichiestaStatoRpc({ id, stato, noteRisposta: nota ?? undefined })) throw new Error("Le ferie non si possono aggiornare adesso. Nessun saldo è cambiato.");
}

export const useScalaFerie = ({ dal, al, nome }: { dal: string; al: string; nome: string }) => useUnaAllaVolta<string>(async (companyId, profiloId) => {
  await assertNoOverlappingRequest({ companyId, profiloId, tipo: "ferie", dataInizio: dal, dataFine: al, stati: ["in_attesa", "approvata"] });
  const id = crypto.randomUUID();
  // Nasce spenta e va in attesa subito dopo: se nascesse in attesa, a ogni amministratore arriverebbe un avviso «Nuova richiesta» per ogni persona.
  const { error } = await supabase.from("hr_richieste").insert({ id, company_id: companyId, profilo_id: profiloId, tipo: "ferie", data_inizio: dal, data_fine: al, motivo: nome, stato: "annullata" });
  if (error) throw error;
  try {
    const { error: attesa } = await supabase.from("hr_richieste").update({ stato: "in_attesa" }).eq("id", id).eq("company_id", companyId).eq("stato", "annullata");
    if (attesa) throw attesa;
    await decidi(id, "approvata", notaChiusura(nome));
  } catch (e) {
    // Solo se non è stata decisa: se l'approvazione è passata e si è persa la risposta, le ferie scalate restano scritte.
    await supabase.from("hr_richieste").delete().eq("id", id).eq("company_id", companyId).in("stato", ["annullata", "in_attesa"]);
    throw e;
  }
}, (id) => id, "Ferie non registrate. Riprova.");

export const useRestituisciFerie = () => useUnaAllaVolta<RichiestaWithProfilo>((_, r) => decidi(r.id, "revocata", r.note_risposta), (r) => r.id, "Ferie non restituite. Riprova.");

/** Aggiunge al calendario le feste nazionali che cadono nella chiusura, prima di contare le ferie. */
export const aggiungiFeste = (feste: readonly Holiday[]) => async (companyId: string) => {
  for (const anno of new Set(feste.map((f) => Number(f.data.slice(0, 4))))) {
    const { error } = await supabase.rpc("hr_importa_festivita" as never, { p_company: companyId, p_anno: anno, p_festivita: feste.filter((f) => f.data.startsWith(`${anno}-`)) } as never);
    if (error) throw error;
  }
};
