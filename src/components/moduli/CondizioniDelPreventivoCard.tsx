import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * «Condizioni contrattuali» nel preventivo (27/10/2026): due cose che prima si potevano decidere solo per tutta
 * l'azienda, nel modello.
 *
 *   · Il PDF esce CON o SENZA la parte contrattuale: il primo invio al cliente spesso è solo il prezzo.
 *   · Le condizioni si possono riscrivere per QUESTO preventivo, quando il cliente lo chiede. Lo può fare solo chi
 *     gestisce i modelli dell'azienda; gli altri le vedono e basta.
 *
 * Una regola resta ferma: il PDF che va in firma le ha sempre, perché il preventivo firmato è il contratto. Qui si
 * dice, e chi manda in firma passa dal progetto di `perLaFirma()`.
 */
import { useId, useMemo, useState } from "react";
import DOMPurify from "dompurify";
import { Link } from "react-router-dom";
import { ChevronDown, Eye, FileText, Lock, RotateCcw, TriangleAlert } from "lucide-react";
import { AnteprimaCondizioniDialog } from "@/components/preventivi/CondizioniContratto";
import type { Clausola, ModelloArchivio } from "@/lib/condizioni/archivio";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { usePermissions } from "@/hooks/usePermissions";
import { useCondizioniArchivio } from "@/hooks/useCondizioniArchivio";
import { htmlDelModello, testoPiano } from "@/lib/condizioni/archivio";
import { PAGINA_CONDIZIONI } from "@/lib/condizioni/indirizzi";
import { htmlPerEditorContratto } from "@/lib/preventivi/contrattoEditor";
import { cn } from "@/lib/utils";
import {
  condizioniRiscritte, condizioniTolteDalPdf, haTesto, puoRiscrivereLeCondizioni,
  type CondizioniDelPreventivo,
} from "@/lib/preventivi/condizioniDelPreventivo";
import { DatiDelContratto } from "@/components/condizioni/DatiDelContratto";
import { useCondizioniFissate } from "@/hooks/useCondizioniFissate";
import { origineDelModello } from "../../../supabase/functions/_shared/condizioniArchivio";
import { nomeDelSegnaposto, valoriConNoti } from "@/lib/condizioni/campi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  progetto: CondizioniDelPreventivo | null | undefined;
  onChange: (patch: Partial<CondizioniDelPreventivo>) => void;
  /** Il testo che il modello del preventivatore aveva: vale solo se l'archivio non ha niente. */
  testoDelModello?: string | null;
  /** Il modello di «Contratti e condizioni» associato al preventivatore (07/11/2026). */
  modelloAssociatoId?: string | null;
  /** L'azienda ha spento le condizioni nel modello: allora non escono comunque, e qui si dice. */
  spenteNelModello?: boolean;
  /** I campi del contratto si compilano altrove (il preventivo classico li ha già nella sua pagina). */
  campiAltrove?: boolean;
  /** Cantiere e cliente, quando `progetto` porta solo le condizioni: comune, provincia e CAP si trovano già scritti. */
  datiPreventivo?: unknown;
}

export function CondizioniDelPreventivoCard({ progetto, onChange, testoDelModello, modelloAssociatoId, spenteNelModello, campiAltrove, datiPreventivo }: Props) {
  const t = useT();
  const permessi = usePermissions();
  const puoRiscrivere = puoRiscrivereLeCondizioni(permessi);
  const riscritte = condizioniRiscritte(progetto);
  const fuoriDalPdf = condizioniTolteDalPdf(progetto);
  const dettaglioId = useId();
  const [dettagliAperti, setDettagliAperti] = useState(false);
  const [apertoEditor, setApertoEditor] = useState(false);
  const [bozza, setBozza] = useState("");
  // Da dove partono le condizioni di questo preventivo: la stessa regola del PDF (`condizioniDelPdf`).
  // Il modello associato al preventivatore, poi il predefinito di «Contratti e condizioni», poi il testo vecchio.
  const archivio = useCondizioniArchivio();
  const perPreventivi = useMemo(() => archivio.modelli.filter((m) => m.attivo && m.ambito === "preventivo"), [archivio.modelli]);
  const dallArchivio = perPreventivi.find((m) => m.id === modelloAssociatoId) ?? perPreventivi.find((m) => m.predefinito) ?? null;
  // Un preventivo già partito stampa la versione fissata allora, non il modello di oggi.
  const fissate = useCondizioniFissate(progetto?.condizioni_origine);
  const delPreventivo = fissate ?? dallArchivio;
  const base = delPreventivo ? htmlDelModello({ clausole: (delPreventivo.clausole ?? []) as Clausola[] }) : String(testoDelModello ?? "");
  const testoStampato = riscritte ? String(progetto?.condizioni_testo ?? "") : base;
  // Lo stesso contratto, corretto dopo: si propone. Un contratto diverso dal predefinito è una scelta, non un ritardo.
  const oggi = fissate ? perPreventivi.find((m) => m.id === fissate.id) : undefined;
  const piuRecente = !riscritte && fissate && oggi && oggi.versione > (fissate.versione ?? 0) ? oggi : null;
  const scegliContratto = (id: string) => {
    const m = perPreventivi.find((x) => x.id === id);
    if (m && m.id !== delPreventivo?.id) onChange({ condizioni_origine: origineDelModello(m) });
  };

  const apriEditor = () => {
    // L'editor vero (07/11/2026): grassetti, titoli ed elenchi del modello restano, e si riscrive sopra.
    setBozza(DOMPurify.sanitize(htmlPerEditorContratto(riscritte ? String(progetto?.condizioni_testo ?? "") : base)));
    setApertoEditor(true);
  };
  // Per un cliente che tratta si parte spesso da un altro modello dell'archivio, non da zero.
  const partiDa = (id: string) => {
    const m = perPreventivi.find((x) => x.id === id);
    if (m) setBozza(DOMPurify.sanitize(htmlPerEditorContratto(htmlDelModello(m))));
  };
  // L'anteprima mostra quello che esce davvero: il testo di questo preventivo, o quello del modello.
  const [anteprima, setAnteprima] = useState(false);
  const daMostrare: ModelloArchivio = riscritte || !delPreventivo
    ? { id: "documento", nome: riscritte ? t("Condizioni di questo preventivo") : t("Condizioni"), ambito: "preventivo", attivo: true, versione: 1,
        clausole: [{ titolo: "", testo: riscritte ? String(progetto?.condizioni_testo ?? "") : base }] }
    : delPreventivo;
  const salva = () => {
    onChange({ condizioni_testo: haTesto(bozza) ? bozza : null });
    setApertoEditor(false);
  };

  return (
    <div className="rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-medium">
            <FileText className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
            {t("Condizioni contrattuali")}
          </p>
          <p className={cn("mt-0.5 text-xs text-muted-foreground", !spenteNelModello && !fuoriDalPdf && "max-lg:hidden")}>
            {spenteNelModello
              ? t("Disattivate nel modello.")
              : fuoriDalPdf
                ? t("Escluse dalla copia PDF. Incluse nella firma.")
                : riscritte
                  ? t("Nel PDF escono le condizioni scritte per questo preventivo.")
                  : fissate
                    ? t("Nel PDF esce «{nome}», versione {n}.", { nome: fissate.nome, n: Number(fissate.versione ?? 1) })
                  : dallArchivio
                    ? t("Nel PDF esce «{nome}», da Contratti e condizioni.", { nome: String(dallArchivio.nome ?? "") })
                    : t("Nel PDF escono le condizioni del modello dell'azienda.")}
          </p>
        </div>
        {!spenteNelModello && (
          <div className="flex items-center gap-2">
            <label className="flex min-h-11 shrink-0 items-center gap-2 text-xs font-medium">
              <span>{t("Nel PDF")}</span>
              <Switch
                checked={!fuoriDalPdf}
                aria-label={t("Includi le condizioni contrattuali nel PDF")}
                onCheckedChange={(v) => onChange({ condizioni_nel_pdf: v ? null : false })}
              />
            </label>
            <button type="button" aria-label={t("Dettagli condizioni contrattuali")}
              aria-controls={dettaglioId} aria-expanded={dettagliAperti}
              className="inline-flex size-11 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 lg:hidden"
              onClick={() => setDettagliAperti((aperti) => !aperti)}>
              <ChevronDown aria-hidden="true" className={cn("size-4", dettagliAperti && "rotate-180")} />
            </button>
          </div>
        )}
      </div>

      {!spenteNelModello && !apertoEditor && !riscritte && (perPreventivi.length > 1 || (perPreventivi.length > 0 && !delPreventivo)) && (
        <label className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t px-3 py-2 text-xs font-medium">
          {t("Contratto da usare")}
          <UniformSelect aria-label={t("Contratto da usare per questo preventivo")} className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm font-normal"
            value={delPreventivo?.id ?? ""} onChange={(e) => scegliContratto(e.target.value)}>
            {!delPreventivo && <option value="">{t("Scegli un contratto…")}</option>}
            {delPreventivo && !perPreventivi.some((m) => m.id === delPreventivo.id) && <option value={delPreventivo.id}>{delPreventivo.nome}</option>}
            {perPreventivi.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
          </UniformSelect>
        </label>
      )}

      {/* Sempre in vista, anche dal telefono: cambiano da un preventivo all'altro. */}
      {!spenteNelModello && !campiAltrove && !apertoEditor && (
        <DatiDelContratto testo={testoStampato} valori={progetto?.contratto_valori} preventivo={datiPreventivo ?? progetto} onChange={(v) => onChange({ contratto_valori: v })} />
      )}

      {!spenteNelModello && (
        <div id={dettaglioId} className={cn("space-y-2 border-t px-3 py-2", !dettagliAperti && "max-lg:hidden")}>
          {fuoriDalPdf && (
            <p className="flex items-start gap-1.5 rounded bg-slate-50 px-2 py-1.5 text-[11px] text-slate-600">
              <TriangleAlert aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
              {t("Le condizioni si includono automaticamente nel PDF da firmare.")}
            </p>
          )}

          {piuRecente && !apertoEditor && (
            <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              {t("Di «{nome}» c'è una versione più recente.", { nome: piuRecente.nome })}
              <Button type="button" size="sm" variant="outline" className="h-7 text-xs"
                onClick={() => onChange({ condizioni_origine: origineDelModello(piuRecente) })}>{t("Usa la versione di oggi")}</Button>
            </p>
          )}

          {apertoEditor ? (
            <>
              {perPreventivi.length > 1 && (
                <UniformSelect aria-label={t("Parti dalle condizioni di un altro modello")} className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                  value="" onChange={(e) => e.target.value && partiDa(e.target.value)}>
                  <option value="">{t("Parti da un altro modello di «Contratti e condizioni»…")}</option>
                  {perPreventivi.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
                </UniformSelect>
              )}
              <RichTextEditor campi={(tag) => t(nomeDelSegnaposto(tag))} value={bozza} onChange={setBozza} minHeight={220}
                placeholder={t("Le condizioni di questo preventivo, scritte per questo cliente.")} />
              <div className="flex flex-wrap items-center gap-1.5">
                <Button type="button" size="sm" onClick={salva}>{t("Salva per questo preventivo")}</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setApertoEditor(false)}>{t("Annulla")}</Button>
                <span className="text-[10px] text-muted-foreground">{t("Valgono solo qui: il modello dell'azienda non cambia.")}</span>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {(riscritte || haTesto(base)) && (
                <Button type="button" size="sm" variant="ghost" className="gap-1" onClick={() => setAnteprima(true)}>
                  <Eye className="h-3.5 w-3.5" />{t("Anteprima")}
                </Button>
              )}
              {puoRiscrivere ? (
                <>
                  <Button type="button" size="sm" variant="outline" onClick={apriEditor}>
                    {riscritte ? t("Modifica le condizioni di questo preventivo") : t("Scrivi condizioni solo per questo preventivo")}
                  </Button>
                  {riscritte && (
                    <Button type="button" size="sm" variant="ghost" className="gap-1 text-slate-500" onClick={() => onChange({ condizioni_testo: null })}>
                      <RotateCcw className="h-3 w-3" />{t("Torna a quelle del modello")}
                    </Button>
                  )}
                </>
              ) : (
                <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <Lock aria-hidden="true" className="h-3 w-3" />
                  {riscritte
                    ? t("Queste condizioni sono state scritte per questo preventivo. Per cambiarle serve il permesso «Riscrivere le condizioni su un documento».")
                    : t("Per scrivere condizioni diverse serve il permesso «Riscrivere le condizioni su un documento».")}
                </p>
              )}
            </div>
          )}

          {riscritte && !apertoEditor && (
            <p className={cn("max-h-24 overflow-hidden rounded bg-orange-50 px-2 py-1.5 text-[11px] text-orange-900")}>
              {testoPiano(progetto?.condizioni_testo).slice(0, 320)}
              {testoPiano(progetto?.condizioni_testo).length > 320 ? "…" : ""}
            </p>
          )}

          {!riscritte && !archivio.inCaricamento && !haTesto(base) && (
            <p className="text-[11px] text-muted-foreground">
              {t("L'azienda non ha ancora scritto le sue condizioni: il documento usa quelle di base del tuo settore.")}{" "}
              <Link to={PAGINA_CONDIZIONI} className="underline">{t("Scrivile in Contratti e condizioni")}</Link> {t("per averle su tutti i preventivi.")}
            </p>
          )}
        </div>
      )}
      <AnteprimaCondizioniDialog open={anteprima} onOpenChange={setAnteprima} modello={daMostrare} valori={valoriConNoti(progetto?.contratto_valori, datiPreventivo ?? progetto)}
        titolo={riscritte ? t("Le condizioni di questo preventivo, come escono nel PDF") : undefined} />
    </div>
  );
}
