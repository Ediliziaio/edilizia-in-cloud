import { GuidaCampo } from "./GuidaCampo";
import { StatoSalvataggio } from "@/components/impostazioni/StatoSalvataggio";
/**
 * Impostazioni → Rapportini e presenze.
 *
 * Il software si adatta all'azienda, non il contrario: qui l'azienda sceglie
 * come lavorano i suoi cantieri e l'app degli operai e dei capocantiere si
 * comporta di conseguenza. Senza scelte l'app funziona come sempre.
 *
 * Il titolo della pagina lo mette il layout delle Impostazioni. Le scelte si salvano insieme, con «Salva modifiche»
 * (il salvataggio compare in basso solo quando c’è qualcosa da salvare), e uscire con una scelta cambiata chiede conferma.
 */
import { useId, useState } from "react";
import { useLocation } from "react-router-dom";
import { Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useRegoleAzienda, useSalvaRegoleAzienda } from "@/hooks/useRegoleCampo";
import { InterventiCampoConfig } from "@/components/settings/InterventiCampoConfig";
import { AvvisoDomaniConfig, TimbraturaAppConfig } from "@/components/settings/AvvisoDomaniConfig";
import { PosizioneTimbratureConfig } from "@/components/settings/PosizioneTimbratureConfig";
import { useVaiASezione } from "@/hooks/useVaiASezione";
import { RegoleCampoAnteprima } from "@/components/settings/RegoleCampoAnteprima";
import { ChiFaCosaRiquadro } from "@/components/settings/ChiFaCosaRiquadro";
import { ModuliCantiereConfig, type StatoModulo } from "@/components/settings/ModuliCantiereConfig";
import { BozzaGiornaleSerale, useBozzaGiornaleSerale } from "@/components/settings/BozzaGiornaleSerale";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import {
  GIORNI_INDIETRO_PROPOSTI, REGOLE_COME_OGGI, SCOSTAMENTI_PROPOSTI, SCOSTAMENTO_PREDEFINITO, oreInTesto,
  scostamento, type AutoassegnazioneChi, type CantieriNonAssegnati, type ChiCompila, type OreDalle, type RegoleCampo,
} from "@/lib/campo/regoleCampo";
import { giorniIndietroValidi } from "@/lib/campo/workDay";
import { AvvisoSolaLetturaImpostazioni } from "@/components/impostazioni/AvvisoSolaLetturaImpostazioni";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import VociRapportinoConfig from "@/components/settings/VociRapportinoConfig";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";

// Una scheda per argomento. Le àncore vecchie (#ore, #giorni…) continuano a portare alla scheda giusta.
type Scheda = "compila" | "ore" | "moduli" | "voci" | "verbali" | "giornale";
const SCHEDE: Array<{ id: Scheda; etichetta: string; soloScrivania?: boolean }> = [
  { id: "compila", etichetta: "Chi compila" },
  { id: "ore", etichetta: "Ore" },
  { id: "moduli", etichetta: "Cosa si scrive" },
  { id: "voci", etichetta: "Voci e costi", soloScrivania: true },
  { id: "verbali", etichetta: "Verbali" },
  { id: "giornale", etichetta: "Giornale e interventi" },
];
const SCHEDA_DI_ANCORA: Record<string, Scheda> = {
  "chi-fa-cosa": "compila", "chi-scrive": "compila", "cantieri-non-assegnati": "compila", "in-pratica": "compila", ore: "ore", avviso: "ore", giorni: "ore", "timbratura-dall-app": "ore", "posizione-timbrature": "ore",
  parti: "moduli", "campi-propri": "moduli", "voci-rapportino": "voci", verbali: "verbali", "bozza-giornale": "giornale", "avviso-domani": "giornale", "interventi-brevi": "giornale",
};

function Opzione({
  value, titolo, descrizione, disabilitata,
}: { value: string; titolo: string; descrizione: string; disabilitata: boolean }) {
  // Un id per riga, non per valore: «capo» sta sia in «chi scrive» sia in «ore», e toccare una scritta cambiava l'altra scelta.
  const id = useId();
  return (
    <Label
      htmlFor={id}
      className={cn("flex cursor-pointer items-start gap-3 rounded-md px-2 py-2 font-normal leading-normal hover:bg-muted/50", disabilitata && "cursor-not-allowed opacity-70")}
    >
      <RadioGroupItem id={id} value={value} disabled={disabilitata} className="mt-0.5 shrink-0" />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{titolo}</span>
        <span className="block text-xs text-muted-foreground">{descrizione}</span>
      </span>
    </Label>
  );
}

/** «In pratica»: cosa vedranno operai e capi con queste scelte, a parole. */
function inPratica(r: RegoleCampo, t: (testo: string, valori?: Record<string, string | number>) => string): string[] {
  const righe: string[] = [];
  righe.push(
    r.chiCompila === "capo"
      ? t("Dove c’è un responsabile, gli operai timbrano entrata e uscita: niente promemoria del rapportino e niente ore da scrivere. Il capocantiere racconta il cantiere; i capisquadra rendicontano la propria squadra.")
      : r.chiCompila === "ore_proprie"
        ? t("Dove c’è un responsabile, ogni operaio manda solo le proprie ore; il responsabile racconta lavori, foto e avanzamento. Senza un responsabile assegnato resta il flusso «ognuno il suo».")
        : t("Ogni operaio scrive il rapportino della sua giornata. Il capocantiere può aggiungere la squadra."),
  );
  righe.push(
    r.chiCompila === "ore_proprie"
      ? t("Con il flusso misto anche il responsabile conferma solo le proprie ore: non inserisce le presenze degli altri.")
      : r.oreDalle === "timbrature"
      ? t("Nel rapportino di squadra le ore partono da quelle timbrate: il capo le controlla, aggiunge chi non ha timbrato e può correggerle.")
      : t("Nel rapportino di squadra il capo scrive a mano le ore di ognuno."),
  );
  righe.push(
    r.chiCompila === "ore_proprie"
      ? t("Il controllo degli scostamenti riguarda le presenze di squadra: nel flusso misto la preferenza è conservata per gli altri flussi.")
      : r.avvisoScostamentoMinuti != null
      ? t("Se le ore scritte sono diverse da quelle timbrate di più di {ore}, il capo vede un avviso.", { ore: oreInTesto(r.avvisoScostamentoMinuti / 60) })
      : t("Nessun avviso sulle differenze tra ore scritte e ore timbrate."),
  );
  const giorni = giorniIndietroValidi(r.giorniIndietro);
  righe.push(
    giorni === 0
      ? t("Il rapportino si manda nel giorno del lavoro; le giornate passate le sistema l’ufficio.")
      : giorni === 1
        ? t("Il rapportino si manda oggi o il giorno dopo; anche una timbratura dimenticata si chiede entro ieri.")
        : t("Il rapportino e le correzioni delle timbrature si mandano fino a {giorni} giorni dopo; l’ufficio approva.", { giorni }),
  );
  righe.push(
    r.cantieriNonAssegnati === "si_aggiunge"
      ? r.autoassegnazioneChi === "tutti"
        ? t("Chi lavora su un cantiere dove non è in squadra si aggiunge da solo per quel giorno; l’ufficio riceve un avviso.")
        : t("Capisquadra e capocantiere si aggiungono da soli ai cantieri dove non sono in squadra; l’ufficio riceve un avviso. Gli altri chiedono al capo.")
      : t("Si lavora solo sui cantieri assegnati dall’ufficio."),
  );
  // Vale qualunque sia la scelta: una riga in più, non un riquadro a parte.
  righe.push(t("Se il capo ha già registrato le ore di una persona, il giornaliero personale non le ripropone. Eventuali ore aggiuntive devono essere indicate esplicitamente."));
  righe.push(t("Le ditte subappaltatrici rendicontano il proprio incarico; queste scelte organizzano il lavoro dei dipendenti. L’approvazione resta all’ufficio secondo i permessi Ordini, separata dalla firma del cliente."));
  return righe;
}

/** Il database risponde in italiano per i rifiuti che l'utente può causare; gli altri errori non arrivano al titolare con il loro testo. */
function messaggioErroreSalvataggio(errore: unknown): string {
  const e = errore as { code?: string; message?: string } | null;
  if (e?.code === "42501") return "Non hai il permesso di cambiare queste scelte: le cambia chi ha «Configurazione Ordini» in modifica.";
  if (e?.code === "22023" && e.message) return e.message;
  return "Non sono riuscito a salvare. Riprova tra poco.";
}

export default function RegoleCampoConfig() {
  const { effectiveCompany } = useAuth();
  return <RegoleAzienda key={effectiveCompany?.id} />;
}

function RegoleAzienda() {
  const t = useT();
  const { effectiveCompany, role } = useAuth();
  const permissions = usePermissions();
  const mobile = useIsMobile();
  const isAdmin = role === "company_admin" || role === "super_admin";
  const puoModificare = !permissions.isLoading && (role === "company_admin" || role === "super_admin" || !!permissions.canEditSettingsOrders) && !azioneNegata(permissions, "can_view_settings_orders.5", false);
  const companyId = effectiveCompany?.id;
  const { data, isLoading, isError, refetch } = useRegoleAzienda(companyId);
  const salva = useSalvaRegoleAzienda(companyId);
  const bozzaSerale = useBozzaGiornaleSerale(companyId);
  const { evidenziata } = useVaiASezione(!!companyId && !isLoading && !isError && !!data);
  const { hash } = useLocation();
  const [scheda, setScheda] = useState<Scheda>(() => SCHEDA_DI_ANCORA[hash.slice(1)] ?? "compila");
  const [ultimaAncora, setUltimaAncora] = useState(hash);
  if (hash !== ultimaAncora) {
    setUltimaAncora(hash);
    const destinazione = SCHEDA_DI_ANCORA[hash.slice(1)];
    if (destinazione) setScheda(destinazione);
  }
  const pannello = (id: Scheda) => (scheda === id ? "space-y-4" : "hidden");

  // Le modifiche non ancora salvate: si parte da ciò che c'è, si salva a richiesta. La bozza è di UN'azienda: se si cambia
  // azienda (super amministratore) quella dell'altra non si vede.
  const [bozzaAzienda, setBozzaAzienda] = useState<{ companyId: string | undefined; regole: RegoleCampo } | null>(null);
  const bozza = bozzaAzienda && bozzaAzienda.companyId === companyId ? bozzaAzienda.regole : null;
  const salvate = data?.regole ?? REGOLE_COME_OGGI;
  const regole = bozza ?? salvate;
  const modificato = bozza != null && (
    !data?.sceltaFatta || bozza.chiCompila !== salvate.chiCompila ||
    bozza.oreDalle !== salvate.oreDalle ||
    bozza.avvisoScostamentoMinuti !== salvate.avvisoScostamentoMinuti ||
    bozza.giorniIndietro !== salvate.giorniIndietro ||
    bozza.cantieriNonAssegnati !== salvate.cantieriNonAssegnati ||
    bozza.autoassegnazioneChi !== salvate.autoassegnazioneChi
  );
  const cambia = (parte: Partial<RegoleCampo>) => {
    if (!puoModificare || !companyId || !data || salva.isPending) return;
    setBozzaAzienda({ companyId, regole: { ...regole, ...parte } });
  };
  // I modelli (rapportino e verbali) si salvano con lo stesso bottone delle regole: uno solo per tutta la pagina.
  const [statoRapportino, setStatoRapportino] = useState<StatoModulo | null>(null);
  const [statoVerbale, setStatoVerbale] = useState<StatoModulo | null>(null);
  const modelliCambiati = [statoRapportino, statoVerbale].filter((m): m is StatoModulo => !!m?.modificato);
  const inCorso = salva.isPending || !!statoRapportino?.inCorso || !!statoVerbale?.inCorso;
  const daSalvare = modificato || modelliCambiati.length > 0;
  const annulla = () => { setBozzaAzienda(null); modelliCambiati.forEach((m) => m.annulla()); };
  useSettingsDraftGuard(daSalvare || inCorso);

  const conferma = () => {
    if (!puoModificare || !companyId || !data || !daSalvare || inCorso) return;
    const onError = (errore: unknown) => toast.error(t(messaggioErroreSalvataggio(errore)));
    const fine = () => { setBozzaAzienda(null); toast.success(t("Impostazioni salvate")); };
    if (!modelliCambiati.length) {
      salva.mutate(regole, { onSuccess: fine, onError });
      return;
    }
    const modelli: import("@/hooks/useRegoleCampo").ModelloDaSalvare[] = [];
    for (const stato of modelliCambiati) {
      const modello = stato.prepara();
      if (!modello) { setScheda(stato === statoRapportino ? "moduli" : "verbali"); return; }
      modelli.push(modello);
    }
    salva.pacchetto.mutate({ regole: modificato ? regole : null, modelli }, {
      onError,
      onSuccess: ({ ids }) => {
        for (const m of modelli) (m.tipo === "rapportino" ? statoRapportino : statoVerbale)?.confermato(ids[m.tipo]);
        fine();
      },
    });
  };

  const flussoMisto = regole.chiCompila === "ore_proprie";
  const bloccato = !puoModificare || salva.isPending;
  // Il database accetta anche soglie personalizzate: non mostrare un campo vuoto per una scelta già salvata.
  const soglie = [...new Set<number>([...SCOSTAMENTI_PROPOSTI, ...(regole.avvisoScostamentoMinuti == null ? [] : [regole.avvisoScostamentoMinuti])])].sort((a, b) => a - b);
  const esempio = scostamento(9, 8, regole.avvisoScostamentoMinuti);
  if (!companyId) return <Alert><AlertDescription>{t("Seleziona un’azienda per consultare le regole dei rapportini.")}</AlertDescription></Alert>;
  if (isLoading || (!data && !isError)) {
    return <div className="space-y-4" role="status" aria-label={t("Caricamento delle scelte")}><Skeleton className="h-40 w-full" /><Skeleton className="h-40 w-full" /></div>;
  }
  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex flex-wrap items-center gap-3">
          {t("Non riesco a leggere le impostazioni.")}
          <Button size="sm" variant="outline" onClick={() => refetch()}>{t("Riprova")}</Button>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="w-full min-w-0 space-y-4 [&_section]:scroll-mt-44 sm:[&_section]:scroll-mt-32" data-testid="regole-campo-pagina">
      {!data?.sceltaFatta && (
        <Alert>
          <Info className="h-4 w-4" />
          <AlertDescription>
            {t("Non hai ancora scelto: per ora tutto funziona come sempre. Puoi cambiare idea quando vuoi.")}
          </AlertDescription>
        </Alert>
      )}
      {!permissions.isLoading && !puoModificare && <AvvisoSolaLetturaImpostazioni permesso="Configurazione Ordini" />}

      <div className="flex items-center justify-between gap-2">
      <div role="tablist" aria-label={t("Argomenti")} className="flex w-fit min-w-0 max-w-full gap-1 overflow-x-auto rounded-xl border bg-card p-1">
        {SCHEDE.filter((x) => !(mobile && x.soloScrivania)).map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={scheda === x.id} onClick={() => setScheda(x.id)}
            className={cn("tap-compact shrink-0 rounded-[0.55rem] border px-3 py-1.5 text-sm font-semibold transition-colors", scheda === x.id ? "border-orange-100 bg-orange-50 font-bold text-[color:var(--blu)] dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-white" : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground")}>
            {t(x.etichetta)}
          </button>
        ))}
      </div>
      {puoModificare && <GuidaCampo regole={regole} modulo={statoRapportino?.guida}
        avanzate={() => setScheda("moduli")} applica={cambia} disabled={inCorso} riepilogo={r => inPratica(r, t)} />}
      </div>

      {/* Compare solo con qualcosa da salvare; su telefono sta sopra la barra di navigazione. */}
      {puoModificare && (
        <div className={cn("fixed inset-x-4 bottom-24 z-40 flex items-center justify-between gap-3 rounded-lg border bg-card p-2 pl-3 shadow-lg md:inset-x-auto md:bottom-6 md:left-1/2 md:-translate-x-1/2", !daSalvare && "hidden")}>
          <StatoSalvataggio modificato={daSalvare} inCorso={inCorso} />
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" variant="ghost" aria-label={t("Annulla le modifiche")} onClick={annulla} disabled={inCorso}>{t("Annulla")}</Button>
            <Button size="sm" aria-label={t("Salva modifiche")} onClick={conferma} disabled={!daSalvare || inCorso}>
              {inCorso && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("Salva")}
            </Button>
          </div>
        </div>
      )}

      <div className="min-w-0 space-y-4" data-testid="regole-campo-colonne">
        <fieldset disabled={bloccato} className="m-0 min-w-0 border-0 p-0">
        <div className={pannello("compila")}>


        <SezioneImpostazione
          id="chi-scrive"
          evidenziata={evidenziata === "chi-scrive"}
          titolo={t("Chi scrive il rapportino?")}
          descrizione={t("Vale per tutti i cantieri. Dove manca il capocantiere, ognuno scrive il suo.")}
        >
          <div className="px-4 py-2">
            <RadioGroup
              aria-labelledby="chi-scrive-titolo"
              value={regole.chiCompila}
              onValueChange={(v) => cambia({ chiCompila: v as ChiCompila })}
              className="-mx-2 gap-0"
            >
              <Opzione
                value="ognuno" titolo={t("Ogni operaio scrive il suo")}
                descrizione={t("Ognuno scrive ore, lavori e foto della sua giornata.")}
                disabilitata={bloccato}
              />
              <Opzione
                value="capo" titolo={t("Scrive tutto il capocantiere")}
                descrizione={t("Il capocantiere scrive il rapportino della squadra, con le ore di ognuno. Gli operai timbrano e basta.")}
                disabilitata={bloccato}
              />
              <Opzione
                value="ore_proprie" titolo={t("Il capocantiere scrive i lavori, ognuno le sue ore")}
                descrizione={t("Il capocantiere racconta cosa si è fatto, con foto e avanzamento. Ogni operaio manda solo le sue ore.")}
                disabilitata={bloccato}
              />
            </RadioGroup>
          </div>
        </SezioneImpostazione>

        <SezioneImpostazione
          id="cantieri-non-assegnati"
          evidenziata={evidenziata === "cantieri-non-assegnati"}
          titolo={t("Chi lavora su un cantiere dove non è in squadra?")}
          descrizione={t("Capita quando nessuno ha assegnato le persone alla commessa. Vale per l’app e per WhatsApp.")}
        >
          <div className="space-y-1 px-4 py-2">
            <RadioGroup
              aria-labelledby="cantieri-non-assegnati-titolo"
              value={regole.cantieriNonAssegnati ?? "solo_ufficio"}
              onValueChange={(v) => cambia({ cantieriNonAssegnati: v as CantieriNonAssegnati })}
              className="-mx-2 gap-0"
            >
              <Opzione
                value="solo_ufficio" titolo={t("Lo assegna l’ufficio")}
                descrizione={t("Si possono mandare rapportini, ore, bolle e foto solo dei cantieri a cui si è assegnati.")}
                disabilitata={bloccato}
              />
              <Opzione
                value="si_aggiunge" titolo={t("Si aggiunge da solo, l’ufficio viene avvisato")}
                descrizione={t("Dice o scrive in quale cantiere ha lavorato e, con un Sì, si aggiunge alla squadra per quel giorno. L’ufficio riceve l’avviso e può togliere l’assegnazione.")}
                disabilitata={bloccato}
              />
            </RadioGroup>
            {regole.cantieriNonAssegnati === "si_aggiunge" && (
              <RadioGroup
                aria-label={t("Chi può aggiungersi da solo")}
                value={regole.autoassegnazioneChi ?? "capi"}
                onValueChange={(v) => cambia({ autoassegnazioneChi: v as AutoassegnazioneChi })}
                className="-mx-2 gap-0 border-l pl-4"
              >
                <Opzione
                  value="capi" titolo={t("Solo capisquadra e capocantiere")}
                  descrizione={t("Gli altri operai chiedono al capo o all’ufficio.")}
                disabilitata={bloccato}
                />
                <Opzione
                  value="tutti" titolo={t("Tutti gli operai")}
                  descrizione={t("Chiunque lavori per l’azienda può aggiungersi al cantiere in cui è stato.")}
                disabilitata={bloccato}
                />
              </RadioGroup>
            )}
          </div>
        </SezioneImpostazione>

        <details className="group">
          <summary className="cursor-pointer px-1 text-sm font-medium text-primary">{t("Vedi cosa fa ognuno con questa scelta")}</summary>
          <div className="mt-3 space-y-4">
      <ChiFaCosaRiquadro
        regole={regole}
        modificato={modificato}
        evidenziata={evidenziata === "chi-fa-cosa"}
        bozzaSerale={bozzaSerale.data}
        linkVisibili={{
          capo: isAdmin || permissions.canViewOrders,
          ufficio: isAdmin || permissions.canViewOrders,
          giornale: isAdmin || permissions.canViewGiornaleLavori,
        }}
      />

            <RegoleCampoAnteprima dettagli={inPratica(regole, t)} aperta={hash === "#in-pratica"} />
          </div>
        </details>
        </div>

        <div className={pannello("ore")}>
        {flussoMisto && <p role="status" className="px-1 text-sm text-muted-foreground">{t("Ogni persona manda le proprie ore: il capocantiere non le scrive per gli altri.")}</p>}
        <div className={flussoMisto ? "hidden" : "space-y-4"}>
        <SezioneImpostazione
          id="ore"
          evidenziata={evidenziata === "ore"}
          titolo={t("Il capocantiere come segna le ore della squadra?")}
        >
          <div className="px-4 py-2">
            <RadioGroup
              aria-labelledby="ore-titolo"
              value={regole.oreDalle}
              onValueChange={(v) => cambia({ oreDalle: v as OreDalle })}
              className="-mx-2 gap-0 sm:grid-cols-2"
            >
              <Opzione
                value="capo" titolo={t("Le scrive a mano")}
                descrizione={t("Per ogni persona che era in cantiere.")}
                disabilitata={bloccato || flussoMisto}
              />
              <Opzione
                value="timbrature" titolo={t("Partono dalle timbrature")}
                descrizione={t("Le controlla, corregge e aggiunge chi non ha timbrato.")}
                disabilitata={bloccato || flussoMisto}
              />
            </RadioGroup>
          </div>
        </SezioneImpostazione>

        <SezioneImpostazione
          id="avviso"
          evidenziata={evidenziata === "avviso"}
          titolo={t("Avviso se le ore non tornano con le timbrature")}
        >
          <div className="space-y-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <Switch
                id="avviso-scostamento"
                checked={regole.avvisoScostamentoMinuti != null}
                disabled={bloccato || flussoMisto}
                onCheckedChange={(acceso) => cambia({ avvisoScostamentoMinuti: acceso ? SCOSTAMENTO_PREDEFINITO : null })}
              />
              <Label htmlFor="avviso-scostamento" className="text-sm">
                {t("Avvisa il capo quando le ore scritte sono diverse da quelle timbrate")}
              </Label>
            </div>
            {regole.avvisoScostamentoMinuti != null && (
              <div className="flex flex-wrap items-center gap-2 pl-12 text-sm">
                <span className="text-muted-foreground">{t("Se la differenza supera")}</span>
                <Select
                  value={String(regole.avvisoScostamentoMinuti)}
                  onValueChange={(v) => cambia({ avvisoScostamentoMinuti: Number(v) })}
                  disabled={bloccato || flussoMisto}
                >
                  <SelectTrigger className="h-9 w-32" aria-label={t("Differenza che fa scattare l’avviso")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {soglie.map((m) => (
                      <SelectItem key={m} value={String(m)}>{oreInTesto(m / 60)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {!flussoMisto && regole.avvisoScostamentoMinuti != null && (
              <p className="pl-12 text-xs text-muted-foreground" role="region" aria-label={t("Esempio del controllo ore")}>
                {t("Esempio: 8 h timbrate · 9 h registrate")}. {esempio?.fuori ? t("Il capo vede un avviso: la differenza di 1 h supera la soglia scelta.") : t("Nessun avviso: la differenza di 1 h non supera la soglia scelta.")}
              </p>
            )}
          </div>
        </SezioneImpostazione>

        </div>
        <SezioneImpostazione
          id="giorni"
          evidenziata={evidenziata === "giorni"}
          titolo={t("Fino a quanti giorni indietro dal cantiere?")}
          descrizione={t("Oltre, sistema l’ufficio.")}
        >
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
            <span className="text-muted-foreground">{t("Si può mandare")}</span>
            <Select
              value={String(giorniIndietroValidi(regole.giorniIndietro))}
              onValueChange={(v) => cambia({ giorniIndietro: Number(v) })}
              disabled={bloccato}
            >
              <SelectTrigger className="h-9 w-52" aria-label={t("Giorni indietro ammessi dall’app")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[...new Set<number>([...GIORNI_INDIETRO_PROPOSTI, giorniIndietroValidi(regole.giorniIndietro)])].sort((a, b) => a - b).map((g) => (
                  <SelectItem key={g} value={String(g)}>
                    {g === 0 ? t("solo il giorno stesso") : g === 1 ? t("oggi e ieri") : t("fino a {g} giorni prima", { g: String(g ?? "") })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </SezioneImpostazione>

        </div>
        </fieldset>

        <div className={pannello("ore")}>
          <TimbraturaAppConfig companyId={companyId} canEdit={puoModificare} evidenziata={evidenziata === "timbratura-dall-app"} />
          {isAdmin && <PosizioneTimbratureConfig companyId={companyId} />}
        </div>

        {/* Fuori dal fieldset: è una colonna dell'azienda, con un permesso diverso, e si salva subito. */}
        <div className={pannello("giornale")}>
          <BozzaGiornaleSerale companyId={companyId} canEdit={isAdmin || permissions.canEditSettingsProfile} evidenziata={evidenziata === "bozza-giornale"} />
          <AvvisoDomaniConfig companyId={companyId} canEdit={puoModificare} evidenziata={evidenziata === "avviso-domani"} />
          <InterventiCampoConfig companyId={companyId} canEdit={puoModificare} />
        </div>
      </div>

      <div className={pannello("moduli")}><ModuliCantiereConfig bloccatoDaPagina={inCorso} tipo="rapportino" regole={regole} onStato={setStatoRapportino} evidenziate={{ parti: evidenziata === "parti", "campi-propri": evidenziata === "campi-propri" }} /></div>
      <div className={pannello("voci")}><VociRapportinoConfig /></div>
      <div className={pannello("verbali")}><ModuliCantiereConfig bloccatoDaPagina={inCorso} tipo="verbale" onStato={setStatoVerbale} evidenziate={{ verbali: evidenziata === "verbali" }} /></div>
    </div>
  );
}
