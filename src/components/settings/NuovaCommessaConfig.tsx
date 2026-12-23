// src/components/settings/NuovaCommessaConfig.tsx
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScelteNonLette } from "@/components/impostazioni/ScelteNonLette";
import { AmbitoImpostazione, RigaImpostazione, SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { useImpostazioniAvvio } from "@/hooks/useImpostazioniAvvio";
import { useModelliFasi } from "@/hooks/useModelliFasi";
import { CONTROLLI_AVVIO, CONTROLLI_DI_PARTENZA, type ControlloAvvio } from "@/lib/orders/nuovaCommessa";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const NESSUNO = "__nessuno__";

interface NuovaCommessaConfigProps {
  puoModificare: boolean;
  /** La sezione è quella a cui porta l'indirizzo con l'àncora (`…/modelli-fasi#nuova-commessa`). */
  evidenziata?: boolean;
  /** Porta alla sezione dei modelli (nella stessa pagina): per chi non ne ha ancora, è il passo da fare. */
  onVaiAiModelli?: () => void;
}

/** «Quando apri una commessa»: le fasi di partenza e cosa controllare. Tutto facoltativo. */
export default function NuovaCommessaConfig({ puoModificare, evidenziata = false, onVaiAiModelli }: NuovaCommessaConfigProps) {
  const t = useT();
  const { modelli, isLoading: modelliInCaricamento, disponibile } = useModelliFasi();
  const { modelloFasi, controlli, salva, inLettura, erroreLettura, riprovaLettura } = useImpostazioniAvvio();
  const bloccato = !puoModificare || inLettura || erroreLettura || salva.isPending;
  // Solo i modelli già dell'azienda si possono scegliere: quelli di partenza diventano suoi con «Importa modelli standard»
  // (la pagina dei modelli non scrive niente da sola quando si apre, dall'08/10/2026). Nel modulo di nuova commessa invece
  // si offrono anche i modelli di partenza non ancora importati.
  const propri = modelli.filter((m) => m.origine === "azienda");
  // Senza modelli suoi il menu offre solo «Nessuna»: si dice perché e qual è il passo da fare.
  const senzaModelliPropri = !modelliInCaricamento && disponibile !== false && propri.length === 0;

  const cambiaControllo = (chiave: ControlloAvvio, attivo: boolean) => {
    const scelti = new Set(attivo ? [...controlli, chiave] : controlli.filter((c) => c !== chiave));
    salva.mutate({ controlli: CONTROLLI_DI_PARTENZA.filter((c) => scelti.has(c)) });
  };

  return (
    <SezioneImpostazione
      id="nuova-commessa"
      titolo={t("Quando apri una commessa")}
      ambito={<AmbitoImpostazione>{t("Commesse nuove")}</AmbitoImpostazione>}
      azione={erroreLettura
        ? undefined
        : <span role="status" aria-live="polite">{salva.isPending ? t("Salvataggio…") : inLettura ? t("Caricamento…") : t("Si salva subito")}</span>}
      evidenziata={evidenziata}
    >
      {erroreLettura ? <ScelteNonLette onRiprova={() => void riprovaLettura()} /> : (<>
      <RigaImpostazione
        impilata
        htmlFor="fasi-di-partenza"
        titolo={t("Fasi di partenza")}
        descrizione={t("Una commessa che nasce senza fasi le prende da questo modello. Quelle che hai già non cambiano.")}
        comando={
          <Select
            value={modelloFasi ?? NESSUNO}
            onValueChange={(v) => salva.mutate({ modelloFasi: v === NESSUNO ? null : v })}
            disabled={bloccato}
          >
            <SelectTrigger id="fasi-di-partenza" className="h-9 w-full sm:w-80 lg:w-96" aria-label={t("Fasi di partenza")} aria-describedby="fasi-di-partenza-descrizione">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NESSUNO}>{t("Nessuna: le scelgo io, commessa per commessa")}</SelectItem>
              {propri.map((m) => (
                <SelectItem key={m.id} value={m.id}>{m.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      >
        {senzaModelliPropri && (
          <p role="note" className="mt-1 text-xs text-muted-foreground">
            {puoModificare ? (
              <>
                {t("Non hai ancora modelli tuoi. Importa quelli standard o creane uno nella sezione")}{" "}
                {onVaiAiModelli ? (
                  <a
                    href="#modelli"
                    onClick={(evento) => { evento.preventDefault(); onVaiAiModelli(); }}
                    className="font-medium text-primary underline"
                  >
                    {t("«Modelli di fasi»")}
                  </a>
                ) : (
                  <strong className="font-medium text-foreground">{t("«Modelli di fasi»")}</strong>
                )}
                {t(", poi scegli qui.")}
              </>
            ) : (
              t("Non ci sono ancora modelli dell'azienda: li prepara chi gestisce le impostazioni delle commesse.")
            )}
          </p>
        )}
      </RigaImpostazione>

      {/* Il fieldset sta dentro un blocco: il suo «legend» non deve cadere sulla riga di separazione fra i blocchi. */}
      <div className="px-4 py-3">
        <fieldset className="m-0 min-w-0 border-0 p-0" disabled={bloccato}>
          <legend className="text-sm font-medium">{t("Cosa ti ricorda «Cantiere da organizzare»")}</legend>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("Il riquadro compare nella commessa solo se manca qualcosa di quello che spunti qui.")}
          </p>
          <div className="-mx-2 mt-1 grid grid-cols-1 gap-x-2 sm:grid-cols-2 xl:grid-cols-5">
            {CONTROLLI_AVVIO.map((c) => (
              <div key={c.chiave} className="flex min-w-0 items-center gap-2.5 rounded-md px-2 transition-colors hover:bg-muted/50">
                <Checkbox
                  id={`controllo-${c.chiave}`}
                  checked={controlli.includes(c.chiave)}
                  onCheckedChange={(v) => cambiaControllo(c.chiave, v === true)}
                  disabled={bloccato}
                />
                <Label htmlFor={`controllo-${c.chiave}`} className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center text-sm font-normal leading-tight">{t(c.etichetta)}</Label>
              </div>
            ))}
          </div>
        </fieldset>
      </div>
      </>)}
    </SezioneImpostazione>
  );
}
