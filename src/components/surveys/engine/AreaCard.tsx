/**
 * AreaCard — UN'area (stanza/falda/facciata) con campi area + lista elementi
 */
import { useIsMobile } from "@/hooks/use-mobile";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useState } from "react";
import type {
  AreaDefinition,
  ElementTypeDefinition,
  SurveyAreaRow,
  SurveyElementRow,
  SurveyMediaRow,
} from "@/types/surveys";
import { SectionRenderer } from "./SectionRenderer";
import { PhotoChecklist } from "./PhotoChecklist";
import { FreePhotoUpload } from "./FreePhotoUpload";
import { ElementCard } from "./ElementCard";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MapPin, Plus, Trash2, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { availableSurveyTypes } from "@/lib/surveys/availableTypes";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface AreaCardProps {
  area: SurveyAreaRow;
  areaDefinition: AreaDefinition;
  elementTypes: ElementTypeDefinition[];
  elements: SurveyElementRow[];
  media: SurveyMediaRow[];
  surveyId: string;
  onAreaChange: (id: string, patch: Partial<SurveyAreaRow>) => void;
  onAreaDelete: () => void;
  onElementAdd: (elementType: string) => void;
  onElementOpen: (id: string) => void;
  onElementDuplicate: (id: string) => void;
  onElementDelete: (id: string) => void;
  /** Telefono: c'è una bozza di misure non ancora salvata per questo elemento. */
  conBozza?: (elementId: string) => boolean;
  onMediaAdded?: (m: SurveyMediaRow) => void;
  onMediaDeleted?: (id: string) => void;
}

export function AreaCard({
  area,
  areaDefinition,
  elementTypes: originalElementTypes,
  elements,
  media,
  surveyId,
  onAreaChange,
  onAreaDelete,
  onElementAdd,
  onElementOpen,
  onElementDuplicate,
  onElementDelete,
  conBozza,
  onMediaAdded,
  onMediaDeleted,
}: AreaCardProps) {
  const [expanded, setExpanded] = useState(true);
  const tr = useT();
  const telefono = useIsMobile(), inLinea = useOnlineStatus();
  const fermo = telefono && !inLinea;
  const elementTypes = availableSurveyTypes(originalElementTypes);
  const areaMedia = media.filter((m) => m.area_id === area.id && !m.element_id);
  const elementCount = elements.length;

  // Costruisci una FieldSection sintetica dai fields dell'area
  const areaSection = {
    key: "area_fields",
    label: "Dati area",
    fields: areaDefinition.fields,
    collapsible: false,
    default_open: true,
  };

  return (
    <Card className="overflow-hidden">
      <CardHeader className="p-3 border-b bg-muted/40 flex-row items-center gap-2 space-y-0">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2 flex-1 min-w-0"
        >
          {expanded ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
          <MapPin className="h-4 w-4 text-orange-600 shrink-0" />
          <Input
            value={area.name}
            onChange={(e) => onAreaChange(area.id, { name: e.target.value })}
            onClick={(e) => e.stopPropagation()}
            placeholder={tr("Nome area (es. Soggiorno, Falda Sud)")}
            className="h-11 sm:h-9 font-semibold flex-1 min-w-0"
            list={`area-suggestions-${area.id}`}
          />
          <datalist id={`area-suggestions-${area.id}`}>
            {(areaDefinition.name_suggestions ?? []).map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </button>
        <span className="text-xs text-muted-foreground shrink-0">
          {tr(elementCount === 1 ? "{n} elemento" : "{n} elementi", { n: elementCount })}
        </span>
        <Button
          variant="ghost"
          size="icon"
          onClick={onAreaDelete}
          className="h-11 w-11 text-destructive sm:h-8 sm:w-8" aria-label={tr("Elimina area")}
          title={tr("Elimina area")}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </CardHeader>

      {expanded && (
        <CardContent className="p-3 space-y-3">
          {areaDefinition.fields.length > 0 && (
            <SectionRenderer
              section={areaSection}
              values={area.area_data ?? {}}
              onChange={(k, v) =>
                onAreaChange(area.id, {
                  area_data: { [k]: v },
                })
              }
            />
          )}

          {(areaDefinition.required_photos?.length ?? 0) > 0 && (
            <PhotoChecklist
              items={areaDefinition.required_photos!}
              surveyId={surveyId}
              areaId={area.id}
              media={areaMedia}
              onMediaAdded={onMediaAdded}
              onMediaDeleted={onMediaDeleted}
            />
          )}

          <FreePhotoUpload
            surveyId={surveyId}
            areaId={area.id}
            media={areaMedia}
            onMediaAdded={onMediaAdded}
            onMediaDeleted={onMediaDeleted}
            label={tr("Altre foto area")}
          />

          {/* Lista elementi */}
          {elements.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                {tr("Elementi rilevati")}
              </p>
              {elements
                .sort((a, b) => a.position - b.position)
                .map((el, idx) => {
                  const type = elementTypes.find(
                    (t) => t.key === el.element_type,
                  );
                  if (!type) return null;
                  return (
                    <ElementCard
                      key={el.id}
                      element={el}
                      elementType={type}
                      index={idx}
                      surveyId={surveyId}
                      media={media}
                      daSalvare={conBozza?.(el.id)}
                      onOpen={() => onElementOpen(el.id)}
                      onDuplicate={() => onElementDuplicate(el.id)}
                      onDelete={() => onElementDelete(el.id)}
                      onMediaAdded={onMediaAdded}
                      onMediaDeleted={onMediaDeleted}
                    />
                  );
                })}
            </div>
          )}

          {/* Add element dropdown */}
          {elementTypes.length === 1 ? (
            <Button
              variant="outline"
              disabled={fermo}
              onClick={() => onElementAdd(elementTypes[0].key)}
              className={cn(
                "w-full gap-2 border-dashed border-2",
                "min-h-11 border-border hover:bg-muted/50",
              )}
            >
              <Plus className="h-4 w-4" />
              {tr("Aggiungi {tipo}", { tipo: tr(elementTypes[0].label) })}
            </Button>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  disabled={fermo}
                  className="min-h-11 w-full gap-2 border-dashed border-2 border-border hover:bg-muted/50"
                >
                  <Plus className="h-4 w-4" />
                  {tr("Aggiungi elemento")}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                {elementTypes.map((t) => (
                  <DropdownMenuItem
                    key={t.key}
                    onClick={() => onElementAdd(t.key)}
                  >
                    {tr(t.label)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </CardContent>
      )}
    </Card>
  );
}
