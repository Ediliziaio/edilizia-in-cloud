/** Le letture di «Da sistemare» (Sicurezza cantiere). Ognuna dice da sé se è fallita: un elenco non letto non è un elenco vuoto. */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SicurezzaEvento } from "@/integrations/supabase/appDatabase";
import { useHrScadenzeAzienda } from "@/hooks/useHrDocumenti";
import { useFigureSicurezza, usePosElenco } from "@/hooks/usePos";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { eGenerale } from "@/lib/orders/generali/gerarchiaScelta";
import { readAllPages } from "@/lib/personale/readAllPages";
import { commessaFinita, fasiCheChiudono } from "@/lib/programmazione/lavoriAperti";
import { vociDaSistemare, type CommessaSicurezza, type ScadenzaSicurezzaAzienda } from "@/lib/sicurezza/daSistemare";
import { oggiRoma } from "../../supabase/functions/_shared/posData";

// La vista delle scadenze non è nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
type RigaCommessa = CommessaSicurezza & { status: string | null; current_status_id: string | null; fulfillment_status: string | null; workflow_kind: string | null };
const COLONNE = "id, order_code, description, work_start_date, assigned_to, status, current_status_id, fulfillment_status, workflow_kind";

export function useSicurezzaDaSistemare(companyId: string | undefined, vedePersone: boolean) {
  const t = useT();
  const oggi = oggiRoma();
  const attivo = !!companyId;
  const pos = usePosElenco();
  const figure = useFigureSicurezza();
  const attestati = useHrScadenzeAzienda(vedePersone);
  const eventi = useQuery({
    // Sotto la chiave del registro: chi prende in carico o chiude una segnalazione aggiorna anche qui.
    queryKey: ["sicurezza-eventi", companyId, "aperti"], enabled: attivo,
    queryFn: async () => {
      const { data, error } = await supabase.from("sicurezza_eventi").select("*").eq("company_id", companyId!).neq("stato", "chiusa").order("accaduto_il").limit(500);
      if (error) throw error;
      return (data ?? []) as SicurezzaEvento[];
    },
  });
  const scadenze = useQuery({
    queryKey: ["sicurezza-scadenze-azienda", companyId], enabled: attivo, refetchOnMount: "always",
    queryFn: async () => await readAllPages((from, to) => db.from("sicurezza_scadenze")
      .select("origine, riferimento_id, tipo, titolo, subappaltatore, data_scadenza, giorni_mancanti, stato, order_id")
      .eq("company_id", companyId!).order("data_scadenza").order("riferimento_id").range(from, to)) as unknown as ScadenzaSicurezzaAzienda[],
  });
  const cantieri = useQuery({
    queryKey: ["sicurezza-cantieri-iniziati", companyId, oggi], enabled: attivo, staleTime: 60_000,
    queryFn: async () => {
      const [fasi, commesse, esterni] = await Promise.all([
        supabase.from("order_statuses").select("id, position, is_support_phase").eq("company_id", companyId!).order("position", { ascending: false }),
        readAllPages((from, to) => supabase.from("orders").select(COLONNE).eq("company_id", companyId!).is("deleted_at", null)
          .lte("work_start_date", oggi).order("work_start_date", { ascending: false }).order("id").range(from, to)) as unknown as Promise<RigaCommessa[]>,
        // Il POS può essere anche un file caricato fra i documenti del cantiere.
        readAllPages((from, to) => db.from("sicurezza_documenti").select("id, order_id").eq("company_id", companyId!).in("tipo", ["pos", "pos_impresa"])
          .not("order_id", "is", null).order("id").range(from, to)) as unknown as Promise<Array<{ order_id: string }>>,
      ]);
      if (fasi.error) throw fasi.error;
      const chiuse = fasiCheChiudono((fasi.data ?? []) as Parameters<typeof fasiCheChiudono>[0]);
      return { aperti: commesse.filter((c) => !eGenerale(c as never) && !commessaFinita(c, chiuse)), conFile: new Set(esterni.map((d) => d.order_id)) };
    },
  });

  // Le commesse nominate dalle altre letture e non ancora in elenco (lavori non iniziati o finiti).
  const daLeggere = useMemo(() => {
    const note = new Set((cantieri.data?.aperti ?? []).map((c) => c.id));
    const ids = [...(eventi.data ?? []).map((e) => e.order_id), ...(scadenze.data ?? []).map((s) => s.order_id), ...(pos.data ?? []).map((p) => p.order_id)];
    return [...new Set(ids.filter((x): x is string => !!x && !note.has(x)))].sort();
  }, [cantieri.data, eventi.data, scadenze.data, pos.data]);
  const altre = useQuery({
    queryKey: ["sicurezza-commesse-nominate", companyId, daLeggere], enabled: attivo && cantieri.isSuccess && daLeggere.length > 0,
    queryFn: async () => {
      const righe: CommessaSicurezza[] = [];
      for (let i = 0; i < daLeggere.length; i += 100) {
        const { data, error } = await supabase.from("orders").select("id, order_code, description, work_start_date, assigned_to").eq("company_id", companyId!).in("id", daLeggere.slice(i, i + 100));
        if (error) throw error;
        righe.push(...(data ?? []));
      }
      return righe;
    },
  });
  const commesse = useMemo(() => new Map([...(cantieri.data?.aperti ?? []), ...(altre.data ?? [])].map((c) => [c.id, c as CommessaSicurezza])), [cantieri.data, altre.data]);
  const persone = useMemo(() => [...new Set([...[...commesse.values()].map((c) => c.assigned_to), ...(eventi.data ?? []).map((e) => e.gestita_da)]
    .filter((x): x is string => !!x))].sort(), [commesse, eventi.data]);
  const nomi = useQuery({
    queryKey: ["sicurezza-nomi", companyId, persone], enabled: persone.length > 0, staleTime: 5 * 60_000,
    queryFn: async () => {
      const mappa = new Map<string, string>();
      for (let i = 0; i < persone.length; i += 100) {
        const { data, error } = await supabase.from("profiles").select("id, first_name, last_name").in("id", persone.slice(i, i + 100));
        if (error) throw error;
        for (const p of data ?? []) mappa.set(p.id, [p.first_name, p.last_name].filter(Boolean).join(" "));
      }
      return mappa;
    },
  });

  const letture = [eventi, scadenze, pos, figure, cantieri, ...(vedePersone ? [attestati] : [])];
  // Un cantiere «senza POS» si dice solo quando l'elenco dei POS è arrivato davvero.
  const senzaPos = useMemo(() => {
    if (!cantieri.data || !pos.data) return [];
    const con = new Set(pos.data.map((p) => p.order_id));
    return cantieri.data.aperti.filter((c) => !con.has(c.id) && !cantieri.data!.conFile.has(c.id));
  }, [cantieri.data, pos.data]);
  const voci = useMemo(() => vociDaSistemare({
    oggi, t, commesse, senzaPos, nomi: nomi.data ?? new Map(), eventi: eventi.data ?? [], scadenze: scadenze.data ?? [],
    attestati: vedePersone ? attestati.data ?? [] : [], figure: figure.data ?? [], pos: pos.data ?? [],
  }), [oggi, t, commesse, senzaPos, nomi.data, eventi.data, scadenze.data, vedePersone, attestati.data, figure.data, pos.data]);

  return {
    voci,
    inAttesa: letture.some((q) => q.isLoading),
    errore: letture.some((q) => q.isError),
    riprova: () => { for (const q of letture) if (q.isError) void q.refetch(); },
  };
}
