import { Link } from "react-router-dom";
import { useGuideAmmesse } from "@/components/guide/useGuideAmmesse";
import { suggerimentiPagina } from "@/lib/silvio/contestoVisivo";

export default function RisorsePagina({ pagina }: { pagina: string }) {
  const { guide } = useGuideAmmesse();
  const voci = suggerimentiPagina(pagina, guide);
  if (!voci.length) return null;
  return <nav aria-label="Risorse per questa pagina" className="space-y-1 border-t pt-2">
    {voci.map(g => <Link className="block rounded py-1 text-sm underline underline-offset-2" key={g.id}
      to={"/azienda/guide?guida=" + encodeURIComponent(g.id)} target="_blank" rel="noopener noreferrer">
      {g.video ? "Guida con video" : "Guida"} · {g.titolo}<span className="sr-only"> (nuova scheda)</span>
    </Link>)}
  </nav>;
}
