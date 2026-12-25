/**
 * Stato di Stripe, Google Maps e conti bancari per le Integrazioni del superadmin, senza toccare nessuna chiave.
 *
 * Stripe e Google Maps li controlla già `check-api-health` (alle 6:20 e alle 18:20 UTC), che scrive l'esito in
 * `integration_health_log`. Un servizio senza chiave non viene scritto: per distinguerlo da un controllo fermo si guarda
 * la riga «supabase», che c'è a ogni giro. Per Google Maps il controllo dice solo che la chiave c'è.
 */
import { useQuery } from "@tanstack/react-query";
import { format, isToday } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import type { IntegrationStatusMap } from "@/components/integrations/IntegrationsGrid";

type Stato = IntegrationStatusMap[string];
export interface ControlloServizio { integration_name: string; status: string; checked_at: string }
export interface CollegamentoBanca { company_id: string; status: string }

const VALIDITA_MS = 36 * 60 * 60 * 1000; // tre giri: uno saltato non fa allarme

export function useControlliServizi() {
  return useQuery({
    queryKey: ["admin", "controlli-servizi"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("integration_health_log")
        .select("integration_name, status, checked_at")
        .in("integration_name", ["stripe", "google_maps", "supabase"])
        .gte("checked_at", new Date(Date.now() - VALIDITA_MS).toISOString())
        .order("checked_at", { ascending: false })
        .limit(60);
      if (error) throw error;
      return (data ?? []) as ControlloServizio[];
    },
    staleTime: 5 * 60 * 1000,
  });
}

export function useContiAziende() {
  return useQuery({
    queryKey: ["admin", "conti-aziende"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bank_connections")
        .select("company_id, status")
        .in("status", ["linked", "active", "error", "expired"]);
      if (error) throw error;
      return (data ?? []) as CollegamentoBanca[];
    },
    staleTime: 5 * 60 * 1000,
  });
}

const GUASTO_DOPO_MS = 60 * 60 * 1000;

/**
 * Un errore solo può essere un rallentamento: è un guasto quando i controlli falliscono di fila da almeno un'ora (il
 * controllo gira due volte al giorno, ma anche quando si apre la pagina Salute). Le righe di un giro hanno la stessa
 * ora: se quelle del servizio sono più vecchie, nell'ultimo giro la chiave non c'era.
 */
export function statoServizio(nome: "stripe" | "google_maps", controlli: ControlloServizio[]): Stato {
  const giro = controlli.find((c) => c.integration_name === "supabase");
  if (!giro) {
    return { status: "unknown", detail: "Nessun controllo nelle ultime 36 ore" };
  }
  const suoi = controlli.filter((c) => c.integration_name === nome);
  const ora = (c: ControlloServizio) => new Date(c.checked_at).getTime();
  if (suoi.length === 0 || ora(giro) - ora(suoi[0]) > 60_000) return { status: "disconnected", detail: "Manca la chiave" };
  const ultimo = suoi[0];
  if (ultimo.status === "healthy") {
    const quando = new Date(ultimo.checked_at);
    const testo = isToday(quando) ? `oggi alle ${format(quando, "HH:mm")}` : `il ${format(quando, "dd/MM")} alle ${format(quando, "HH:mm")}`;
    return { status: "connected", detail: nome === "google_maps" ? "Chiave presente" : `Provato ${testo}` };
  }
  const buono = suoi.findIndex((c) => c.status === "healthy");
  const falliti = buono < 0 ? suoi : suoi.slice(0, buono);
  const guasto = ora(ultimo) - ora(falliti[falliti.length - 1]) >= GUASTO_DOPO_MS;
  return {
    status: guasto ? "error" : "warning",
    detail: ultimo.status === "degraded" ? "Chiave rifiutata" : "Controllo non riuscito",
  };
}

/** Un'azienda conta una volta: se ha almeno un conto che funziona, i vecchi collegamenti falliti non contano. */
export function statoContiAziende(collegamenti: CollegamentoBanca[]): Stato {
  const attive = new Set(collegamenti.filter((c) => c.status === "linked" || c.status === "active").map((c) => c.company_id));
  const ferme = new Set(collegamenti.map((c) => c.company_id).filter((id) => !attive.has(id)));
  const nota = ferme.size > 0 ? `${ferme.size} da ricollegare` : "";
  if (attive.size === 0) return { status: "disconnected", detail: nota || "Nessuna azienda collegata" };
  return {
    status: "connected",
    detail: `${attive.size} ${attive.size === 1 ? "azienda" : "aziende"}${nota ? ` · ${nota}` : ""}`,
  };
}
