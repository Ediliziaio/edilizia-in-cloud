/**
 * ModalitaLavoroCard — come si misura e si fattura questa commessa.
 *
 * `orders.modalita_lavoro` (migrazione 20290630180000): acconto e saldo, a computo, in economia,
 * computo più extra in economia. La scelta decide quali documenti l'app propone — il SAL verbale,
 * il rendiconto del periodo — e si può cambiare finché la commessa non ha documenti emessi (un SAL
 * non più in bozza, un rendiconto non più in bozza, una fattura che non sia bozza o annullata):
 * quella regola la tiene il database, qui si spiega soltanto.
 *
 * `commessa_modalita_quadro` dice anche che cosa i dati suggeriscono — «ha un computo», «ha
 * tariffe» — così una commessa rimasta al valore di partenza non resta muta.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ruler } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { RigaScheda } from "@/components/orders/RigaScheda";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { MODALITA_LAVORO, etichettaModalita, modalitaValida, type ModalitaLavoro } from "@/lib/orders/modalitaLavoro";

type Quadro = {
  modalita: string;
  suggerita: string;
  ha_computo: boolean;
  ha_economia: boolean;
  si_puo_cambiare: boolean;
};

/**
 * `src/integrations/supabase/types.ts` nel repository è indietro di circa 13.500 righe rispetto al
 * database vero, e rigenerarlo fa emergere una catena di TS2589 («tipo troppo profondo») nelle
 * select con più embed di aree che non c'entrano con questa — tesoreria, prima nota. È un lavoro a
 * sé, non di questo lotto: finché non è fatto, la colonna `modalita_lavoro` e la funzione
 * `commessa_modalita_quadro` non sono nei tipi, e i due accessi stanno qui, scritti una volta.
 * Quando i tipi saranno rigenerati, queste due righe si cancellano.
 */
// Il cast è sul client, non sul metodo: `supabase.rpc` staccato dall'istanza perde il suo oggetto
// e la chiamata va in errore (visto in app il 28/11/2026 — la card spariva senza dire niente,
// perché va in errore la query; i test non lo prendono, lì il client è finto).
const clienteTipato = supabase as unknown as {
  rpc: (nome: string, args: Record<string, unknown>) => Promise<{ data: Quadro | null; error: { message: string } | null }>;
};

/**
 * `ha_computo` del database conta qualunque voce con una quantità, anche quelle nate da un lavoro extra o dal
 * listino. «Ha un computo» si scrive solo se le voci vengono davvero da un computo o dal preventivo.
 */
const ORIGINI_DI_COMPUTO = ["computo", "computo_rst", "preventivo"];
async function haUnComputoVero(orderId: string): Promise<boolean> {
  const fasi = await supabase.from("order_work_phases").select("id").eq("order_id", orderId).limit(500);
  if (fasi.error) throw fasi.error;
  if (!fasi.data?.length) return false;
  const voci = await supabase.from("order_work_phase_voci").select("id")
    .in("phase_id", fasi.data.map((f) => f.id)).in("origine", ORIGINI_DI_COMPUTO).gt("quantita", 0).limit(1);
  if (voci.error) throw voci.error;
  return (voci.data?.length ?? 0) > 0;
}

const scriviLaModalita = (orderId: string, modalita: ModalitaLavoro) =>
  (supabase.from("orders") as unknown as {
    update: (valori: Record<string, unknown>) => {
      eq: (colonna: string, valore: string) => {
        select: (colonne: string) => Promise<{ error: { message: string } | null }>;
      };
    };
  }).update({ modalita_lavoro: modalita }).eq("id", orderId).select("id");

export function ModalitaLavoroCard({ orderId, puoModificare }: { orderId: string; puoModificare: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const quadro = useQuery({
    queryKey: ["commessa-modalita", orderId],
    queryFn: async () => {
      const { data, error } = await clienteTipato.rpc("commessa_modalita_quadro", { p_order: orderId });
      if (error) throw error;
      return data as Quadro;
    },
  });
  const computo = useQuery({
    queryKey: ["commessa-modalita", orderId, "computo-vero"],
    queryFn: () => haUnComputoVero(orderId),
    enabled: !!quadro.data?.ha_computo,
  });
  const salva = useMutation({
    mutationFn: async (modalita: ModalitaLavoro) => {
      // Colonne esplicite nella select dopo la scrittura: su `orders` un `.select()` vuoto
      // tornerebbe tutto, e su altre tabelle del progetto non passa nemmeno.
      const { error } = await scriviLaModalita(orderId, modalita);
      if (error) throw error;
      return modalita;
    },
    onSuccess: (modalita) => {
      toast.success(t("Da ora questa commessa si misura così: {modo}").replace("{modo}", t(etichettaModalita(modalita))));
      queryClient.invalidateQueries({ queryKey: ["commessa-modalita", orderId] });
      queryClient.invalidateQueries({ queryKey: ["order", orderId] });
    },
    onError: (err) => toast.error(messaggioErrore(err)),
  });

  if (quadro.isError || !quadro.data) return null;
  const q = quadro.data;
  const scelta = modalitaValida(q.modalita);
  // Finché le voci non sono lette (o se non si leggono) di computo non si parla.
  const haComputo = q.ha_computo && computo.data === true;
  const suggerita = haComputo || !q.ha_computo ? modalitaValida(q.suggerita) : modalitaValida(q.ha_economia ? "economia" : "semplice");
  const descrizione = MODALITA_LAVORO.find((m) => m.value === scelta)?.description ?? "";
  const suggerimentoDaMostrare = suggerita !== scelta && q.si_puo_cambiare && puoModificare && !(q.ha_computo && computo.isLoading);

  return (
    // Una scelta che si fa una volta: una riga dei dati della commessa.
    <RigaScheda icona={<Ruler />} nome={t("Fatturazione")}>
      <div className="space-y-1 text-xs text-muted-foreground">
        {puoModificare && q.si_puo_cambiare ? (
          <Select value={scelta} onValueChange={(v) => salva.mutate(modalitaValida(v))} disabled={salva.isPending}>
            <SelectTrigger className="h-8 sm:-mt-1.5 min-h-0 w-full max-w-60 gap-2 rounded-lg px-2.5 text-sm font-semibold text-slate-900" aria-label={t("Come si misura e si fattura")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MODALITA_LAVORO.map((m) => (
                <SelectItem key={m.value} value={m.value}>{t(m.label)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p title={t(descrizione)} className="text-sm font-semibold leading-5 text-slate-900">{t(etichettaModalita(scelta))}</p>
        )}
        {q.si_puo_cambiare ? <p>{t(descrizione)}</p> : (
          <p className="line-clamp-1" title={t("Non si cambia più: la commessa ha già documenti emessi, e rileggerli con un'altra regola cambierebbe numeri già mandati al committente.")}>
            {t("Non si cambia più: la commessa ha già documenti emessi, e rileggerli con un'altra regola cambierebbe numeri già mandati al committente.")}
          </p>
        )}
        {suggerimentoDaMostrare && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-foreground">
            <span>
              {haComputo && q.ha_economia
                ? t("Questa commessa ha un computo e un listino: di solito si lavora col SAL sul computo e il rendiconto per gli extra.")
                : haComputo
                  ? t("Questa commessa ha un computo: di solito si misura sulle sue voci.")
                  : t("Questa commessa ha un listino o un contratto d'appalto: di solito si rendiconta a listino.")}
            </span>
            <Button size="sm" variant="outline" className="h-7" disabled={salva.isPending} onClick={() => salva.mutate(suggerita)}>
              {t("Passa a {modo}").replace("{modo}", t(etichettaModalita(suggerita)))}
            </Button>
          </div>
        )}
      </div>
    </RigaScheda>
  );
}
