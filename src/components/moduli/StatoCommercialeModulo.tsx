import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { lazy, Suspense, useState, type ComponentProps } from "react";
import { FileSignature } from "lucide-react";
import { MenuStatoCommerciale } from "@/components/moduli/MenuStatoCommerciale";
import { useFasiCommerciali, useSalvaFaseCommerciale } from "@/components/marketing/preventivi/FaseCommerciale";
import type { PreventivoTipo, UnifiedRow, UnifiedStato } from "@/components/marketing/preventivi/UnifiedPreventiviList";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { ModuloCommessa } from "@/lib/moduli/convertiInCommessa";
import { getModuleQuote, type ModuleQuoteRow } from "@/lib/moduli/quoteBridge";
import { supabase } from "@/integrations/supabase/client";
import { importoDiverso } from "@/lib/preventivi/computoAggiornato";
import { statoDocumentoModulo } from "@/lib/preventivi/faseCommerciale";
import type { Perdita } from "@/lib/preventivi/motivoPerdita";
import { MotivoPersoDialog, MotivoPersoTesto } from "@/components/marketing/preventivi/MotivoPerso";
import { conFirmaDigitale } from "@/lib/preventivi/contrattoFirmato";
import { salvaSpostamentoPreventivo } from "@/lib/preventivi/salvaSpostamentoPipeline";
import { pianoRiaperturaComputo, pianoSpostamentoPreventivo } from "@/lib/preventivi/spostamentoPipeline";
import { mapClassicoStato, mapRistrutturazioneStato, mapSerramentiStato, statoConFirma } from "@/lib/preventivi/statoUnificato";

const FirmatoSuCartaDialog = lazy(() => import("@/components/marketing/preventivi/FirmatoSuCarta").then((m) => ({ default: m.FirmatoSuCartaDialog })));

const TIPO: Record<Exclude<ModuloCommessa, "fv">, PreventivoTipo> = {
  sr: "serramenti", rst: "ristrutturazione", bagni: "bagni", tetti: "tetti", clm: "climatizzazione",
  ele: "elettrico", idr: "termoidraulico", pav: "pavimenti", pis: "piscine",
};

type Props = {
  companyId: string; modulo: Exclude<ModuloCommessa, "fv"> | "computo"; progettoId: string; statoProgetto?: string; onCambiato?: () => void;
  /** Solo il computo: crea il documento del cliente quando non c'è ancora. L'esito (vinto o perso) sta lì. */
  prepara?: () => Promise<string>;
  /** Solo il computo: il totale di adesso. Se il documento ne ha un altro, «vinto» lo aggiorna prima. */
  totale?: number | null;
  /** Solo il computo: chi firma di solito, per «Firmato su carta». */
  cliente?: string;
  /** Altre mosse del mestiere (consegnato a mano, archivia…): stanno nello stesso menu. */
  altre?: ComponentProps<typeof MenuStatoCommerciale>["altre"];
};

/**
 * Lo stato commerciale nella testata del preventivatore, vicino al codice (22/12/2026): la fase della
 * trattativa e l'esito (vinto anche senza firma, perso, riapri) in un solo menu, da ogni passo.
 * Non invia niente al cliente: l'invio e la firma restano nel passo PDF.
 */
export function StatoCommercialeModulo({ companyId, modulo, progettoId, statoProgetto: delProgetto = "bozza", onCambiato, prepara, totale = null, cliente, altre }: Props) {
  const computo = modulo === "computo";
  const t = useT();
  const conferma = useConfirm();
  const client = useQueryClient();
  const permessi = usePermissions();
  // Stessa chiave e stessa lettura della scheda «Invia e fai firmare»: la cache resta una.
  const documento = useQuery<ModuleQuoteRow | null>({
    queryKey: ["module-quote", companyId, modulo, progettoId],
    enabled: !!companyId && !!progettoId,
    queryFn: () => getModuleQuote(companyId, modulo, progettoId),
  });
  const fasiSalvate = useFasiCommerciali(companyId, progettoId);
  const salvaFase = useSalvaFaseCommerciale({ companyId, id: progettoId, ...(computo ? { computo } : { modulo }) });
  const esito = useMutation({
    mutationFn: async ({ riga, destinazione, perdita }: { riga: UnifiedRow; destinazione: UnifiedStato; perdita?: Perdita }) => {
      if (!computo) return salvaSpostamentoPreventivo(companyId, riga, destinazione, undefined, perdita);
      if (destinazione === "in_corso") return salvaSpostamentoPreventivo(companyId, riga, destinazione, pianoRiaperturaComputo(documento.data ?? null));
      // Un vinto non si riscrive più: prima il documento prende voci e importi di adesso.
      let daPreparare = !documento.data || (destinazione === "vinto" && documento.data.status === "bozza");
      // Anche un documento inviato può essere rimasto indietro: lo sconto messo dopo non deve sparire dalla commessa.
      if (!daPreparare && destinazione === "vinto") {
        const { data, error } = await supabase.from("quotes").select("total").eq("id", documento.data!.id).maybeSingle();
        if (error || !data) throw new Error("Non riesco a leggere il preventivo: riprova.");
        daPreparare = importoDiverso(data.total, totale);
      }
      const id = daPreparare ? await prepara?.() : documento.data!.id;
      if (!id) throw new Error("Spostamento non disponibile");
      return salvaSpostamentoPreventivo(companyId, { ...riga, id }, destinazione, undefined, perdita);
    },
    onSuccess: async (motivoSalvato, { destinazione }) => {
      setPerdendo(false);
      if (!motivoSalvato) toast.warning(t("Segnato come perso, ma il motivo non si è salvato."));
      else toast.success(destinazione === "vinto" ? t("Preventivo segnato come vinto") : destinazione === "perso" ? t("Preventivo segnato come perso") : t("Preventivo riaperto"));
      onCambiato?.();
      await client.invalidateQueries({ predicate: (q) => ["module-quote", "preventivi-fasi"].includes(String(q.queryKey[0])) || String(q.queryKey[0]).startsWith("unified-prev") });
    },
    onError: (e) => toast.error(t("Stato non cambiato"), { description: e instanceof Error ? t(e.message) : undefined }),
  });

  const [perdendo, setPerdendo] = useState(false);
  const [carta, setCarta] = useState<ModuleQuoteRow | null>(null);
  const apriCarta = useMutation({
    mutationFn: async () => {
      await prepara?.();
      const { data } = await documento.refetch();
      if (!data) throw new Error("Non riesco a leggere il preventivo: riprova.");
      return data;
    },
    onSuccess: setCarta,
    onError: (e) => toast.error(t("Firma non registrata: riprova."), { description: e instanceof Error ? t(e.message) : undefined }),
  });

  if (!permessi.canEditPreventivi || permessi.solaLettura || (documento.isError && !altre)) return null;
  const quote = documento.data ?? null;
  // Il computo non ha uno stato suo: vale quello del documento del cliente, che nasce al primo invio.
  const statoProgetto = computo ? quote?.status ?? "bozza" : delProgetto;
  const progetto = computo ? mapClassicoStato(statoProgetto) : modulo === "sr" ? mapSerramentiStato(statoProgetto) : mapRistrutturazioneStato(statoProgetto);
  // «Scaduto» non è uno stato: la validità passata lascia il preventivo aperto.
  const grezzo = statoConFirma(progetto, quote);
  const scaduto = grezzo === "perso" && (statoProgetto === "scaduto" || ["scaduta", "expired"].includes(quote?.status ?? ""));
  const stato: UnifiedStato = scaduto ? "in_corso" : grezzo;
  const riga: UnifiedRow = {
    id: computo ? quote?.id ?? progettoId : progettoId, tipo: modulo === "computo" ? "classico" : TIPO[modulo], numero: "", cliente: "", commerciale_id: null, commerciale_nome: null,
    stato_unif: stato, stato_raw: statoProgetto, senzaFirma: stato === "vinto" && !quote?.signed_at, totale: null, data: "", href: "",
  };

  // Nel computo «Crea commessa» chiede di segnarlo vinto da qui: il menu serve anche sul telefono.
  const classeMenu = computo ? undefined : "max-md:hidden";

  // Documento non letto: lo stato del progetto si vede lo stesso, ma fase ed esito non si toccano alla cieca.
  if (documento.isError) return (
    <MenuStatoCommerciale className={classeMenu} stato={stato} statoDocumento={statoDocumentoModulo(statoProgetto)} altre={altre}
      nota={t("Stato non aggiornato: ricarica la pagina per cambiare fase o esito.")} />
  );

  const aperto = stato === "bozza" || stato === "in_corso";
  const occupato = salvaFase.isPending || apriCarta.isPending || esito.isPending || documento.isLoading || fasiSalvate.isLoading;

  const vinci = pianoSpostamentoPreventivo(riga, "vinto");
  const perdi = pianoSpostamentoPreventivo(riga, "perso");
  const riapri = computo ? pianoRiaperturaComputo(quote) : pianoSpostamentoPreventivo(riga, "in_corso");
  const chiedi = async (destinazione: UnifiedStato) => {
    const ok = await conferma(destinazione === "vinto"
      ? { title: t("Segnare il preventivo come vinto?"), description: t("Vale anche senza firma nel sistema. Il contratto firmato si può caricare dopo, se c'è: non è obbligatorio."), confirmLabel: t("Segna come vinto") }
      : { title: t("Riaprire il preventivo?"), description: computo ? t("Torna in bozza: per farlo firmare online va rimandato al cliente.") : t("Torna «In corso»: lo potrai segnare di nuovo come vinto o perso."), confirmLabel: t("Riapri") });
    if (ok) esito.mutate({ riga, destinazione });
  };
  const mosse = computo && prepara && !quote?.signed_at && (aperto || stato === "vinto")
    ? [...(altre ?? []), { chiave: "carta", nome: t("Firmato su carta: carica il contratto"), icona: <FileSignature className="size-4" />, onSelect: () => apriCarta.mutate() }] : altre;
  return <>
    <MenuStatoCommerciale className={classeMenu} altre={mosse} stato={stato} firmaDigitale={conFirmaDigitale(quote)} statoDocumento={scaduto ? "inviata" : computo ? statoProgetto : statoDocumentoModulo(statoProgetto, quote)}
      fase={fasiSalvate.data?.get(progettoId)} occupato={occupato} caricamento={documento.isLoading}
      onFase={(f) => salvaFase.mutate(f)}
      onVinto={vinci ? () => void chiedi("vinto") : undefined}
      onPerso={perdi ? () => setPerdendo(true) : undefined}
      onRiapri={riapri ? () => void chiedi("in_corso") : undefined}
      motivo={stato === "perso" && <MotivoPersoTesto companyId={companyId} documentoId={riga.id} />}
      nota={aperto || riapri ? undefined : stato === "vinto" ? t("Il preventivo è firmato o è già diventato una commessa: non si riapre da qui.") : computo ? t("Il cliente l'ha rifiutato: per una nuova offerta duplica il preventivo.") : t("Per riaprirlo usa il passo PDF.")} />
    {perdendo && <MotivoPersoDialog occupato={esito.isPending} onAnnulla={() => setPerdendo(false)} onConferma={(perdita) => esito.mutate({ riga, destinazione: "perso", perdita })} />}
    {carta && <Suspense fallback={null}><FirmatoSuCartaDialog open onOpenChange={(o) => { if (!o) setCarta(null); }}
      quote={{ id: carta.id, company_id: companyId, client_name: cliente ?? null, quote_number: carta.quote_number }}
      onFirmato={() => { void client.invalidateQueries({ predicate: (q) => String(q.queryKey[0]) === "module-quote" || String(q.queryKey[0]).startsWith("unified-prev") }); }} /></Suspense>}
  </>;
}
