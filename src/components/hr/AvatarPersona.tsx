/** Il tondino di una persona: la foto se c'è, altrimenti le iniziali sul suo colore. Solo decorativo: il nome è sempre scritto accanto. */
import { useQuery } from "@tanstack/react-query";
import { getHrFileUrl } from "@/hooks/useHrDocumenti";
import { cn } from "@/lib/utils";

function Foto({ percorso }: { percorso: string }) {
  // Stessa chiave della scheda: la foto si chiede una volta sola.
  const { data } = useQuery({ queryKey: ["hr-foto-persona", percorso], staleTime: 50 * 60 * 1000, queryFn: () => getHrFileUrl(percorso) });
  return data ? <img src={data} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" /> : null;
}

export function AvatarPersona({ nome, cognome, colore, foto, className }: {
  nome?: string | null; cognome?: string | null; colore?: string | null; foto?: string | null; className?: string;
}) {
  return (
    <span aria-hidden="true" className={cn("relative flex h-8 w-8 shrink-0 select-none items-center justify-center overflow-hidden rounded-full text-[11px] font-bold uppercase text-white", className)}
      style={{ backgroundColor: colore || "hsl(var(--primary))" }}>
      {nome?.[0]}{cognome?.[0]}
      {foto && <Foto percorso={foto} />}
    </span>
  );
}
