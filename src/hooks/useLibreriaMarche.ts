/** Marche e serie di profilo della libreria di piattaforma (super admin). */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { FasciaSerie } from "@/hooks/useSerieSerramenti";

export interface Marca {
  id: string;
  nome: string;
  slug: string;
  paese: string | null;
  materiali: string[];
  is_active: boolean;
  sort_order: number;
}

export interface Serie {
  id: string;
  marca_id: string;
  nome: string;
  slug: string;
  materiale: string;
  profondita_mm: number | null;
  camere: number | null;
  guarnizioni: number | null;
  uw_min: number | null;
  fascia: FasciaSerie | null;
  differenza_pct: number;
  is_active: boolean;
  sort_order: number;
  updated_at: string;
}

export function useLibreriaMarche() {
  return useQuery({
    queryKey: ["admin-serramenti-libreria"],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const [m, s] = await Promise.all([
        db.from("serramenti_marche").select("*").order("sort_order").order("nome"),
        db.from("serramenti_serie").select("*").order("sort_order").order("nome"),
      ]);
      if (m.error) throw m.error;
      if (s.error) throw s.error;
      return { marche: (m.data ?? []) as Marca[], serie: (s.data ?? []) as Serie[] };
    },
  });
}
