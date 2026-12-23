import { useInfiniteQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { History, RefreshCw } from "lucide-react";
import { RiquadroCommessa, TabellaCommessa, type ColonnaTabella } from "@/components/orders/TabellaCommessa";
import { Button } from "@/components/ui/button";
import { formattaQuantitaMovimento } from "@/lib/magazzino/quantitaMovimento";
import { leggiMovimentiMagazzino, type CursoreMovimenti, type MovimentoMagazzino } from "@/lib/magazzino/registroMovimenti";
import { senzaSiglaDoppia } from "@/lib/orders/conSigla";
import { queryKeys } from "@/lib/queryKeys";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const PAGE_SIZE = 20;

const creaColonne = (t: ReturnType<typeof useT>): ColonnaTabella<MovimentoMagazzino>[] => [
  { titolo: t("Articolo"), principale: true, cella: r => <span className="commessa-nome-lungo font-medium">{r.itemName}</span> },
  { titolo: t("Quantità"), destra: true, cella: r => `${formattaQuantitaMovimento(Number(r.quantity))} ${r.unit ?? t("unità non indicata")}` },
  { titolo: t("Operatore"), cella: r => r.performerName ?? t("Nome non disponibile") },
  { titolo: t("Data e ora"), cella: r => <time className="whitespace-nowrap tabular-nums" dateTime={r.created_at}>{format(new Date(r.created_at), "dd/MM/yy HH:mm", { locale: dateFnsCampo() })}</time> },
  { titolo: t("Note"), cella: r => r.notes ? <span className="commessa-nome-lungo">{senzaSiglaDoppia(r.notes)}</span> : null },
];

export function OrderWarehouseExitsCard({ companyId, orderId }: { companyId: string; orderId: string }) {
  const t = useT();
  const colonne = creaColonne(t);
  const uscite = useInfiniteQuery({
    queryKey: [...queryKeys.warehouse.movementsRegistry(companyId), "order-exits", orderId],
    initialPageParam: null as CursoreMovimenti | null,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    queryFn: ({ pageParam, signal }) => leggiMovimentiMagazzino(companyId, {
      orderId,
      page: { after: pageParam, size: PAGE_SIZE + 1 },
    }, signal),
    getNextPageParam: last => {
      if (last.length <= PAGE_SIZE) return undefined;
      const { id, created_at } = last[PAGE_SIZE - 1];
      return { id, created_at };
    },
  });
  const righe = uscite.data?.pages.flatMap(pagina => pagina.slice(0, PAGE_SIZE)) ?? [];
  // «Non è uscito niente» lo dice già il riquadro delle uscite, qui sopra: due riquadri vuoti dicevano la
  // stessa cosa. Una lettura fallita invece si vede sempre.
  if (!righe.length && !uscite.isError) return null;

  return (
    <RiquadroCommessa
      titolo={t("Prelievi e scarichi")}
      icona={<History aria-hidden />}
      riassunto={t("articolo per articolo")}
      azioni={(
        <Button variant="outline" size="sm" disabled={uscite.isFetching} onClick={() => void uscite.refetch()}>
          <RefreshCw aria-hidden className="mr-1.5 h-3.5 w-3.5" />
          {t("Aggiorna uscite")}
        </Button>
      )}
    >
      {uscite.isError && <p role="alert" className="text-sm text-destructive">{t("Impossibile caricare tutte le uscite. Riprova con Aggiorna uscite.")}</p>}
      {righe.length > 0 && <TabellaCommessa etichetta={t("Prelievi e scarichi")} colonne={colonne} righe={righe} chiave={r => r.id} />}
      {uscite.hasNextPage && (
        <Button className="mt-3" variant="outline" size="sm" disabled={uscite.isFetching} onClick={() => void uscite.fetchNextPage()}>
          {uscite.isFetchingNextPage ? t("Caricamento…") : t("Mostra altre uscite")}
        </Button>
      )}
    </RiquadroCommessa>
  );
}
