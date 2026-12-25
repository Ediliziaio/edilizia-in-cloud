import { forwardRef } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";
import { coloreTinta, type Tinta } from "@/lib/cruscotto/tinte";

const gia = new WeakMap<LucideIcon, Partial<Record<Tinta, LucideIcon>>>();

/** La stessa icona, col colore di un'area: sempre lo stesso componente, così la scheda non si ridisegna. */
export function iconaColorata(Icona: LucideIcon, tinta: Tinta): LucideIcon {
  const sue = gia.get(Icona) ?? {};
  gia.set(Icona, sue);
  return sue[tinta] ??= forwardRef<SVGSVGElement, LucideProps>(function IconaColorata(props, ref) {
    return <Icona ref={ref} {...props} style={{ ...props.style, color: coloreTinta(tinta) }} />;
  });
}
