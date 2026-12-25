import { Skeleton } from "@/components/ui/skeleton";

/** Le stesse altezze della pagina: titolo, schede, fascia dei numeri, elenco. */
export function DashboardSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-label="Caricamento in corso...">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-11 w-full rounded-xl" />
      <Skeleton className="h-12 w-full rounded-xl" />
      <Skeleton className="h-16 w-full rounded-xl" />
      <Skeleton className="h-40 w-full rounded-xl" />
      <Skeleton className="h-72 w-full rounded-xl" />
      <span className="sr-only">Caricamento in corso...</span>
    </div>
  );
}
