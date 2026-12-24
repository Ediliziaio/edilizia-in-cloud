/**
 * Cosa fa una sezione AI, in una riga: la frase si legge subito, i dettagli e i collegamenti si aprono toccando
 * «Come funziona». Prima era un riquadro colorato alto quanto mezzo elenco.
 */
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";

interface Props {
  title: string;
  description: string;
  related?: { label: string; to: string }[];
  /** Dettagli dietro «Come funziona». */
  bullets?: string[];
}

export function SectionIntro({ title, description, related = [], bullets = [] }: Props) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-1 text-xs text-muted-foreground">
      <h2 className="sr-only">{title}</h2>
      <p className="min-w-0 max-sm:line-clamp-2">{description}</p>
      {bullets.length > 0 && (
        <AvvisoInRiga testo="Come funziona" className="shrink-0">
          <p className="font-semibold text-foreground">{title}</p>
          <p className="text-muted-foreground">{description}</p>
          <ul className="list-disc space-y-1 pl-4 text-muted-foreground">{bullets.map((b) => <li key={b}>{b}</li>)}</ul>
        </AvvisoInRiga>
      )}
      {related.map((r) => (
        <Link key={r.to} to={r.to} className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground underline-offset-2 hover:underline">
          {r.label}<ArrowRight aria-hidden="true" className="size-3" />
        </Link>
      ))}
    </div>
  );
}
