/** Tutti i campi, le aree, gli elementi e le foto di un modello di sopralluogo: la seconda scheda dell'anteprima. */
import { useState } from "react";
import { Camera, ChevronDown, ChevronUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { SurveyTemplateRow, TemplateSchema } from "@/types/surveys";

// Il tipo di campo (text, select…) a schermo si legge in italiano.
const FIELD_TYPE_LABEL: Record<string, string> = {
  text: "Testo",
  textarea: "Testo lungo",
  number: "Numero",
  dimension: "Dimensione",
  select: "Scelta singola",
  multiselect: "Scelta multipla",
  boolean: "Sì/No",
  compound_boolean: "Sì/No con sotto-campi",
  wall_points: "Punti su parete (posizione e altezza)",
  date: "Data",
  color: "Colore (RAL)",
  currency: "Valuta (€)",
};

export function CampiDelModello({ template }: { template: SurveyTemplateRow }) {
  const t = useT();
  const schema = template.schema as TemplateSchema;
  const [expandedSection, setExpandedSection] = useState<string | null>(null);
  return (
    <div className="space-y-4">
        {/* Sezioni iniziali */}
        {(schema?.header_schema?.length ?? 0) > 0 && (
          <section>
            <h3 className="mb-1.5 text-sm font-semibold">
              {t("Sezioni iniziali ({n})", { n: schema.header_schema.length })}
            </h3>
            <div className="space-y-1.5">
              {schema.header_schema.map((sec) => {
                const k = `h-${sec.key}`;
                const open = expandedSection === k;
                return (
                  <div key={k} className="overflow-hidden rounded-md border">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-muted/50"
                      aria-expanded={open}
                      onClick={() => setExpandedSection(open ? null : k)}
                    >
                      <div>
                        <p className="text-sm font-semibold">{sec.label}</p>
                        <p className="text-xs text-muted-foreground">{t("{n} campi", { n: sec.fields?.length ?? 0 })}</p>
                      </div>
                      {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                    {open && (
                      <div className="p-3 space-y-1 text-xs">
                        {(sec.fields ?? []).map((f) => (
                          <div key={f.key} className="flex items-center gap-2 flex-wrap py-1 border-b last:border-b-0">
                            <Badge variant="outline" className="text-[11px]">{FIELD_TYPE_LABEL[f.type] ? t(FIELD_TYPE_LABEL[f.type]) : f.type}</Badge>
                            <span className="font-medium">{f.label}</span>
                            {f.required && <span className="text-destructive">*</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Area */}
        {schema?.area_definition && (
          <section>
            <h3 className="mb-1.5 text-sm font-semibold">{t("Definizione {area_label_plural}", { area_label_plural: String(template.area_label_plural ?? "") })}</h3>
            <div className="border rounded-md p-3 text-xs space-y-2">
              {schema.area_definition.name_suggestions && (
                <div>
                  <p className="font-semibold">{t("Suggerimenti nomi:")}</p>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {schema.area_definition.name_suggestions.map((n) => (
                      <Badge key={n} variant="outline" className="text-[11px]">{n}</Badge>
                    ))}
                  </div>
                </div>
              )}
              <p>{t("{n} campi per area", { n: schema.area_definition.fields?.length ?? 0 })}</p>
              {(schema.area_definition.required_photos?.length ?? 0) > 0 && (
                <p className="flex items-center gap-1">
                  <Camera className="h-3 w-3" />
                  <span className="font-semibold">{t("{n} foto richieste", { n: schema.area_definition.required_photos!.length })}</span> {t("per area")}
                </p>
              )}
            </div>
          </section>
        )}

        {/* Element types */}
        {(schema?.element_types?.length ?? 0) > 0 && (
          <section>
            <h3 className="mb-1.5 text-sm font-semibold">
              {t("Tipologie elementi ({n})", { n: schema.element_types.length })}
            </h3>
            <div className="space-y-1.5">
              {schema.element_types.map((et) => {
                const k = `e-${et.key}`;
                const open = expandedSection === k;
                const totalFields = (et.sections ?? []).reduce((s, sec) => s + (sec.fields?.length ?? 0), 0);
                return (
                  <div key={k} className="overflow-hidden rounded-md border">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-muted/50"
                      aria-expanded={open}
                      onClick={() => setExpandedSection(open ? null : k)}
                    >
                      <div>
                        <p className="text-sm font-semibold">{et.label}</p>
                        <p className="text-xs text-muted-foreground">
                          {t("{sezioni} sezioni · {campi} campi · {foto} foto", { sezioni: et.sections?.length ?? 0, campi: totalFields, foto: et.required_photos?.length ?? 0 })}
                        </p>
                      </div>
                      {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                    {open && (
                      <div className="p-3 space-y-2 text-xs">
                        {(et.sections ?? []).map((sec) => (
                          <div key={sec.key}>
                            <p className="font-semibold">{sec.label}</p>
                            <div className="ml-2 mt-1 space-y-0.5">
                              {(sec.fields ?? []).map((f) => (
                                <div key={f.key} className="flex items-center gap-2 flex-wrap py-0.5">
                                  <Badge variant="outline" className="text-[11px]">{FIELD_TYPE_LABEL[f.type] ? t(FIELD_TYPE_LABEL[f.type]) : f.type}</Badge>
                                  <span>{f.label}</span>
                                  {f.required && <span className="text-destructive">*</span>}
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                        {(et.required_photos?.length ?? 0) > 0 && (
                          <div className="pt-2 border-t">
                            <p className="font-semibold flex items-center gap-1">
                              <Camera className="h-3 w-3" /> {t("Foto richieste:")}
                            </p>
                            <div className="grid grid-cols-2 gap-1 mt-1">
                              {et.required_photos.map((p) => (
                                <div key={p.key} className="flex items-center gap-1.5 text-xs">
                                  <Camera className="h-3 w-3 text-muted-foreground" />
                                  {p.label} {p.required && <span className="text-destructive">*</span>}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
    </div>
  );
}
