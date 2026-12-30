import { useQuery } from "@tanstack/react-query";
import { sincronizzaSpunte } from "@/lib/formazione/spunteAccount";

/** Allinea le spunte dei corsi con l'account; il numero cambia quando vanno rilette dal browser. */
export function useSpunteAccount(companyId: string | null | undefined, userId: string | null | undefined): number {
  const { dataUpdatedAt } = useQuery({
    queryKey: ["spunte-corsi", companyId, userId],
    queryFn: async () => {
      await sincronizzaSpunte(companyId as string, userId as string);
      return true;
    },
    enabled: !!companyId && !!userId,
    staleTime: 30_000,
  });
  return dataUpdatedAt;
}
