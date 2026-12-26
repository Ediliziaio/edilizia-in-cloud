/**
 * Sotto il titolo del Cruscotto (25/12/2026): chi vede la dashboard aperta e se è quella che si apre per prima.
 * Premendo si aprono tutte, le quattro pronte e quelle create, ognuna con la stessa cosa scritta accanto.
 */
import { useState } from "react";
import { ChevronDown, Star } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export interface VoceDashboard {
  id: string;
  nome: string;
  chi: string;
  /** Si apre entrando nel Cruscotto. */
  prima: boolean;
  /** Assente se non si può scegliere: è di un collega, o è una pronta che non è la propria di partenza. */
  onPrima?: () => void;
}

function Riga({ voce: v, aperta, onApri }: { voce: VoceDashboard; aperta: boolean; onApri: () => void }) {
  const t = useT();
  const stella = <Star aria-hidden="true" className={cn("h-4 w-4", v.prima && "fill-orange-500 text-orange-500")} />;
  const azione = v.prima ? t("Si apre per prima") : t("Apri per prima «{nome}»", { nome: v.nome });
  return (
    <li className={cn("flex items-center gap-1 rounded-lg pr-1 hover:bg-muted/60", aperta && "bg-muted")}>
      <button type="button" aria-current={aperta || undefined} onClick={onApri} className="min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="block truncate text-sm font-semibold text-foreground">{v.nome}</span>
        <span className="block truncate text-xs text-muted-foreground">{v.chi}{v.prima && ` · ${t("si apre per prima")}`}</span>
      </button>
      {v.prima && !v.onPrima ? <span className="p-2" title={azione}>{stella}</span> : v.onPrima && (
        <button type="button" aria-label={azione} aria-pressed={v.prima} title={azione} onClick={v.onPrima} className="rounded-md p-2 text-muted-foreground hover:text-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{stella}</button>
      )}
    </li>
  );
}

export function ElencoDashboard({ pronte, create, corrente, apri, attesa, errore, onRiprova }: {
  pronte: readonly VoceDashboard[];
  create: readonly VoceDashboard[];
  corrente: string;
  apri: (id: string) => void;
  attesa?: boolean;
  errore?: boolean;
  onRiprova: () => void;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const qui = [...pronte, ...create].find((v) => v.id === corrente);
  const gruppi = [{ nome: t("Pronte"), voci: pronte }, { nome: t("Create da voi"), voci: create }];
  return (
    <Popover open={aperto} onOpenChange={setAperto}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={t("Tutte le dashboard")} className="-ml-1 flex items-center gap-1 rounded-md px-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden">
          <span className="truncate">{qui ? [qui.chi, qui.prima && t("si apre per prima")].filter(Boolean).join(" · ") : t("Tutte le dashboard")}</span>
          <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-[70vh] w-96 space-y-2 overflow-y-auto p-2">
        {gruppi.map((g) => g.voci.length > 0 && (
          <div key={g.nome}>
            <p className="px-2.5 py-1 text-xs font-semibold text-muted-foreground">{g.nome}</p>
            <ul>{g.voci.map((v) => <Riga key={v.id} voce={v} aperta={v.id === corrente} onApri={() => { setAperto(false); apri(v.id); }} />)}</ul>
          </div>
        ))}
        {attesa && <p role="status" className="px-2.5 py-1 text-xs text-muted-foreground">{t("Leggo le dashboard create…")}</p>}
        {errore && (
          <p role="alert" className="px-2.5 py-1 text-xs text-muted-foreground">
            {t("Non riesco a leggere le dashboard create.")}{" "}
            <button type="button" onClick={onRiprova} className="font-semibold text-foreground underline underline-offset-2">{t("Riprova")}</button>
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
