/**
 * SurveyTemplatePreview — anteprima interattiva del modello
 *
 * Mostra il modello con lo stesso motore che il tecnico vedrà
 * sul cantiere, ma:
 *   - Senza salvare niente in DB (state solo locale)
 *   - Senza upload foto/audio (componenti mock con icona placeholder)
 *   - Con 1 area di esempio pre-popolata
 *   - Con possibilità di aggiungere/togliere elementi per ogni element_type
 *   - Show_if conditional FUNZIONANTI così l'utente può testare la logica
 *     (es. spunto "Tapparella" e vedo apparire la sezione)
 *
 * Seconda scheda: tutti i campi del modello. «Azzera» svuota la prova.
 */
import { useMemo, useState } from "react";
import type {
  TemplateSchema, ElementTypeDefinition, PhotoChecklistItem,
  SurveyTemplateRow,
} from "@/types/surveys";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Eye, RotateCcw, ChevronDown,
  Camera, Mic, Plus, MapPin, Trash2,
} from "lucide-react";
import { SectionRenderer } from "@/components/surveys/engine/SectionRenderer";
import { cn } from "@/lib/utils";
import { CampiDelModello } from "./CampiDelModello";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface PreviewElement {
  id: string;
  type: string;
  values: Record<string, unknown>;
  quantity: number;
}

interface PreviewArea {
  id: string;
  name: string;
  area_data: Record<string, unknown>;
  elements: PreviewElement[];
}

interface SurveyTemplatePreviewProps {
  template: SurveyTemplateRow;
  onClose: () => void;
}

export function SurveyTemplatePreview({ template, onClose }: SurveyTemplatePreviewProps) {
  const tr = useT();
  const schema = template.schema as TemplateSchema;
  const [headerData, setHeaderData] = useState<Record<string, unknown>>({});
  // Auto-crea 1 elemento di esempio sul primo element_type così
  // l'utente vede subito i campi/sezioni senza dover cliccare Aggiungi
  const firstElementType = schema?.element_types?.[0];
  const [areas, setAreas] = useState<PreviewArea[]>([
    {
      id: "preview-area-1",
      name: schema?.area_definition?.name_suggestions?.[0] ?? tr("{nome} di esempio", { nome: template.area_label }),
      area_data: {},
      elements: firstElementType ? [{
        id: "preview-el-1",
        type: firstElementType.key,
        values: {},
        quantity: 1,
      }] : [],
    },
  ]);

  const reset = () => {
    setHeaderData({});
    setAreas([{
      id: "preview-area-1",
      name: schema?.area_definition?.name_suggestions?.[0] ?? tr("{nome} di esempio", { nome: template.area_label }),
      area_data: {},
      elements: firstElementType ? [{
        id: `preview-el-${Date.now()}`,
        type: firstElementType.key,
        values: {},
        quantity: 1,
      }] : [],
    }]);
  };

  const updateHeader = (key: string, value: unknown) => {
    setHeaderData((prev) => ({ ...prev, [key]: value }));
  };

  const updateAreaData = (areaId: string, key: string, value: unknown) => {
    setAreas((prev) => prev.map((a) =>
      a.id === areaId ? { ...a, area_data: { ...a.area_data, [key]: value } } : a,
    ));
  };

  const addElement = (areaId: string, elementType: string) => {
    setAreas((prev) => prev.map((a) =>
      a.id === areaId ? {
        ...a,
        elements: [...a.elements, {
          id: `preview-el-${Date.now()}`,
          type: elementType,
          values: {},
          quantity: 1,
        }],
      } : a,
    ));
  };

  const updateElementValue = (areaId: string, elementId: string, key: string, value: unknown) => {
    setAreas((prev) => prev.map((a) =>
      a.id === areaId ? {
        ...a,
        elements: a.elements.map((e) =>
          e.id === elementId ? { ...e, values: { ...e.values, [key]: value } } : e,
        ),
      } : a,
    ));
  };

  const removeElement = (areaId: string, elementId: string) => {
    setAreas((prev) => prev.map((a) =>
      a.id === areaId ? { ...a, elements: a.elements.filter((e) => e.id !== elementId) } : a,
    ));
  };

  const addArea = () => {
    const idx = areas.length + 1;
    const suggestion = schema?.area_definition?.name_suggestions?.[idx - 1];
    setAreas((prev) => [...prev, {
      id: `preview-area-${Date.now()}`,
      name: suggestion ?? `${template.area_label} ${idx}`,
      area_data: {},
      elements: [],
    }]);
  };

  const elementTypeByKey = useMemo(() => {
    const map = new Map<string, ElementTypeDefinition>();
    (schema?.element_types ?? []).forEach((et) => map.set(et.key, et));
    return map;
  }, [schema]);

  return (
    <Dialog open onOpenChange={(aperta) => { if (!aperta) onClose(); }}>
      <DialogContent className="max-w-4xl max-h-[92dvh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-5 pt-4 pb-3 border-b shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-primary" />
              <DialogTitle className="text-base">{tr("Anteprima — {name}", { name: String(template.name ?? "") })}</DialogTitle>
            </div>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="sm" onClick={reset} className="gap-1.5">
                <RotateCcw className="h-3.5 w-3.5" />
                {tr("Azzera")}
              </Button>
            </div>
          </div>
          <DialogDescription>
            {tr("Prova a compilarlo: non si salva niente. Foto e note vocali qui sono spente.")}
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="form" className="flex min-h-0 flex-1 flex-col">
          <TabsList className="w-full justify-start rounded-none border-b bg-transparent px-3 shrink-0">
            <TabsTrigger value="form">{tr("Come lo vede il tecnico")}</TabsTrigger>
            <TabsTrigger value="campi">{tr("Tutti i campi")}</TabsTrigger>
          </TabsList>

          {/* Native overflow-y-auto — ScrollArea Radix non funzionava
              dentro Tabs+flex su alcuni browser. Native scroll è più affidabile. */}
          <div className="flex-1 overflow-y-auto min-h-0">
            <div className="p-4 space-y-4">

              <TabsContent value="form" className="mt-0 space-y-4">
                {/* Header sections */}
                {(schema?.header_schema?.length ?? 0) > 0 && (
                  <section>
                    <h3 className="mb-2 text-sm font-semibold">{tr("Dati iniziali del sopralluogo ({n} sezioni)", { n: schema.header_schema.length })}</h3>
                    <div className="space-y-2">
                      {schema.header_schema.map((sec) => (
                        <SectionRenderer
                          key={sec.key}
                          section={sec}
                          values={headerData}
                          onChange={(k, v) => updateHeader(k, v)}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Aree */}
                <section>
                  <h3 className="mb-2 text-sm font-semibold flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5" />
                    {template.area_label_plural} ({areas.length})
                  </h3>
                  <div className="space-y-3">
                    {areas.map((area) => (
                      <PreviewAreaCard
                        key={area.id}
                        area={area}
                        schema={schema}
                        elementTypeByKey={elementTypeByKey}
                        onUpdateData={(k, v) => updateAreaData(area.id, k, v)}
                        onAddElement={(t) => addElement(area.id, t)}
                        onUpdateElement={(eid, k, v) => updateElementValue(area.id, eid, k, v)}
                        onRemoveElement={(eid) => removeElement(area.id, eid)}
                      />
                    ))}
                    <Button
                      variant="outline"
                      onClick={addArea}
                      className="w-full gap-2 border-dashed"
                    >
                      <Plus className="h-4 w-4" />
                      {tr("Aggiungi {cosa}", { cosa: template.area_label.toLowerCase() })}
                    </Button>
                  </div>
                </section>

                {/* Foto generali (mock) */}
                {(schema?.general_required_photos?.length ?? 0) > 0 && (
                  <section>
                    <h3 className="mb-2 text-sm font-semibold flex items-center gap-2">
                      <Camera className="h-3.5 w-3.5" />
                      {tr("Foto generali ({n})", { n: schema.general_required_photos.length })}
                    </h3>
                    <MockPhotoChecklist photos={schema.general_required_photos} />
                  </section>
                )}
              </TabsContent>

              <TabsContent value="campi" className="mt-0">
                <CampiDelModello template={template} />
              </TabsContent>

            </div>
          </div>
        </Tabs>

        <DialogFooter className="px-5 py-3 border-t shrink-0">
          <Button variant="outline" onClick={onClose}>{tr("Chiudi anteprima")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────────────────────────────────────────────────────────

function PreviewAreaCard({
  area, schema, elementTypeByKey,
  onUpdateData, onAddElement, onUpdateElement, onRemoveElement,
}: {
  area: PreviewArea;
  schema: TemplateSchema;
  elementTypeByKey: Map<string, ElementTypeDefinition>;
  onUpdateData: (k: string, v: unknown) => void;
  onAddElement: (elementType: string) => void;
  onUpdateElement: (elementId: string, k: string, v: unknown) => void;
  onRemoveElement: (elementId: string) => void;
}) {
  const t = useT();
  const areaFields = schema?.area_definition?.fields ?? [];

  return (
    <Card className="overflow-hidden">
      <CardHeader className="p-3 bg-muted/40 flex-row items-center gap-2 space-y-0">
        <MapPin className="h-4 w-4 text-primary shrink-0" />
        <span className="font-semibold text-sm flex-1">{area.name}</span>
        <Badge variant="outline" className="text-xs">
          {t(area.elements.length === 1 ? "{n} elemento" : "{n} elementi", { n: area.elements.length })}
        </Badge>
      </CardHeader>
      <CardContent className="p-3 space-y-3">
        {areaFields.length > 0 && (
          <SectionRenderer
            section={{
              key: "area_fields",
              label: t("Dati area"),
              fields: areaFields,
              collapsible: false,
              default_open: true,
            }}
            values={area.area_data}
            onChange={onUpdateData}
          />
        )}

        {/* ELEMENTI prima (subito visibili) */}
        {area.elements.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              {t("Elementi rilevati ({n})", { n: area.elements.length })}
            </p>
            {area.elements.map((el, idx) => {
              const type = elementTypeByKey.get(el.type);
              if (!type) return null;
              return (
                <PreviewElementCard
                  key={el.id}
                  element={el}
                  elementType={type}
                  index={idx}
                  onUpdate={(k, v) => onUpdateElement(el.id, k, v)}
                  onRemove={() => onRemoveElement(el.id)}
                />
              );
            })}
          </div>
        )}

        {/* Add element — bottone GRANDE e arancione subito sotto gli elementi */}
        {(schema?.element_types?.length ?? 0) === 1 ? (
          <Button
            variant="outline"
            onClick={() => onAddElement(schema.element_types[0].key)}
            className="w-full gap-2 border-dashed"
          >
            <Plus className="h-5 w-5" />
            {t("Aggiungi {cosa}", { cosa: schema.element_types[0].label })}
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="w-full gap-2 border-dashed"
              >
                <Plus className="h-5 w-5" />
                {area.elements.length > 0 ? t("Aggiungi un altro elemento") : t("Aggiungi elemento (Infisso, Tapparella, Persiana, ecc.)")}
                <ChevronDown className="h-4 w-4 ml-auto" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-80 max-h-80 overflow-y-auto">
              {(schema?.element_types ?? []).map((et) => (
                <DropdownMenuItem
                  key={et.key}
                  onClick={() => onAddElement(et.key)}
                  className="flex-col items-start gap-0.5 py-2"
                >
                  <span className="font-medium text-sm">{et.label}</span>
                  {et.description && (
                    <span className="text-xs text-muted-foreground line-clamp-2">{et.description}</span>
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {/* Foto stanza in fondo (dopo gli elementi) */}
        {schema?.area_definition?.required_photos && schema.area_definition.required_photos.length > 0 && (
          <MockPhotoChecklist photos={schema.area_definition.required_photos} />
        )}
      </CardContent>
    </Card>
  );
}

function PreviewElementCard({
  element, elementType, index, onUpdate, onRemove,
}: {
  element: PreviewElement;
  elementType: ElementTypeDefinition;
  index: number;
  onUpdate: (k: string, v: unknown) => void;
  onRemove: () => void;
}) {
  const t = useT();
  return (
    <Card>
      <CardHeader className="p-3 pb-2 flex-row items-center gap-2 space-y-0">
        <Badge variant="outline" className="font-mono text-xs">#{index + 1}</Badge>
        <p className="font-semibold text-sm flex-1">{elementType.label}</p>
        <Button variant="ghost" size="icon" onClick={onRemove} className="h-9 w-9 text-destructive" aria-label={t("Togli {nome}", { nome: elementType.label })}>
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </CardHeader>
      <CardContent className="p-3 pt-0 space-y-2">
        {elementType.sections.map((section) => (
          <SectionRenderer
            key={section.key}
            section={section}
            values={element.values}
            onChange={onUpdate}
          />
        ))}
        {(elementType.required_photos?.length ?? 0) > 0 && (
          <MockPhotoChecklist photos={elementType.required_photos!} />
        )}
        <div className="rounded-lg border bg-muted/10 p-2 flex items-center gap-2 text-xs">
          <Mic className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-muted-foreground">{t("Nota vocale (disattivata in anteprima)")}</span>
        </div>
      </CardContent>
    </Card>
  );
}

function MockPhotoChecklist({ photos }: { photos: PhotoChecklistItem[] }) {
  const t = useT();
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground flex items-center gap-1">
        <Camera className="h-3 w-3" />
        {t("Foto richieste ({n})", { n: photos.length })}
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {photos.map((item) => (
          <div
            key={item.key}
            className={cn(
              "rounded-lg border border-dashed p-3 text-center flex flex-col items-center gap-1",
              item.required ? "border-rose-300 bg-rose-50/30" : "border-muted-foreground/30 bg-muted/10",
            )}
          >
            <Camera className={cn("h-6 w-6", item.required ? "text-rose-500" : "text-muted-foreground")} />
            <p className="text-xs font-medium leading-tight">
              {item.label} {item.required && <span className="text-rose-500">*</span>}
            </p>
            {item.hint && (
              <p className="text-[11px] text-muted-foreground leading-tight line-clamp-2">{item.hint}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
