/** Trascinare e scegliere nella Programmazione: le stesse regole per la Giornata e per la lavagna «Pianifica».
 * L'id trascinabile è `${kind}:${id}:${da}`; le zone sono l'id dell'intervento oppure ZONA_ELENCO (toglie). */
import type { ReactNode } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { cn } from "@/lib/utils";
import type { PersonaGiorno } from "@/lib/programmazione/giornata";

export type Trascinato =
  | { kind: "persona"; id: string; da: string | null }
  | { kind: "mezzo"; id: string; da: string | null }
  | { kind: "squadra"; id: string; da: null }
  | { kind: "esterno"; id: string; da: string | null }
  /** I componenti di una squadra presenti in un intervento: si spostano tutti insieme. */
  | { kind: "gruppo"; completa?: boolean; id: string; da: string; persone: string[] }
  /** Una carta della lavagna: lasciata su un altro giorno, il cantiere passa a quel giorno. */
  | { kind: "carta"; id: string; da: null }
  /** Un blocco del calendario del giorno: si sposta d'orario. */
  | { kind: "blocco"; id: string; da: null };

export const ZONA_ELENCO = "elenco";
/** Zona di un giorno nella colonna di sinistra: `giorno:AAAA-MM-GG`. */
export const ZONA_GIORNO = "giorno:";


export function iniziali(p: { nome: string; cognome: string }) {
  return `${p.nome?.[0] ?? ""}${p.cognome?.[0] ?? ""}`.toUpperCase() || "?";
}

export function Avatar({ p, piccolo = false }: { p: PersonaGiorno; piccolo?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn("flex shrink-0 items-center justify-center rounded-full font-semibold text-white", piccolo ? "h-5 w-5 text-[9px]" : "h-6 w-6 text-[10px]")}
      style={{ backgroundColor: p.colore || "#64748B" }}
    >
      {iniziali(p)}
    </span>
  );
}

/** Un elemento che si può trascinare o toccare per sceglierlo. */
export function Trascinabile({ dato, children, className, scelto, onScegli, disabled = false }: {
  dato: Trascinato;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
  scelto?: boolean;
  onScegli?: () => void;
}) {
  const id = `${dato.kind}:${dato.id}:${dato.da ?? ZONA_ELENCO}`;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id, data: dato, disabled });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={(e) => { e.stopPropagation(); if (!disabled) onScegli?.(); }}
      onKeyDown={(e) => { if (!disabled && e.key === "Enter") { e.preventDefault(); e.stopPropagation(); onScegli?.(); } else listeners?.onKeyDown?.(e); }}
      aria-disabled={disabled || undefined}
      className={cn(
        "select-none outline-none focus-visible:ring-2 focus-visible:ring-orange-400",
        !disabled && "touch-none cursor-grab active:cursor-grabbing",
        isDragging && "opacity-30",
        scelto && "ring-2 ring-orange-500 ring-offset-1",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Zona({ id, children, className, attiva }: { id: string; children: ReactNode; className?: string; attiva?: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={cn(className, (isOver || attiva) && "ring-2 ring-orange-400 ring-offset-1 bg-orange-50/60")}>
      {children}
    </div>
  );
}
