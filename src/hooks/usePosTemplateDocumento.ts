import { useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useTemplateFields } from "./useDocumentoTemplates";
import { caricaTemplateDocumento } from "@/lib/documenti/templateUpload";
import { validaModelloPos } from "@/lib/sicurezza/posTemplateCompilazione";
import { variabiliTemplatePos } from "@/lib/sicurezza/posTemplateVariabili";
import { posVuoto } from "../../supabase/functions/_shared/posModello";
import { posizioneValida } from "@/lib/documenti/templateCompilazione";
import type { DocumentoTemplateField, PosizioneCampoPdf } from "@/types/fea";

export type MappaCampoPos = Pick<DocumentoTemplateField, "nome" | "etichetta" | "fonte_pos">;

/** Existing registry, fields and private storage; only the POS source mapping is added. */
export function usePosTemplateDocumento(companyId: string, templateId: string | null, autorizza: (scrittura?: boolean) => void) {
  const query = useTemplateFields(templateId);
  const qc = useQueryClient();
  const occupato = useRef(false);
  const [busy, setBusy] = useState(false);
  const aggiorna = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["template-fields", companyId, templateId] }),
      qc.invalidateQueries({ queryKey: ["documento-templates", companyId] }),
    ]);
  };
  async function azione<T>(fn: () => Promise<T>): Promise<T> {
    autorizza(true);
    if (occupato.current) throw new Error("Un’operazione sul modello è già in corso.");
    occupato.current = true; setBusy(true);
    try { return await fn(); }
    finally { occupato.current = false; setBusy(false); await aggiorna(); }
  }
  async function carica(file: File, nome: string) {
    return azione(async () => {
      if (!Number.isFinite(file.size) || file.size <= 0 || file.size > 10 * 1024 * 1024) throw new Error("Carica un modello non vuoto, fino a 10 MB.");
      const estensione = file.name.split(".").pop()?.toLowerCase();
      if (estensione !== "pdf" && estensione !== "docx") throw new Error("Carica un modello PDF o DOCX.");
      await validaModelloPos(new Uint8Array(await file.arrayBuffer()), estensione);
      autorizza(true);
      return caricaTemplateDocumento({
        upload: async (path, documento) => {
          autorizza(true);
          const { error } = await supabase.storage.from("documento-templates").upload(path, documento);
          if (error) throw error;
        },
        register: async row => {
          autorizza(true);
          const { data, error } = await supabase.from("documento_templates").insert(row as never).select("id").single();
          if (error) throw error;
          if (!data?.id) throw new Error("Modello non registrato: controlla i permessi.");
        },
        registered: async id => {
          autorizza();
          const { data, error } = await supabase.from("documento_templates").select("id").eq("company_id", companyId).eq("id", id).maybeSingle();
          if (error) throw error;
          return !!data;
        },
        remove: async path => {
          autorizza(true);
          const { error } = await supabase.storage.from("documento-templates").remove([path]);
          if (error) throw error;
        },
      }, companyId, { file, nome, tipo_doc: "pos" });
    });
  }
  async function salvaCampi(campi: MappaCampoPos[]) {
    return azione(async () => {
      if (!templateId || query.isLoading || query.error) throw new Error("Ricarica i campi del modello prima di salvarli.");
      const fonti = new Set(variabiliTemplatePos({ contenuto: posVuoto(), revisione: 0, revisioni: [] }).map(v => v.id));
      for (const [indice, campo] of campi.entries()) {
        autorizza(true);
        if (!/^[a-z][a-z0-9_]{0,99}$/.test(campo.nome) || !campo.etichetta.trim() || ["constructor", "prototype", "__proto__"].includes(campo.nome) || campo.fonte_pos && !fonti.has(campo.fonte_pos)) throw new Error("Nome o variabile del campo non validi.");
        const esistente = query.fields.find(f => f.nome === campo.nome && f.company_id === companyId && f.template_id === templateId);
        const result = esistente
          ? await supabase.from("documento_template_fields").update({ fonte_pos: campo.fonte_pos || null } as never).eq("id", esistente.id).eq("company_id", companyId).eq("template_id", templateId).select("id").maybeSingle()
          : await supabase.from("documento_template_fields").insert({ company_id: companyId, template_id: templateId, nome: campo.nome, etichetta: campo.etichetta.trim(), fonte_pos: campo.fonte_pos || null,
            tipo: "testo", segnaposto: `{{${campo.nome}}}`, obbligatorio: false, valore_default: null, ordinamento: query.fields.length + indice, posizioni_pdf: [] } as never).select("id").single();
        if (result.error) throw new Error("Non tutti i campi sono stati salvati. Ricarica il modello e verifica le associazioni prima di riprovare.", { cause: result.error });
        if (!result.data?.id) throw new Error("Campo non salvato: verifica azienda e permessi.");
      }
    });
  }
  async function salvaPosizioni(id: string, posizioni: PosizioneCampoPdf[]) {
    return azione(async () => {
      if (!templateId || !query.fields.some(f => f.id === id && f.company_id === companyId && f.template_id === templateId) || !posizioni.every(posizioneValida)) throw new Error("Campo o posizioni PDF non validi.");
      autorizza(true);
      const { data, error } = await supabase.from("documento_template_fields").update({ posizioni_pdf: posizioni } as never).eq("id", id).eq("company_id", companyId).eq("template_id", templateId).select("id").maybeSingle();
      if (error) throw error;
      if (!data?.id) throw new Error("Posizione non salvata: verifica i permessi.");
    });
  }
  return { ...query, busy, carica, salvaCampi, salvaPosizioni };
}
