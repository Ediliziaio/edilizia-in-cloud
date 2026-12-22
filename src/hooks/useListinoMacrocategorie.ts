/**
 * useListinoMacrocategorie — Catalogo a 3 livelli (Sprint A §4.4).
 *
 * Gestisce le MACROCATEGORIE listino (primo livello della gerarchia):
 *   listino_macrocategorie
 *     └─ listino_categorie (via macrocategoria_id)
 *         └─ article_families (via categoria_id)
 *
 * Esempio business:
 *   Macrocategoria: "INFISSO MODELLO 1"
 *     Categoria: "FINESTRA 1 ANTA" → N article_families
 *     Categoria: "PORTA FINESTRA 2 ANTE" → N article_families
 *
 * Restituisce query + mutations (create, update, delete).
 * Invalidation coordinata: quando cambia una macrocat, invalida anche le
 * categorie (dipendono dalla FK) e il catalog delle famiglie.
 */
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { queryKeys } from "@/lib/queryKeys";

export interface ListinoMacrocategoria {
  id: string;
  company_id: string;
  nome: string;
  descrizione: string | null;
  icona: string | null;
  colore: string | null;
  // URL pubblico foto rappresentativa (bucket article-images, path
  // <company_id>/macros/<id>.<ext>). NULL = fallback colore/icona.
  immagine_url: string | null;
  sort_order: number;
  attivo: boolean;
  // Verticali (moduli preventivo) a cui questa macro è esposta.
  // [] = visibile in tutti i verticali (retrocompat).
  verticali_abilitati: string[];
  // Descrizione lunga (markdown-light) per la pagina dedicata nel PDF
  // preventivo. NULL = usa `descrizione` breve come fallback.
  descrizione_estesa: string | null;
  // Se true, sr-genera-pdf inserisce una pagina dedicata nel PDF quando
  // questa macro è presente nel BOM del preventivo.
  mostra_pagina_dedicata_pdf: boolean;
  /** Ruolo della macrocategoria. Migration 20270513230000.
   *  'principale' (DEFAULT) = prodotto principale del verticale (Infissi).
   *  'accessorio' = accessorio collegato (Tapparelle, Cassonetti, ...). */
  categoria_tipo: "principale" | "accessorio";
  /** Tipologia listino (classificazione per i preventivatori): 'fotovoltaico',
   *  'serramenti', 'ristrutturazione', 'bagno', 'tetto', 'climatizzazione'.
   *  NULL = non classificata. */
  tipologia: string | null;
  /** Componente FV (solo con tipologia='fotovoltaico'): il trigger DB proietta
   *  i prodotti della macro in articoli_native con questa categoria_fv. */
  fv_categoria:
    | "pannello"
    | "inverter"
    | "accumulo"
    | "wallbox"
    | "ottimizzatore"
    | "struttura"
    | "altro"
    | null;
  created_at: string;
  updated_at: string;
}

export interface MacrocategoriaPayload {
  nome: string;
  descrizione?: string | null;
  icona?: string | null;
  colore?: string | null;
  immagine_url?: string | null;
  sort_order?: number;
  attivo?: boolean;
  verticali_abilitati?: string[];
  descrizione_estesa?: string | null;
  mostra_pagina_dedicata_pdf?: boolean;
  categoria_tipo?: "principale" | "accessorio";
  tipologia?: string | null;
  fv_categoria?: ListinoMacrocategoria["fv_categoria"];
}

// ─────────────────────────────────────────────────────────────
// Query
// ─────────────────────────────────────────────────────────────

export function useListinoMacrocategorie() {
  const companyId = useEffectiveCompanyId();

  const query = useQuery<ListinoMacrocategoria[]>({
    queryKey: ["listino-macrocategorie", companyId],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        // Tipi non rigenerati: cast a never per evitare "Property ... does not exist"
        .from("listino_macrocategorie" as never)
        .select("*")
        .eq("company_id", companyId!)
        .order("sort_order", { ascending: true })
        .order("nome", { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as ListinoMacrocategoria[];
    },
  });

  return {
    macrocategorie: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

// ─────────────────────────────────────────────────────────────
// Mutations
// ─────────────────────────────────────────────────────────────

export function useMacrocategorieMutations() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();

  // Invalidation "leggera": solo le query che leggono direttamente le
  // macrocategorie (lista, picker preventivo serramenti). Usata per update
  // di campi cosmetici (nome/descrizione/immagine/verticali/pagina-pdf).
  const invalidateLight = () => {
    void qc.invalidateQueries({ queryKey: ["prodotti-listino-computo", companyId] });
    void qc.invalidateQueries({ queryKey: ["listino-macrocategorie", companyId] });
    void qc.invalidateQueries({ queryKey: ["catalog", "aree", companyId] });
    void qc.invalidateQueries({ queryKey: ["sr-listino-macrocategorie"] });
  };

  // Invalidation "completa": invalida anche tutto il sottoalbero (categorie,
  // famiglie, article-templates). Usata SOLO per create/delete che possono
  // mutare la gerarchia visibile altrove.
  const invalidate = () => {
    invalidateLight();
    void qc.invalidateQueries({ queryKey: ["listino-categorie", companyId] });
    void qc.invalidateQueries({ queryKey: ["listino-categorie-for-families", companyId] });
    void qc.invalidateQueries({ queryKey: ["listino-categorie-for-editor", companyId] });
    void qc.invalidateQueries({ queryKey: ["catalog-categories", companyId] });
    // M2 (audit): quando una macrocategoria cambia struttura, categorie →
    // famiglie → article-templates ereditano il cambio. La chiave registry è
    // "article-families" (col trattino): le vecchie ["article_families"] e
    // ["families"] non matchavano nessuna query → catalogo stale 5 min.
    void qc.invalidateQueries({ queryKey: queryKeys.articleFamilies.all });
    void qc.invalidateQueries({ queryKey: ["article-templates-pro", companyId] });
    void qc.invalidateQueries({ queryKey: ["article-templates-full"] });
    void qc.invalidateQueries({ queryKey: ["article-templates"] });
    void qc.invalidateQueries({ queryKey: ["catalog", "article-templates", companyId] });
  };

  const create = useMutation({
    mutationFn: async (payload: MacrocategoriaPayload): Promise<ListinoMacrocategoria> => {
      if (!companyId) throw new Error("Company non disponibile");
      const { data, error } = await supabase
        .from("listino_macrocategorie" as never)
        .insert({
          company_id: companyId,
          nome: payload.nome.trim(),
          descrizione: payload.descrizione?.trim() || null,
          icona: payload.icona ?? null,
          colore: payload.colore ?? null,
          immagine_url: payload.immagine_url ?? null,
          sort_order: payload.sort_order ?? 0,
          attivo: payload.attivo ?? true,
          verticali_abilitati: payload.verticali_abilitati ?? [],
          descrizione_estesa: payload.descrizione_estesa ?? null,
          mostra_pagina_dedicata_pdf: payload.mostra_pagina_dedicata_pdf ?? false,
          categoria_tipo: payload.categoria_tipo ?? "principale",
          tipologia: payload.tipologia ?? null,
          fv_categoria: payload.tipologia === "fotovoltaico" ? payload.fv_categoria ?? null : null,
        } as never)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as unknown as ListinoMacrocategoria;
    },
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: async ({
      id,
      patch,
    }: {
      id: string;
      patch: Partial<MacrocategoriaPayload>;
    }): Promise<ListinoMacrocategoria> => {
      if (!companyId) throw new Error("Company non disponibile");
      const { data, error } = await supabase
        .from("listino_macrocategorie" as never)
        .update({
          ...(patch.nome !== undefined ? { nome: patch.nome.trim() } : {}),
          ...(patch.descrizione !== undefined
            ? { descrizione: patch.descrizione?.trim() || null }
            : {}),
          ...(patch.icona !== undefined ? { icona: patch.icona } : {}),
          ...(patch.colore !== undefined ? { colore: patch.colore } : {}),
          ...(patch.immagine_url !== undefined ? { immagine_url: patch.immagine_url } : {}),
          ...(patch.descrizione_estesa !== undefined
            ? { descrizione_estesa: patch.descrizione_estesa }
            : {}),
          ...(patch.mostra_pagina_dedicata_pdf !== undefined
            ? { mostra_pagina_dedicata_pdf: patch.mostra_pagina_dedicata_pdf }
            : {}),
          ...(patch.sort_order !== undefined ? { sort_order: patch.sort_order } : {}),
          ...(patch.attivo !== undefined ? { attivo: patch.attivo } : {}),
          ...(patch.verticali_abilitati !== undefined
            ? { verticali_abilitati: patch.verticali_abilitati }
            : {}),
          ...(patch.categoria_tipo !== undefined
            ? { categoria_tipo: patch.categoria_tipo }
            : {}),
          ...(patch.tipologia !== undefined ? { tipologia: patch.tipologia } : {}),
          ...(patch.fv_categoria !== undefined
            ? { fv_categoria: patch.fv_categoria }
            : {}),
        } as never)
        .eq("id", id)
        .eq("company_id", companyId)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as unknown as ListinoMacrocategoria;
    },
    // M-B (audit): nome/tipologia/fv_categoria si propagano oltre la lista
    // macro — il rename appare nei raggruppamenti famiglie/article-templates,
    // mentre tipologia/fv_categoria fanno scattare il trigger DB fv_sync che
    // riproietta i prodotti in articoli_native (catalogo componenti FV).
    // Per i campi cosmetici resta l'invalidation leggera (niente re-fetch
    // dell'intero albero famiglie, costoso su grandi cataloghi).
    onSuccess: (_data, { patch }) => {
      const toccaStruttura =
        patch.nome !== undefined ||
        patch.tipologia !== undefined ||
        patch.fv_categoria !== undefined;
      if (!toccaStruttura) {
        invalidateLight();
        return;
      }
      invalidate();
      void qc.invalidateQueries({ queryKey: queryKeys.articoliNative.all });
      void qc.invalidateQueries({ queryKey: ["fv", "articoli"] });
      void qc.invalidateQueries({ queryKey: ["fv", "articoli-fv-catalogo"] });
      void qc.invalidateQueries({ queryKey: ["fv", "listino-per-fv"] });
    },
  });

  const remove = useMutation({
    mutationFn: async (id: string): Promise<void> => {
      if (!companyId) throw new Error("Company non disponibile");
      const { error } = await supabase
        .from("listino_macrocategorie" as never)
        .delete()
        .eq("id", id)
        .eq("company_id", companyId);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      invalidate();
      // Le schede delle linee della tipologia se ne vanno con lei (ON DELETE CASCADE).
      void qc.invalidateQueries({ queryKey: ["listino-schede-linea", companyId] });
    },
  });

  return {
    createMacrocategoria: create,
    updateMacrocategoria: update,
    deleteMacrocategoria: remove,
  };
}
