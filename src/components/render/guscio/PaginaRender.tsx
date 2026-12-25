/** Una pagina di render intera: il guscio, il motore e i passi. La pagina ci mette solo le parole e le sezioni delle scelte. */
import { useState, type ElementType, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { ZoneFoto } from "@/components/render/ZoneFoto";
import { RenderCrmLinker } from "@/components/render/RenderCrmLinker";
import { RenderProcessingCard } from "@/components/render/RenderProcessingCard";
import { RenderResultRefinementPanel } from "@/components/render/RenderResultRefinementPanel";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AzioniRisultato, ConfrontoRender, ErroreRender } from "./EsitoRender";
import { FotoRender, InizioRender, StatoLettura } from "./FotoRender";
import { GuscioRender, PiedeScelte, RiepilogoScelte, SezioniScelte, type RigaRiepilogo, type VoceSezione } from "./GuscioRender";
import type { ConZone, FlussoRender } from "./useFlussoRender";

export interface ParoleRender {
  /** Titolo della pagina: «Render Tetto». */
  titolo: string;
  /** Nel riquadro della foto: «Foto del tetto». */
  foto: string;
  /** Titolo accanto alla foto vuota. */
  inizio: string;
  /** Come scattarla; la prima riga è quella che si legge anche da telefono. */
  consigli: string[];
  attesa: string;
}

export function PaginaRender<C extends object, A>({ modulo, icona, parole, flusso, note, sezioni, riepilogo, motivo, letta, segnapostoNote, azioni, children }: {
  /** Nome nell'indirizzo e nelle zone della foto: «tetto». */
  modulo: string;
  icona: ElementType;
  parole: ParoleRender;
  flusso: FlussoRender<C, A>;
  /** Il campo delle note libere, lo stesso del modulo. */
  note: keyof C & string;
  sezioni: VoceSezione[];
  riepilogo: RigaRiepilogo[];
  /** Perché con queste scelte non si può generare. */
  motivo?: string | null;
  /** Che cosa si è letto nella foto. */
  letta?: ReactNode;
  segnapostoNote?: string;
  /** Pulsanti in più accanto al risultato. */
  azioni?: ReactNode;
  children: (sezione: string) => ReactNode;
}) {
  const t = useT();
  const f = flusso;
  const [scelta, setScelta] = useState(sezioni[0].id);
  // Una scelta può togliere la sezione in cui si era (rimuovere le persiane toglie il colore).
  const sezione = sezioni.some((s) => s.id === scelta) ? scelta : sezioni[0].id;
  const prossima = sezioni[sezioni.findIndex((s) => s.id === sezione) + 1];
  const nota = (f.config as Record<string, unknown>)[note];

  return (
    <GuscioRender
      titolo={parole.titolo}
      icona={icona}
      fase={f.fase}
      raggiungibili={f.raggiungibili}
      onFase={f.setFase}
      galleria={`/azienda/render/${modulo}/gallery`}
      foto={f.fase === "render" && f.risultato ? (
        <ConfrontoRender prima={f.anteprima} dopo={f.risultato} />
      ) : (
        <FotoRender
          anteprima={f.anteprima}
          meta={f.meta}
          titolo={parole.foto}
          suggerimento={parole.consigli[0]}
          onFoto={f.nuovaFoto}
          disabled={f.caricando || f.fase !== "foto"}
        >
          {f.fase === "scelte" && f.anteprima ? (
            <ZoneFoto grande moduleId={modulo} key={f.anteprima} url={f.anteprima} zones={f.config.zone_foto}
              onChange={(zone_foto) => f.setConfig((c: ConZone<C>) => ({ ...c, zone_foto }))} history={f.storia} disabled={f.generando} />
          ) : undefined}
        </FotoRender>
      )}
    >
      {f.fase === "foto" && (
        <InizioRender titolo={parole.inizio} consigli={parole.consigli} pronto={!!f.anteprima} inCorso={f.caricando} onAvanti={() => void f.vaiAlleScelte()}>
          {f.erroreCarico && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />{t("La foto non è partita: {errore}", { errore: f.erroreCarico })}
            </p>
          )}
        </InizioRender>
      )}

      {f.fase === "scelte" && (
        <>
          <StatoLettura inCorso={f.leggendo} errore={f.erroreLettura} onRiprova={f.rileggi} pronta={letta} />
          <SezioniScelte voci={sezioni} scelta={sezione} onCambia={setScelta} />
          {children(sezione)}
          {sezione === "riepilogo" && (
            <>
              <RiepilogoScelte righe={riepilogo} onVai={setScelta} />
              <RenderCrmLinker {...f.contatto} />
            </>
          )}
          <PiedeScelte
            onIndietro={() => f.setFase("foto")}
            avanti={prossima && { nome: prossima.nome, onClick: () => setScelta(prossima.id) }}
            onGenera={() => void f.genera()}
            inCorso={f.generando}
            motivo={motivo ?? (f.attendeLettura ? t("Aspetta che finisca la lettura della foto.") : null)}
          />
        </>
      )}

      {f.fase === "render" && (
        <>
          {f.generando && <RenderProcessingCard elapsedSec={f.secondi} dots={f.secondi % 4} accent="orange" subjectLabel={parole.attesa} />}
          {f.fallito && !f.generando && <ErroreRender {...f.fallito} onRiprova={() => void f.genera()} onScelte={() => { setScelta("riepilogo"); f.setFase("scelte"); }} />}
          {f.risultato && !f.generando && (
            <AzioniRisultato
              prima={f.anteprima} dopo={f.risultato} nome={`render-${modulo}`} titolo={parole.titolo} contatto={f.contatto} dopoErrore={!!f.fallito}
              onNuovo={() => { f.nuovoRender(); setScelta(sezioni[0].id); }}
            >
              {azioni}
              <RenderResultRefinementPanel
                compatto
                config={f.config}
                noteValue={typeof nota === "string" ? nota : ""}
                notePlaceholder={segnapostoNote}
                onNoteChange={(v) => f.setConfig((c: ConZone<C>) => ({ ...c, [note]: v }))}
                onEditChoices={() => f.setFase("scelte")}
                onRegenerate={() => void f.genera()}
                disabled={f.generando}
                regenerateNote={t("Una variante costa 1 credito.")}
              />
            </AzioniRisultato>
          )}
        </>
      )}
    </GuscioRender>
  );
}
