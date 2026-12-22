// src/components/settings/TipiLavoroConfig.tsx
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ScelteNonLette } from "@/components/impostazioni/ScelteNonLette";
import { AmbitoImpostazione, SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { useImpostazioniAvvio } from "@/hooks/useImpostazioniAvvio";
import { useProfiloLavori } from "@/hooks/useProfiloLavori";
import { ETICHETTE_TIPI, regolaDiPartenzaMisure, TIPI_CON_MISURE, TIPI_LAVORO, type TipoLavoro } from "@/lib/orders/tipiLavoro";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const GRIGLIA = "-mx-2 grid grid-cols-2 gap-x-2 md:grid-cols-3 xl:grid-cols-4";
const CASELLA = "flex min-w-0 items-center gap-2.5 rounded-md px-2 transition-colors hover:bg-muted/50";

interface Props {
  puoModificare: boolean;
  evidenziata?: boolean;
}

/**
 * «I lavori che facciamo» (07/11/2026): decide quali modelli e proposte vede
 * l'azienda quando apre una commessa. Chi fa solo serramenti vede solo serramenti.
 * Finché l'azienda non sceglie, valgono i lavori del suo settore.
 */
export default function TipiLavoroConfig({ puoModificare, evidenziata = false }: Props) {
  const tr = useT();
  const { salva, misureRegola, inLettura, erroreLettura, riprovaLettura } = useImpostazioniAvvio();
  const bloccato = !puoModificare || inLettura || erroreLettura || salva.isPending;
  const { profilo } = useProfiloLavori();
  const attivi = new Set(profilo.tipi);

  const cambia = (tipo: TipoLavoro, acceso: boolean) => {
    const scelti = TIPI_LAVORO.filter((t) => (t === tipo ? acceso : attivi.has(t)));
    // Togliere tutto vuol dire «non lo so»: si torna al settore.
    salva.mutate({ tipiLavoro: scelti.length ? scelti : null });
  };

  const regolaDi = (t: TipoLavoro) => misureRegola?.[t] ?? regolaDiPartenzaMisure(t);
  const cambiaRegola = (t: TipoLavoro, sopralluogo: boolean) =>
    salva.mutate({ misureRegola: { ...misureRegola, [t]: sopralluogo ? "sopralluogo" : "definitive" } });

  const spiegazione = profilo.origine === "scelti"
    ? tr("Scelti dall'azienda.")
    : profilo.origine === "settore"
      ? tr("Per ora li deduciamo dal settore dell'azienda: confermali o cambiali.")
      : tr("Non sappiamo ancora che lavori fate, quindi ti proponiamo tutti i modelli. Spunta i vostri e vedrai solo quelli.");

  return (
    <SezioneImpostazione
      id="lavori"
      titolo={tr("I lavori che facciamo")}
      descrizione={tr("Quando apri una commessa ti proponiamo solo i modelli standard di questi lavori.")}
      ambito={<AmbitoImpostazione>{tr("Commesse nuove")}</AmbitoImpostazione>}
      azione={erroreLettura
        ? undefined
        : <span role="status" aria-live="polite">{salva.isPending ? tr("Salvataggio…") : inLettura ? tr("Caricamento…") : tr("Si salva subito")}</span>}
      evidenziata={evidenziata}
    >
      {erroreLettura ? <ScelteNonLette onRiprova={() => void riprovaLettura()} /> : (
      <div className="px-4 py-3">
        <fieldset className="m-0 min-w-0 space-y-2 border-0 p-0" disabled={bloccato}>
          <legend className="sr-only">{tr("I lavori che facciamo")}</legend>
          <div className={GRIGLIA}>
            {TIPI_LAVORO.map((t) => (
              <div key={t} className={CASELLA}>
                <Checkbox id={`tipo-lavoro-${t}`} checked={attivi.has(t)} onCheckedChange={(v) => cambia(t, v === true)} disabled={bloccato} />
                <Label htmlFor={`tipo-lavoro-${t}`} className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center text-sm font-normal leading-tight">{tr(ETICHETTE_TIPI[t])}</Label>
              </div>
            ))}
          </div>
          {profilo.tipi.some((t) => TIPI_CON_MISURE.includes(t)) && (
            <div className="space-y-1 border-t pt-3">
              <p className="text-sm font-medium">{tr("Si ordina dopo il sopralluogo")}</p>
              <p className="text-xs text-muted-foreground">{tr("Con la spunta le misure le prende un tecnico dopo il contratto. Senza, valgono quelle del preventivo.")}</p>
              <div className={GRIGLIA}>
                {profilo.tipi.filter((t) => TIPI_CON_MISURE.includes(t)).map((t) => (
                  <div key={t} className={CASELLA}>
                    <Checkbox id={`misure-regola-${t}`} aria-label={tr("Sopralluogo per {valore}", { valore: tr(ETICHETTE_TIPI[t]) })} checked={regolaDi(t) === "sopralluogo"} onCheckedChange={(v) => cambiaRegola(t, v === true)} disabled={bloccato} />
                    <Label htmlFor={`misure-regola-${t}`} className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center text-sm font-normal leading-tight">{tr(ETICHETTE_TIPI[t])}</Label>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <p role="status">{spiegazione}</p>
            {profilo.origine === "scelti" && puoModificare && (
              <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => salva.mutate({ tipiLavoro: null })}>
                {tr("Torna a quelli del settore")}
              </Button>
            )}
          </div>
        </fieldset>
      </div>
      )}
    </SezioneImpostazione>
  );
}
