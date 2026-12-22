import { supabase } from "@/integrations/supabase/client";
import {
  TIPI_MODELLI_PDF,
  normalizzaModelloPdf,
  type aspettoDelModello,
  type ModelloPdf,
  type TipoModelloPdf,
} from "./catalogo";
import type { Json } from "@/integrations/supabase/types";
export interface ModelloPdfSalvato {
  company_id: string;
  document_type: TipoModelloPdf;
  config: Json;
  updated_at: string;
}
const tabella = () => supabase.from("company_document_templates");
export async function leggiModelliPdf(
  companyId: string,
): Promise<ModelloPdfSalvato[]> {
  const { data, error } = await tabella()
    .select("company_id, document_type, config, updated_at")
    .eq("company_id", companyId);
  if (error)
    throw new Error(
      "Impossibile caricare i modelli PDF. Riprova prima di modificare o generare un documento.",
    );
  return (data ?? []) as unknown as ModelloPdfSalvato[];
}
export async function leggiModelloPdf(
  companyId: string,
  tipo: TipoModelloPdf,
): Promise<ModelloPdf> {
  const { data, error } = await tabella()
    .select("config")
    .eq("company_id", companyId)
    .eq("document_type", tipo)
    .maybeSingle();
  if (error)
    throw new Error(
      "Impossibile caricare il modello PDF dell’azienda. Riprova.",
    );
  return normalizzaModelloPdf(
    tipo,
    (data as unknown as { config: Json } | null)?.config,
  );
}
export async function salvaModelloPdf(
  companyId: string,
  tipo: TipoModelloPdf,
  config: ModelloPdf,
  versione: string | null,
): Promise<ModelloPdfSalvato> {
  const payload = {
    company_id: companyId,
    document_type: tipo,
    config: normalizzaModelloPdf(tipo, config) as unknown as Json,
    updated_at: new Date().toISOString(),
  };
  const request = versione
    ? tabella()
        .update(payload)
        .eq("company_id", companyId)
        .eq("document_type", tipo)
        .eq("updated_at", versione)
    : tabella().insert(payload);
  const { data, error } = await request
    .select("company_id, document_type, config, updated_at")
    .single();
  if (error || !data)
    throw new Error(
      error?.code === "23505" || error?.code === "PGRST116"
        ? "Il modello è stato aggiornato da un altro terminale. Ricarica i modelli prima di salvare."
        : "Modello non salvato. Le modifiche restano nell’editor: riprova.",
    );
  return data as unknown as ModelloPdfSalvato;
}

/**
 * Lo stesso aspetto (colori, carattere, logo, margini, numerazione) su tutti i documenti (22/12/2026). I testi di
 * ciascuno restano i suoi. Si rileggono i modelli un attimo prima, e ogni salvataggio porta la sua versione: se un
 * collega sta cambiando un modello, quello resta com'è e torna fra i `falliti`.
 */
export async function applicaAspettoATutti(
  companyId: string,
  origine: TipoModelloPdf,
  aspetto: ReturnType<typeof aspettoDelModello>,
): Promise<{ aggiornati: TipoModelloPdf[]; falliti: TipoModelloPdf[] }> {
  const salvati = await leggiModelliPdf(companyId);
  const daSalvare = TIPI_MODELLI_PDF.filter((tipo) => tipo !== origine).flatMap((tipo) => {
    const record = salvati.find((r) => r.document_type === tipo);
    const attuale = normalizzaModelloPdf(tipo, record?.config);
    const nuovo = { ...attuale, ...aspetto };
    return JSON.stringify(nuovo) === JSON.stringify(attuale)
      ? []
      : [{ tipo, nuovo, versione: record?.updated_at ?? null }];
  });
  const esiti = await Promise.allSettled(
    daSalvare.map(({ tipo, nuovo, versione }) => salvaModelloPdf(companyId, tipo, nuovo, versione)),
  );
  return {
    aggiornati: daSalvare.filter((_, i) => esiti[i].status === "fulfilled").map((m) => m.tipo),
    falliti: daSalvare.filter((_, i) => esiti[i].status === "rejected").map((m) => m.tipo),
  };
}
