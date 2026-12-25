/**
 * «Da fare adesso» di Social e Pubblicità (25/12/2026): una riga per cosa, col motivo in parole semplici e il pulsante
 * che la sistema. In ordine di urgenza; oltre le prime quattro si aprono a richiesta. Se non c'è niente, non compare.
 */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ListTodo } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export interface AzioneDaFare { etichetta: string; onClick?: () => void; to?: string; inAttesa?: boolean }
export interface CosaDaFare {
  id: string;
  urgente?: boolean;
  titolo: string;
  motivo: ReactNode;
  azione?: AzioneDaFare;
  altra?: AzioneDaFare;
}

const IN_VISTA = 4;
/** Al telefono una riga ne occupa quattro: con due si vede ancora cosa c'è sotto. */
const IN_VISTA_TELEFONO = 2;

function Azione({ azione, titolo, secondaria }: { azione: AzioneDaFare; titolo: string; secondaria?: boolean }) {
  const comuni = { size: "sm" as const, variant: secondaria ? "ghost" as const : "outline" as const, className: "h-8 px-3 text-xs", "aria-label": `${azione.etichetta}: ${titolo}` };
  return azione.to
    ? <Button {...comuni} asChild><Link to={azione.to}>{azione.etichetta}</Link></Button>
    : <Button {...comuni} type="button" onClick={azione.onClick} disabled={azione.inAttesa}>{azione.etichetta}</Button>;
}

export function DaFareAdesso({ cose, className }: { cose: readonly CosaDaFare[]; className?: string }) {
  const t = useT();
  const inVista = useIsMobile() ? IN_VISTA_TELEFONO : IN_VISTA;
  const [tutte, setTutte] = useState(false);
  if (!cose.length) return null;
  const viste = tutte ? cose : cose.slice(0, inVista);
  return (
    <section aria-label={t("Da fare adesso")} className={cn("rounded-xl border bg-card", className)}>
      <h2 className="flex items-center gap-2 px-3 pb-1 pt-2.5 text-sm font-semibold sm:px-4">
        <ListTodo aria-hidden="true" className="h-4 w-4 text-orange-600" />{t("Da fare adesso")}
        <span className="font-normal tabular-nums text-muted-foreground">{cose.length}</span>
      </h2>
      <ul className="divide-y">
        {viste.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 sm:flex-nowrap sm:px-4">
            <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", c.urgente ? "bg-red-600" : "bg-orange-500")} />
            <div className="min-w-0 flex-1 basis-[80%] sm:basis-0">
              <p className="text-sm font-medium leading-5">{c.urgente && <span className="sr-only">{t("Urgente")}: </span>}{c.titolo}</p>
              <div className="text-xs leading-5 text-muted-foreground">{c.motivo}</div>
            </div>
            {(c.azione || c.altra) && <div className="flex shrink-0 gap-1.5 max-sm:pl-5">
              {c.altra && <Azione azione={c.altra} titolo={c.titolo} secondaria />}
              {c.azione && <Azione azione={c.azione} titolo={c.titolo} />}
            </div>}
          </li>
        ))}
      </ul>
      {cose.length > inVista && (
        <button type="button" onClick={() => setTutte((v) => !v)} className="w-full border-t px-4 py-2 text-left text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">
          {tutte ? t("Mostra solo le prime") : t("Mostra le altre {n}", { n: cose.length - inVista })}
        </button>
      )}
    </section>
  );
}
