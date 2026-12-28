/**
 * Menu a tendina con la ricerca dentro (28/12/2026): si apre sotto il campo, si cerca e si spunta. Serve al dettaglio del
 * movimento per fatture, pagamenti, commesse, mezzi e altri riferimenti. Le scelte restano fuori dalla tendina, nella
 * finestra: chiudendola non si perde niente.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronsUpDown, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { focusInizialeMobile } from "@/lib/focusInizialeMobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function TendinaRicerca({ testo, etichettaCampo, segnaposto, cerca, onCerca, caricando = false, apertaSubito = true, piede, children }: {
  /** Quello che si legge sul campo chiuso. */
  testo: string;
  etichettaCampo: string;
  segnaposto: string;
  cerca: string;
  onCerca: (testo: string) => void;
  caricando?: boolean;
  apertaSubito?: boolean;
  piede?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const [aperta, setAperta] = useState(apertaSubito);
  const campo = useRef<HTMLButtonElement | null>(null);
  // Su telefono il campo nasce sotto il bordo della finestra: lo si porta in alto, così la tendina ha posto sotto.
  useEffect(() => {
    if (aperta) campo.current?.scrollIntoView?.({ block: window.matchMedia?.("(max-width: 899px)").matches ? "start" : "nearest" });
  }, [aperta]);
  return (
    <Popover open={aperta} onOpenChange={setAperta}>
      <PopoverTrigger asChild>
        <Button ref={campo} type="button" variant="outline" role="combobox" aria-expanded={aperta} aria-label={testo}
          className="h-10 w-full scroll-mt-3 justify-start gap-2 bg-background px-3 text-left font-normal text-muted-foreground">
          <Search className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{testo}</span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} onOpenAutoFocus={focusInizialeMobile()} aria-label={testo}
        className="flex max-h-[min(19.5rem,var(--radix-popover-content-available-height))] w-[max(18rem,var(--radix-popover-trigger-width))] max-w-[calc(100vw-1.5rem)] flex-col p-0">
        <div className="relative shrink-0 border-b">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label={etichettaCampo} value={cerca} onChange={(e) => onCerca(e.target.value)} placeholder={segnaposto}
            className="h-11 rounded-none border-0 px-9 text-base shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 sm:text-sm" />
          {caricando && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
          {caricando && <p role="status" className="sr-only">{t("Ricerca in corso…")}</p>}
          {children}
        </div>
        {piede && <div className="shrink-0 border-t px-3 py-2">{piede}</div>}
      </PopoverContent>
    </Popover>
  );
}
