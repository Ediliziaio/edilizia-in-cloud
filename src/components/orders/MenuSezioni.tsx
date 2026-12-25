// Il menu delle sezioni da telefono (25/12/2026), dentro una scheda della commessa, di un ticket o di «Organizza lavoro».
// Prima era una tendina e sembrava un campo da compilare. Ora le sezioni si vedono e si toccano, si scorrono col dito,
// e la griglia a destra le apre tutte insieme con le icone. Da tablet e computer resta la barra di OrderWorkspaceNav.
import { useLayoutEffect, useRef } from "react";
import {
  Banknote, BookOpen, Boxes, CalendarRange, ClipboardCheck, ClipboardList, Clock, FileDiff, FileText, Files, HardHat, LayoutGrid, ListTree, MessageSquareQuote,
  Package, Percent, Receipt, Ruler, ShieldCheck, ShoppingCart, TrendingUp, Truck, Users, Wrench, type LucideIcon,
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const ICONE: Record<string, LucideIcon> = {
  lavorazioni: HardHat, cronoprogramma: CalendarRange, sopralluoghi: Ruler, ufficio: ClipboardCheck, attivita: ClipboardCheck, squadra: Clock,
  diario: ClipboardList, rapportini: ClipboardList, giornale: BookOpen, collaudo: Wrench, sicurezza: ShieldCheck, intervento: MessageSquareQuote, documenti: Files,
  articoli: Package, offerte: MessageSquareQuote, acquisti: ShoppingCart, bolle: Truck, magazzino: Boxes,
  tutte: ListTree, fornitori: Receipt, subappaltatori: HardHat, manodopera: Users, altri: FileText,
  rendiconto: FileText, margini: TrendingUp, pagamenti: Banknote, varianti: FileDiff, sal: Percent,
};
/** Fino a tre sezioni stanno in vista da sole: la griglia sarebbe un tasto in più per niente. */
const CON_GRIGLIA = 4;

export function MenuSezioni<T extends string>({ label, views, value, onChange, counts, spenta }: {
  label: string;
  views: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  counts?: Partial<Record<T, number | null | undefined>>;
  spenta?: boolean;
}) {
  const t = useT();
  const fila = useRef<HTMLDivElement>(null);
  // La sezione aperta resta in vista nella fila. Si sposta solo la fila: scrollIntoView muoverebbe anche la pagina.
  useLayoutEffect(() => {
    const f = fila.current, attiva = f?.querySelector<HTMLElement>("[aria-current]");
    if (f && attiva) f.scrollLeft = attiva.offsetLeft - (f.clientWidth - attiva.offsetWidth) / 2;
  }, [value, views.length]);
  const numero = (v: T) => { const n = counts?.[v]; return typeof n === "number" && n > 0 ? n : null; };
  const scegli = (v: T) => { if (v !== value) onChange(v); };

  return (
    <nav data-order-navigation aria-label={t(label)} className="flex min-h-0 items-center gap-2">
      <div ref={fila} className="relative flex min-w-0 flex-1 gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {views.map((v) => {
          const attiva = v.value === value, n = numero(v.value);
          return (
            <button key={v.value} type="button" disabled={spenta} aria-current={attiva ? "page" : undefined} onClick={() => scegli(v.value)}
              className={cn("inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-60",
                attiva ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground")}>
              {t(v.label)}
              {n !== null && <span className={cn("text-xs tabular-nums", attiva ? "opacity-80" : "text-muted-foreground")}>{n}</span>}
            </button>
          );
        })}
      </div>
      {views.length >= CON_GRIGLIA && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" disabled={spenta} aria-label={t("Tutte le sezioni")}
              className="grid size-11 shrink-0 place-items-center rounded-full border border-border bg-card text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted disabled:opacity-60">
              <LayoutGrid className="size-5" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={8} collisionPadding={12}
            className="grid max-h-[var(--radix-dropdown-menu-content-available-height)] w-[calc(100vw-24px)] max-w-md grid-cols-2 gap-1.5 overflow-y-auto rounded-2xl p-2">
            {views.map((v) => {
              const attiva = v.value === value, n = numero(v.value), Icona = ICONE[v.value] ?? FileText;
              return (
                <DropdownMenuItem key={v.value} aria-current={attiva ? "page" : undefined} onSelect={() => scegli(v.value)}
                  className={cn("min-h-14 gap-2.5 rounded-xl px-3 py-2 text-sm font-medium leading-tight max-[359px]:gap-1.5 max-[359px]:px-1.5 max-[359px]:text-[13px]", attiva && "bg-primary/10 text-primary")}>
                  <Icona className={cn("size-5 shrink-0", !attiva && "text-muted-foreground")} aria-hidden="true" />
                  <span className="min-w-0 flex-1">{t(v.label)}</span>
                  {n !== null && <span className="text-xs tabular-nums text-muted-foreground">{n}</span>}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </nav>
  );
}
