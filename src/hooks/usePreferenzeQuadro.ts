import { ALIQUOTE_IVA, aliquotaValida } from "@/lib/orders/generali/pianoIva";
import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { ModelloGenerale } from "@/lib/orders/commesseGenerali";

export const viste = {
  classica: "Classica",
  tutte: "Confronto completo",
  previsto: "Preventivo",
  stima: "Stima finale",
  reale: "Reale a oggi",
};
export type Scelte = {
  vista: keyof typeof viste;
  base: "ricavi" | "costi";
  iva: boolean;
  picco: boolean;
  simulazione?: number | null;
};
const evento = "preferenze-quadro-piano";
const memoria = new Map<string, string | null>();
function leggi(k: string) {
  if (memoria.has(k)) return memoria.get(k);
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function ascolta(fn: () => void) {
  window.addEventListener(evento, fn);
  window.addEventListener("storage", fn);
  return () => {
    window.removeEventListener(evento, fn);
    window.removeEventListener("storage", fn);
  };
}
export function valide(x: unknown): Partial<Scelte> {
  if (!x || typeof x !== "object") return {};
  const v = x as Partial<Scelte>;
  return {
    ...(v.vista && Object.hasOwn(viste, v.vista) ? { vista: v.vista } : {}),
    ...(v.base === "ricavi" || v.base === "costi" ? { base: v.base } : {}),
    ...(typeof v.iva === "boolean" ? { iva: v.iva } : {}),
    ...(typeof v.picco === "boolean" ? { picco: v.picco } : {}),
  };
}
export function usePreferenzeQuadro(modello: ModelloGenerale, commessa?: string) {
  const { user, effectiveCompany, role } = useAuth();
  const id = effectiveCompany?.id;
  const key = ["quadro-piano", id, user?.id] as const;
  const nome = JSON.stringify([...key, modello]);
  const raw = useSyncExternalStore(ascolta, () => leggi(nome));
  let mie: Partial<Scelte> = {};
  try {
    mie = valide(JSON.parse(raw || "{}"));
  } catch {
    /* preferenza illeggibile */
  }
  const q = useQuery({
    queryKey: key,
    enabled: !!id && !!user?.id,
    staleTime: 60000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_commesse_generali_settings")
        .select("quadro_piano")
        .eq("company_id", id!)
        .maybeSingle();
      if (error) throw error;
      return data?.quadro_piano as Record<string, unknown> | null;
    },
  });
  const nomeSim = JSON.stringify([...key, modello, commessa, "simulazione"]);
  const personaleSim = useSyncExternalStore(ascolta, () => leggi(nomeSim));
  const ipotesi = q.data?.simulazioni;
  const sceltaSim =
    personaleSim ??
    (commessa && ipotesi && typeof ipotesi === "object" ? (ipotesi as Record<string, unknown>)[commessa] : null);
  const aliquota = aliquotaValida(sceltaSim);
  const scelte: Scelte = {
    simulazione: aliquota != null && ALIQUOTE_IVA.includes(aliquota) ? aliquota : null,
    vista: "classica",
    base: "ricavi",
    picco: true,
    iva: leggi("piano-economico-con-iva:" + user?.id) === "1",
    ...valide(q.data?.[modello]),
    ...mie,
  };
  function scrivi(chiave: string, valore: string | null) {
    try {
      if (valore !== null) localStorage.setItem(chiave, valore);
      else localStorage.removeItem(chiave);
      memoria.delete(chiave);
    } catch {
      memoria.set(chiave, valore);
    }
  }
  function cambia(patch: Partial<Scelte> | null) {
    if (!patch || "simulazione" in patch) scrivi(nomeSim, patch ? String(patch.simulazione ?? "off") : null);
    if (!patch || Object.keys(valide(patch)).length)
      scrivi(nome, patch ? JSON.stringify({ ...mie, ...valide(patch) }) : null);
    window.dispatchEvent(new Event(evento));
  }
  async function pubblica() {
    if (!id) throw new Error();
    const { error } = await supabase.rpc("salva_quadro_piano", {
      p_company_id: id,
      p_modello: modello,
      p_vista: scelte.vista,
      p_base: scelte.base,
      p_iva: scelte.iva,
      p_picco: scelte.picco,
    });
    if (error) throw error;
    await q.refetch();
  }
  return {
    scelte,
    cambia,
    pubblica,
    admin: role === "company_admin" || role === "super_admin",
    personale: !!raw || personaleSim != null,
  };
}
