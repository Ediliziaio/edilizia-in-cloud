// src/components/settings/AcquistiMaterialiConfig.tsx
// Impostazioni → Acquisti e materiali, quattro riquadri nell'ordine del lavoro (22/12/2026, erano sette):
// l'ordine, la consegna, i controlli su conferme e fatture, lo scadenzario. Ogni scelta si spiega una volta
// sola e si salva da sola.
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { RigaImpostazione, RigaInterruttore, SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { CampoNumero } from "@/components/settings/CampoNumero";
import NumerazioneOrdiniConfig from "@/components/settings/NumerazioneOrdiniConfig";
import { useAuth } from "@/contexts/AuthContext";
import {
  useFattureNelloScadenzario, useImpostazioniAcquisti, useQuantiValidatori,
  useSalvaFattureNelloScadenzario, useSalvaSoglieDiscordanze, useSalvaSoglieQuadratura, useSoglieDiscordanze, useSoglieQuadratura,
  type ImpostazioniAcquisti,
} from "@/hooks/useImpostazioniAcquisti";
import { useVaiASezione } from "@/hooks/useVaiASezione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Una lettura fallita non si traveste da valore: al posto delle scelte c'è scritto che non si leggono. */
function NonLetta({ onRiprova }: { onRiprova: () => void }) {
  const t = useT();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
      {t("Non riesco a leggere queste scelte. Non è cambiato niente.")}
      <Button type="button" size="sm" variant="outline" onClick={onRiprova}>{t("Riprova")}</Button>
    </div>
  );
}

/** Le due soglie valgono insieme: una differenza conta solo se supera tutte e due. */
function DueSoglie({ children }: { children: ReactNode }) {
  return <div className="flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">{children}</div>;
}

export default function AcquistiMaterialiConfig({ puoModificare }: { puoModificare: boolean }) {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const { impostazioni: salvate, isLoading, isError, refetch, salva, salvaConferma } = useImpostazioniAcquisti();
  const validatori = useQuantiValidatori();
  const discordanze = useSoglieDiscordanze(effectiveCompany?.id);
  const salvaDiscordanze = useSalvaSoglieDiscordanze();
  const quadratura = useSoglieQuadratura(effectiveCompany?.id);
  const salvaQuadratura = useSalvaSoglieQuadratura();
  const fatture = useFattureNelloScadenzario(effectiveCompany?.id);
  const salvaFatture = useSalvaFattureNelloScadenzario();

  const caricamento = isLoading || discordanze.isLoading || quadratura.isLoading || fatture.isLoading;
  const { evidenziata } = useVaiASezione(!caricamento);

  if (caricamento) {
    return <div className="space-y-4" aria-busy="true">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36 w-full" />)}</div>;
  }

  // Mentre si salva vale già la scelta appena fatta; se il salvataggio fallisce torna da sola quella di prima.
  const imp: ImpostazioniAcquisti = salva.isPending && salva.variables ? { ...salvate, ...salva.variables } : salvate;
  const conferma = { giorni: salvate.conferma_giorni_promemoria ?? 3, tolleranza: salvate.conferma_tolleranza_mm ?? 5, ...(salvaConferma.isPending ? salvaConferma.variables : {}) };
  const soglieBolla = {
    pct: discordanze.data?.sua_pct ?? null, euro: discordanze.data?.sua_euro ?? null, giorni: discordanze.data?.sue_giorni ?? null,
    ...(salvaDiscordanze.isPending ? salvaDiscordanze.variables : {}),
  };
  const soglieBanca = {
    attiva: quadratura.data?.attiva ?? true, pct: quadratura.data?.sua_pct ?? null, euro: quadratura.data?.sua_euro ?? null,
    ...(salvaQuadratura.isPending ? salvaQuadratura.variables : {}),
  };
  const conFatture = salvaFatture.isPending ? salvaFatture.variables === true : fatture.data === true;
  const fermo = !puoModificare;

  return (
    <div className="space-y-4">
      <SezioneImpostazione id="ordini" titolo={tr("Ordini ai fornitori")} evidenziata={evidenziata === "validazione" || evidenziata === "numerazione-ordini"}>
        <div id="validazione" className="scroll-mt-28">
          {isError ? <NonLetta onRiprova={() => void refetch()} /> : (
            <RigaInterruttore
              id="validazione-obbligatoria"
              titolo={tr("Ordina solo i materiali validati dal tecnico")}
              descrizione={imp.validazione_obbligatoria
                ? tr("Gli altri, e quelli fuori da una fase, non si possono ordinare né mettere in una richiesta d'offerta.")
                : tr("Ora si ordina subito. Aspetta solo la fase mandata al tecnico, finché non la valida.")}
              checked={imp.validazione_obbligatoria}
              disabled={fermo || salva.isPending}
              onCheckedChange={(v) => salva.mutate({ validazione_obbligatoria: v })}
            >
              {imp.validazione_obbligatoria && validatori.data === 0 && (
                <Alert className="mt-2">
                  <AlertDescription className="text-xs">
                    {tr("Nessun dipendente ha il permesso «Valida distinta»: per ora può validare solo l'amministratore. Lo assegni in Dipendenti → Permessi, altrimenti gli acquisti restano fermi ad aspettarlo.")}
                  </AlertDescription>
                </Alert>
              )}
            </RigaInterruttore>
          )}
        </div>
        <NumerazioneOrdiniConfig puoModificare={puoModificare} />
      </SezioneImpostazione>

      <SezioneImpostazione id="fabbisogno" titolo={tr("Consegne e promemoria")} evidenziata={evidenziata === "fabbisogno"}>
        {isError ? <NonLetta onRiprova={() => void refetch()} /> : (<>
          <RigaImpostazione
            titolo={tr("Giorni di consegna")}
            descrizione={tr("Per i fornitori che non hanno i loro nella scheda. Servono a sapere entro quando ordinare.")}
            htmlFor="giorni-consegna"
            comando={
              <CampoNumero id="giorni-consegna" valore={imp.giorni_consegna_predefiniti} unita={tr("giorni")} min={0} max={365} intero disabled={fermo}
                onSalva={(n, ripristina) => salva.mutate({ giorni_consegna_predefiniti: n! }, { onError: ripristina })} />
            }
          />
          <RigaInterruttore
            id="promemoria-acquisti"
            titolo={tr("Avvisa l'ufficio acquisti")}
            descrizione={tr("Una notifica al mattino con i materiali validati dal tecnico, in ritardo o da ordinare entro 7 giorni. Arriva agli amministratori e a chi ha il permesso «Acquisti».")}
            checked={imp.promemoria_attivo}
            disabled={fermo || salva.isPending}
            onCheckedChange={(v) => salva.mutate({ promemoria_attivo: v })}
          />
          <RigaImpostazione
            titolo={tr("Conferma del fornitore: avvisa dopo")}
            // Il giro delle 6:40 (oda_promemoria_conferma) guarda lo stesso interruttore qui sopra.
            descrizione={imp.promemoria_attivo
              ? tr("Se l'ordine su misura è partito e la conferma non è arrivata.")
              : tr("Spento anche questo, finché «Avvisa l'ufficio acquisti» è spento.")}
            htmlFor="conferma-giorni"
            comando={
              <CampoNumero id="conferma-giorni" valore={conferma.giorni} unita={tr("giorni")} min={1} max={60} intero disabled={fermo || !imp.promemoria_attivo}
                onSalva={(n, ripristina) => salvaConferma.mutate({ giorni: n! }, { onError: ripristina })} />
            }
          />
        </>)}
      </SezioneImpostazione>

      <SezioneImpostazione id="controlli" titolo={tr("Controlli su conferme e fatture")} evidenziata={evidenziata === "controlli"}
        descrizione={tr("Dove il campo è vuoto vale il numero in grigio.")}>
        {isError ? <NonLetta onRiprova={() => void refetch()} /> : (
          <RigaImpostazione
            titolo={tr("Misure diverse dall'ordine: accetta fino a")}
            descrizione={tr("Nella conferma del fornitore. Fino a questo valore è solo un avviso, oltre è un errore.")}
            htmlFor="conferma-tolleranza"
            comando={
              <CampoNumero id="conferma-tolleranza" valore={conferma.tolleranza} unita={tr("mm")} min={0} max={50} disabled={fermo}
                onSalva={(n, ripristina) => salvaConferma.mutate({ tolleranza: n! }, { onError: ripristina })} />
            }
          />
        )}
        {discordanze.isError ? <NonLetta onRiprova={() => void discordanze.refetch()} /> : (<>
          <RigaImpostazione
            titolo={tr("Fattura diversa dalla bolla: segnala sopra")}
            descrizione={tr("Quantità e prezzo, riga per riga. La differenza deve superare tutti e due i valori.")}
            comando={
              <DueSoglie>
                <CampoNumero id="discordanze-pct" etichetta={tr("Fattura e bolla: differenza in percentuale")} valore={soglieBolla.pct} predefinito={discordanze.data?.scarto_pct ?? 2}
                  unita="%" min={0} max={100} disabled={fermo}
                  onSalva={(pct, ripristina) => salvaDiscordanze.mutate({ pct }, { onError: ripristina })} />
                <CampoNumero id="discordanze-euro" etichetta={tr("Fattura e bolla: differenza in euro")} valore={soglieBolla.euro} predefinito={discordanze.data?.scarto_euro ?? 5}
                  unita="€" min={0} max={1_000_000} disabled={fermo}
                  onSalva={(euro, ripristina) => salvaDiscordanze.mutate({ euro }, { onError: ripristina })} />
              </DueSoglie>
            }
          />
          <RigaImpostazione
            titolo={tr("Bolla senza fattura: segnala dopo")}
            descrizione={tr("Merce arrivata, ma la fattura non c'è ancora.")}
            htmlFor="discordanze-giorni"
            comando={
              <CampoNumero id="discordanze-giorni" valore={soglieBolla.giorni} predefinito={discordanze.data?.attesa_giorni ?? 60} unita={tr("giorni")} min={1} max={730} intero disabled={fermo}
                onSalva={(giorni, ripristina) => salvaDiscordanze.mutate({ giorni }, { onError: ripristina })} />
            }
          />
        </>)}
      </SezioneImpostazione>

      <SezioneImpostazione id="scadenzario" titolo={tr("Scadenzario")} evidenziata={evidenziata === "scadenzario"}>
        {/* Nasce spento: su chi non registra i costi l'archivio importato diventerebbe debito aperto (6.770 fatture su un'azienda). */}
        {fatture.isError ? <NonLetta onRiprova={() => void fatture.refetch()} /> : (
          <RigaInterruttore
            id="fatture-scadenzario"
            titolo={tr("Mostra anche le fatture ricevute non ancora registrate")}
            descrizione={tr("Accendilo solo se registri qui tutti gli acquisti. Altrimenti fatture già pagate sembrerebbero ancora da pagare.")}
            checked={conFatture}
            disabled={fermo || salvaFatture.isPending}
            onCheckedChange={(v) => salvaFatture.mutate(v)}
          />
        )}
        {quadratura.isError ? <NonLetta onRiprova={() => void quadratura.refetch()} /> : (<>
          {/* Le due soglie valgono INSIEME: la percentuale sola grida sui piccoli, l'importo solo sui grandi.
              L'avviso (ops-canarino, modo «quadratura») oggi parte verso i super admin, non verso l'azienda: la riga lo dice. */}
          <RigaInterruttore
            id="quadratura-avvisi"
            titolo={tr("Controllo degli addebiti in banca")}
            descrizione={tr("Ogni giorno Ri.Ba. e RID dello scadenzario si confrontano con la banca. Se non tornano, per ora viene avvisata l'assistenza di Edilizia in Cloud; tu vedi la differenza nello scadenzario.")}
            checked={soglieBanca.attiva}
            disabled={fermo || salvaQuadratura.isPending}
            onCheckedChange={(attiva) => salvaQuadratura.mutate({ attiva })}
          />
          {soglieBanca.attiva && (
            <RigaImpostazione
              titolo={tr("Addebito diverso: segnala sopra")}
              descrizione={tr("La differenza deve superare tutti e due i valori. Vuoto: vale il numero in grigio.")}
              comando={
                <DueSoglie>
                  <CampoNumero id="quadratura-pct" etichetta={tr("Addebiti in banca: differenza in percentuale")} valore={soglieBanca.pct} predefinito={quadratura.data?.scarto_pct ?? 1}
                    unita="%" min={0} max={100} disabled={fermo}
                    onSalva={(pct, ripristina) => salvaQuadratura.mutate({ pct }, { onError: ripristina })} />
                  <CampoNumero id="quadratura-euro" etichetta={tr("Addebiti in banca: differenza in euro")} valore={soglieBanca.euro} predefinito={quadratura.data?.scarto_euro ?? 500}
                    unita="€" min={0} max={1_000_000} disabled={fermo}
                    onSalva={(euro, ripristina) => salvaQuadratura.mutate({ euro }, { onError: ripristina })} />
                </DueSoglie>
              }
            />
          )}
        </>)}
      </SezioneImpostazione>
    </div>
  );
}
