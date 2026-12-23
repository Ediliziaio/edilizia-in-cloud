/**
 * «Togli questo F24»: caricato per errore, cioè mese o azienda sbagliati, o documento doppio.
 *
 * Prima della conferma si chiede al database che cosa succede: paghe_togli_f24 senza conferma risponde e non tocca
 * niente. Se l'F24 è pagato, o se la prima nota del mese è registrata con lui, la finestra dice il passo da fare prima
 * e porta nel posto giusto: il pagamento e le scritture da qui non si toccano mai.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

/** Che cosa succede togliendolo, e che cosa manca per poterlo fare. */
interface Risposta {
  scadenza: { descrizione: string; importo: number; scade: string; pagata: boolean } | null;
  prima_nota: { causale: string; data: string; esercizio: number } | null;
  aveva_sostituito: number;
}

const giorno = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(intlCampo(), { day: "2-digit", month: "2-digit", year: "numeric" });
/** Il motivo scritto dal database è già una frase per chi legge; gli altri errori no. */
const motivo = (e: unknown, altrimenti: string) => ((e as { code?: string } | null)?.code === "P0001" ? (e as Error).message : altrimenti);

async function chiama(companyId: string, versamento: string, conferma: boolean): Promise<Risposta> {
  const { data, error } = await supabase.rpc("paghe_togli_f24" as never, { p_company: companyId, p_versamento: versamento, p_conferma: conferma } as never);
  if (error) throw error;
  return data as unknown as Risposta;
}

export function TogliF24({ companyId, versamento: v }: { companyId: string; versamento: { id: string; anno: number; mese: number } }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [aperto, setAperto] = useState(false);
  const periodo = new Date(v.anno, v.mese - 1, 1).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" });

  const chiave = ["f24-versamenti", companyId, "togli", v.id];
  const controllo = useQuery({ queryKey: chiave, queryFn: () => chiama(companyId, v.id, false), enabled: aperto, staleTime: 0, gcTime: 0, retry: false });
  const togli = useMutation({
    mutationFn: () => chiama(companyId, v.id, true),
    onSuccess: () => {
      toast.success(t("F24 di {periodo} tolto: il PDF resta in archivio.", { periodo }));
      setAperto(false);
      queryClient.removeQueries({ queryKey: chiave });
      refreshFinancialQueries(queryClient);
    },
    onError: (e) => {
      toast.error(motivo(e, t("Non sono riuscito a togliere l'F24. Riprova tra poco.")));
      // Nel frattempo può essere stato pagato, registrato o tolto da qualcun altro: si rilegge tutto.
      void queryClient.invalidateQueries({ queryKey: ["f24-versamenti", companyId] });
    },
  });

  // Mentre si rilegge non si conferma: la risposta di prima potrebbe non valere più.
  const r = controllo.isFetching || controllo.isError ? null : controllo.data ?? null;
  const daPagato = r?.scadenza?.pagata ? r.scadenza : null;
  const passiPrima = !!daPagato || !!r?.prima_nota;

  return (
    <AlertDialog open={aperto} onOpenChange={(si) => { if (si || !togli.isPending) setAperto(si); }}>
      <AlertDialogTrigger asChild>
        <Button type="button" size="sm" variant="ghost" className="mr-1 h-8 shrink-0 gap-1 px-2 text-xs text-muted-foreground max-sm:h-11 max-sm:w-11" title={t("Togli questo F24")}
          aria-label={`${t("Togli questo F24")}: ${periodo}`}>
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /><span className="hidden lg:inline">{t("Togli questo F24")}</span>
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{passiPrima ? t("Prima di togliere l'F24 di {periodo}", { periodo }) : t("Togliere l'F24 di {periodo}?", { periodo })}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              {controllo.isError && !controllo.isFetching ? <p role="alert">{motivo(controllo.error, t("Non riesco a controllare se si può togliere."))}</p>
                : !r ? <p role="status">{t("Controllo se si può togliere…")}</p>
                : passiPrima ? <>
                  {daPagato && <p>{t("Risulta pagato: togli prima il pagamento dallo Scadenzario.")}{" "}
                    <Link className="text-primary underline" to={`/azienda/scadenzario?${new URLSearchParams({ periodo: "anno", anno: daPagato.scade.slice(0, 4), cerca: daPagato.descrizione })}`}>{t("Apri lo Scadenzario")}</Link></p>}
                  {r.prima_nota && <p>{t("La prima nota delle paghe del mese è registrata con questo F24: storna prima la scrittura «{causale}» del {data}.", { causale: r.prima_nota.causale, data: giorno(r.prima_nota.data) })}{" "}
                    <Link className="text-primary underline" to={`/azienda/contabilita-generale?${new URLSearchParams({ vista: "scritture", anno: String(r.prima_nota.esercizio), cg_mese: r.prima_nota.data.slice(5, 7), cg_cerca: r.prima_nota.causale })}`}>{t("Apri la contabilità")}</Link></p>}
                  <p>{t("Poi torna qui e toglilo.")}</p>
                </> : <>
                  <p>{r.scadenza
                    ? t("La scadenza di {importo} del {data} sparisce dallo Scadenzario e l'importo esce da costi e prima nota.", { importo: formatCurrency(r.scadenza.importo), data: giorno(r.scadenza.scade) })
                    : t("Non ha una scadenza da pagare: esce solo da costi e prima nota.")}{" "}{t("Il PDF resta in archivio e si può caricare di nuovo.")}</p>
                  {r.aveva_sostituito > 0 && <p>{t("Aveva preso il posto di un altro F24, che non torna da solo: il suo PDF ricompare tra i documenti dell'azienda. Se era quello giusto, caricalo di nuovo.")}</p>}
                </>}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={togli.isPending}>{passiPrima || controllo.isError ? t("Chiudi") : t("Lascia così")}</AlertDialogCancel>
          {controllo.isError ? <Button disabled={controllo.isFetching} onClick={() => void controllo.refetch()}>{t("Riprova")}</Button>
            : !passiPrima && <AlertDialogAction disabled={!r || togli.isPending} onClick={(e) => { e.preventDefault(); togli.mutate(); }}>
              {togli.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />}{t("Togli questo F24")}
            </AlertDialogAction>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
