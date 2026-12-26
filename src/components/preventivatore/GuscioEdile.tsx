/**
 * Il guscio dei dieci preventivatori di settore (gli otto a computo, Serramenti e Fotovoltaico): testata, barra
 * delle fasi in alto, il lavoro a sinistra, l'anteprima live a destra e il piede
 * fisso. Il modulo tiene il suo stato e i suoi passi (`children`); qui sta solo
 * ciò che è uguale per tutti.
 *
 * - A destra, di serie, il PDF vero (`pdfVero`, dal 07/11/2026): le pagine che riceve il cliente.
 *   «Anteprima» resta come seconda scelta: `AnteprimaVeloce` sui dati di `anteprimaComputo`, con la vista
 *   «Impresa» (costi e margine) per chi ha il permesso di vederli.
 * - Sotto i 1280 px non c'è la colonna: il totale sta nel piede e apre l'anteprima
 *   dal basso. Sopra, la colonna si può nascondere (la scelta resta).
 * - Perché la barra e il piede restino fermi la rotta deve avere l'altezza
 *   bloccata: vedi `isGuscioPreventivatore` in CompanyLayout.
 */
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Eye, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { vistaImpresaConsentita } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { type AnteprimaPreventivo, type VistaAnteprima, formattaEuro, totaliInBarra } from "@/lib/preventivatore/anteprima";
import type { Mancanza } from "@/lib/preventivatore/mancanze";
import { AnteprimaMobile } from "./AnteprimaMobile";
import { AnteprimaVeloce } from "./AnteprimaVeloce";
import { BarraFasi, type PassoPreventivatore } from "./BarraFasi";
import { BottoneTotale } from "./BottoneTotale";
import { CosaManca } from "./CosaManca";
import { CorpoPreventivatore } from "./CorpoPreventivatore";
import { PannelloAnteprima } from "./PannelloAnteprima";
import { PiedePreventivatore, StatoDelSalvataggio, type StatoSalvataggio } from "./PiedePreventivatore";
import { ALTEZZA_GUSCIO, BORDI_GUSCIO, RISERVA_BARRA_INVIO_TELEFONO, STICKY_ALTO } from "./posizione";
import { useAnteprimaNascosta } from "./useAnteprimaNascosta";
import { useColonnaAnteprimaVisibile, useModalitaAnteprima } from "./useModalitaAnteprima";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface TestataGuscioEdile {
  icona: ComponentType<{ className?: string }>;
  /** Il codice del preventivo, o il nome dell'intervento se è nuovo. */
  titolo: string;
  cliente?: string | null;
  stato?: { label: string; className: string } | null;
  intervento?: string | null;
  /** Altri segni accanto allo stato: la revisione, la sola lettura. */
  segni?: ReactNode;
  azioni?: ReactNode;
  onEsci: () => void;
}

export interface PiedeGuscioEdile {
  onIndietro: () => void;
  indietroDisabilitato: boolean;
  /** Senza: all'ultimo passo del Fotovoltaico il pulsante principale è nel passo. */
  onAvanti?: () => void;
  onSalva?: () => void;
  /** «Crea e continua», «Salva e continua», «Salva». */
  etichettaAvanti: string;
  /** Telefono: l'etichetta corta; di serie «Avanti» o «Salva». */
  etichettaBreve?: string;
  avantiDisabilitato: boolean;
  salvaDisabilitato?: boolean;
  /** Perché non si va avanti, o cosa non è riuscito: una riga sopra i pulsanti. */
  avviso?: string | null;
  /** Si sta salvando o creando: l'icona gira. */
  inCorso: boolean;
  /** L'ultimo passo: l'icona è il dischetto, non la freccia. */
  ultimoPasso: boolean;
  /** Al passo PDF, da telefono, la barra la disegna il passo stesso. */
  nascostoSuTelefono?: boolean;
}

interface Props {
  testata: TestataGuscioEdile;
  passi: PassoPreventivatore[];
  corrente: string;
  completati: ReadonlySet<string>;
  /** Cosa manca (`mancanzeDelPreventivo`): puntini rossi sui passi già passati e «Cosa manca» nel piede. */
  mancanze?: Mancanza[];
  bloccati?: ReadonlySet<string>;
  onSelect: (key: string) => void;
  anteprima: AnteprimaPreventivo;
  statoSalvataggio: StatoSalvataggio;
  /** «Salvato 12s fa»: lo compone il modulo, che conosce l'ora. Vale anche per un preventivo nuovo («Pronto»). */
  testoSalvataggio?: string | null;
  piede: PiedeGuscioEdile;
  /** Eventuali avvisi che richiedono attenzione prima di compilare. */
  sopra?: ReactNode;
  ariaLabelFasi?: string;
  /**
   * Il PDF vero del preventivo (`PdfVeroEdile`), solo quando il preventivo è salvato. `attivo` dice se si
   * vede davvero: a colonna chiusa, o sotto i 1280 px senza il pannello aperto, non si prepara niente.
   */
  pdfVero?: (attivo: boolean) => ReactNode;
  /** La frase sotto il PDF vero, dove non si rifà a ogni modifica (Fotovoltaico: a ogni salvataggio). */
  notaPdf?: string;
  /** Chi guarda, quando cambia: i moduli che leggono i costi solo per la vista «Impresa». */
  onVista?: (v: VistaAnteprima) => void;
  /** L'anteprima disegnata dal modulo al posto di quella comune. */
  anteprimaPropria?: ReactNode;
  /** In fondo all'anteprima da telefono: per esempio «Apri il PDF». */
  sottoAnteprimaTelefono?: ReactNode;
  /** Il passo corrente (e i suoi eventuali ErrorBoundary). */
  children: ReactNode;
}

export function GuscioEdile({
  testata, passi, corrente, completati, mancanze = [], bloccati, onSelect, anteprima,
  statoSalvataggio, testoSalvataggio, piede, sopra, ariaLabelFasi, pdfVero, notaPdf, onVista, anteprimaPropria, sottoAnteprimaTelefono, children,
}: Props) {
  const t = useT();
  const permessi = usePermissions();
  const puoVedereImpresa = vistaImpresaConsentita(permessi);
  const [vista, impostaVista] = useState<VistaAnteprima>("cliente");
  const setVista = (v: VistaAnteprima) => { impostaVista(v); onVista?.(v); };
  const [nascosta, impostaNascosta] = useAnteprimaNascosta();
  const [mobileAperta, setMobileAperta] = useState(false);
  const [modalita, impostaModalita] = useModalitaAnteprima();
  const colonnaVisibile = useColonnaAnteprimaVisibile();
  const conPdf = !!pdfVero && modalita === "pdf";

  const vistaImpresa = puoVedereImpresa && vista === "impresa";
  const vistaEffettiva: VistaAnteprima = vistaImpresa ? "impresa" : "cliente";
  const totaleTesto = anteprima.totaleDocumento != null ? formattaEuro(anteprima.totaleDocumento, 2) : null;
  const dettaglio = totaliInBarra(anteprima);
  // Il margine in alto segue la vista «Impresa»: con «Cliente» lo schermo si può girare verso chi compra.
  const margine = vistaImpresa && anteprima.impresa?.margine != null
    ? `${formattaEuro(anteprima.impresa.margine, 2)}${anteprima.impresa.marginePct != null ? ` · ${Math.round(anteprima.impresa.marginePct)}%` : ""}` : null;
  const totale = totaleTesto ? {
    valore: totaleTesto, margine,
    ...(dettaglio && { imponibile: formattaEuro(dettaglio.imponibile, 2), iva: formattaEuro(dettaglio.iva, 2), ivaMista: dettaglio.ivaMista }),
  } : null;
  // Il puntino rosso solo sui passi già passati: davanti non manca ancora niente, c'è da compilare.
  const indiceCorrente = passi.findIndex((p) => p.key === corrente);
  const passate = mancanze.filter((m) => passi.findIndex((p) => p.key === m.passo) < indiceCorrente);
  const motivi = new Map(passate.map((m) => [m.passo, t(m.testo, m.valori)]));
  const nota = conPdf
    ? notaPdf ?? t("Il documento vero, come lo riceve il cliente: si rifà da solo poco dopo ogni modifica.")
    : pdfVero
      ? t("Bozza visiva: voci, totali e cliente sono quelli del preventivo. Il documento vero è in «PDF vero».")
      : t("Bozza visiva: voci, totali e cliente sono quelli del preventivo. Il PDF vero compare qui appena il preventivo è salvato.");
  const Icona = testata.icona;
  const telefono = useIsMobile();
  const fraseSalvataggio = statoSalvataggio === "salvando" ? t("Salvataggio…") :
    statoSalvataggio === "errore" ? t("Salvataggio non riuscito") :
    statoSalvataggio === "modifiche" ? t("Modifiche da salvare") :
    statoSalvataggio === "locale" ? t("Su questo dispositivo") : t("Salvato");

  // Cambiando fase si riparte dall'alto: il contenitore che scorre è <main>, non la finestra.
  const primaFaseRef = useRef(true);
  useEffect(() => {
    if (primaFaseRef.current) { primaFaseRef.current = false; return; }
    document.getElementById("main-content")?.scrollTo?.({ top: 0 });
  }, [corrente]);

  return (
    // Al passo PDF da telefono la barra di invio è fissa: sotto il contenuto serve lo spazio per non coprirne la fine.
    <div className={cn("preventivo-touch flex flex-col bg-slate-50", ALTEZZA_GUSCIO, BORDI_GUSCIO, piede.nascostoSuTelefono && RISERVA_BARRA_INVIO_TELEFONO)}>
      {sopra}

      {/* Testata: codice, stato, cliente, salvataggio. Non è fissa: la barra delle fasi sotto sì. */}
      {telefono ? (
        <div className="px-3 pb-2 pt-3">
          <TestataScheda titolo={testata.titolo} azioni={testata.azioni} indietro={{ etichetta: t("Esci dal preventivo"), onClick: testata.onEsci, disabled: statoSalvataggio === "salvando" }}
            sotto={<>
              {testata.stato && <Badge variant="outline" className={cn("whitespace-nowrap", testata.stato.className)}>{t(testata.stato.label)}</Badge>}
              {testata.segni}
              {testata.cliente && <span className="min-w-0 break-words">{testata.cliente}</span>}
              {statoSalvataggio !== "nuovo" && <span role="status" className={cn(statoSalvataggio === "errore" ? "font-medium text-red-700" : statoSalvataggio === "salvato" && "text-emerald-700")}>{fraseSalvataggio}</span>}
            </>} />
        </div>
      ) : (
      <div className="border-b bg-white">
        <div className="flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-3 lg:py-2">
          {/* Spenta mentre si salva: la freccia aspetta il salvataggio, e ogni clic in più ne metteva un altro in coda. */}
          <Button
            variant="ghost"
            size="icon"
            onClick={testata.onEsci}
            disabled={statoSalvataggio === "salvando"}
            className="size-11 shrink-0 lg:size-9"
            aria-label={t("Esci dal preventivo")}
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 max-md:gap-y-0.5">
              <Icona className="h-4 w-4 text-orange-600 max-md:hidden" />
              <div className="flex min-w-0 max-w-full items-center gap-2 max-md:order-1 max-md:gap-1.5">
                <h1 className="min-w-0 truncate text-sm font-semibold" title={testata.titolo}>
                  {testata.titolo}
                </h1>
                {testata.stato && (
                  <Badge variant="outline" className={cn("shrink-0 whitespace-nowrap text-[10px] max-md:px-1.5 max-md:text-[11px]", testata.stato.className)}>
                    {t(testata.stato.label)}
                  </Badge>
                )}
                {testata.segni}
              </div>
              {testata.cliente && (
                <Badge variant="outline" className="text-[10px] max-md:order-4 max-md:border-0 max-md:p-0 max-md:text-xs max-md:font-normal max-md:text-muted-foreground">
                  {testata.cliente}
                </Badge>
              )}
              {testata.intervento && (
                <span className="w-0 flex-1 truncate text-xs text-muted-foreground max-lg:hidden" title={testata.intervento}>
                  {testata.intervento}
                </span>
              )}
              {/* Telefono: codice e stato sulla prima riga, cliente e salvataggio sotto. */}
              <span aria-hidden className="hidden h-0 basis-full max-md:order-3 max-md:block" />
              {statoSalvataggio !== "nuovo" && (
                <span role="status" className={cn("text-xs max-md:order-5 lg:hidden",
                  statoSalvataggio === "errore" ? "font-medium text-red-700" : statoSalvataggio === "salvato" ? "text-emerald-700" : "text-muted-foreground")}>
                  {fraseSalvataggio}
                </span>
              )}
            </div>
          </div>
          {testata.azioni && <div className="flex shrink-0 items-center gap-1.5">{testata.azioni}</div>}
        </div>
      </div>
      )}

      {/* Fissa in alto, col totale sempre in vista. Da telefono: pillole col nome corto. */}
      <BarraFasi
        compatta
        className={cn("sticky z-30", STICKY_ALTO)}
        passi={passi}
        corrente={corrente}
        completati={completati}
        conAvviso={new Set(motivi.keys())}
        motivi={motivi}
        bloccati={bloccati}
        onSelect={onSelect}
        ariaLabel={ariaLabelFasi}
        totale={totale}
        destra={
          <>
            {/* Sotto i 1280 px non c'è la colonna: l'anteprima si apre da qui. */}
            <Button variant="outline" size="sm" className={cn("min-h-11 gap-1.5 xl:hidden", piede.nascostoSuTelefono ? "md:max-lg:hidden" : "max-lg:hidden")} onClick={() => setMobileAperta(true)} aria-label={t("Apri l'anteprima")} title={t("Apri l'anteprima")}>
              <Eye className="h-4 w-4" /> <span className="hidden md:max-lg:inline">{t("Anteprima")}</span>
            </Button>
            {/* Computer: se l'hai nascosta, da qui torna. */}
            {nascosta && (
              <Button variant="outline" size="sm" className="hidden h-8 gap-1.5 xl:inline-flex" onClick={() => impostaNascosta(false)}>
                <Eye className="h-4 w-4" /> {t("Mostra anteprima")}
              </Button>
            )}
          </>
        }
      />

      <CorpoPreventivatore
        anteprimaNascosta={nascosta}
        anteprima={
          <PannelloAnteprima
            modalita={conPdf ? "pdf" : "veloce"}
            onModalita={impostaModalita}
            pdfDisponibile={!!pdfVero}
            vista={vista}
            onVista={setVista}
            puoVedereImpresa={puoVedereImpresa}
            onNascondi={() => impostaNascosta(true)}
            nota={nota}
          >
            {conPdf ? pdfVero!(colonnaVisibile && !nascosta) : anteprimaPropria ?? <AnteprimaVeloce dati={anteprima} vista={vistaEffettiva} />}
          </PannelloAnteprima>
        }
      >
        {children}
      </CorpoPreventivatore>

      {/* Piede fisso. Su telefono sopra la barra in basso dell'app. */}
      <PiedePreventivatore
        className={cn(piede.nascostoSuTelefono && "max-md:hidden")}
        avviso={piede.avviso}
        stato={<>
          <StatoDelSalvataggio stato={statoSalvataggio} testo={statoSalvataggio === "salvato" || statoSalvataggio === "nuovo" ? testoSalvataggio : null} />
          {statoSalvataggio !== "nuovo" && <CosaManca mancanze={mancanze} passi={passi} onVai={onSelect} />}
        </>}
        telefono={<BottoneTotale valore={totaleTesto ?? "—"} onClick={() => setMobileAperta(true)} />}
      >
        <Button
          variant="outline"
          onClick={piede.onIndietro}
          disabled={piede.indietroDisabilitato}
          className="min-h-11 max-lg:w-11 max-lg:shrink-0 max-lg:px-0"
        >
          {/* Telefono: solo la freccia, il pulsante principale prende la riga. */}
          <ArrowLeft className="mr-1 h-4 w-4 max-lg:mr-0" /> <span className="max-lg:sr-only">{t("Indietro")}</span>
        </Button>
        {piede.onSalva && !piede.ultimoPasso && (
          <Button variant="outline" className="min-h-11 max-sm:px-2.5" onClick={piede.onSalva}
            disabled={(piede.salvaDisabilitato ?? piede.avantiDisabilitato) || statoSalvataggio === "salvando"}>
            {t("Salva")}
          </Button>
        )}
        {piede.onAvanti && <Button
          onClick={piede.onAvanti}
          disabled={piede.avantiDisabilitato}
          aria-label={t(piede.etichettaAvanti)}
          /* All'ultimo passo il pulsante pieno è nel passo («Scarica PDF»): qui resta «Salva», col bordo. */
          variant={piede.ultimoPasso ? "outline" : "default"}
          className={cn("min-h-11 gap-1 max-sm:px-2.5", !piede.ultimoPasso && "bg-orange-500 hover:bg-orange-600")}
        >
          {piede.inCorso ? <Loader2 className="h-4 w-4 animate-spin" /> : piede.ultimoPasso ? <Save className="h-4 w-4" /> : <ArrowRight className="h-4 w-4 max-[380px]:hidden" />}
          <span className="max-lg:hidden">{t(piede.etichettaAvanti)}</span>
          <span className="lg:hidden">{piede.etichettaBreve ?? (piede.ultimoPasso ? t("Salva") : t("Avanti"))}</span>
        </Button>}
      </PiedePreventivatore>

      {/* Sotto i 1280 px non c'è la colonna: l'anteprima sale dal basso. */}
      <AnteprimaMobile aperta={mobileAperta} onApertaChange={setMobileAperta}>
        <PannelloAnteprima modalita={conPdf ? "pdf" : "veloce"} onModalita={impostaModalita} pdfDisponibile={!!pdfVero}
          vista={vista} onVista={setVista} puoVedereImpresa={puoVedereImpresa} nota={nota}>
          {conPdf ? pdfVero!(mobileAperta && !colonnaVisibile) : anteprimaPropria ?? <AnteprimaVeloce dati={anteprima} vista={vistaEffettiva} />}
        </PannelloAnteprima>
        {sottoAnteprimaTelefono}
      </AnteprimaMobile>
    </div>
  );
}
