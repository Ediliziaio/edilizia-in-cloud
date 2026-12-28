import { Link } from "react-router-dom";
import { ArrowRight, BookOpen } from "lucide-react";

/** La scheda del manuale in cima agli elenchi dei corsi. */
export default function SchedaManuale() {
  return (
    <Link to="/azienda/formazione?vista=manuale" className="flex items-center gap-3 rounded-xl border-2 border-primary/30 bg-primary/5 p-4 hover:border-primary">
      <BookOpen aria-hidden className="h-6 w-6 shrink-0 text-primary" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Manuale Edilizia in Cloud</span>
        <span className="block text-sm text-muted-foreground">Il corso completo del gestionale: ogni lavoro spiegato, con i video.</span>
      </span>
      <ArrowRight aria-hidden className="h-4 w-4 shrink-0" />
    </Link>
  );
}
