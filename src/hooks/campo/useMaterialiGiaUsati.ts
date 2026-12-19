/**
 * Quanto si è già usato di ogni materiale su questa commessa, letto dai rapportini.
 *
 * Il conto è quello dell'ufficio — `consumiPerArticolo` — non un secondo conto scritto apposta per
 * il cantiere: è lo stesso che fa «Posati 120 di 300» sulla scheda dei materiali e che divide il
 * costo per fase. Sa cose che un conto nuovo non saprebbe: che «sacchi» e «sacco» sono la stessa
 * unità, che «a corpo» non si misura, che sotto un articolo composito possono stare prodotti di
 * magazzino diversi che non si sommano fra loro.
 *
 * Due differenze volute rispetto all'ufficio:
 * - contano anche i rapportini INVIATI, non solo gli approvati: il capo che sta dichiarando adesso
 *   deve vedere quello che la squadra ha già scritto, e in molte imprese si approva una volta a
 *   settimana. Per questo a schermo si dice «già usati», non «posati»;
 * - il materiale LIBERO, che non ha una riga di computo, lo somma `sommaMaterialiUsati` per nome:
 *   `consumiPerArticolo` lavora per `order_item_id` e quelle righe non le vede. Lì non c'è nessun
 *   previsto con cui confrontarsi, quindi il numero sta da solo e non può ingannare.
 *
 * Il rapportino che si sta scrivendo si esclude, altrimenti il «già usato» conterebbe anche l'oggi
 * e il residuo verrebbe scalato due volte.
 *
 * Su `campo_rapportini` il browser non ha il GRANT su tutte le colonne: si chiedono per nome, mai
 * `*` (vedi `COLONNE_RAPPORTINO`). Se la lettura fallisce, la mappa resta vuota: in cantiere si
 * continua a dichiarare come prima, senza i numeri di contorno.
 */
import { useQuery } from "@tanstack/react-query";
import { leggiMaterialiDichiarati } from "@/lib/distinta/rapportiniApprovati";
import { consumiPerArticolo, STATI_DICHIARATI, type ArticoloPerConsumi } from "@/lib/distinta/consumiMateriali";
import { sommaMaterialiUsati, type GiaUsato } from "@/lib/campo/materialiGiaUsati";

const VUOTA: ReadonlyMap<string, GiaUsato> = new Map();

export function useMaterialiGiaUsati(
  orderId: string | null | undefined,
  companyId: string | null | undefined,
  escludiRapportinoId?: string | null,
  articoli?: ReadonlyMap<string, ArticoloPerConsumi>,
) {
  // Gli articoli entrano nella chiave come elenco, non come mappa: la mappa cambia identità a ogni
  // render e la query si rifarebbe in continuazione.
  const firma = articoli ? [...articoli].map(([id, a]) => `${id}:${a.unita ?? ""}:${a.stock ?? ""}`).join(",") : "";
  return useQuery({
    queryKey: ["campo-materiali-gia-usati", orderId, companyId, escludiRapportinoId ?? null, firma],
    enabled: !!orderId && !!companyId,
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<ReadonlyMap<string, GiaUsato>> => {
      const righe = await leggiMaterialiDichiarati(companyId!, orderId!, escludiRapportinoId).catch((): null => null);
      if (!righe) return VUOTA;
      const usati = new Map<string, GiaUsato>();
      // Gli articoli della commessa: il conto dell'ufficio, con le sue regole.
      if (articoli?.size) {
        for (const [id, c] of consumiPerArticolo(righe, new Map(articoli), STATI_DICHIARATI)) {
          const altre = [...c.altreUnita];
          usati.set(`voce:${id}`, {
            quantita: c.posati > 0 ? c.posati : altre.length === 1 ? altre[0][1] : null,
            unita: c.posati > 0 ? (articoli.get(id)?.unita ?? null) : altre.length === 1 ? altre[0][0] : null,
            giornate: c.rapportini,
            unitaDiscordi: c.posati === 0 && altre.length > 1,
          });
        }
      }
      // Il materiale libero, che una riga di computo non ce l'ha: si somma per nome.
      for (const [chiave, gia] of sommaMaterialiUsati(righe.map((r) => r.materiali_usati))) {
        if (!chiave.startsWith("voce:") && !usati.has(chiave)) usati.set(chiave, gia);
      }
      return usati;
    },
  });
}
