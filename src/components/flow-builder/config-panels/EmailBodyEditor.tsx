/**
 * EmailBodyEditor — editor visuale (WYSIWYG) per il corpo delle email nei nodi
 * automazione. L'utente formatta visivamente e il componente produce HTML nel
 * campo `corpo` (l'engine non cambia).
 *
 * Il selettore variabili è in stile GHL: variabili RAGGRUPPATE PER CATEGORIA
 * (Contatto, Azienda, Opportunità, Appuntamento…), categorie espandibili e
 * RICERCA su tutto. Le variabili sono quelle reali del catalogo trigger +
 * eventuali campi personalizzati (marketing_custom_fields).
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { Plus, ChevronRight, ChevronDown } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RichTextEditor, type RichTextEditorHandle } from "@/components/ui/rich-text-editor";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { buildVariableCategories, type PickerVariable, type PickerCategory } from "./emailVariableCatalog";
import { emailCustomFieldKey } from "../../../../supabase/functions/_shared/automationEmail";
import { nomeCampo } from "@/lib/automations/fraseAutomazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface EmailVariable {
  key: string;
  label: string;
  group?: string;
}

interface EmailBodyEditorProps {
  value: string | null | undefined;
  onChange: (html: string) => void;
  /** Variabili extra specifiche del nodo (fuse nelle categorie giuste). */
  variables?: EmailVariable[];
  /** item_id del trigger del flusso: le sue variabili sono quelle che si COMPILANO
   *  davvero → mostrate in cima ("Disponibili in questo flusso"). */
  triggerItemId?: string;
  companyId?: string;
  allowCustomFields?: boolean;
  placeholder?: string;
  minHeight?: number;
}

export function EmailBodyEditor({
  value, onChange, variables = [], triggerItemId, companyId: explicitCompanyId, allowCustomFields = true, placeholder, minHeight = 200,
}: EmailBodyEditorProps) {
  const t = useT();
  const editorRef = useRef<RichTextEditorHandle>(null);
  const [search, setSearch] = useState("");
  const [variablesOpen, setVariablesOpen] = useState(false);
  // La categoria "Disponibili in questo flusso" è espansa di default.
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ contatto: true });
  const { effectiveCompany } = useAuth();
  const companyId = explicitCompanyId ?? effectiveCompany?.id;

  // Campi personalizzati reali (/admin/impostazioni/campi-personalizzati).
  const { data: customFields = [] } = useQuery({
    queryKey: ["email-merge-custom-fields", companyId],
    queryFn: async (): Promise<PickerVariable[]> => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("marketing_custom_fields")
        .select("id, name")
        .eq("company_id", companyId)
        .eq("object_type", "contact")
        .is("deleted_at", null);
      if (error) throw error;
      return (data || []).map((f: { id: string; name: string }) => ({
        key: emailCustomFieldKey(f.id),
        label: f.name,
      }));
    },
    enabled: !!companyId && allowCustomFields,
    staleTime: 5 * 60 * 1000,
  });

  const extra: PickerVariable[] = useMemo(
    () => [...variables.map((v) => ({ key: v.key, label: v.label })), ...(allowCustomFields ? customFields : [])],
    [variables, customFields, allowCustomFields],
  );

  const categories: PickerCategory[] = useMemo(() => buildVariableCategories(extra, triggerItemId), [extra, triggerItemId]);

  const q = search.trim().toLowerCase();
  const searchHits = useMemo(() => {
    if (!q) return [];
    const out: { cat: string; v: PickerVariable }[] = [];
    for (const c of categories)
      for (const v of c.variables)
        if (v.label.toLowerCase().includes(q) || v.key.toLowerCase().includes(q))
          out.push({ cat: c.label, v });
    return out;
  }, [q, categories]);

  const nomeDato = useCallback((tag: string) => t(nomeCampo(tag)), [t]);
  /** Scelto un dato, il cursore torna nel testo e non sul bottone. */
  const inserito = useRef(false);
  const insertVariable = (key: string) => { inserito.current = true; editorRef.current?.insertContent(`{{${key}}}`); setVariablesOpen(false); setSearch(""); };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-end">
        <Popover open={variablesOpen} onOpenChange={setVariablesOpen}>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="h-7 gap-1 text-xs">
              <Plus className="h-3.5 w-3.5" />
              {t("Dati da inserire")}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-2" align="end" onCloseAutoFocus={(e) => { if (inserito.current) { e.preventDefault(); inserito.current = false; } }}>
            <Input
              autoFocus
              placeholder={t("Cerca un dato: nome, città, importo…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 text-xs mb-2"
            />
            <ScrollArea className="max-h-80">
              {q ? (
                /* Ricerca: risultati piatti su tutte le categorie */
                <div className="space-y-0.5">
                  {searchHits.length === 0 && (
                    <p className="px-2 py-3 text-center text-xs text-muted-foreground">{t("Nessun risultato")}</p>
                  )}
                  {searchHits.map(({ cat, v }) => (
                    <button key={v.key} type="button" onClick={() => insertVariable(v.key)}
                      className="w-full text-left px-2 py-1.5 rounded hover:bg-muted text-xs">
                      <span className="font-medium">{t(v.label)}</span>
                      <span className="ml-1 text-[10px] text-muted-foreground">· {t(cat)}</span>
                    </button>
                  ))}
                </div>
              ) : (
                /* Categorie espandibili (stile GHL) */
                <div className="space-y-0.5">
                  {categories.map((c) => {
                    const open = !!expanded[c.id];
                    return (
                      <div key={c.id}>
                        <button type="button"
                          onClick={() => setExpanded((s) => ({ ...s, [c.id]: !s[c.id] }))}
                          className="w-full flex items-center gap-1 px-2 py-1.5 rounded hover:bg-muted text-xs font-medium">
                          {open ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
                          <span className="flex-1 text-left">{t(c.label)}</span>
                          <span className="text-[10px] text-muted-foreground">{c.variables.length}</span>
                        </button>
                        {open && (
                          <div className="pl-5 pb-1">
                            {c.variables.map((v) => (
                              <button key={v.key} type="button" onClick={() => insertVariable(v.key)}
                                className="w-full text-left px-2 py-1 rounded hover:bg-muted text-xs">
                                <span>{t(v.label)}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </ScrollArea>
          </PopoverContent>
        </Popover>
      </div>
      <RichTextEditor
        ref={editorRef}
        value={value}
        onChange={onChange}
        placeholder={placeholder ?? t("Scrivi l'email. Con «Dati da inserire» metti il nome del cliente e gli altri dati.")}
        minHeight={minHeight}
        campi={nomeDato}
      />
    </div>
  );
}
