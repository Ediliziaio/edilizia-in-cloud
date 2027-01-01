import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * `wrapperClassName` arriva al riquadro che scorre, non alla tabella (09/11/2026).
 * Serve a dargli un'altezza massima: una tabella larga dentro un elenco lungo
 * ha la barra di scorrimento orizzontale in fondo a tutte le righe, e con
 * settemila fatture quella barra sta migliaia di pixel sotto lo schermo.
 *
 * `wrapperRef` dà il riquadro che scorre a chi ci mette sopra la barra di
 * scorrimento `BarraScorrimentoOrizzontale` (12/11/2026).
 */
const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement> & { wrapperClassName?: string; wrapperRef?: React.Ref<HTMLDivElement> }
>(({ className, wrapperClassName, wrapperRef, ...props }, ref) => (
  <div ref={wrapperRef} className={cn("relative w-full overflow-auto", wrapperClassName)}>
    <table ref={ref} data-ui="table" className={cn("w-full caption-bottom text-sm", className)} {...props} />
  </div>
));
Table.displayName = "Table";

const TableHeader = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => <thead ref={ref} className={cn("[&_tr]:border-b", className)} {...props} />,
);
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tbody ref={ref} className={cn("[&_tr:last-child]:border-0", className)} {...props} />
  ),
);
TableBody.displayName = "TableBody";

const TableFooter = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tfoot ref={ref} className={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", className)} {...props} />
  ),
);
TableFooter.displayName = "TableFooter";

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr
      ref={ref}
      className={cn("border-b transition-colors motion-reduce:transition-none data-[state=selected]:bg-muted hover:bg-muted/50 focus-within:bg-muted/60", className)}
      {...props}
    />
  ),
);
TableRow.displayName = "TableRow";

// 2026-05-27 (a11y audit): default scope="col". Senza, screen reader
// (VoiceOver/NVDA/JAWS) non annunciano "Colonna X" durante navigazione
// cella per cella su tabelle dati. Impatto sistemico: 615 <th> nel
// codebase, di cui solo 4 avevano scope esplicito.
// Il caller può sovrascrivere passando scope diverso (es. "row" per
// tabelle pivot).
const TableHead = React.forwardRef<HTMLTableCellElement, React.ThHTMLAttributes<HTMLTableCellElement>>(
  ({ className, scope = "col", ...props }, ref) => (
    <th
      ref={ref}
      scope={scope}
      className={cn(
        "h-12 px-4 text-left align-middle font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0",
        className,
      )}
      {...props}
    />
  ),
);
TableHead.displayName = "TableHead";

const TableCell = React.forwardRef<HTMLTableCellElement, React.TdHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <td ref={ref} className={cn("p-4 align-middle [&:has([role=checkbox])]:pr-0", className)} {...props} />
  ),
);
TableCell.displayName = "TableCell";

const TableCaption = React.forwardRef<HTMLTableCaptionElement, React.HTMLAttributes<HTMLTableCaptionElement>>(
  ({ className, ...props }, ref) => (
    <caption ref={ref} className={cn("mt-4 text-sm text-muted-foreground", className)} {...props} />
  ),
);
TableCaption.displayName = "TableCaption";

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };
