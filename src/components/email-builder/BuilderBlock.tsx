import { GripVertical, Copy, Trash2, ChevronUp, ChevronDown, Plus, Type, ImageIcon, MousePointerClick, Minus, Code, ExternalLink } from "lucide-react";
import type { DraggableSyntheticListeners } from "@dnd-kit/core";
import DOMPurify from "dompurify";
import { BuilderBlock as BuilderBlockType, TextProps, ImageProps, ButtonProps, DividerProps, SpacerProps, HtmlProps, ColumnsProps, getColumnWidths, BlockType } from "./builderTypes";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const CHILD_BLOCK_OPTIONS: { type: BlockType; label: string; icon: React.ReactNode }[] = [
  { type: "text", label: "Testo", icon: <Type className="h-3.5 w-3.5" /> },
  { type: "image", label: "Immagine", icon: <ImageIcon className="h-3.5 w-3.5" /> },
  { type: "button", label: "Pulsante", icon: <MousePointerClick className="h-3.5 w-3.5" /> },
  { type: "divider", label: "Divider", icon: <Minus className="h-3.5 w-3.5" /> },
  { type: "spacer", label: "Spaziatore", icon: <span className="h-3.5 w-3.5 inline-block border-t border-dashed" /> },
  { type: "html", label: "HTML", icon: <Code className="h-3.5 w-3.5" /> },
];

interface BuilderBlockProps {
  block: BuilderBlockType;
  isSelected: boolean;
  onSelect: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  isFirst: boolean;
  isLast: boolean;
  dragHandleProps?: DraggableSyntheticListeners;
  onAddChildBlock?: (parentId: string, colIndex: number, childType: BlockType) => void;
  onDeleteChildBlock?: (parentId: string, colIndex: number, childId: string) => void;
  onSelectChildBlock?: (childBlock: BuilderBlockType) => void;
  selectedChildBlockId?: string | null;
  onInlineEdit?: (blockId: string, partial: Partial<BuilderBlockType["props"]>) => void;
}

export function BuilderBlock({ block, isSelected, onSelect, onDuplicate, onDelete, onMoveUp, onMoveDown, isFirst, isLast, dragHandleProps, onAddChildBlock, onDeleteChildBlock, onSelectChildBlock, selectedChildBlockId, onInlineEdit }: BuilderBlockProps) {
  const t = useT();
  const renderContent = () => {
    switch (block.type) {
      case "text": {
        const p = block.props as TextProps;
        return (
          <div
            contentEditable={isSelected}
            suppressContentEditableWarning
            style={{ fontFamily: p.fontFamily, fontSize: p.fontSize, color: p.color, textAlign: p.textAlign, fontWeight: p.fontWeight, lineHeight: 1.5, outline: "none", cursor: isSelected ? "text" : "pointer" }}
            dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(p.content) }}
            onBlur={(e) => onInlineEdit?.(block.id, { content: e.currentTarget.innerHTML })}
            onClick={(e) => { if (isSelected) e.stopPropagation(); }}
          />
        );
      }
      case "image": {
        const p = block.props as ImageProps;
        return p.src ? (
          <div style={{ textAlign: p.align }}>
            <img loading="lazy" src={p.src} alt={p.alt} style={{ width: p.width, maxWidth: "100%", height: "auto" }} />
          </div>
        ) : (
          <div className="flex items-center justify-center h-24 bg-muted/50 rounded border-2 border-dashed border-muted-foreground/20 text-sm text-muted-foreground">
            {t("Inserisci URL immagine →")}
          </div>
        );
      }
      case "button": {
        const p = block.props as ButtonProps;
        const urlDisplay = p.url
          ? p.url.length > 55 ? p.url.slice(0, 55) + "…" : p.url
          : null;
        return (
          <div style={{ textAlign: p.align, padding: "8px 0" }}>
            <span
              contentEditable={isSelected}
              suppressContentEditableWarning
              style={{
                display: "inline-block", backgroundColor: p.backgroundColor, color: p.textColor,
                padding: `${p.paddingY ?? "12px"} ${p.paddingX ?? "24px"}`, borderRadius: p.borderRadius,
                fontWeight: "bold", fontSize: p.fontSize ?? "16px",
                outline: "none", cursor: isSelected ? "text" : "pointer",
                width: p.fullWidth ? "100%" : undefined, textAlign: p.fullWidth ? "center" : undefined,
              }}
              onBlur={(e) => onInlineEdit?.(block.id, { text: e.currentTarget.textContent || "" })}
              onClick={(e) => { if (isSelected) e.stopPropagation(); }}
            >
              {p.text}
            </span>
            {/* URL badge — sempre visibile sul canvas per chiarezza */}
            <div style={{ textAlign: p.align, marginTop: "4px" }}>
              {urlDisplay ? (
                <span
                  title={p.url}
                  style={{
                    display: "inline-flex", alignItems: "center", gap: "3px",
                    fontSize: "11px", color: "#6B7280", fontFamily: "monospace",
                    background: "#F3F4F6", borderRadius: "4px", padding: "2px 6px",
                    border: "1px solid #E5E7EB",
                  }}
                >
                  <ExternalLink style={{ width: "10px", height: "10px", flexShrink: 0 }} />
                  {urlDisplay}
                </span>
              ) : (
                <span style={{ fontSize: "11px", color: "#EF4444", fontFamily: "sans-serif" }}>
                  {t("⚠ URL non impostato — clicca il blocco per aggiungere il link")}
                </span>
              )}
            </div>
          </div>
        );
      }
      case "divider": {
        const p = block.props as DividerProps;
        return <hr style={{ border: "none", borderTop: `${p.thickness} solid ${p.color}`, margin: `${p.margin} 0` }} />;
      }
      case "spacer": {
        const p = block.props as SpacerProps;
        return <div style={{ height: p.height }} className="bg-muted/20 rounded border border-dashed border-muted-foreground/10" />;
      }
      case "html": {
        const p = block.props as HtmlProps;
        return <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(p.code) }} />;
      }
      case "columns": {
        const p = block.props as ColumnsProps;
        const widths = getColumnWidths(p.layout);
        const children = block.children || [];
        return (
          <div style={{ display: "flex", gap: p.gap }}>
            {widths.map((w, i) => (
              <div key={i} style={{ width: w, minHeight: "48px" }} className="border border-dashed border-muted-foreground/20 rounded p-2">
                {(children[i] || []).map((child) => (
                  <div
                    key={child.id}
                    className={`mb-1 relative group/child rounded transition-all cursor-pointer ${selectedChildBlockId === child.id ? "ring-2 ring-primary" : "hover:ring-1 hover:ring-muted-foreground/30"}`}
                    onClick={(e) => { e.stopPropagation(); onSelectChildBlock?.(child); }}
                  >
                    <div className={`absolute -top-2 right-0 z-10 transition-opacity ${selectedChildBlockId === child.id ? "opacity-100" : "opacity-0 group-hover/child:opacity-100"}`}>
                      <Button aria-label={t("Elimina")}
                        variant="ghost"
                        size="icon"
                        className="h-5 w-5 bg-background border shadow-sm text-destructive hover:text-destructive"
                        onClick={(e) => { e.stopPropagation(); onDeleteChildBlock?.(block.id, i, child.id); }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                    <div className="p-1">
                      <BuilderBlock
                        block={child}
                        isSelected={selectedChildBlockId === child.id}
                        onSelect={() => onSelectChildBlock?.(child)}
                        onDuplicate={() => {}}
                        onDelete={() => onDeleteChildBlock?.(block.id, i, child.id)}
                        onMoveUp={() => {}}
                        onMoveDown={() => {}}
                        isFirst
                        isLast
                        onInlineEdit={onInlineEdit}
                      />
                    </div>
                  </div>
                ))}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="w-full h-7 text-xs text-muted-foreground border border-dashed border-muted-foreground/20 hover:border-primary/50 mt-1">
                      <Plus className="h-3 w-3 mr-1" /> {t("Aggiungi")}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="bg-background z-50">
                    {CHILD_BLOCK_OPTIONS.map((opt) => (
                      <DropdownMenuItem key={opt.type} onClick={(e) => { e.stopPropagation(); onAddChildBlock?.(block.id, i, opt.type); }}>
                        {opt.icon}
                        <span className="ml-2">{t(opt.label)}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ))}
          </div>
        );
      }
      default:
        return null;
    }
  };

  return (
    <div
      className={`group relative rounded-md transition-all ${isSelected ? "ring-2 ring-primary shadow-sm" : "hover:ring-1 hover:ring-muted-foreground/20"}`}
      onClick={(e) => { e.stopPropagation(); onSelect(); }}
    >
      {/* Hover toolbar */}
      <div className={`absolute -top-3 right-3 z-10 flex items-center gap-0.5 bg-background border rounded-md shadow-sm px-1 py-0.5 transition-opacity ${isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
        <div {...dragHandleProps} className="cursor-grab p-0.5">
          <GripVertical className="h-3.5 w-3.5 text-muted-foreground" />
        </div>
        {!isFirst && (
          <Button aria-label={t("Sposta su")} variant="ghost" size="icon" className="h-6 w-6" onClick={(e) => { e.stopPropagation(); onMoveUp(); }}>
            <ChevronUp className="h-3.5 w-3.5" />
          </Button>
        )}
        {!isLast && (
          <Button aria-label={t("Sposta giù")} variant="ghost" size="icon" className="h-6 w-6" onClick={(e) => { e.stopPropagation(); onMoveDown(); }}>
            <ChevronDown className="h-3.5 w-3.5" />
          </Button>
        )}
        <Button aria-label={t("Copia")} variant="ghost" size="icon" className="h-6 w-6" onClick={(e) => { e.stopPropagation(); onDuplicate(); }}>
          <Copy className="h-3.5 w-3.5" />
        </Button>
        <Button aria-label={t("Elimina")} variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:text-destructive" onClick={(e) => { e.stopPropagation(); onDelete(); }}>
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="p-4">{renderContent()}</div>
    </div>
  );
}
