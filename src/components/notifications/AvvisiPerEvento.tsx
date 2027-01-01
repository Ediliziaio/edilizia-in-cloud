/**
 * Quali avvisi ricevo, e dove. Un solo componente per tutti i posti in cui si regolano: la pagina Notifiche
 * dell'ufficio e del campo, la scheda Notifiche del profilo, la scheda di un collega (`userId`).
 *
 * Le righe sono i gruppi di `lib/notifiche/gruppiAvvisi.ts`: coprono tutti gli avvisi, non più solo messaggi e
 * attività (01/01/2027). Tre colonne:
 * - «Nell'app»: la campanella. Spenta, l'avviso non si vede e non suona;
 * - «Telefono»: suona anche ad app chiusa, sui telefoni e sui computer in cui la persona ha acceso le notifiche;
 * - «Email»: il riepilogo del mattino, solo dove esiste (`task-riepilogo-email`, `generali-avvisi`).
 * Le scelte le applica il database (migrazione 20300216090000), non questa schermata.
 *
 * Si salva subito, e sempre l'intera riga: finché le preferenze non sono arrivate gli interruttori restano
 * fermi, altrimenti si scriverebbero i valori di serie sopra quelli della persona. «Disattiva tutto» scrive UNA
 * volta sola: due scritture di fila partivano dalla stessa copia vecchia e la seconda rimetteva com'era la prima.
 */
import { Fragment, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Volume2 } from "lucide-react";
import { toast } from "sonner";
import { AmbitoImpostazione, SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { NotificheSuQuestoDispositivo } from "@/components/notifications/NotificheSuQuestoDispositivo";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/contexts/AuthContext";
import { useImpostazioniCommesseGenerali } from "@/hooks/useCommesseGenerali";
import { usePermissions } from "@/hooks/usePermissions";
import { useSaveUserNotifPrefs, useUserNotifPrefs } from "@/hooks/useUserNotificationPrefs";
import { motivoDelRifiuto } from "@/lib/impostazioni/erroriPerUtente";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { impostaSuonoAvvisi, playNotificationSound, suonoAvvisiAcceso } from "@/lib/notificationSound";
import {
  applicaInterruttori,
  gruppiVisibili,
  valoreInterruttore,
  type ChiaveInterruttore,
  type GruppoAvvisi,
} from "@/lib/notifiche/gruppiAvvisi";

type Modifiche = Partial<Record<ChiaveInterruttore, boolean>>;
type Canale = "app" | "push" | "email";

const RIGA = "grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem_3.5rem] items-center gap-x-1 px-4 max-sm:grid-cols-[minmax(0,1fr)_3.25rem_3.25rem_3.25rem] max-sm:px-3";

/** Quali interruttori ha davvero un gruppo. */
const canaliDi = (g: GruppoAvvisi): Canale[] => [
  ...(g.appFissa || g.soloPush ? [] : ["app" as const]),
  "push",
  ...(g.colonnaEmail ? ["email" as const] : []),
];

function SuonoAvvisi() {
  const t = useT();
  const [acceso, setAcceso] = useState(suonoAvvisiAcceso);
  return (
    <div className="flex items-center gap-3">
      <Volume2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm">{t("Suono")}</p>
        <p className="text-xs text-muted-foreground">{t("Quando arriva un avviso e hai l'app aperta qui.")}</p>
      </div>
      <Switch
        checked={acceso}
        aria-label={t("Suono degli avvisi su questo dispositivo")}
        onCheckedChange={(valore) => {
          impostaSuonoAvvisi(valore);
          setAcceso(valore);
          if (valore) playNotificationSound();
        }}
      />
    </div>
  );
}

export function AvvisiPerEvento({
  conDispositivo = true,
  evidenziata = false,
  nelCampo = false,
  userId,
  soloLettura = false,
}: {
  conDispositivo?: boolean;
  evidenziata?: boolean;
  /** L'area di cantiere: solo gli avvisi che arrivano a chi ci lavora. */
  nelCampo?: boolean;
  /** Le preferenze di un collega, dalla sua scheda. */
  userId?: string;
  soloLettura?: boolean;
} = {}) {
  const t = useT();
  const { user, effectiveCompany, profile, role } = useAuth();
  const companyId = effectiveCompany?.id ?? profile?.company_id ?? undefined;
  const persona = userId ?? user?.id;
  const diUnCollega = Boolean(userId) && userId !== user?.id;
  const { data: prefs, isError, isFetching, refetch } = useUserNotifPrefs(persona);
  const puoModificare = Boolean(prefs) && !isError && !soloLettura;
  const salva = useSaveUserNotifPrefs(persona, companyId);
  const queryClient = useQueryClient();
  const permessi = usePermissions();
  const generali = useImpostazioniCommesseGenerali();
  const gruppi = [
    ...gruppiVisibili(diUnCollega ? "persona" : nelCampo ? "campo" : "ufficio", permessi),
    ...(role === "super_admin" && !diUnCollega && !nelCampo ? gruppiVisibili("piattaforma").filter((g) => !g.aree.includes("ufficio")) : []),
  ].filter((g) => g.id !== "generali" || generali.attiva);
  const chiavePrefs = ["user-notif-prefs", persona];
  // I valori appena toccati, finché il salvataggio non torna.
  const [inCorso, setInCorso] = useState<Modifiche>({});

  const attuali = prefs && applicaInterruttori(prefs, inCorso);
  const valore = (g: GruppoAvvisi, canale: Canale) => Boolean(attuali) && valoreInterruttore(attuali!, g, canale);

  const scrivi = async (modifiche: Modifiche) => {
    if (!prefs || !puoModificare) return;
    setInCorso((prima) => ({ ...prima, ...modifiche }));
    // Una scrittura sola, anche se le scelte sono più d'una; i tocchi ancora in volo (`inCorso`) ci sono già.
    const prossime = applicaInterruttori(prefs, { ...inCorso, ...modifiche });
    try {
      await salva.mutateAsync(prossime);
      // Subito in cache: finché la rilettura non torna, un secondo tocco
      // partirebbe dai valori vecchi e rimetterebbe indietro questo.
      queryClient.setQueryData(chiavePrefs, prossime);
    } catch (errore) {
      toast.error(t("Non sono riuscito a salvare"), { description: motivoDelRifiuto(errore, t("Riprova tra qualche secondo.")) });
    } finally {
      setInCorso((prima) => {
        const resto = { ...prima };
        for (const chiave of Object.keys(modifiche) as ChiaveInterruttore[]) delete resto[chiave];
        return resto;
      });
    }
  };

  const cambia = (g: GruppoAvvisi, canale: Canale, acceso: boolean) => {
    void scrivi({
      [`${g.id}:${canale}`]: acceso,
      // Il telefono da solo non basta: un avviso che non entra nell'app non suona.
      ...(canale === "push" && acceso && canaliDi(g).includes("app") && !valore(g, "app") ? { [`${g.id}:app`]: true } : {}),
    });
  };

  // Finché le preferenze non sono arrivate il pulsante dice «Disattiva tutto» (e sta fermo): non sappiamo ancora com'è.
  const tuttoSpento = !!prefs && gruppi.every((g) => canaliDi(g).every((canale) => !valore(g, canale)));
  const cambiaTutto = () =>
    scrivi(Object.fromEntries(gruppi.flatMap((g) => canaliDi(g).map((canale) =>
      // Riaccendendo, il telefono torna com'è di serie: le scadenze arrivano a decine, chi le vuole lì le accende.
      [`${g.id}:${canale}`, tuttoSpento && (canale !== "push" || g.push)]))));

  const etichettaCanale = (g: GruppoAvvisi, canale: Canale) => {
    const etichetta = t(g.etichetta);
    if (canale === "app") return t("{etichetta}, nell'app", { etichetta });
    return canale === "push" ? t("{etichetta}, sul telefono", { etichetta }) : t("{etichetta}, per email", { etichetta });
  };

  return (
    <SezioneImpostazione
      id="avvisi"
      titolo={t("Avvisi")}
      descrizione={diUnCollega
        ? t("Quali avvisi riceve questa persona. Si salvano da soli.")
        : t("Scegli quali ricevere. «Telefono» suona anche ad app chiusa, dove hai acceso le notifiche. Si salvano da soli.")}
      ambito={diUnCollega ? undefined : <AmbitoImpostazione>{t("Per te")}</AmbitoImpostazione>}
      evidenziata={evidenziata}
      azione={
        <Button type="button" size="sm" variant="outline" className="h-8 px-3 text-xs" disabled={!puoModificare || salva.isPending} onClick={cambiaTutto}>
          {tuttoSpento ? t("Attiva tutto") : t("Disattiva tutto")}
        </Button>
      }
    >
      {!diUnCollega && (
        <div className="space-y-3 px-4 py-3 max-sm:px-3">
          {/* Prima di tutto: arrivano anche ad app chiusa? (per questo dispositivo) */}
          {conDispositivo && <NotificheSuQuestoDispositivo />}
          <SuonoAvvisi />
        </div>
      )}
      {isError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm text-destructive">
          <p>{t("Impossibile caricare le preferenze di notifica.")}</p>
          <Button type="button" size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
            {t("Riprova")}
          </Button>
        </div>
      )}
      {gruppi.map((g, i) => (
        <Fragment key={g.id}>
          {g.sezione !== gruppi[i - 1]?.sezione && (
            <div className={`${RIGA} bg-muted/40 py-1.5 text-[11px] font-medium text-muted-foreground`}>
              <h3 className="text-xs font-semibold text-foreground">{t(g.sezione)}</h3>
              <span className="text-center" aria-hidden="true">{t("Nell'app")}</span>
              <span className="text-center" aria-hidden="true">{t("Telefono")}</span>
              <span className="text-center" aria-hidden="true">{gruppi.some((x) => x.sezione === g.sezione && x.colonnaEmail) && "Email"}</span>
            </div>
          )}
          <div className={`${RIGA} py-2.5`}>
            <div className="min-w-0">
              <p className="text-sm font-medium leading-snug">{t(g.etichetta)}</p>
              <p className="mt-0.5 text-xs text-muted-foreground max-sm:hidden">{t(g.dettaglio)}</p>
            </div>
            {(["app", "push", "email"] as const).map((canale) => (
              <div key={canale} className="flex justify-center">
                {canaliDi(g).includes(canale) ? (
                  <Switch
                    checked={valore(g, canale)}
                    disabled={!puoModificare}
                    onCheckedChange={(acceso) => cambia(g, canale, acceso)}
                    aria-label={etichettaCanale(g, canale)}
                  />
                ) : canale === "app" && g.appFissa ? (
                  <span className="text-[11px] text-muted-foreground">{t("Sempre")}</span>
                ) : canale === "email" ? null : (
                  <span className="text-muted-foreground/40" aria-hidden="true">—</span>
                )}
              </div>
            ))}
          </div>
        </Fragment>
      ))}
      {!diUnCollega && (
        <p className="px-4 py-2.5 text-xs text-muted-foreground max-sm:px-3">
          {t("Approvazioni, accesso all'account e guasti arrivano sempre.")}
        </p>
      )}
    </SezioneImpostazione>
  );
}
