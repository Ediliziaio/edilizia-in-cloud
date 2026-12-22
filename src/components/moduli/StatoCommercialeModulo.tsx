import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, CircleDot, Loader2, RotateCcw, ThumbsDown, Trophy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useFasiCommerciali, useSalvaFaseCommerciale } from "@/components/marketing/preventivi/FaseCommerciale";
import type { PreventivoTipo, UnifiedRow, UnifiedStato } from "@/components/marketing/preventivi/UnifiedPreventiviList";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { ModuloCommessa } from "@/lib/moduli/convertiInCommessa";
import { getModuleQuote, type ModuleQuoteRow } from "@/lib/moduli/quoteBridge";
import { fasi, situazioneCommerciale, type Fase } from "@/lib/preventivi/faseCommerciale";
import { salvaSpostamentoPreventivo } from "@/lib/preventivi/salvaSpostamentoPipeline";
import { pianoSpostamentoPreventivo } from "@/lib/preventivi/spostamentoPipeline";
import { mapRistrutturazioneStato, mapSerramentiStato, statoConFirma } from "@/lib/preventivi/statoUnificato";
import { cn } from "@/lib/utils";

const TIPO: Record<Exclude<ModuloCommessa, "fv">, PreventivoTipo> = {
  sr: "serramenti", rst: "ristrutturazione", bagni: "bagni", tetti: "tetti", clm: "climatizzazione",
  ele: "elettrico", idr: "termoidraulico", pav: "pavimenti", pis: "piscine",
};
const PALLINO: Record<string, string> = {
  bozza: "bg-slate-400", pronto: "bg-sky-500", inviato: "bg-blue-500", trattativa: "bg-violet-500",
  attesa: "bg-amber-500", vinto: "bg-emerald-500", perso: "bg-rose-500",
};

/**
 * Lo stato commerciale nella testata del preventivatore, vicino al codice (22/12/2026): la fase della
 * trattativa e l'esito (vinto anche senza firma, perso, riapri) in un solo menu, da ogni passo.
 * Non invia niente al cliente: l'invio e la firma restano nel passo PDF.
 */
export function StatoCommercialeModulo({ companyId, modulo, progettoId, statoProgetto, onCambiato }: {
  companyId: string; modulo: Exclude<ModuloCommessa, "fv">; progettoId: string; statoProgetto: string; onCambiato?: () => void;
}) {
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
  const salvaFase = useSalvaFaseCommerciale({ companyId, id: progettoId, modulo });
  const esito = useMutation({
    mutationFn: ({ riga, destinazione }: { riga: UnifiedRow; destinazione: UnifiedStato }) => salvaSpostamentoPreventivo(companyId, riga, destinazione),
    onSuccess: async (_, { destinazione }) => {
      toast.success(destinazione === "vinto" ? t("Preventivo segnato come vinto") : destinazione === "perso" ? t("Preventivo segnato come perso") : t("Preventivo riaperto"));
      onCambiato?.();
      await client.invalidateQueries({ predicate: (q) => ["module-quote", "preventivi-fasi"].includes(String(q.queryKey[0])) || String(q.queryKey[0]).startsWith("unified-prev") });
    },
    onError: (e) => toast.error(t("Stato non cambiato"), { description: e instanceof Error ? t(e.message) : undefined }),
  });

  if (!permessi.canEditPreventivi || permessi.solaLettura || documento.isError) return null;
  const quote = documento.data ?? null;
  const progetto = modulo === "sr" ? mapSerramentiStato(statoProgetto) : mapRistrutturazioneStato(statoProgetto);
  // «Scaduto» non è uno stato: la validità passata lascia il preventivo aperto.
  const grezzo = statoConFirma(progetto, quote);
  const scaduto = grezzo === "perso" && (statoProgetto === "scaduto" || ["scaduta", "expired"].includes(quote?.status ?? ""));
  const stato: UnifiedStato = scaduto ? "in_corso" : grezzo;
  const riga: UnifiedRow = {
    id: progettoId, tipo: TIPO[modulo], numero: "", cliente: "", commerciale_id: null, commerciale_nome: null,
    stato_unif: stato, stato_raw: statoProgetto, senzaFirma: stato === "vinto" && !quote?.signed_at, totale: null, data: "", href: "",
  };

  const aperto = stato === "bozza" || stato === "in_corso";
  const corrente = fasiSalvate.data?.get(progettoId);
  const automatico = situazioneCommerciale(quote?.status ?? "bozza");
  const faseVista: Fase = (corrente === "pronto" || corrente === "inviato") && automatico.fase ? "automatico" : corrente ?? "automatico";
  const chiaveVista = !aperto ? stato : faseVista === "automatico" ? (automatico.fase ? "inviato" : "bozza") : faseVista;
  const etichetta = stato === "vinto" ? (riga.senzaFirma ? t("Vinto senza firma") : t("Vinto")) : stato === "perso" ? t("Perso")
    : faseVista === "automatico" ? t(automatico.fase ? "Inviato al cliente" : "Bozza") : t(fasi[faseVista as keyof typeof fasi]);
  const occupato = salvaFase.isPending || esito.isPending || documento.isLoading || fasiSalvate.isLoading;

  const vinci = pianoSpostamentoPreventivo(riga, "vinto");
  const perdi = pianoSpostamentoPreventivo(riga, "perso");
  const riapri = pianoSpostamentoPreventivo(riga, "in_corso");
  const chiedi = async (destinazione: UnifiedStato) => {
    const ok = await conferma(destinazione === "vinto"
      ? { title: t("Segnare il preventivo come vinto?"), description: t("Vale anche senza firma nel sistema. Il contratto firmato si può caricare dopo, se c'è: non è obbligatorio."), confirmLabel: t("Segna come vinto") }
      : destinazione === "perso"
        ? { title: t("Segnare il preventivo come perso?"), description: t("Si può riaprire in qualsiasi momento."), confirmLabel: t("Segna come perso"), variant: "destructive" }
        : { title: t("Riaprire il preventivo?"), description: t("Torna «In corso»: lo potrai segnare di nuovo come vinto o perso."), confirmLabel: t("Riapri") });
    if (ok) esito.mutate({ riga, destinazione });
  };
  const voceFase = (valore: Fase, nome: string, pallino: string) => (
    <DropdownMenuItem key={valore} disabled={occupato} onSelect={() => valore !== faseVista && salvaFase.mutate(valore)} className="gap-2">
      <span className={cn("size-2 shrink-0 rounded-full", PALLINO[pallino])} />
      <span className="flex-1">{nome}</span>
      {valore === faseVista && <Check className="size-4 text-primary" />}
    </DropdownMenuItem>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={documento.isLoading}
          className="h-8 gap-2 rounded-full pl-2.5 pr-2 text-xs font-medium max-md:hidden" aria-label={t("Stato commerciale: {stato}", { stato: etichetta })}>
          {occupato ? <Loader2 className="size-3.5 animate-spin" /> : <span className={cn("size-2 rounded-full", PALLINO[chiaveVista] ?? "bg-slate-400")} />}
          <span className="text-muted-foreground">{t("Stato")}:</span>
          <span className="max-w-[11rem] truncate">{etichetta}</span>
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {aperto && <>
          <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Fase della trattativa")}</DropdownMenuLabel>
          {voceFase("automatico", t(automatico.fase ? "Inviato al cliente (automatico)" : "Bozza (automatico)"), automatico.fase ? "inviato" : "bozza")}
          {Object.entries(fasi).map(([k, nome]) => automatico.fase && (k === "pronto" || k === "inviato") ? null : voceFase(k as Fase, t(nome), k))}
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Esito")}</DropdownMenuLabel>
          {vinci && <DropdownMenuItem disabled={occupato} onSelect={() => void chiedi("vinto")} className="gap-2 text-emerald-700 focus:text-emerald-800"><Trophy className="size-4" />{t("Segna come vinto (anche senza firma)")}</DropdownMenuItem>}
          {perdi && <DropdownMenuItem disabled={occupato} onSelect={() => void chiedi("perso")} className="gap-2 text-rose-700 focus:text-rose-800"><ThumbsDown className="size-4" />{t("Segna come perso")}</DropdownMenuItem>}
        </>}
        {!aperto && <>
          <DropdownMenuLabel className="flex items-center gap-2 text-sm"><CircleDot className={cn("size-4", stato === "vinto" ? "text-emerald-600" : "text-rose-600")} />{etichetta}</DropdownMenuLabel>
          {riapri
            ? <DropdownMenuItem disabled={occupato} onSelect={() => void chiedi("in_corso")} className="gap-2"><RotateCcw className="size-4" />{t("Riapri il preventivo")}</DropdownMenuItem>
            : <p className="px-2 pb-2 text-xs text-muted-foreground">{stato === "vinto" ? t("Il preventivo è firmato o è già diventato una commessa: non si riapre da qui.") : t("Per riaprirlo usa il passo PDF.")}</p>}
        </>}
        <DropdownMenuSeparator />
        <p className="px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">{t("Cambiare lo stato non invia nulla al cliente: registra anche le consegne a mano o via WhatsApp.")}</p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
