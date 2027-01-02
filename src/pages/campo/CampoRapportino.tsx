import { chiaveSottofasiCommessa, leggiSottofasiCommessa, leggiQuantitaSottofasi } from "@/lib/campo/sottofasiCommessa";
import { leggiRuoloOperativoCampo } from "@/lib/campo/ruoloOperativo";
import { useFieldProgressPermissions } from "@/hooks/campo/useFieldProgressPermissions";
import { useWorkReportAuthorization } from "@/hooks/useWorkReportAuthorization";
import { sendUnchangedOwnReport } from "@/lib/authorization/workReportPreflight";
import { assertReportProgressPermissions } from "@/lib/campo/rapportinoProgressPermissions";
import { etichettaProdottoCampo, materialeDaTesto, useListinoRapportino } from "@/lib/campo/listinoRapportino";
import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * Rapportino giornaliero, diverso per chi lo compila:
 *
 * · OPERAIO con un capo sopra: UN passo solo — cosa ha fatto, ore (precompilate dalle
 *   timbrature), foto. Fasi, materiali, mezzi, straordinario e firma stanno in
 *   «Altro da segnalare», chiuso. Avanzamento, fine lavori e firma del cliente sono del capo.
 * · CAPOCANTIERE / CAPOSQUADRA: passo 1 — chi ha lavorato (con le ore, anche «stesse ore per
 *   tutti»), cosa è stato fatto, foto; passo 2 — avanzamento delle fasi, materiali, mezzi,
 *   riepilogo. La firma del cliente sta nel percorso separato «Rapporto cliente».
 * · Chi lavora da solo, senza un capo nominato: i due passi di sempre.
 * · Un rapportino RESPINTO dall'ufficio si riapre già compilato, col motivo, e si rimanda.
 *
 * Le ore vanno confermate: 0 per sole foto/note; nessuna presenza implicita.
 */
import { COLONNE_RAPPORTINO } from "@/lib/campo/colonneRapportino";
import { useCallback, useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMioProgramma } from "@/components/campo/MioProgramma";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  ArrowLeft, ChevronRight, ChevronLeft,
  Camera, Check, CopyCheck, Search, X, Minus, Plus, Loader2, Send, CalendarDays, ClipboardPenLine, LogIn, Images, Trash2, WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { MezziFineGiornata, righeDaSalvare, useMezziDellaGiornata, type RigaMezzoGiornata } from "@/components/campo/MezziFineGiornata";
import { ArrivoRapportino } from "@/components/orders/ArrivoRapportino";
import { ARRIVI_VUOTI, arriviDaBozza, campoArrivo, leggiArrivo, mezzoStradale } from "@/lib/campo/arrivoRapportino";
import type { Json } from "@/integrations/supabase/types";
import { createStore, del, get, set, update } from "idb-keyval";
import { notifyRapportinoPdf } from "@/lib/campo/rapportinoPdf";
import { refreshCommessaCampoQueries } from "@/lib/orders/refreshCommessaCampoQueries";
import { refreshCampoTimeQueries } from "@/lib/campo/refreshTimeQueries";
import { rigaTimbratura } from "@/lib/campo/timbra";
import { campoDayWindow } from "@/lib/campo/timeSummary";
import { riferimentoFile } from "@/lib/storage/fileRiservati";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useIsCampo } from "@/hooks/useIsCampo";
import { useGPS } from "@/hooks/useGPS";
import { FirmaPad } from "@/components/campo/FirmaPad";
import { CampiModulo } from "@/components/campo/CampiModulo";
import { ScegliDalRullino } from "@/components/campo/ScegliDalRullino";
import { RegistraGiornata } from "@/components/campo/RegistraGiornata";
import { FotoRapportinoCarta } from "@/components/campo/FotoRapportinoCarta";
import { MezzoAlVolo } from "@/components/campo/MezzoAlVolo";
import { ElencoReso, useElencoReso, type ScelteReso } from "@/components/campo/ElencoReso";
import { accodaReso, idRigaReso, stessoMateriale } from "@/lib/campo/resoInCoda";
import { unitaConfrontabile } from "@/lib/distinta/confrontaTavole";
import { formatoQuantitaMagazzino } from "@/lib/campo/magazzino";
import type { RapportinoLetto } from "../../../supabase/functions/ai-rapportini-da-documento/mappa";
import { chiParlaCera, presenzeDaVoce } from "@/lib/campo/presenzeDaVoce";
import { daRicopiare, type UltimoRapportino } from "@/lib/campo/comeIeri";
import { collegaMateriali, trovaNelleFrasi } from "@/lib/campo/voceCose";
import { MAX_FASI_IN_VISTA, corrisponde, fasiInVista } from "@/lib/campo/sceltaRapida";
import { chiaveArticolo, restaDelMateriale } from "@/lib/campo/materialiGiaUsati";
import { useMaterialiGiaUsati } from "@/hooks/campo/useMaterialiGiaUsati";
import type { GiaUsato } from "@/lib/campo/materialiGiaUsati";
import type { RapportinoVocaleDraft } from "@/hooks/campo/useRapportinoVocale";
import { useRilevazioniMezziRapportino } from "@/hooks/campo/useRilevazioniMezziRapportino";
import { useModuloRapportino } from "@/hooks/useModuliCantiere";
import { avanzamentoMancante, campiDelLivello, campiPerContesto, chiaveValore, componiValori, fasiDelRapportino, leggiValori, mancanti, valoreInTesto, valoriInBozza } from "../../../supabase/functions/_shared/moduliCantiere";
import { useWeatherForecast } from "@/hooks/useWeatherForecast";
import { TOAST_INVIO_RAPPORTINO, testoRapportinoAccodato } from "@/lib/campo/avvisoInvio";
import { oreBrevi } from "@/lib/campo/numeriItaliani";
import { chiaveFasiCommessa, leggiFasiCommessa, type FaseCommessaCampo } from "@/lib/campo/fasiCommessa";
import { inviaRapportoInCoda, rapportoGiaRicevuto, riferimentoAllegatoRapportino, type AllegatoRapportino, type RapportoInCoda } from "@/lib/campo/rapportoInCoda";
import { syncOperationId, syncQueue, type SyncItem } from "@/lib/campo/sync-queue";
import { useCodaCampo } from "@/hooks/campo/useCodaCampo";
import { buildRapportinoMaterials, restoreRapportinoMaterials, rapportinoStockSelectionKey, rapportinoArticleKind, rapportinoMaterialUnit, mancantiMateriali, sorgenteAmmessa, unitaDelModulo, type RapportinoArticle, type RapportinoMaterialDraft } from "@/lib/campo/rapportinoMaterials";
import { loadRapportinoArticles } from "@/lib/campo/loadRapportinoArticles";
import { loadRapportinoDeliveredStock } from "@/lib/campo/loadRapportinoDeliveredStock";
import { costruisciFasiLavorate, faseDiAppartenenza } from "@/lib/campo/rapportinoFasi";
import { RapportinoSiteContext } from "@/components/campo/RapportinoSiteContext";
import { AnteprimaFotoCampo } from "@/components/campo/AnteprimaFotoCampo";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { dateFnsCampo, intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { MAX_FOTO_PER_RAPPORTINO, avvisiPreparazione, postiLiberi, preparaFoto } from "@/lib/campo/preparaFoto";
import { useCampoDayTime } from "@/hooks/campo/useCampoDayTime";
import { campoReportHours } from "@/lib/campo/timeSummary";
import { SottofasiRapportino } from "@/components/campo/SottofasiRapportino";
import { avanzateDelRapportino, fasiLavorateDelRapportino, sottofasiPerFase, sottofasiSpuntate } from "@/lib/orders/sottofasi";
import { correggiPresenzeRapportino, presenzeRapportino, stessaPresenza, validateRapportinoHours, type CampoHoursDraft, type RapportinoPresenza } from "@/lib/campo/rapportinoHours";
import { useRegoleCampoOrdine } from "@/hooks/useRegoleCampo";
import { REGOLE_COME_OGGI, flussoPersona, giaCoperto, oreInTesto, proponiOre, scostamento } from "@/lib/campo/regoleCampo";
import { useCampoWorkDay } from "@/hooks/campo/useCampoWorkDay";
import { assertReportDay, campoWorkDay, giorniIndietroValidi, giorniSceglibili, messaggioScadenzaRapportino, reportDayAllowed, shiftWorkDay, validWorkDay } from "@/lib/campo/workDay";
import { isClientReport } from "@/lib/campo/reportKind";
import { DettaTesto } from "@/components/campo/DettaTesto";
import { accodaTesto } from "@/lib/campo/dettaTesto";
import { useFormDraft } from "@/hooks/campo/useFormDraft";
import { useNetworkStatus } from "@/hooks/campo/useNetworkStatus";
import { useRapportinoProtocollo } from "@/hooks/campo/useRapportinoProtocollo";

const TOTAL_STEPS = 2;
const fotoBozze = createStore("campo-rapportino-allegati", "bozze");
type FotoLocali = Record<string, AllegatoRapportino>;

// WebKit offline può bloccare sia blob: sia FileReader. I byte sono già
// disponibili dalla coda. Limita la conversione alle foto locali senza rete.
function anteprimaRapportino(foto: AllegatoRapportino, online: boolean): Blob | string {
  if (online || !/^image\/(jpeg|png|webp|gif|avif|heic)$/i.test(foto.contentType)) {
    return new Blob([foto.bytes], { type: foto.contentType });
  }
  const bytes = new Uint8Array(foto.bytes);
  const parti: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    parti.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  return `data:${foto.contentType};base64,${btoa(parti.join(""))}`;
}

// Fase della commessa su cui l'operaio può dichiarare l'avanzamento
type FaseCommessa = FaseCommessaCampo;

/** Una scheda del riepilogo: titolo su fondo tenue e righe sotto. Definita fuori dal modulo: dentro ricostruirebbe i campi a ogni tasto. */
function BloccoRiepilogo({ titolo, dettaglio, children }: { titolo: string; dettaglio?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-background shadow-sm">
      <header className="flex items-center justify-between gap-2 border-b border-border bg-muted/50 px-4 py-2.5">
        <h4 className="min-w-0 truncate text-sm font-bold text-foreground">{titolo}</h4>
        {dettaglio}
      </header>
      <div className="space-y-1.5 px-4 py-3">{children}</div>
    </section>
  );
}

/** Nessun conto: in cantiere si dichiara come prima, senza i numeri di contorno. */
const NESSUN_USATO: ReadonlyMap<string, GiaUsato> = new Map();

export default function CampoRapportino({ tipo = "daily" }: { tipo?: "daily" | "client" }) {
  const { orderId } = useParams<{ orderId: string }>();
  const { user, profile, effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id ?? profile?.company_id ?? null;
  const [params] = useSearchParams();
  // Freeze the chosen day: leaving the form open overnight must not re-date it.
  const [openedDay] = useState(() => campoWorkDay());
  const workDay = params.get("data") ?? openedDay;
  return <CampoRapportinoEditor key={`${companyId}:${user?.id}:${orderId}:${workDay}:${tipo}`} companyId={companyId} workDay={workDay} tipo={tipo} />;
}

function CampoRapportinoEditor({ companyId, workDay, tipo }: { companyId: string | null; workDay: string; tipo: "daily" | "client" }) {
  const { orderId } = useParams<{ orderId: string }>();
  const t = useT();
  const navigate = useNavigate();
  const { user } = useAuth();
  const reportAuthorization = useWorkReportAuthorization();
  const { isSubappaltatore } = useIsCampo();
  const queryClient = useQueryClient();
  const { lat, lng, accuracy, requestPosition } = useGPS(companyId);
  const chiaveBozza = ["rapportino", companyId, user?.id, orderId, workDay, tipo].join(":");
  const codaRapportini = useCodaCampo(companyId, user?.id, "rapportino");
  const inCoda = tipo === "daily" ? codaRapportini.find(voce => voce.payload.order_id === orderId && voce.payload.giorno === workDay) : undefined;
  const [modificaCoda, setModificaCoda] = useState<SyncItem<RapportoInCoda> | null>(null);
  const [verificaCoda, setVerificaCoda] = useState(false);
  const online = useNetworkStatus();
  const fotoInCoda = useMemo(() => {
    const locali = new Map((inCoda?.payload.allegati ?? []).map(f => [riferimentoAllegatoRapportino(f.percorso), f]));
    return (inCoda?.payload.campi.foto_urls ?? []).map(url => {
      const f = locali.get(url);
      return { url, file: f ? anteprimaRapportino(f, online) : url };
    });
  }, [inCoda, online]);
  const [params, setParams] = useSearchParams();
  const today = useCampoWorkDay();
  const yesterday = shiftWorkDay(today, -1);
  const dayLabel = validWorkDay(workDay) ? format(new Date(`${workDay}T12:00:00`), "d MMMM yyyy", { locale: dateFnsCampo() }) : t("Data non valida");

  const [step, setStep] = useState(1);
  const inizioRapportino = useRef<HTMLDivElement>(null);
  const campoDescrizione = useRef<HTMLTextAreaElement>(null);
  const campoOre = useRef<HTMLInputElement>(null);
  const [controllaOre, setControllaOre] = useState(false);

  // Step 1
  const [descrizione, setDescrizione] = useState("");
  const [meteo, setMeteo] = useState<string>("");

  // Step 2
  const [oreLavorate, setOreLavorate] = useState<CampoHoursDraft>("");
  const oreModificate = useRef(false);
  const meteoModificato = useRef(false);
  const modificaOre = (value: CampoHoursDraft) => { oreModificate.current = true; setOreLavorate(value); };
  const [oreStraordinario, setOreStraordinario] = useState(0);
  const [percentuale, setPercentuale] = useState(0);
  const avanzamentoModificato = useRef(false);
  // Fasi dichiarate: phase_id → nuovo avanzamento raggiunto (0-100)
  const [fasiDichiarate, setFasiDichiarate] = useState<Record<string, number>>({});
  // Materiali usati oggi: key (order_item id o "libero_<n>") → nome+quantità
  const [materialiSel, setMaterialiSel] = useState<Record<string, RapportinoMaterialDraft>>({});
  // Materiale avanzato che torna in magazzino: parte col rapportino, come invio a sé.
  const [resoSel, setResoSel] = useState<ScelteReso>({});
  // Mezzi e attrezzi di oggi: usati e dove restano stasera (si salvano col rapportino)
  const [mezziSel, setMezziSel] = useState<Record<string, RigaMezzoGiornata>>({});
  const [arrivo, setArrivo] = useState(ARRIVI_VUOTI);
  const [materialeLibero, setMaterialeLibero] = useState("");
  const [fotoLocali, setFotoLocali] = useState<FotoLocali>({});
  const anteprimeLocali = useMemo(() => Object.fromEntries(Object.entries(fotoLocali).map(([url, foto]) => [
    url, anteprimaRapportino(foto, online),
  ])), [fotoLocali, online]);
  const [fotoPronte, setFotoPronte] = useState(false);
  const [fotoUrls, setFotoUrls] = useState<string[]>([]);
  // Foto → fase, solo se l'operaio l'ha scelta (con più fasi). Con una fase sola si collega da sé al salvataggio.
  const [fotoFase, setFotoFase] = useState<Record<string, string>>({});
  const [uploadingFoto, setUploadingFoto] = useState(false);
  const bloccoFoto = useRef(false);
  const [fotoProgresso, setFotoProgresso] = useState<string | null>(null);

  // Step 3

  // Step 4 (solo fine lavori): firme
  const [firmaCliente, setFirmaCliente] = useState<string | null>(null);
  const [firmaClienteNome, setFirmaClienteNome] = useState("");
  const [firmaOperaio, setFirmaOperaio] = useState<string | null>(null);

  // I campi propri dell'azienda (Impostazioni → Rapportini e presenze)
  const [campiValori, setCampiValori] = useState<Record<string, unknown>>({});
  const [erroriCampi, setErroriCampi] = useState(false);
  const cambiaCampo = (chiave: string, valore: unknown) => setCampiValori(prev => ({ ...prev, [chiave]: valore }));
  const [, setVoceAperta] = useState(() => params.get("input") === "voce" && tipo === "daily");
  const bozza = useFormDraft(chiaveBozza, {
    descrizione: "", meteo: "", oreLavorate: "" as CampoHoursDraft, oreStraordinario: 0,
    percentuale: 0, fasiDichiarate: {} as Record<string, number>, materialiSel: {} as Record<string, RapportinoMaterialDraft>,
    mezziSel: {} as Record<string, RigaMezzoGiornata>, fotoUrls: [] as string[], fotoFase: {} as Record<string, string>,
    campiValori: {} as Record<string, unknown>, arrivo: ARRIVI_VUOTI,
    sottofasiSpunte: [] as string[], sottofasiLavorate: [] as string[], sottofasiAvanzate: {} as Record<string, { quantita?: number; percentuale?: number }>, presenzeSel: {} as Record<string, CampoHoursDraft>, firmaClienteNome: "",
    presenzeModificate: {} as Record<string, true>, resoSel: {} as ScelteReso,
  });
  const [ripresaDecisa, setRipresaDecisa] = useState(!bozza.hasSavedDraft);
  const bozzaAttivata = useRef(false);
  const bozzaAccodata = useRef(false);
  const idCollaudo = useRef<string | null>(null);
  const aggiornaBozza = bozza.updateDraft;


  // Acquisisci GPS all'inizio — una sola volta al mount (requestPosition è useCallback
  // con dep [companyId]; se companyId cambia da null a valore, l'effect rilancia una
  // volta sola). Evitiamo comunque di ciclare includendo requestPosition nelle deps.

  useEffect(() => {
    if (companyId) requestPosition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  // ── Fasi della commessa (order_work_phases) ─────────────────────────
  // Select minima: l'operaio dichiara solo su quali fasi ha lavorato e il
  // nuovo avanzamento raggiunto. Se la commessa non ha fasi, il blocco
  // non viene mostrato (zero regressioni sul flusso esistente).
  const { data: fasiCommessa = [] } = useQuery({
    queryKey: chiaveFasiCommessa(orderId),
    enabled: !!orderId,
    staleTime: 60_000,
    queryFn: () => leggiFasiCommessa(orderId!),
  });

  // Le sottofasi della commessa: il capocantiere le spunta al posto dello slider.
  // Il server applica lo stesso ambito della fase anche alle sottofasi.
  const { data: sottofasiCommessa = [], isError: erroreFasi, isLoading: caricaFasi, refetch: rileggiFasi } = useQuery({
    queryKey: [...chiaveSottofasiCommessa(orderId), companyId, user?.id, reportAuthorization.revision],
    enabled: !!orderId && !!companyId && !!user?.id,
    staleTime: 60_000,
    retry: false,
    queryFn: () => leggiSottofasiCommessa(orderId!),
  });
  const sottofasiDi = useMemo(() => sottofasiPerFase(sottofasiCommessa), [sottofasiCommessa]);
  // Le sottofasi spuntate in QUESTO rapportino (valgono quando viene approvato).
  const [sottofasiSpunte, setSottofasiSpunte] = useState<string[]>([]);
  // Quelle su cui si è lavorato oggi senza finirle: danno l'inizio reale della sottofase.
  const [sottofasiLavorate, setSottofasiLavorate] = useState<string[]>([]);
  const [sottofasiAvanzate, setSottofasiAvanzate] = useState<Record<string, { quantita?: number; percentuale?: number }>>({});
  // Quantità e unità delle sottofasi, senza i costi: chi è in cantiere dichiara quanto ha fatto. Senza, si dice la percentuale.
  const quantitaSottofasi = useQuery({
    queryKey: ["campo-quantita-sottofasi", orderId, companyId, user?.id, reportAuthorization.revision],
    enabled: !!orderId && !!companyId && !!user?.id,
    staleTime: 60_000,
    retry: false,
    queryFn: () => leggiQuantitaSottofasi(orderId!),
  });
  // Cosa direbbe il rapportino per ogni fase dichiarata, sottofasi comprese (anche per il riepilogo).
  const percentualiFinali = useMemo(
    () => new Map(fasiLavorateDelRapportino(fasiDichiarate, sottofasiDi, sottofasiSpunte, sottofasiLavorate, sottofasiAvanzate).map((v) => [v.phase_id, v.percentuale] as const)),
    [fasiDichiarate, sottofasiDi, sottofasiSpunte, sottofasiLavorate, sottofasiAvanzate],
  );

  // Chi dichiara l'avanzamento? L'OPERAIO racconta la giornata (ore, foto,
  // su quali fasi ha lavorato — serve ad attribuire il costo); il
  // CAPOCANTIERE, che segue lo stato avanzamento, dichiara le percentuali.
  const { data: ruoloCampo, isLoading: ruoloLoading, isError: ruoloError, refetch: ricaricaRuolo } = useQuery({
    queryKey: ["campo-ruolo", orderId, user?.id, companyId],
    enabled: !!orderId && !!user?.id && !!companyId,
    staleTime: 300_000,
    queryFn: async (): Promise<{ isCapocantiere: boolean; esisteCapo: boolean; isCaposquadra: boolean }> => {
      // Capocantiere della commessa, caposquadra di una squadra che ci lavora.
      const { data, error } = await supabase.rpc("campo_mio_ruolo", { p_order_id: orderId! });
      if (error) throw error;
      const r = leggiRuoloOperativoCampo(data);
      return {
        isCapocantiere: !!r.capocantiere,
        esisteCapo: !!r.esiste_capo,
        isCaposquadra: !!r.caposquadra,
      };
    },
  });
  const isCapocantiere = ruoloCampo?.isCapocantiere ?? false;
  const isCaposquadra = ruoloCampo?.isCaposquadra ?? false;
  // Il rapportino di squadra lo fa il capocantiere (tutto il cantiere) o il
  // caposquadra (la sua squadra): tanti operai il telefono non lo usano.
  const faSquadra = isCapocantiere || isCaposquadra;
  // Come lavora QUESTA azienda (Impostazioni → Rapportini e presenze). Senza
  // scelte, o se la lettura fallisce, si lavora come sempre.
  const { data: regoleCampo, isLoading: regoleLoading, isError: regoleError, refetch: ricaricaRegole } = useRegoleCampoOrdine(orderId);
  const regole = regoleCampo ?? REGOLE_COME_OGGI;
  const flusso = flussoPersona(regole, ruoloCampo ?? {}, isSubappaltatore);
  const registraSquadra = flusso.registraSquadra;
  // FALLBACK di adozione: finché la commessa non ha un capocantiere nominato
  // vale il comportamento storico (chiunque dichiara le %) — le commesse
  // esistenti non si bloccano; il rigore scatta con la nomina.
  const puoDichiararePercentuali = !!ruoloCampo && (isCapocantiere || !ruoloCampo.esisteCapo);
  // Keep the customer-signature/domain role separate from the new permission
  // to declare measured progress on individual assigned phases.
  const progressPermissions = useFieldProgressPermissions(orderId, [...fasiCommessa.map(f => f.id), ...Object.keys(fasiDichiarate)]);
  const puoAggiornareFase = (id: string) => progressPermissions.phaseAllowed(id, puoDichiararePercentuali);
  const puoAggiornareOrdine = progressPermissions.orderAllowed(puoDichiararePercentuali);
  // Flusso «ore_proprie»: l'operaio semplice manda SOLO le sue ore; il racconto
  // del cantiere (cosa fatto, foto, materiali, avanzamento) lo fa il capocantiere.
  const soloOreAllOperaio = flusso.soloOre;
  // Le parti che questa azienda usa e i suoi campi. Spegnere nasconde solo l'inserimento: quello che è già scritto resta.
  const { schema: moduloCantiere, isLoading: moduloInCaricamento } = useModuloRapportino(orderId);
  const parti = moduloCantiere.blocchi;
  // Le scelte dell'azienda sul blocco materiali: senza configurazione sono tutte le sorgenti, le unità di sempre e
  // nessun obbligo, cioè esattamente come si lavorava prima (MATERIALI_COME_OGGI).
  const configMateriali = moduloCantiere.materiali;
  const configAvanzamento = moduloCantiere.avanzamento;
  const daComputo = sorgenteAmmessa(configMateriali, "computo");
  const dalMagazzino = sorgenteAmmessa(configMateriali, "magazzino");
  const materialeLiberoAmmesso = sorgenteAmmessa(configMateriali, "libero");
  // Con "lavoro completato" attivo si aggiunge lo step Firma cliente;
  // sul giornaliero normale sono 2 step.

  // ── Squadra del giorno ────────────────────────────────────────────────
  // Il flusso reale: il rapportino lo fa UNO (capocantiere), e dentro c'è
  // chi ha lavorato oggi — operai con le loro ore, subappaltatori presenti.
  // Il costo si calcola per OGNI dipendente elencato, non per l'autore.
  type MembroSquadra = {
    key: string;
    employee_id?: string | null;
    subappaltatore_id?: string | null;
    nome: string;
    /** Squadra del membro; «Ditta» per i subappaltatori, null per chi è da solo. */
    squadra?: string | null;
    sono_io?: boolean;
    /** Ha già mandato il suo rapportino: non si conta due volte. */
    rapportino_inviato?: boolean;
    /** Un altro rapportino inviato o approvato lo include già nelle presenze. */
    gia_registrato_da_altri?: boolean;
    /** Ore timbrate su questo cantiere in questa giornata (null = nessuna timbratura). */
    ore_timbrate?: number | null;
    /** È ancora dentro: l'uscita non c'è, le ore non sono definitive. */
    timbratura_aperta?: boolean;
  };
  const [presenzeSel, setPresenzeSel] = useState<Record<string, CampoHoursDraft>>({});
  const [presenzeModificate, setPresenzeModificate] = useState<Record<string, true>>({});
  const segnaPresenzeModificate = (chiavi: string[]) => setPresenzeModificate(prev => ({
    ...prev, ...Object.fromEntries(chiavi.map(chiave => [chiave, true as const])),
  }));
  const bozzaCorrente = useMemo(() => ({ descrizione, meteo, oreLavorate, oreStraordinario, percentuale, fasiDichiarate, materialiSel, mezziSel, fotoUrls, fotoFase, sottofasiSpunte, sottofasiLavorate, sottofasiAvanzate, presenzeSel, presenzeModificate, firmaClienteNome, campiValori, arrivo, resoSel }),
    [descrizione, meteo, oreLavorate, oreStraordinario, percentuale, fasiDichiarate, materialiSel, mezziSel, fotoUrls, fotoFase, sottofasiSpunte, sottofasiLavorate, sottofasiAvanzate, presenzeSel, presenzeModificate, firmaClienteNome, campiValori, arrivo, resoSel]);
  useEffect(() => {
    if (!ripresaDecisa || !companyId || !user?.id || bozzaAccodata.current) return;
    if (bozzaAttivata.current || avanzamentoModificato.current || bozzaCorrente.arrivo.length || Object.keys(bozzaCorrente.campiValori).length || bozzaCorrente.descrizione.trim() || oreModificate.current || bozzaCorrente.fotoUrls.length || Object.keys(bozzaCorrente.materialiSel).length || Object.keys(bozzaCorrente.resoSel).length || Object.keys(bozzaCorrente.presenzeSel).length || Object.keys(bozzaCorrente.presenzeModificate).length || Object.keys(bozzaCorrente.fasiDichiarate).length || Object.keys(bozzaCorrente.mezziSel).length || bozzaCorrente.sottofasiSpunte.length || bozzaCorrente.sottofasiLavorate.length || bozzaCorrente.firmaClienteNome.trim()) {
      bozzaAttivata.current = true;
      aggiornaBozza(bozzaCorrente);
    }
  }, [bozzaCorrente, aggiornaBozza, ripresaDecisa, companyId, user?.id]);
  const applicaBozza = (b: typeof bozza.draft) => {
    setDescrizione(typeof b.descrizione === "string" ? b.descrizione : "");
    if (typeof b.oreLavorate === "number" && Number.isFinite(b.oreLavorate)) modificaOre(b.oreLavorate);
    setOreStraordinario(Number(b.oreStraordinario) || 0); setMeteo(b.meteo || ""); setPercentuale(Number(b.percentuale) || 0);
    setFasiDichiarate(b.fasiDichiarate || {}); setMaterialiSel(b.materialiSel || {}); setResoSel(b.resoSel || {}); setMezziSel(b.mezziSel || {});
    setFotoUrls(Array.isArray(b.fotoUrls) ? b.fotoUrls : []);
    setFotoFase(b.fotoFase || {}); setSottofasiSpunte(Array.isArray(b.sottofasiSpunte) ? b.sottofasiSpunte : []); setSottofasiLavorate(Array.isArray(b.sottofasiLavorate) ? b.sottofasiLavorate : []); setSottofasiAvanzate(b.sottofasiAvanzate && typeof b.sottofasiAvanzate === "object" ? b.sottofasiAvanzate : {});
    setPresenzeSel(b.presenzeSel || {}); setFirmaClienteNome(b.firmaClienteNome || ""); setCampiValori(b.campiValori || {});
    setPresenzeModificate(b.presenzeModificate || {});
    setArrivo(arriviDaBozza(b.arrivo));
    // Le firme non vengono conservate né riutilizzate da una bozza.
    setFirmaCliente(null); setFirmaOperaio(null); setRipresaDecisa(true);
  };
  const riprendiBozza = () => applicaBozza(bozza.draft);
  const { data: squadra = [], isLoading: squadraLoading } = useQuery({
    queryKey: ["campo-squadra", orderId, workDay],
    enabled: !!orderId && registraSquadra,
    staleTime: 300_000,
    queryFn: async (): Promise<MembroSquadra[]> => {
      // Capocantiere: tutto il cantiere del giorno. Caposquadra: la sua squadra.
      const { data, error } = await supabase.rpc("campo_squadra_rapportino", { p_order_id: orderId!, p_giorno: workDay });
      if (error) throw error;
      return (data ?? []) as unknown as MembroSquadra[];
    },
  });
  const togglePresenza = (m: MembroSquadra) => {
    segnaPresenzeModificate([m.key]);
    setPresenzeSel(prev => {
      const next = { ...prev };
      if (m.key in next) delete next[m.key];
      // Con «le ore dalle timbrature» partono da quelle timbrate; il capo le
      // controlla e le corregge. Senza timbratura (o ancora dentro) le scrive lui.
      else next[m.key] = regole.oreDalle === "timbrature" ? proponiOre(m.ore_timbrate, m.timbratura_aperta) : "";
      return next;
    });
  };

  // The existing DB unique key is author + site + workday. Never promise a
  // second report or overwrite an approved one; corrections go to the office.
  type RapportinoEsistente = {
    id: string; created_at: string; updated_at?: string | null; stato: string | null; motivo_rifiuto: string | null;
    descrizione_lavori: string | null; ore_lavorate: number | null; ore_straordinario: number | null;
    foto_urls: string[] | null; fasi_lavorate: { phase_id: string; percentuale: number; foto?: string[] }[] | null;
    presenze: RapportinoPresenza[] | null;
    materiali_usati: { nome: string; quantita: number; unita?: string; order_item_id?: string; stock_item_id?: string; fase_id?: string }[] | null;
    meteo: string | null; percentuale_avanzamento: number | null;
    lavoro_completato?: boolean | null; firma_cliente_url?: string | null; campi_extra?: unknown;
  };
  const protocollo = useRapportinoProtocollo(companyId, user?.id);
  const tipiSeparati = protocollo.data === 2;
  const { data: rapportinoGiaOggi, isLoading: esistenteLoading, isError: esistenteError, refetch: ricaricaEsistente } = useQuery({
    queryKey: ["campo-rapportino-gia-oggi", companyId, orderId, user?.id, workDay, tipo, tipiSeparati],
    enabled: !!companyId && !!orderId && !!user?.id && validWorkDay(workDay),
    staleTime: 30_000,
    queryFn: async (): Promise<RapportinoEsistente | null> => {
      const { data, error } = await supabase
        .from("campo_rapportini")
        .select(COLONNE_RAPPORTINO)
        .eq("order_id", orderId!)
        .eq("user_id", user!.id)
        .eq("company_id", companyId!)
        .eq("data_lavoro", workDay)
        .is("annullato_at", null)
        .order("created_at", { ascending: false })
        .limit(tipiSeparati ? 2 : 1);
      if (error) throw error;
      const rows = (data ?? []) as unknown as RapportinoEsistente[];
      return (tipiSeparati ? rows.find(r => isClientReport(r) === (tipo === "client")) : rows[0]) ?? null;
    },
  });
  // Le bozze e i respinti si riprendono; dopo un invio si può creare un altro documento autonomo.
  const daRifare = !!rapportinoGiaOggi && (rapportinoGiaOggi.stato === "rifiutato" || rapportinoGiaOggi.stato === "bozza");
  // A correction must keep the original document's kind. A rejected signed
  // report used to silently become a daily report on resubmission.
  const lavoro_completato = daRifare && rapportinoGiaOggi
    ? isClientReport(rapportinoGiaOggi)
    : tipo === "client";
  // New client confirmations are evidence, not another timesheet. Historical
  // rejected reports retain their original hours/crew when corrected.
  const confermaCliente = lavoro_completato && !daRifare;
  // Chi non fa la squadra racconta la SUA giornata e basta, in un passo solo. Col capo sopra, avanzamento,
  // fine lavori e firma del cliente sono suoi; senza capo l'avanzamento sta in «Altro» e il collaudo resta a passi.
  const semplice = !!ruoloCampo && !faSquadra && (ruoloCampo.esisteCapo || !lavoro_completato);
  const totalSteps = lavoro_completato ? 3 : semplice ? 1 : TOTAL_STEPS;
  const verificaInCorso = !!ruoloLoading || !!esistenteLoading || !!regoleLoading || !!protocollo.isLoading || moduloInCaricamento;
  const verificaFallita = !!ruoloError || !!esistenteError || !!regoleError || !!protocollo.isError;
  const clienteNonConsentito = lavoro_completato && !!ruoloCampo && !puoDichiararePercentuali;
  const campiModulo = useMemo(() => campiPerContesto(moduloCantiere, {
    ruolo: ruoloCampo && (faSquadra || !ruoloCampo.esisteCapo) ? "capo" : "operaio",
    momento: lavoro_completato ? "fine_lavori" : "giornaliero",
    subappaltatore: isSubappaltatore,
    soloOre: soloOreAllOperaio,
  }), [moduloCantiere, ruoloCampo, faSquadra, lavoro_completato, isSubappaltatore, soloOreAllOperaio]);
  // Il respinto si rimanda anche oltre la scadenza: è l'ufficio che lo ha chiesto.
  // Quanti giorni indietro lo decide l'azienda (Impostazioni → Rapportini e presenze); lo controlla anche il database.
  const giorniIndietro = giorniIndietroValidi(regole.giorniIndietro);
  const msgScadenza = messaggioScadenzaRapportino(giorniIndietro, t);
  const giorniSelezionabili = giorniSceglibili(undefined, giorniIndietro);
  const dayAllowedBase = validWorkDay(workDay) && reportDayAllowed(workDay, undefined, giorniIndietro);
  const ultimoGiornoInvio = validWorkDay(workDay) ? shiftWorkDay(workDay, giorniIndietro) : today;
  const dayAllowed = dayAllowedBase || daRifare;
  // Anche un link diretto alla voce attende le regole, la verifica del ruolo e della giornata.
  const puoCompilareAVoce = !!ruoloCampo && !!orderId && !verificaInCorso && !verificaFallita && dayAllowed
    && !lavoro_completato && !soloOreAllOperaio && !flusso.soloTimbratura
    && (ripresaDecisa || daRifare);
  // 24/11/2026: la voce non apre più un riquadro che nasconde il modulo (vedi «RegistraGiornata»): compila e basta.
  // Anche il link con ?input=voce mostra il modulo, col bottone della voce in cima.
  const vocaleVisibile = false;
  const giornoOk = () => daRifare || reportDayAllowed(workDay, undefined, giorniIndietro);
  const controllaGiorno = () => { if (!daRifare) assertReportDay(workDay, undefined, giorniIndietro, t); };

  const dayTime = useCampoDayTime(confermaCliente ? undefined : user?.id, companyId, workDay);
  const siteTime = dayTime.summary.byOrder.get(orderId ?? "");
  const oreRilevate = siteTime ? campoReportHours(siteTime.workMinutes) : null;
  const anomalieTimbrature = dayTime.summary.issues.some(issue => issue.kind !== "open_session");
  const sessioneDaChiudere = dayTime.isSuccess && dayTime.summary.state !== "out" && dayTime.summary.activeOrderId === orderId && workDay === today;

  // Le MIE ore sono già nel rapportino di squadra di un collega? Qualunque sia
  // il flusso dell'azienda, la stessa persona non si conta due volte nello
  // stesso giorno e cantiere. Se la lettura fallisce si lavora come prima.
  const { data: oreGiaRegistrate } = useQuery({
    queryKey: ["campo-ore-gia-registrate", orderId, workDay, user?.id],
    enabled: !!orderId && !!user?.id && !faSquadra && validWorkDay(workDay),
    staleTime: 60_000,
    queryFn: async (): Promise<{ ore: number; da: string } | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("campo_ore_gia_registrate", { p_order_id: orderId, p_giorno: workDay });
      if (error || !data) return null;
      return data as { ore: number; da: string };
    },
  });
  // Il rapportino respinto si riapre già compilato: nessuno deve riscrivere la giornata da zero.
  const { data: rilevazioniSalvate } = useRilevazioniMezziRapportino(companyId, orderId, daRifare ? rapportinoGiaOggi?.id : undefined);
  const rilevazioniRiprese = useRef<string | null>(null);
  const idRapportoDaRifare = daRifare ? rapportinoGiaOggi?.id : undefined;
  useEffect(() => {
    if (!idRapportoDaRifare || !rilevazioniSalvate?.length || rilevazioniRiprese.current === idRapportoDaRifare) return;
    let annullato = false;
    void Promise.resolve().then(() => {
      if (annullato) return;
      rilevazioniRiprese.current = idRapportoDaRifare;
      setMezziSel(precedenti => ({
        ...Object.fromEntries(rilevazioniSalvate.map(m => [m.mezzo_id, {
          usato: m.usato, dove: "invariato",
          ore_lavorate: m.ore_lavorate?.toString(),
          litri_riforniti: m.litri_riforniti?.toString(),
          litri_consumati: m.litri_consumati?.toString(),
        } satisfies RigaMezzoGiornata])),
        ...precedenti,
      }));
    });
    return () => { annullato = true; };
  }, [idRapportoDaRifare, rilevazioniSalvate]);
  const riapertoFatto = useRef(false);
  const presenzeRiapertoFatto = useRef(false);
  useEffect(() => {
    if (!daRifare || !rapportinoGiaOggi || riapertoFatto.current) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled || riapertoFatto.current) return;
      riapertoFatto.current = true;
      const r = rapportinoGiaOggi;
      setDescrizione(r.descrizione_lavori ?? "");
      if (r.meteo) { setMeteo(r.meteo); meteoModificato.current = true; }
      if (r.ore_lavorate != null) { oreModificate.current = true; setOreLavorate(Number(r.ore_lavorate)); }
      setOreStraordinario(Number(r.ore_straordinario) || 0);
      setPercentuale(Number(r.percentuale_avanzamento) || 0);
      const foto = Array.isArray(r.foto_urls) ? r.foto_urls.filter((u): u is string => typeof u === "string") : [];
      setFotoUrls(foto);
      setCampiValori(valoriInBozza(leggiValori(r.campi_extra)));
      setArrivo(leggiArrivo(r.campi_extra));
      if (Array.isArray(r.fasi_lavorate)) {
        setFasiDichiarate(Object.fromEntries(r.fasi_lavorate.filter(f => f?.phase_id).map(f => [f.phase_id, Number(f.percentuale) || 0])));
        setSottofasiSpunte(sottofasiSpuntate(r.fasi_lavorate));
        setSottofasiLavorate(sottofasiSpuntate(r.fasi_lavorate, "sottofasi_lavorate"));
        setSottofasiAvanzate(avanzateDelRapportino(r.fasi_lavorate));
        setFotoFase(Object.fromEntries(r.fasi_lavorate.filter(f => f?.phase_id).flatMap(f => (Array.isArray(f.foto) ? f.foto : []).map((u): [string, string] => [u, f.phase_id]))));
      }
      if (Array.isArray(r.materiali_usati)) {
        setMaterialiSel(restoreRapportinoMaterials(r.materiali_usati));
      }
    });
    return () => { cancelled = true; };
  }, [daRifare, rapportinoGiaOggi]);
  useEffect(() => {
    if (!ripresaDecisa || !daRifare || !rapportinoGiaOggi || presenzeRiapertoFatto.current || squadra.length === 0) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled || presenzeRiapertoFatto.current) return;
      presenzeRiapertoFatto.current = true;
      const salvate = Array.isArray(rapportinoGiaOggi.presenze) ? rapportinoGiaOggi.presenze : [];
      if (salvate.length === 0) return;
      setPresenzeSel(prev => {
        const next = { ...prev };
        for (const p of salvate) {
          const m = squadra.find(x => stessaPresenza(p, x));
          if (m && !(m.key in presenzeModificate)) next[m.key] = Number(p.ore) > 0 ? Number(p.ore) : "";
        }
        return next;
      });
    });
    return () => { cancelled = true; };
  }, [ripresaDecisa, daRifare, rapportinoGiaOggi, squadra, presenzeModificate]);

  // Azienda in cui il rapportino lo fa il capocantiere: l'operaio timbra e scrive
  // descrizione, foto, materiali, ma non le ore. Solo se il cantiere ha davvero
  // un capo (altrimenti nessuno le scriverebbe) e salvo «oggi il capo non c'era».
  const [oreMieForzate, setOreMieForzate] = useState(false);
  // Se il capo l'ha già segnato, le ore di base non si riscrivono: ma la stessa
  // persona può aver fatto ore DIVERSE sullo stesso cantiere (squadra al mattino,
  // da solo il pomeriggio). Per quelle c'è «Ho fatto altre ore»: si scrivono solo le
  // ore in più, e l'ufficio vede l'avviso sulla stessa persona in approvazione.
  const oreRegistrateDalCapo = !!oreGiaRegistrate;
  // La ditta subappaltatrice rendiconta le proprie ore: la regola vale solo per i dipendenti.
  const oreLasciateAlCapo = flusso.soloTimbratura;
  const oreNonMie = !faSquadra && !oreMieForzate && (oreRegistrateDalCapo || oreLasciateAlCapo);
  // Chi manda il rapportino è ancora timbrato qui: l'invio chiude anche la giornata.
  // Rimandare un rapportino respinto non è la fine della giornata.
  const chiudeGiornata = sessioneDaChiudere && !oreNonMie && !confermaCliente && !daRifare;
  useEffect(() => {
    if (oreModificate.current || rapportinoGiaOggi || !dayTime.isSuccess || oreRilevate == null || anomalieTimbrature) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled || oreModificate.current) return;
      setOreLavorate(oreRilevate);
    });
    return () => { cancelled = true; };
  }, [dayTime.isSuccess, oreRilevate, anomalieTimbrature, rapportinoGiaOggi]);
  const { data: coordCantiere } = useQuery({
    queryKey: ["campo-cantiere-coord", orderId],
    enabled: !!orderId,
    staleTime: 3600_000,
    queryFn: async () => {
      const { data } = await supabase.from("orders").select("work_lat, work_lng").eq("id", orderId!).maybeSingle();
      return data?.work_lat != null && data?.work_lng != null ? { lat: Number(data.work_lat), lng: Number(data.work_lng) } : null;
    },
  });
  const { data: meteoMap } = useWeatherForecast(coordCantiere?.lat ?? 45.4654, coordCantiere?.lng ?? 9.1859, 1);
  useEffect(() => {
    if (meteoModificato.current || rapportinoGiaOggi || !meteoMap || !coordCantiere) return;
    const weather = meteoMap.get(workDay);
    if (!weather) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled || meteoModificato.current) return;
      const c = weather.code;
      setMeteo(c <= 1 ? "soleggiato" : c <= 48 ? "nuvoloso" : (c >= 71 && c <= 77) || c === 85 || c === 86 ? "neve" : "pioggia");
      meteoModificato.current = true;
    });
    return () => { cancelled = true; };
  }, [meteoMap, coordCantiere, rapportinoGiaOggi, workDay]);
  // Solo le fasi non completate sono dichiarabili
  const fasiDichiarabili = fasiCommessa.filter(f => f.status !== "completata");
  const verificaLavorazioni = puoDichiararePercentuali || fasiDichiarabili.some(f => puoAggiornareFase(f.id)) || Object.keys(fasiDichiarate).some(puoAggiornareFase);
  const rimuoviAvanzamentiDallaBozza = () => {
    setPercentuale(0);
    setFasiDichiarate(prev => Object.fromEntries(Object.keys(prev).map(id => [id, 0])));
    setSottofasiAvanzate({});
  };
  const [cercaFase, setCercaFase] = useState("");
  const [cercaMateriale, setCercaMateriale] = useState("");
  // La lavorazione che l'ufficio ha programmato per oggi (Commesse → Programmazione): si segna con un tocco.
  const programmaOggi = useMioProgramma(workDay);
  const faseProgrammata = (programmaOggi.data ?? []).map(u => (u.orderId === orderId ? u.faseId : null)).find((id): id is string => !!id && fasiDichiarabili.some(f => f.id === id) && !(id in fasiDichiarate));
  // Spazio sotto il modulo = altezza vera della barra in basso (24/11/2026): con un valore fisso restava una fascia
  // bianca vuota sopra «Avanti», o la barra copriva l'ultima riga quando va su due righe.
  const [altezzaBarra, setAltezzaBarra] = useState(0);
  const osservaBarra = useRef<ResizeObserver | null>(null);
  // Ref a funzione: la barra può comparire dopo il primo giro (verifiche in corso, pagine di sola timbratura).
  const barraInBasso = useCallback((el: HTMLDivElement | null) => {
    osservaBarra.current?.disconnect();
    osservaBarra.current = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    const misura = () => setAltezzaBarra(getComputedStyle(el).position === "fixed" ? Math.ceil(el.getBoundingClientRect().height) : 0);
    misura();
    osservaBarra.current = new ResizeObserver(misura);
    osservaBarra.current.observe(el);
  }, []);
  const [cercaPersona, setCercaPersona] = useState("");
  // Le fasi su cui si è lavorato oggi, nell'ordine in cui compaiono nel cantiere. Con più di una, accanto a ogni
  // materiale e a ogni foto compare «Fase»; con una sola, tutto si collega lì senza chiedere niente.
  const fasiSelezionate = fasiCommessa.filter(f => f.id in fasiDichiarate);
  const sceltaFasePerOgniCosa = fasiSelezionate.length > 1;
  // Un campo per fase si compila una volta per ogni fase lavorata. Senza fasi scelte, o a fasi spente, sta sul rapportino;
  // un respinto a fasi spente conserva i valori che aveva, senza richiederli.
  // Si parte dalle fasi dichiarate, non dall'elenco della commessa: se l'elenco non è arrivato (poco segnale) o la fase è
  // stata tolta dalla commessa, i valori di un respinto non si perdono.
  const fasiPerCampi = useMemo(() => {
    if (confermaCliente || !(parti.fasi || daRifare)) return [];
    const salvate = daRifare ? fasiDelRapportino(rapportinoGiaOggi?.fasi_lavorate, leggiValori(rapportinoGiaOggi?.campi_extra)) : [];
    return Object.keys(fasiDichiarate).map(id => ({
      id, nome: fasiCommessa.find(f => f.id === id)?.name || salvate.find(f => f.id === id)?.nome || "Lavorazione",
    }));
  }, [confermaCliente, parti.fasi, daRifare, fasiCommessa, fasiDichiarate, rapportinoGiaOggi]);
  // Scritto prima di scegliere la fase: passa alla prima fase scelta, invece di restare in un campo che non si vede più.
  // Se poi non resta nessuna fase, torna al campo sul rapportino: lo si era scritto lì, e non va perso.
  const passatiAllaFase = useRef(new Map<string, string>());
  useEffect(() => {
    const pieno = (v: unknown) => v !== undefined && v !== null && v !== "";
    let dopo = campiValori;
    if (fasiPerCampi.length === 0) {
      for (const [slot, chiave] of passatiAllaFase.current) {
        if (!pieno(dopo[slot]) || pieno(dopo[chiave])) continue;
        const { [slot]: valore, ...resto } = dopo;
        dopo = { ...resto, [chiave]: valore };
      }
      passatiAllaFase.current.clear();
    } else if (parti.fasi) {
      for (const c of campiModulo) {
        const slot = chiaveValore(c.chiave, fasiPerCampi[0].id);
        if (c.livello !== "fase" || !pieno(dopo[c.chiave]) || pieno(dopo[slot])) continue;
        const { [c.chiave]: valore, ...resto } = dopo;
        dopo = { ...resto, [slot]: valore };
        passatiAllaFase.current.set(slot, c.chiave);
      }
    }
    if (dopo !== campiValori) setCampiValori(dopo);
    // Si guarda solo quando cambiano le fasi: scrivere in un campo non deve spostare nulla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parti.fasi, fasiPerCampi, campiModulo]);
  // I campi della riga di materiale stanno dentro la riga, non sul rapportino né sulla fase.
  const campiDiRigaMateriale = parti.materiali ? campiDelLivello(campiModulo, "riga_materiale") : [];
  const campiSulRapportino = campiModulo.filter(c => c.livello === "rapportino" || (c.livello === "fase" && fasiPerCampi.length === 0));
  const campiDiFase = parti.fasi && fasiPerCampi.length > 0 ? campiDelLivello(campiModulo, "fase") : [];
  const mancantiRapportino = mancanti(campiSulRapportino, campiValori);
  if (campiValori.stato_lavoro === "Fermo") {
    for (const campo of campiSulRapportino) {
      if (["impedimento","responsabile_ripresa","verifica_ripresa"].includes(campo.chiave)
          && !String(campiValori[campo.chiave] ?? "").trim() && !mancantiRapportino.includes(campo.etichetta)) {
        mancantiRapportino.push(campo.etichetta);
      }
    }
  }
  const mancantiFase = mancanti(campiDiFase, campiValori, fasiPerCampi);
  const campiMancanti = [...mancantiRapportino, ...mancantiFase];
  const valoriDaRivedere = componiValori(campiModulo, campiValori, [], fasiPerCampi);
  const idsFasiDichiarate = Object.keys(fasiDichiarate);
  // Quello che non appartiene a nessuna fase (con più fasi e nessuna scelta, o senza fasi).
  const materialiGenerali = Object.values(materialiSel).filter(m => faseDiAppartenenza(m.faseId, idsFasiDichiarate) === null);
  const fotoAlCompleto = postiLiberi(fotoUrls.length) === 0;
  const fotoGenerali = fotoUrls.filter(u => faseDiAppartenenza(fotoFase[u], idsFasiDichiarate) === null).length;

  // ── Articoli/materiali della commessa (order_items) ─────────────────
  // L'operaio può confermare quali ha usato oggi (facoltativo). Se la
  // commessa non ha articoli resta solo l'aggiunta libera.
  const { data: articoliCommessa = [], isLoading: articoliLoading, isError: articoliError, refetch: refetchArticoli } = useQuery({
    queryKey: ["campo-articoli-commessa-rapportino", orderId, companyId],
    enabled: !!orderId && !!companyId && daComputo,
    staleTime: 60_000,
    queryFn: () => loadRapportinoArticles(orderId!, companyId!),
  });
  const materialiCommessa = daComputo ? articoliCommessa.filter(item => rapportinoArticleKind(item) === "material") : [];
  const articoliPerVoce = materialiCommessa.map(a => ({ id: a.id, name: a.name, order_item_id: a.order_item_id ?? null,
    stock_item_id: a.stock_item_id ?? null, unita: a.template?.unit_of_measure ?? null }));
  const articoliDaVerificare = daComputo ? articoliCommessa.filter(item => rapportinoArticleKind(item) === "unknown") : [];
  const prestazioniCommessa = daComputo ? articoliCommessa.filter(item => rapportinoArticleKind(item) === "service") : [];
  // Quanto si è già usato di ogni materiale nelle altre giornate: il numero che mancava accanto al
  // dichiarato. Gli articoli servono al conto per sapere in che unità è misurata ogni riga.
  const articoliPerConsumi = useMemo(
    () => new Map(articoliCommessa.map(a => [a.id, { unita: a.unita_misura ?? a.template?.unit_of_measure, stock: a.stock_item_id }])),
    [articoliCommessa],
  );
  const { data: giaUsati = NESSUN_USATO } = useMaterialiGiaUsati(orderId, companyId, rapportinoGiaOggi?.id, articoliPerConsumi);
  const delivered = useQuery({
    queryKey: ['campo-materiali-consegnati-rapportino', companyId, orderId, workDay],
    enabled: !!companyId && !!orderId && validWorkDay(workDay) && dalMagazzino, staleTime: 60_000,
    queryFn: () => loadRapportinoDeliveredStock(orderId!, companyId!, workDay),
  });
  const materialiConsegnati = (delivered.data ?? []).filter(item =>
    !materialiCommessa.some(article => article.stock_item_id === item.stock_item_id));
  // Il materiale avanzato, uscito dal magazzino o consegnato qui dal fornitore, senza ciò che si dichiara usato qui.
  const reso = useElencoReso(companyId, user?.id, orderId, resoSel, !confermaCliente && !soloOreAllOperaio, articolo =>
    Object.values(materialiSel).reduce((somma, m) => (articolo.stock_item_id ? m.stockItemId === articolo.stock_item_id
      : !m.stockItemId && ((!!articolo.order_item_id && m.orderItemId === articolo.order_item_id) || stessoMateriale(m.nome, articolo.nome)))
      && (!m.unita || unitaConfrontabile(m.unita) === unitaConfrontabile(articolo.unita_misura)) ? somma + (Number(m.quantita) || 0) : somma, 0));
  // La ricerca vale su tutte e due le liste: un materiale non si cerca sapendo da dove arriva.
  // Quelli già scelti non spariscono mai, o si perderebbe di vista cosa si sta dichiarando.
  const inVistaMateriali = (elenco: RapportinoArticle[]) => {
    const testo = cercaMateriale.trim();
    if (!testo) return elenco;
    return elenco.filter(a => corrisponde(a.name, testo)
      || (a.stock_item_id ? rapportinoStockSelectionKey(a.stock_item_id) : a.id) in materialiSel);
  };
  const materialiCommessaInVista = inVistaMateriali(materialiCommessa);
  const materialiConsegnatiInVista = inVistaMateriali(materialiConsegnati);

  const toggleMateriale = (item: RapportinoArticle) => {
    setMaterialiSel(prev => {
      const next = { ...prev };
      const key = item.stock_item_id ? rapportinoStockSelectionKey(item.stock_item_id) : item.id;
      if (key in next) delete next[key];
      else next[key] = { nome: item.name, quantita: 1, unita: rapportinoMaterialUnit(item.template?.unit_of_measure),
        orderItemId: item.order_item_id === undefined ? item.id : item.order_item_id,
        ...(item.stock_item_id ? { stockItemId: item.stock_item_id } : {}) };
      return next;
    });
  };

  /**
   * I tre numeri di contorno di un materiale: quanto ne prevede il computo, quanto se n'è già usato
   * nelle altre giornate, quanto ne resta con quello che si sta scrivendo adesso. Dove il previsto non
   * c'è (materiale libero, consegna senza riga di computo) restano il nome e la quantità, come prima.
   */
  const contoMateriale = (item: RapportinoArticle, oggi = 0) => {
    const gia = giaUsati.get(chiaveArticolo(item));
    const previsto = typeof item.quantity === "number" && item.quantity > 0 ? item.quantity : null;
    const unita = rapportinoMaterialUnit(item.unita_misura ?? item.template?.unit_of_measure ?? gia?.unita ?? "");
    return { gia, previsto, unita, resta: restaDelMateriale(previsto, gia, oggi) };
  };
  const numeroCampo = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });
  /**
   * Il saldo di un materiale, in una frase: quello che il capo guarda stando davanti al pallet.
   * Sforato compreso — un «restano 0» su 40 sacchi di troppo direbbe il falso.
   */
  const saldoMateriale = (resta: number | null, unita: string) => {
    if (resta == null) return null;
    const q = `${numeroCampo(Math.abs(resta))}${unita ? ` ${unita}` : ""}`;
    if (resta < 0) return { testo: t("sforato di {n}", { n: q }), tono: "text-destructive" as const };
    if (resta === 0) return { testo: t("tutto usato"), tono: "text-amber-700" as const };
    return { testo: t("restano {n}", { n: q }), tono: "text-foreground" as const };
  };

  const renderMateriale = (item: RapportinoArticle) => {
    const key = item.stock_item_id ? rapportinoStockSelectionKey(item.stock_item_id) : item.id;
    const scelto = key in materialiSel;
    const { gia, unita, resta } = contoMateriale(item, materialiSel[key]?.quantita ?? 0);
    const saldo = saldoMateriale(resta, unita);
    return (
      <li key={key}>
        {/* Il nome del materiale è il nome del comando: previsto e già usato sono un contorno, e chi legge
            con la voce non deve sentirseli leggere come fossero parte del nome. */}
        <button type="button" aria-pressed={scelto} aria-label={item.name}
          aria-describedby={saldo || gia?.quantita ? `${key}-saldo` : undefined} onClick={() => toggleMateriale(item)}
          className={`flex min-h-12 w-full items-start gap-2 px-3 py-2 text-start text-sm transition-colors ${
            scelto ? "bg-primary/10 font-semibold text-primary" : "text-foreground"}`}>
          {scelto
            ? <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            : <span className="mt-0.5 size-4 shrink-0 rounded border border-border" aria-hidden="true" />}
          <span className="min-w-0 flex-1 break-words">{item.name}</span>
          {(saldo || gia?.quantita) && (
            <span id={`${key}-saldo`} className={`mt-0.5 shrink-0 text-xs tabular-nums ${saldo && resta != null && resta <= 0 ? saldo.tono : "text-muted-foreground"}`}>
              {saldo ? saldo.testo : t("usati {n}", { n: `${numeroCampo(gia!.quantita!)}${unita ? ` ${unita}` : ""}` })}
            </span>
          )}
        </button>
      </li>
    );
  };

  const { data: prodottiListino = [], isError: erroreListino } = useListinoRapportino(companyId, materialeLiberoAmmesso && parti.materiali);
  const listaProdottiId = `prodotti-listino-${orderId ?? "x"}`;

  const aggiungiMaterialeLibero = () => {
    const nome = materialeLibero.trim();
    if (!nome || !materialeLiberoAmmesso) return;
    const materiale = materialeDaTesto(nome, prodottiListino);
    const key = "libero_" + crypto.randomUUID();
    setMaterialiSel(prev => ({ ...prev, [key]: { ...materiale, quantita: 1, orderItemId: null } }));
    setMaterialeLibero("");
  };

  const cambiaCampoRiga = (key: string, chiave: string, valore: unknown) =>
    setMaterialiSel(prev => (key in prev ? { ...prev, [key]: { ...prev[key], campi: { ...prev[key].campi, [chiave]: valore } } } : prev));

  const toggleFase = (fase: FaseCommessa) => {
    setFasiDichiarate(prev => {
      const next = { ...prev };
      if (fase.id in next) delete next[fase.id];
      else next[fase.id] = progressPermissions.defaultPercentage(fase.id, fase.percentuale);
      return next;
    });
  };

  // Le foto scattate durante il lavoro: si ritrovano qui, senza ricaricarle. Si possono togliere una a una.
  const { data: fotoDelGiorno } = useQuery({
    queryKey: ["campo-foto-del-giorno", companyId, orderId, user?.id, workDay],
    enabled: !!companyId && !!orderId && !!user?.id && tipo === "daily" && validWorkDay(workDay),
    staleTime: 60_000,
    queryFn: async () => {
      const { start, end } = campoDayWindow(workDay);
      const { data, error } = await supabase.from("foto_cantiere")
        .select("storage_path")
        .eq("company_id", companyId!).eq("order_id", orderId!).eq("uploaded_by", user!.id)
        .gte("taken_at", start.toISOString()).lt("taken_at", end.toISOString())
        .order("taken_at", { ascending: true });
      if (error) return [];
      return (data ?? []).map((f) => riferimentoFile("foto-cantiere", f.storage_path));
    },
  });
  const fotoDelGiornoPrese = useRef(false);
  useEffect(() => {
    if (fotoDelGiornoPrese.current || !fotoDelGiorno || !ripresaDecisa || !fotoPronte || daRifare || !parti.foto || soloOreAllOperaio || rapportinoGiaOggi || uploadingFoto) return;
    fotoDelGiornoPrese.current = true;
    if (fotoDelGiorno.length === 0) return;
    setFotoUrls((prima) => [...prima, ...fotoDelGiorno.filter((u) => !prima.includes(u)).slice(0, postiLiberi(prima.length))]);
  }, [fotoDelGiorno, ripresaDecisa, daRifare, parti.foto, soloOreAllOperaio, rapportinoGiaOggi, uploadingFoto, fotoPronte]);

  useEffect(() => {
    if (!companyId || !user?.id || !orderId) return;
    let attivo = true;
    void Promise.resolve().then(() => get<FotoLocali>(chiaveBozza, fotoBozze))
      .then(foto => { if (attivo && foto) setFotoLocali(foto); })
      .catch(() => { /* Un allegato locale mancante resta verificabile prima dell'invio. */ })
      .finally(() => { if (attivo) setFotoPronte(true); });
    return () => { attivo = false; };
  }, [chiaveBozza, companyId, orderId, user?.id]);

  useEffect(() => {
    if ((!ripresaDecisa && !daRifare) || !Object.keys(fotoLocali).length) return;
    setFotoUrls(prima => [...new Set([...prima, ...Object.keys(fotoLocali)])]);
  }, [fotoLocali, ripresaDecisa, daRifare]);

  // Le foto restano nella bozza del telefono, poi viaggiano nello stesso invio del testo.
  const handleFotoChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    if (!bozza.isCurrent() || !files.length || fotoAlCompleto || bloccoFoto.current || !fotoPronte || !companyId || !orderId) return;
    if (!giornoOk()) { toast.error(msgScadenza); return; }
    bloccoFoto.current = true;
    setUploadingFoto(true);
    try {
      const esito = await preparaFoto(files, {
        giaPresenti: fotoUrls.length,
        onProgresso: (i, n) => setFotoProgresso(t("Preparo le foto {i} di {n}…", { i, n })),
      });
      avvisiPreparazione(esito, undefined, t).forEach(avviso => toast.error(avviso));
      if (esito.pronte.length === 0) return;
      const nuove: FotoLocali = {};
      let illeggibili = 0;
      for (const foto of esito.pronte) {
        const percorso = companyId + "/" + orderId + "/bozza/" + foto.nomeFile;
        // Safari può rifiutare i Blob di un file locale in IndexedDB. Copia i byte
        // prima di liberare il file del selettore e usa i Blob solo per le anteprime.
        const bytes = await foto.blob.arrayBuffer().catch((): null => null);
        if (!bytes?.byteLength) { illeggibili++; continue; }
        nuove[riferimentoAllegatoRapportino(percorso)] = { percorso, bytes, contentType: foto.contentType };
      }
      if (illeggibili) toast.error(t(illeggibili === 1 ? "Una foto non si è aperta. Selezionala di nuovo." : "{n} foto non si sono aperte. Selezionale di nuovo.", { n: illeggibili }));
      if (!Object.keys(nuove).length) return;
      let salvate: FotoLocali = {};
      await update<FotoLocali>(chiaveBozza, prima => {
        salvate = { ...prima, ...nuove };
        return salvate;
      }, fotoBozze);
      setFotoLocali(salvate);
      setFotoUrls(prima => [...new Set([...prima, ...Object.keys(salvate)])]);
    } catch {
      toast.error(t("Non riesco a salvare le foto sul telefono. Riprova."));
    } finally {
      input.value = "";
      bloccoFoto.current = false;
      setUploadingFoto(false);
      setFotoProgresso(null);
    }
  };

  const togliFoto = async (url: string) => {
    if (bloccoFoto.current || !bozza.isCurrent()) return;
    bloccoFoto.current = true;
    setUploadingFoto(true);
    try {
      if (fotoLocali[url]) {
        let salvate: FotoLocali = {};
        await update<FotoLocali>(chiaveBozza, prima => {
          salvate = { ...prima };
          delete salvate[url];
          return salvate;
        }, fotoBozze);
        setFotoLocali(salvate);
      }
      setFotoUrls(prima => prima.filter(foto => foto !== url));
      setFotoFase(({ [url]: _, ...resto }) => resto);
    } catch {
      toast.error(t("Non riesco a rimuovere la foto. Riprova."));
    } finally {
      bloccoFoto.current = false;
      setUploadingFoto(false);
    }
  };

  const correggiInvio = async (voce: SyncItem<RapportoInCoda>) => {
    if (!online || !fotoPronte || bloccoFoto.current || voce.status !== "failed" || !voce.payload.bozzaCompilata) return;
    bloccoFoto.current = true;
    setVerificaCoda(true);
    try {
      if (await rapportoGiaRicevuto(voce.payload, await syncOperationId(voce))) {
        await syncQueue.retryFailed(i => i.id === voce.id);
        await syncQueue.processQueue();
        toast.info(t("L’ufficio aveva già ricevuto questo rapportino."));
        return;
      }
      const b = bozza.hasSavedDraft ? bozza.draft : { ...bozza.draft, ...voce.payload.bozzaCompilata };
      const indirizzi = new Set(b.fotoUrls);
      const salvate = bozza.hasSavedDraft ? await get<FotoLocali>(chiaveBozza, fotoBozze) ?? {} : {};
      const foto = Object.fromEntries(Object.entries(salvate).filter(([url]) => indirizzi.has(url)));
      for (const allegato of voce.payload.allegati) {
        const url = riferimentoAllegatoRapportino(allegato.percorso);
        if (indirizzi.has(url) && !foto[url]) foto[url] = allegato;
      }
      await set(chiaveBozza, foto, fotoBozze);
      setFotoLocali(foto);
      bozzaAttivata.current = true;
      setModificaCoda(voce);
      applicaBozza(b);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("Non riesco a riaprire i dati dell’invio."));
    } finally {
      bloccoFoto.current = false;
      setVerificaCoda(false);
    }
  };

  // ── Salvataggio ──────────────────────────────────────────────────────
  const straordinarioDaInviare = parti.straordinario || daRifare ? oreStraordinario : 0;
  const oreDaInviare = () => confermaCliente || oreNonMie ? 0 : validateRapportinoHours(
    oreLavorate, straordinarioDaInviare, registraSquadra ? presenzeSel : {},
  );
  let erroreOre: string | null = null;
  if (controllaOre) {
    try {
      oreDaInviare();
    } catch (err) {
      // I messaggi di validateRapportinoHours sono frasi fisse: si traducono qui.
      erroreOre = err instanceof Error ? t(err.message) : t("Verifica le ore lavorate.");
    }
  }

  const { mutate: salva, isPending: saving } = useMutation({
    // Anche senza rete questa mutazione deve scrivere subito su IndexedDB.
    networkMode: "always",
    mutationFn: async () => {
      if (!(daRifare ? reportAuthorization.edit : reportAuthorization.create) || !reportAuthorization.send) throw new Error(t("Non puoi inviare questo rapportino. La bozza resta sul dispositivo."));
      if (lavoro_completato && !online) throw new Error(t("Torna online per inviare il collaudo firmato."));
      if (inCoda && !modificaCoda) throw new Error(t("Il rapportino è già in coda."));
      if (bloccoFoto.current) throw new Error(t("Attendi che le foto siano pronte."));
      if (verificaInCorso || verificaFallita || !ruoloCampo) throw new Error(t("Attendi la verifica del cantiere e dei rapporti già inviati, oppure riprova."));
      if (clienteNonConsentito) throw new Error(t("Il collaudo col cliente lo fa il capocantiere. Puoi inviare il tuo rapportino."));
      if (!lavoro_completato && flusso.soloTimbratura && !daRifare) throw new Error(t("Il giornaliero lo invia il responsabile: tu registra entrata e uscita. Puoi aggiungere foto dal cantiere."));
      if (lavoro_completato && !descrizione.trim()) throw new Error(t("Descrivi i lavori che il cliente deve confermare prima di raccogliere la firma."));
      if (lavoro_completato && (!firmaCliente || !firmaClienteNome.trim())) throw new Error(t("Per il collaudo servono nome e cognome del cliente e la sua firma."));
      if (campiMancanti.length > 0) throw new Error(t("Compila: {campi}", { campi: campiMancanti.join(", ") }));
      // L'azienda può pretendere che chi dice di aver lavorato su una lavorazione dica anche quanto.
      // Non è il caso normale: di suo resta facoltativo, c'è chi segna una volta a settimana.
      if (!confermaCliente && parti.avanzamento) {
        if (verificaLavorazioni && Object.keys(fasiDichiarate).length &&
            (erroreFasi || caricaFasi || quantitaSottofasi.isLoading || quantitaSottofasi.isError)) {
          throw new Error(t("Ricarica le lavorazioni prima di salvare le fasi selezionate."));
        }
        const senzaQuanto = avanzamentoMancante(configAvanzamento,
          Object.keys(fasiDichiarate).map(id => ({
            id, nome: fasiCommessa.find(f => f.id === id)?.name ?? id,
            vociIds: (sottofasiDi.get(id) ?? []).map(v => v.id),
          })),
          { fatte: sottofasiSpunte, avanzate: sottofasiAvanzate });
        if (senzaQuanto.length > 0) {
          throw new Error(t("Dichiara quanto hai fatto di: {fasi}", { fasi: senzaQuanto.join(", ") }));
        }
      }
      if (!confermaCliente && parti.materiali) {
        const manca = mancantiMateriali(materialiSel, configMateriali, campiDiRigaMateriale, Object.keys(fasiDichiarate));
        if (manca.length > 0) throw new Error(t("Materiali: manca {campi}", { campi: manca.map(m => {
          if (m.motivo === "quantita") return t("la quantità di {nome}", { nome: m.nome });
          if (m.motivo === "fase") return t("la fase di {nome}", { nome: m.nome });
          if (m.motivo === "unita") return t("l’unità di {nome}", { nome: m.nome });
          if (m.motivo === "unita_non_ammessa") return t("un’unità ammessa per {nome}", { nome: m.nome });
          return t("{campo} di {nome}", { campo: m.etichetta ?? "", nome: m.nome });
        }).join(", ") }));
      }
      if (reso.inErrore) throw new Error(t("Materiale da riportare: controlla la quantità di {nome}.", { nome: reso.inErrore.nome }));
      controllaGiorno();
      if (!companyId || !orderId || !user?.id) throw new Error(t("Sessione non pronta, ricarica la pagina"));

      const operationId = modificaCoda ? await syncOperationId(modificaCoda)
        : lavoro_completato ? (idCollaudo.current ??= crypto.randomUUID()) : crypto.randomUUID();
      const idFirma = modificaCoda ? crypto.randomUUID() : operationId;
      const quando = new Date().toISOString();
      const arrivoDaSalvare = !lavoro_completato && (parti.mezzi || daRifare) ? campoArrivo(arrivo) : [];
      const materialiPayload = confermaCliente || !parti.materiali ? [] : buildRapportinoMaterials(materialiSel, Object.keys(fasiDichiarate), campiDiRigaMateriale);
      const orePayload = oreDaInviare();
      const locali = fotoPronte ? fotoLocali
        : await Promise.resolve().then(() => get<FotoLocali>(chiaveBozza, fotoBozze)).catch((): undefined => undefined) ?? {};
      const fotoAllegate = parti.foto || daRifare ? [...new Set([...fotoUrls, ...Object.keys(locali)])] : [];
      const allegati: AllegatoRapportino[] = [];
      const fotoPrecedenti = new Set(rapportinoGiaOggi?.foto_urls ?? []);
      for (const url of fotoAllegate) {
        const locale = locali[url];
        if (locale) allegati.push(locale);
        else if (url.startsWith(riferimentoAllegatoRapportino(companyId + "/" + orderId + "/bozza/")) && !fotoPrecedenti.has(url)) {
          throw new Error(t("Una foto della bozza manca sul telefono. Rimuovila o aggiungila di nuovo."));
        }
      }
      const aggiungiFirma = (dataUrl: string | null, autore: "operaio" | "cliente") => {
        if (!dataUrl) return;
        const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), carattere => carattere.charCodeAt(0)).buffer;
        const percorso = companyId + "/" + orderId + "/firme/" + idFirma + "_" + autore + ".png";
        allegati.push({ percorso, bytes, contentType: "image/png" });
        return riferimentoAllegatoRapportino(percorso);
      };
      const firmaOperaioUrl = aggiungiFirma(firmaOperaio, "operaio");
      const firmaClienteUrl = lavoro_completato ? aggiungiFirma(firmaCliente, "cliente") : undefined;

      const fasiLavorate = confermaCliente || !parti.fasi ? [] : costruisciFasiLavorate({
        dichiarate: fasiDichiarate,
        nomi: {
          ...Object.fromEntries(fasiPerCampi.map(f => [f.id, f.nome])),
          ...Object.fromEntries(fasiCommessa.map(f => [f.id, f.name])),
        },
        fotoUrls: fotoAllegate,
        fotoFase,
        base: fasiLavorateDelRapportino(fasiDichiarate, sottofasiDi, sottofasiSpunte, sottofasiLavorate, sottofasiAvanzate),
      });
      for (const fase of fasiLavorate) {
        for (const voce of fase.sottofasi_avanzate ?? []) {
          const nome = sottofasiDi.get(fase.phase_id)?.find(s=>s.id===voce.id)?.name;
          const unita = quantitaSottofasi.data?.get(voce.id)?.unita;
          if (nome && unita && voce.quantita) Object.assign(voce,{nome,unita});
        }
      }
      const progressDaInviare = confermaCliente || !(parti.avanzamento || daRifare) ? 0 : percentuale;
      if (!confermaCliente && progressPermissions.guardRequired) {
        assertReportProgressPermissions({ phases: fasiLavorate, orderPercentage: progressDaInviare,
          phasesWithChildren: new Set([...sottofasiDi].filter(([, children]) => children.length > 0).map(([id]) => id)),
          phaseAllowed: puoAggiornareFase, orderAllowed: puoAggiornareOrdine,
          previous: daRifare && rapportinoGiaOggi ? { phases: rapportinoGiaOggi.fasi_lavorate ?? [], orderPercentage: Number(rapportinoGiaOggi.percentuale_avanzamento ?? 0) } : undefined });
      }
      const puoScriverePresenze = !confermaCliente && registraSquadra;
      const presenzeDaInviare = puoScriverePresenze ? presenzeRapportino(squadra, presenzeSel) : [];
      const campiPrecedenti = daRifare ? leggiValori(rapportinoGiaOggi?.campi_extra) : [];
      const campiExtra = [...componiValori(campiModulo, campiValori, campiPrecedenti, fasiPerCampi), ...arrivoDaSalvare];
      const correzione = daRifare && rapportinoGiaOggi
        ? { id: rapportinoGiaOggi.id, versione: rapportinoGiaOggi.updated_at ?? null } : undefined;
      const presenzeCorrette = daRifare && puoScriverePresenze
        ? correggiPresenzeRapportino(rapportinoGiaOggi?.presenze, squadra, presenzeSel, presenzeModificate) : undefined;
      const righeMezzi = !parti.mezzi || confermaCliente ? [] : righeDaSalvare(mezziSel, moduloCantiere.rilevazioni_mezzi, workDay < shiftWorkDay(campoWorkDay(), -1));
      const payload: RapportoInCoda = {
        company_id: companyId,
        user_id: user.id,
        order_id: orderId,
        giorno: workDay,
        roleType: isSubappaltatore ? "subcontractor" : "employee",
        correzione,
        campi: {
          ...(campiExtra.length > 0 || campiPrecedenti.length > 0 || leggiArrivo(rapportinoGiaOggi?.campi_extra).length ? { campi_extra: campiExtra as unknown as Json } : {}),
          ore_lavorate: orePayload,
          ore_straordinario: !confermaCliente && !oreNonMie && straordinarioDaInviare > 0 ? straordinarioDaInviare : 0,
          descrizione_lavori: descrizione || null,
          foto_urls: fotoAllegate,
          lavoro_completato,
          percentuale_avanzamento: progressDaInviare,
          gps_lat: lat || null,
          gps_lng: lng || null,
          gps_accuracy: accuracy || null,
          meteo: meteo || null,
          ...(parti.fasi && (daRifare || fasiLavorate.length > 0) ? { fasi_lavorate: fasiLavorate } : {}),
          ...(presenzeCorrette ? { presenze: presenzeCorrette } : !daRifare && presenzeDaInviare.length ? { presenze: presenzeDaInviare } : {}),
          ...(parti.materiali && (daRifare || materialiPayload.length > 0) ? { materiali_usati: materialiPayload } : {}),
          ...(firmaOperaioUrl ? { firma_operaio_url: firmaOperaioUrl } : {}),
          ...(firmaClienteUrl ? { firma_cliente_url: firmaClienteUrl, firma_cliente_nome: firmaClienteNome.trim(), firma_cliente_at: quando } : {}),
        },
        allegati,
        // Il reso ha il suo invio: se il rapportino si corregge dalla coda non va riportato una seconda volta.
        bozzaCompilata: lavoro_completato ? undefined : { ...bozzaCorrente, fotoUrls: fotoAllegate, resoSel: {} },
        uscita: modificaCoda?.payload.uscita ?? (chiudeGiornata ? rigaTimbratura({
          companyId, userId: user.id, tipo: "uscita", orderId, quando,
          lat: lat || null, lng: lng || null, accuracy: accuracy ? Math.round(accuracy) : null,
        }) : undefined),
        mezzi: righeMezzi as unknown as Json[],
      };
      if (lavoro_completato) return { esito: await inviaRapportoInCoda(payload, operationId) };
      if (modificaCoda) {
        if (!await syncQueue.riaccodaFallito(modificaCoda, payload)) {
          throw new Error(t("L’invio è cambiato su un’altra scheda. Le tue modifiche restano nella bozza."));
        }
        void syncQueue.processQueue().catch(() => {});
      } else {
        await syncQueue.enqueue<RapportoInCoda>({ type: "rapportino", dedupKey: chiaveBozza, operationId, payload });
      }
      // Dopo il rapportino, che è già al sicuro: se questo non si salva, lo si dice senza perdere la giornata.
      const resoPerso = () => { toast.error(t("Il rapportino è salvato, ma il materiale da riportare no. Avvisa l’ufficio.")); };
      if (reso.righe.length < Object.keys(resoSel).length) resoPerso(); // scelto in bozza, ma non risulta più in cantiere
      if (reso.righe.length) {
        await accodaReso({ company_id: companyId, user_id: user.id, order_id: orderId, nomeCantiere: "", righe: reso.righe,
          note: `Dal rapportino del ${workDay.split("-").reverse().join("/")}` })
          .catch(resoPerso);
      }
      return { esito: undefined };
    },
    onSuccess: ({ esito }) => {
      bozzaAccodata.current = true;
      bozzaAttivata.current = false;
      if (bozza.clearDraft()) void Promise.resolve().then(() => del(chiaveBozza, fotoBozze)).catch(() => {});
      navigator.vibrate?.([10, 50, 10]);
      if (!esito) {
        // Sempre, non solo da offline: col campo debole il telefono si crede online e prima taceva.
        toast.success(t(testoRapportinoAccodato(online)), { id: TOAST_INVIO_RAPPORTINO });
      } else {
        toast.success(t("Collaudo inviato"));
        if (esito.id && esito.pdf && orderId) void notifyRapportinoPdf(esito.id, orderId, queryClient);
        void refreshCommessaCampoQueries(queryClient, orderId, companyId);
        if (esito.chiudeGiornata) void refreshCampoTimeQueries(queryClient);
        void queryClient.invalidateQueries({ queryKey: ["campo-rapportini-da-compilare"] });
        void queryClient.invalidateQueries({ queryKey: ["campo-rapportini-sospesi"] });
        void queryClient.invalidateQueries({ queryKey: ["mezzi"] });
      }
      navigate("/campo/lavoro/" + orderId + "?tab=" + (lavoro_completato ? "collaudo" : "rapportini"));
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error && error.message ? error.message : t("Errore nel salvataggio. Riprova."));
    },
  });

  // Fine lavori: firma cliente + nome obbligatori per inviare
  const firmeMancanti = lavoro_completato && (!firmaCliente || !firmaClienteNome.trim());
  const isUltimoStep = step >= totalSteps;

  const cambiaPassaggio = (passaggio: number) => {
    setStep(passaggio);
    requestAnimationFrame(() => inizioRapportino.current?.scrollIntoView?.({ block: "start" }));
  };

  const tornaAScrivere = () => {
    setVoceAperta(false);
    requestAnimationFrame(() => campoDescrizione.current?.scrollIntoView?.({ block: "nearest" }));
  };

  const goNext = () => {
    if (!bozza.isCurrent() || vocaleVisibile || verificaInCorso || verificaFallita || clienteNonConsentito) return;
    if (!giornoOk()) { toast.error(msgScadenza); return; }
    // Quelli per fase stanno più avanti, per chi ha due passi: si chiedono all'invio.
    const mancaOra = isUltimoStep ? campiMancanti : step === 1 ? mancantiRapportino : [];
    if (mancaOra.length > 0) { setErroriCampi(true); toast.error(t("Compila: {campi}", { campi: mancaOra.join(", ") })); return; }
    if (step < totalSteps) {
      cambiaPassaggio(step + 1);
      return;
    }
    if ((lavoro_completato && !online) || bloccoFoto.current || (inCoda && !modificaCoda)) return;
    try {
      oreDaInviare();
    } catch {
      setControllaOre(true);
      campoOre.current?.focus({ preventScroll: true });
      campoOre.current?.scrollIntoView?.({ block: "center" });
      return;
    }
    salva();
  };

  // Dati "sudati" nel form: uscire per sbaglio (freccia indietro col pollice)
  // non deve buttare via la giornata scritta senza nemmeno chiedere.
  const datiInseriti =
    avanzamentoModificato.current || descrizione.trim().length > 0 || (!confermaCliente && (oreLavorate !== "" || oreStraordinario > 0)) ||
    fotoUrls.length > 0 || arrivo.length > 0 || Object.keys(campiValori).length > 0 ||
    Object.keys(fasiDichiarate).length > 0 ||
    Object.keys(presenzeSel).length > 0 || Object.keys(presenzeModificate).length > 0 ||
    Object.keys(materialiSel).length > 0 || Object.keys(resoSel).length > 0 || Object.keys(mezziSel).length > 0 ||
    !!firmaOperaio || !!firmaCliente || firmaClienteNome.trim().length > 0;

  // Conferme nella finestra dell'app, non in quella del browser (collaudo 23/11: sul telefono la finestrella
  // nativa è diversa da tutto il resto e in alcuni contenitori si chiude da sola). Senza il provider ricade su
  // window.confirm (useConfirm), quindi l'uscita resta comunque protetta.
  const conferma = useConfirm();
  const goBack = async () => {
    if (saving || uploadingFoto) return;
    if (vocaleVisibile) { tornaAScrivere(); return; }
    if (step === 1) {
      if (datiInseriti && !(await conferma(bozza.saveError
        ? { title: t("Uscire senza bozza salvata?"), description: t("La bozza non è stata salvata sul telefono: uscendo potresti perdere quello che hai scritto."), confirmLabel: t("Esci lo stesso"), cancelLabel: t("Resta"), variant: "destructive" }
        : { title: t("Uscire dal rapportino?"), description: t("La bozza e le foto restano sul telefono e le ritrovi quando torni. Le firme vanno raccolte di nuovo."), confirmLabel: t("Esci"), cancelLabel: t("Resta") }))) {
        return;
      }
      navigate(`/campo/lavoro/${orderId}`);
      return;
    }
    if (step === 3) {
      // Tornando indietro il canvas si smonta: azzera la firma cliente per
      // evitare uno stato "firmato" con pad visivamente vuoto al rientro.
      setFirmaCliente(null);
    }
    if (step === 2) setFirmaOperaio(null);
    cambiaPassaggio(step - 1);
  };

  // Blocchi riusati: nel passo 2 per chi gestisce il cantiere, dentro «Altro da segnalare» per
  // l'operaio con un capo (che racconta solo la sua giornata).
  const bloccoAvanzamento = (
    <>
            {/* Avanzamento generale SOLO senza fasi: con le fasi la % commessa
                è derivata dal DB, chiederla di nuovo qui confonde. */}
            {fasiCommessa.length === 0 && puoAggiornareOrdine && (
              <div className="rounded-2xl border bg-background p-4 shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm text-muted-foreground">{t("Avanzamento lavori")}</p>
                  <span className="text-primary font-bold">{percentuale}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={percentuale}
                  onChange={e => {
                    avanzamentoModificato.current = true;
                    setPercentuale(Number(e.target.value));
                  }}
                  className="w-full accent-primary"
                />
                <div className="flex justify-between text-xs text-muted-foreground mt-1">
                  <span>0%</span>
                  <span>50%</span>
                  <span>100%</span>
                </div>
              </div>
            )}

    </>
  );
  const bloccoSquadra = (
    <>
            {/* ── Squadra del giorno: il capocantiere per tutto il cantiere,
                il caposquadra per la sua squadra ── */}
            {faSquadra && squadra.length > 0 && (() => {
              // Come lavora l'azienda: con «le ore dalle timbrature» le ore partono da
              // quelle timbrate; con l'avviso acceso si vede il confronto anche se le
              // ore le scrive il capo.
              const dalleTimbrature = regole.oreDalle === "timbrature";
              const mostraTimbrate = dalleTimbrature || regole.avvisoScostamentoMinuti != null;
              const timbratiDaSelezionare = squadra.filter(m =>
                !giaCoperto(m) && !(m.key in presenzeSel) && (m.ore_timbrate ?? 0) > 0 && !m.timbratura_aperta);
              // Scelta rapida (24/11/2026): tutta la squadra con un tocco, poi le ore uguali per tutti con un altro.
              const liberi = squadra.filter(m => !giaCoperto(m));
              const tuttiScelti = liberi.length > 0 && liberi.every(m => m.key in presenzeSel);
              return (
              <div className="rounded-2xl border bg-background p-4 shadow-sm">
                <p className="text-sm font-semibold text-foreground">{t(workDay === today ? "Chi ha lavorato oggi?" : "Chi ha lavorato in questa giornata?")}</p>
                <p className="mb-3 text-xs text-muted-foreground">
                  {t(dalleTimbrature
                    ? "Le ore sono quelle timbrate in cantiere: controllale e correggile se serve. Chi non ha timbrato lo aggiungi tu, con le sue ore."
                    : isCapocantiere
                      ? "Tocca chi era in cantiere e scrivi le sue ore. Chi ha già mandato il suo rapportino non va segnato di nuovo."
                      : "Tocca chi della tua squadra era in cantiere e scrivi le sue ore. Chi ha già mandato il suo rapportino non va segnato di nuovo.")}
                </p>
                {liberi.length > 1 && (
                  <button
                    type="button"
                    aria-pressed={tuttiScelti}
                    onClick={() => {
                      segnaPresenzeModificate(liberi.map(m => m.key));
                      setPresenzeSel(prev => {
                        if (tuttiScelti) return Object.fromEntries(Object.entries(prev).filter(([k]) => !liberi.some(m => m.key === k)));
                        const next = { ...prev };
                        for (const m of liberi) if (!(m.key in next)) next[m.key] = dalleTimbrature ? proponiOre(m.ore_timbrate, m.timbratura_aperta) : (oreLavorate === "" ? "" : oreLavorate);
                        return next;
                      });
                    }}
                    className={`mb-3 me-2 min-h-11 rounded-full px-4 text-sm font-semibold ${tuttiScelti ? "border border-border bg-muted text-foreground" : "bg-primary text-primary-foreground"}`}
                  >
                    {tuttiScelti ? t("Togli tutti") : t("Tutta la squadra ({n})", { n: liberi.length })}
                  </button>
                )}
                {dalleTimbrature && timbratiDaSelezionare.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      segnaPresenzeModificate(timbratiDaSelezionare.map(m => m.key));
                      setPresenzeSel(prev => {
                        const next = { ...prev };
                        for (const m of timbratiDaSelezionare) next[m.key] = proponiOre(m.ore_timbrate, m.timbratura_aperta);
                        return next;
                      });
                    }}
                    className="mb-3 min-h-11 rounded-full border border-primary px-4 text-sm font-semibold text-primary"
                  >
                    {t("Seleziona chi ha timbrato ({n})", { n: timbratiDaSelezionare.length })}
                  </button>
                )}
                {/* 20 persone e più (24/11/2026): si cerca per nome; le scelte restano sempre in vista. */}
                {squadra.length > 12 && (
                  <label className="mb-3 flex min-h-11 items-center gap-2 rounded-full border bg-background px-4">
                    <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <input type="search" value={cercaPersona} onChange={e => setCercaPersona(e.target.value)}
                      placeholder={t("Cerca tra le {n} persone", { n: squadra.length })} aria-label={t("Cerca una persona")}
                      className="min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm" />
                  </label>
                )}
                <div className="space-y-3">
                  {/* Collaudo 23/11: le persone senza squadra erano disegnate subito sotto «DITTA», senza titolo,
                      e sembravano ditte. Prima le persone («Persone»), poi squadre e ditte, ognuna col suo titolo. */}
                  {(() => {
                    const gruppi = [...new Set(squadra.map(m => m.squadra ?? ""))]
                      .sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a === "Ditta" ? 1 : b === "Ditta" ? -1 : a.localeCompare(b)));
                    return gruppi.map(gruppo => ({ gruppo, titolo: gruppo === "" ? (gruppi.length > 1 ? t("Persone") : "") : gruppo === "Ditta" ? t("Ditte") : gruppo }));
                  })().map(({ gruppo, titolo }) => (
                    <div key={gruppo || "da-soli"}>
                      {(() => {
                        // Ogni squadra o ditta col suo «Tutti»: con tre squadre in cantiere si segna la propria con un tocco.
                        const delGruppo = squadra.filter(m => (m.squadra ?? "") === gruppo && !giaCoperto(m));
                        const tuttiDelGruppo = delGruppo.length > 0 && delGruppo.every(m => m.key in presenzeSel);
                        return (titolo || delGruppo.length > 1) && (
                          <div className="mb-1.5 flex min-h-9 items-center justify-between gap-2">
                            <p className="min-w-0 truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titolo}</p>
                            {delGruppo.length > 1 && squadra.some(m => (m.squadra ?? "") !== gruppo) && (
                              <button type="button" aria-pressed={tuttiDelGruppo}
                                aria-label={tuttiDelGruppo ? t("Togli tutti: {gruppo}", { gruppo: titolo || t("Persone") }) : t("Segna tutti: {gruppo}", { gruppo: titolo || t("Persone") })}
                                onClick={() => {
                                  segnaPresenzeModificate(delGruppo.map(m => m.key));
                                  setPresenzeSel(prev => {
                                    if (tuttiDelGruppo) return Object.fromEntries(Object.entries(prev).filter(([k]) => !delGruppo.some(m => m.key === k)));
                                    const next = { ...prev };
                                    for (const m of delGruppo) if (!(m.key in next)) next[m.key] = dalleTimbrature ? proponiOre(m.ore_timbrate, m.timbratura_aperta) : (oreLavorate === "" ? "" : oreLavorate);
                                    return next;
                                  });
                                }}
                                className="min-h-9 shrink-0 rounded-full border px-3 text-xs font-semibold text-primary">
                                {tuttiDelGruppo ? t("Togli tutti") : t("Tutti ({n})", { n: delGruppo.length })}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                      <div className="flex flex-wrap gap-2">
                        {squadra.filter(m => (m.squadra ?? "") === gruppo && (!cercaPersona.trim() || m.key in presenzeSel || corrisponde(m.nome, cercaPersona))).map(m => {
                          const selected = m.key in presenzeSel;
                          const coperto = giaCoperto(m);
                          if (coperto) {
                            return (
                              <span key={m.key} className="min-h-11 rounded-full border border-dashed px-3 py-2 text-sm text-muted-foreground">
                                {m.nome} · {t(coperto === "suo" ? "ha mandato il suo" : "già registrato da un collega")}
                              </span>
                            );
                          }
                          // cosa dicono le timbrature di questa persona (le ditte non timbrano)
                          const nota = !mostraTimbrate || m.subappaltatore_id ? null
                            : m.timbratura_aperta ? t("ancora dentro")
                            : (m.ore_timbrate ?? 0) > 0 ? t("timbrate {ore}", { ore: oreInTesto(m.ore_timbrate!) })
                            : t("non ha timbrato");
                          return (
                            <button
                              key={m.key}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => togglePresenza(m)}
                              className={`min-h-11 rounded-full border px-3 py-2 text-sm transition-colors ${
                                selected
                                  ? "border-primary bg-primary/10 font-semibold text-primary"
                                  : "border-border bg-muted text-muted-foreground"
                              }`}
                            >
                              {selected && <Check className="me-1 inline size-3.5 align-[-2px]" aria-hidden="true" />}
                              {m.sono_io ? t("{nome} (tu)", { nome: m.nome }) : m.nome}
                              {nota && <span className="ml-1.5 text-xs font-normal opacity-80">· {nota}</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                {Object.keys(presenzeSel).length > 0 && (
                  <p role="status" className="mt-3 rounded-lg bg-primary/5 p-3 text-xs text-muted-foreground">
                    {t("Il costo della squadra usa queste presenze. Se hai lavorato anche tu, seleziona anche il tuo nome.")}
                  </p>
                )}
                {Object.keys(presenzeSel).length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">{t("Stesse ore per tutti:")}</span>
                    {[4, 6, 8, 9, 10].map(h => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => {
                          const chiavi = squadra.filter(m => m.key in presenzeSel).map(m => m.key);
                          segnaPresenzeModificate(chiavi);
                          setPresenzeSel(prev => ({ ...prev, ...Object.fromEntries(chiavi.map(k => [k, h])) }));
                        }}
                        aria-pressed={squadra.filter(m => m.key in presenzeSel).every(m => presenzeSel[m.key] === h)}
                        className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${squadra.filter(m => m.key in presenzeSel).every(m => presenzeSel[m.key] === h) ? "border-primary bg-primary text-primary-foreground" : "border-border bg-muted"}`}
                      >
                        {h} h
                      </button>
                    ))}
                  </div>
                )}
                {(() => {
                  const scelti = squadra.filter(m => m.key in presenzeSel);
                  const righe = (<>
                {scelti.map(m => {
                  const diff = scostamento(presenzeSel[m.key], m.ore_timbrate, regole.avvisoScostamentoMinuti);
                  return (
                  <div key={m.key} className="mt-3 rounded-xl border border-border bg-muted/40 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="min-w-0 truncate text-sm font-medium text-foreground">
                        {m.nome}
                        {m.subappaltatore_id && (
                          <span className="ml-1 text-xs text-muted-foreground">{t("(subappaltatore)")}</span>
                        )}
                      </p>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <input
                          type="number"
                          min={0.1}
                          max={24}
                          step={0.1}
                          inputMode="decimal"
                          value={presenzeSel[m.key]}
                          onChange={e => {
                            segnaPresenzeModificate([m.key]);
                            const ore = e.target.value === "" ? "" : Number(e.target.value);
                            setPresenzeSel(prev => ({ ...prev, [m.key]: ore }));
                          }}
                          className="h-11 w-16 rounded-lg border border-border bg-background px-2 py-1.5 text-right text-base"
                          aria-label={t("Ore di {nome}", { nome: m.nome })}
                        />
                        <span className="text-xs text-muted-foreground">{t("ore")}</span>
                      </div>
                    </div>
                    {mostraTimbrate && !m.subappaltatore_id && (
                      <p className={`mt-1.5 text-xs ${diff?.fuori ? "font-medium text-amber-700" : "text-muted-foreground"}`}>
                        {m.timbratura_aperta
                          ? t("Non ha ancora timbrato l’uscita: scrivi tu le ore.")
                          : (m.ore_timbrate ?? 0) > 0
                            ? diff?.fuori
                              ? t(diff.minuti > 0 ? "Ha timbrato {timbrate}: hai scritto più di {scarto}." : "Ha timbrato {timbrate}: hai scritto meno di {scarto}.", { timbrate: oreInTesto(m.ore_timbrate!), scarto: oreInTesto(Math.abs(diff.minuti) / 60) })
                              : t("Ha timbrato {timbrate}.", { timbrate: oreInTesto(m.ore_timbrate!) })
                            : t("Non ha timbrato: scrivi tu le ore.")}
                      </p>
                    )}
                  </div>
                  );
                })}
                  </>);
                  // Con tante persone (20 operai) le righe una per una si chiudono: le ore le dà «Stesse ore per tutti»,
                  // qui si corregge solo chi ha fatto diverso. Chi è ancora senza ore la apre da sola.
                  if (scelti.length <= 6) return righe;
                  const senzaOre = scelti.filter(m => presenzeSel[m.key] === "").length;
                  return (
                    <details open={senzaOre > 0 && senzaOre < scelti.length} className="mt-3 rounded-xl border px-3 [&[open]]:pb-3">
                      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">
                        {t("Ore di ognuno ({n})", { n: scelti.length })}
                        {senzaOre > 0 && <span className="ms-2 text-xs font-semibold text-amber-700">{t("{n} senza ore", { n: senzaOre })}</span>}
                      </summary>
                      {righe}
                    </details>
                  );
                })()}
              </div>
              );
            })()}

    </>
  );
  // Cantieri grandi (200 fasi): in vista solo le probabili, le altre si cercano (lib/campo/sceltaRapida).
  const sceltaFasi = fasiInVista(fasiDichiarabili, new Set(Object.keys(fasiDichiarate)), cercaFase);
  const bloccoFasi = (
    <>
            {/* ── Fasi lavorate (solo se la commessa ha fasi non completate) ── */}
            {fasiDichiarabili.length > 0 && (
              <div className="rounded-2xl border bg-background p-4 shadow-sm">
                <p className="text-sm font-semibold text-foreground">{t(workDay === today ? "Su cosa hai lavorato oggi?" : "Su cosa hai lavorato in questa giornata?")}</p>
                {faseProgrammata && (
                  <div className="my-2 flex items-center justify-between gap-2 rounded-xl bg-orange-50 px-3 py-2 text-xs text-orange-900 ring-1 ring-orange-200">
                    <span>{t("Dal programma: {fase}", { fase: fasiDichiarabili.find(f => f.id === faseProgrammata)?.name ?? "" })}</span>
                    <button type="button" className="rounded-full bg-orange-500 px-3 py-1 font-semibold text-white"
                      onClick={() => setFasiDichiarate(p => ({ ...p, [faseProgrammata]: progressPermissions.defaultPercentage(faseProgrammata, fasiDichiarabili.find(f => f.id === faseProgrammata)!.percentuale) }))}>
                      {t("Segna")}
                    </button>
                  </div>
                )}
                <p className="mb-3 text-xs text-muted-foreground">
                  {t(!ruoloCampo
                    ? "Ruolo Campo non ancora verificato. Puoi indicare le fasi lavorate; la modifica delle percentuali resta disabilitata."
                    : fasiDichiarabili.some(f => puoAggiornareFase(f.id))
                    ? "Tocca le fasi e indica l'avanzamento raggiunto (facoltativo)"
                    : "Tocca le fasi su cui hai lavorato: servono ad attribuire le tue ore. L'avanzamento lo dichiara il capocantiere.")}
                </p>
                {fasiDichiarabili.length > MAX_FASI_IN_VISTA && (
                  <label className="mb-3 flex min-h-11 items-center gap-2 rounded-full border bg-background px-4">
                    <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <input type="search" value={cercaFase} onChange={e => setCercaFase(e.target.value)}
                      placeholder={t("Cerca tra le {n} fasi", { n: fasiDichiarabili.length })} aria-label={t("Cerca una fase")}
                      className="min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm" />
                  </label>
                )}
                {/* Una colonna di fasi, come il verbale SAL e l'elenco delle lavorazioni: nome a sinistra, a che punto è
                    a destra. Le pastiglie a capo erano un muro: con venti fasi non si trovava più niente. */}
                <ul className="divide-y overflow-hidden rounded-xl border bg-background">
                  {sceltaFasi.inVista.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">{t("Nessuna fase con questo nome.")}</li>}
                  {sceltaFasi.inVista.map(fase => {
                    const selected = fase.id in fasiDichiarate;
                    const punto = selected ? fasiDichiarate[fase.id] : fase.percentuale;
                    return (
                      <li key={fase.id}>
                        <button
                          type="button"
                          aria-pressed={selected}
                          // Il nome della fase è il nome del comando: la percentuale accanto è un contorno,
                          // non fa parte di come si chiama (chi legge con la voce sentirebbe «Posa infissi 0%»).
                          aria-label={fase.name}
                          onClick={() => toggleFase(fase)}
                          className={`flex min-h-12 w-full items-center gap-2 px-3 py-2 text-start text-sm transition-colors ${
                            selected ? "bg-primary/10 font-semibold text-primary" : "text-foreground"
                          }`}
                        >
                          {selected
                            ? <Check className="size-4 shrink-0" aria-hidden="true" />
                            : <span className="size-4 shrink-0 rounded border border-border" aria-hidden="true" />}
                          <span className="min-w-0 flex-1 break-words">{fase.name}</span>
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{punto}%</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {sceltaFasi.altre > 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {cercaFase.trim()
                      ? t("Altre {n}: scrivi qualche lettera in più.", { n: sceltaFasi.altre })
                      : t("Qui ci sono quelle in corso e le prossime. Le altre {n} le trovi cercando.", { n: sceltaFasi.altre })}
                  </p>
                )}

                {verificaLavorazioni && (erroreFasi || quantitaSottofasi.isError) && (
                  <div role="alert" className="text-sm text-destructive">
                    {t("Impossibile leggere le lavorazioni del computo.")}
                    <button type="button" className="ml-2 min-h-11 underline" onClick={() => {
                      if (erroreFasi) void rileggiFasi();
                      if (quantitaSottofasi.isError) void quantitaSottofasi.refetch();
                    }}>{t("Riprova")}</button>
                  </div>
                )}
                {verificaLavorazioni && (caricaFasi || quantitaSottofasi.isLoading) && <p role="status">{t("Caricamento lavorazioni…")}</p>}
                {!erroreFasi && !caricaFasi && quantitaSottofasi.isSuccess && fasiDichiarabili.filter(f => f.id in fasiDichiarate && (puoDichiararePercentuali || puoAggiornareFase(f.id))).map(fase => {
                  const sotto = sottofasiDi.get(fase.id) ?? [];
                  if (sotto.length > 0) {
                    return (
                      <SottofasiRapportino
                        key={fase.id}
                        nomeFase={fase.name}
                        sottofasi={sotto}
                        spunte={sottofasiSpunte}
                        spunteConsentite={puoDichiararePercentuali}
                        onSpunta={(id, spuntata) =>
                          setSottofasiSpunte(prev => (spuntata ? [...new Set([...prev, id])] : prev.filter(x => x !== id)))
                        }
                        lavorate={sottofasiLavorate}
                        onLavorata={(id, si) =>
                          setSottofasiLavorate(prev => (si ? [...new Set([...prev, id])] : prev.filter(x => x !== id)))
                        }
                        quantitaDi={quantitaSottofasi.data}
                        avanzate={sottofasiAvanzate}
                        onAvanzata={!puoAggiornareFase(fase.id) ? undefined : (id, dato) => setSottofasiAvanzate(prev => {
                          const { [id]: _via, ...resto } = prev;
                          return dato ? { ...resto, [id]: dato } : resto;
                        })}
                      />
                    );
                  }
                  return (
                    <div key={fase.id} className="mt-3 rounded-xl border border-border bg-muted/40 p-3">
                      <div className="mb-1 flex items-center justify-between">
                        <p className="min-w-0 truncate text-sm font-medium text-foreground">{fase.name}</p>
                        <span className="shrink-0 text-primary font-bold">{puoAggiornareFase(fase.id) ? fasiDichiarate[fase.id] : fase.percentuale}%</span>
                      </div>
                      <input
                        type="range"
                        disabled={!puoAggiornareFase(fase.id)}
                        // L'avanzamento non scende da qui: chi deve correggerlo lo fa dalle fasi della commessa.
                        min={fase.percentuale}
                        max={100}
                        step={5}
                        value={puoAggiornareFase(fase.id) ? fasiDichiarate[fase.id] : fase.percentuale}
                        onChange={e =>
                          setFasiDichiarate(prev => ({ ...prev, [fase.id]: Number(e.target.value) }))
                        }
                        className="w-full accent-primary"
                      />
                      <div className="mt-2 flex items-center justify-between gap-2">
                        {fase.percentuale > 0 ? (
                          <p className="text-xs text-muted-foreground">
                            {t("Avanzamento attuale: {n}%", { n: fase.percentuale })}
                          </p>
                        ) : <span />}
                        <button
                          type="button"
                          disabled={!puoAggiornareFase(fase.id)}
                          onClick={() =>
                            setFasiDichiarate(prev => ({
                              ...prev,
                              [fase.id]: prev[fase.id] === 100 ? fase.percentuale : 100,
                            }))
                          }
                          className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            fasiDichiarate[fase.id] === 100
                              ? "border-green-500 bg-green-500/10 text-green-600"
                              : "border-border bg-muted text-muted-foreground"
                          }`}
                        >
                          {t(fasiDichiarate[fase.id] === 100 ? "✓ Fase completata" : "Segna completata")}
                        </button>
                      </div>
                    </div>
                  );
                })}

                {sceltaFasePerOgniCosa && fotoUrls.length > 0 && (
                  <div className="mt-3 rounded-xl border border-border bg-muted/40 p-3">
                    <p className="text-sm font-medium text-foreground">{t("Di quale fase sono le foto?")}</p>
                    <p className="mb-2 text-xs text-muted-foreground">{t("Facoltativo: le foto senza scelta restano tra quelle generali del cantiere.")}</p>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {fotoUrls.map((url, i) => (
                        <div key={url}>
                          <AnteprimaFotoCampo foto={anteprimeLocali[url] ?? url} etichetta={t("foto {n}", { n: i + 1 })} className="aspect-square h-auto" />
                          <UniformSelect aria-label={t("Fase della foto {n}", { n: i + 1 })}
                            value={fasiSelezionate.some(f => f.id === fotoFase[url]) ? fotoFase[url] : ""}
                            onChange={e => { const fase = e.target.value; setFotoFase(prev => { const next = { ...prev }; if (fase) next[url] = fase; else delete next[url]; return next; }); }}
                            className="mt-1 h-11 w-full min-w-0 rounded-lg border bg-background px-2 text-base">
                            <option value="">{t("Nessuna fase")}</option>
                            {fasiSelezionate.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                          </UniformSelect>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

    </>
  );
  const bloccoMateriali = (
    <>
            {/* ── Materiali usati oggi (facoltativo) ── */}
            <div className="rounded-2xl border bg-background p-4 shadow-sm">
              <p className="text-sm font-semibold text-foreground">{t(workDay === today ? "Materiali usati oggi" : "Materiali usati nella giornata")}</p>
              <p className="mb-3 text-xs text-muted-foreground">
                {t("Tocca i materiali usati e verifica quantità e unità (facoltativo). La dichiarazione non scarica automaticamente il magazzino.")}
              </p>
              {!materialeLiberoAmmesso && <p className="mb-3 text-xs text-muted-foreground">
                {t(daComputo && dalMagazzino ? "La tua azienda accetta solo i materiali della commessa e quelli consegnati dal magazzino."
                  : dalMagazzino ? "La tua azienda accetta solo i materiali consegnati dal magazzino."
                  : "La tua azienda accetta solo i materiali della commessa.")}
              </p>}
              {articoliLoading && <p role="status" className="text-sm text-muted-foreground">{t("Caricamento materiali…")}</p>}
              {articoliError && <div role="alert" className="mb-3 rounded-xl border border-amber-200 p-3 text-sm">
                {t("Non riesco a caricare gli articoli. I materiali già scelti restano nel rapportino.")}
                <button type="button" className="block min-h-11 text-primary underline" onClick={() => refetchArticoli()}>{t("Riprova materiali")}</button>
              </div>}
              {/* Una colonna, come le fasi: con un computo vero i materiali sono decine, e il muro di
                  pastiglie a capo non si leggeva. Accanto a ogni nome, quanto ne prevede il computo e
                  quanto se n'è già usato nelle altre giornate. */}
              {materialiCommessa.length + materialiConsegnati.length > MAX_FASI_IN_VISTA && (
                <label className="mb-3 flex min-h-11 items-center gap-2 rounded-full border bg-background px-4">
                  <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <input type="search" value={cercaMateriale} onChange={e => setCercaMateriale(e.target.value)}
                    placeholder={t("Cerca fra i {n} materiali", { n: materialiCommessa.length + materialiConsegnati.length })}
                    aria-label={t("Cerca un materiale")}
                    className="min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm" />
                </label>
              )}
              {materialiCommessaInVista.length > 0 && (
                <ul className="divide-y overflow-hidden rounded-xl border bg-background">{materialiCommessaInVista.map(renderMateriale)}</ul>
              )}
              {cercaMateriale.trim() && materialiCommessaInVista.length === 0 && materialiConsegnatiInVista.length === 0 && (
                <p className="text-sm text-muted-foreground">{t("Nessun materiale con questo nome.")}</p>
              )}
              {materialiConsegnatiInVista.length > 0 && <details className="mt-3 rounded-xl border px-3 py-1 [&[open]]:pb-3" open={!!cercaMateriale.trim()}>
                <summary className="cursor-pointer py-2.5 text-sm font-semibold">{t("Dal magazzino al cantiere ({n})", { n: materialiConsegnatiInVista.length })}</summary>
                <p className="mb-3 text-xs text-muted-foreground">{t("Materiali consegnati entro questa giornata. Scegli quelli usati e indica quantità e unità: il rapportino non crea un altro prelievo.")}</p>
                <ul className="divide-y overflow-hidden rounded-xl border bg-background">{materialiConsegnatiInVista.map(renderMateriale)}</ul>
              </details>}
              {delivered.isError && <div role="alert" className="mt-3 rounded-xl border border-amber-200 p-3 text-sm">
                {t("Materiali consegnati non disponibili. Puoi usare gli articoli o aggiungere una voce libera; le scelte già fatte restano salvate nel modulo.")}
                <button type="button" className="block min-h-11 text-primary underline" onClick={() => delivered.refetch()}>{t("Riprova consegne")}</button>
              </div>}
              {articoliDaVerificare.length > 0 && <details className="mt-3 rounded-xl border px-3 py-1 [&[open]]:pb-3">
                <summary className="cursor-pointer py-2.5 text-sm font-semibold">{t("Articoli da verificare ({n})", { n: articoliDaVerificare.length })}</summary>
                <p className="mb-3 text-xs text-muted-foreground">{t("Queste voci non sono classificate. Seleziona solo materiali effettivamente usati; descrivi manodopera e servizi nelle lavorazioni.")}</p>
                <ul className="divide-y overflow-hidden rounded-xl border bg-background">{articoliDaVerificare.map(renderMateriale)}</ul>
              </details>}
              {prestazioniCommessa.length > 0 && <p className="mt-3 text-xs text-muted-foreground">
                {t("{n} voci di manodopera o servizi escluse dai materiali: descrivile nelle lavorazioni.", { n: prestazioniCommessa.length })}
              </p>}

              {Object.entries(materialiSel).map(([key, m]) => (
                <div key={key} className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/40 p-3">
                  <p className="w-full text-sm font-medium leading-tight text-foreground">{m.nome}</p>
                  {/* La stessa grammatica delle lavorazioni: previsto, già usato, e quanto resta con quello che
                      si sta scrivendo adesso. Dove il previsto non c'è (materiale libero) resta solo il dichiarato. */}
                  {(() => {
                    const articolo = articoliCommessa.find(a => a.id === m.orderItemId)
                      ?? materialiConsegnati.find(a => a.stock_item_id === m.stockItemId);
                    if (!articolo) return null;
                    const { gia, previsto, unita, resta } = contoMateriale(articolo, m.quantita);
                    if (previsto == null && !gia?.quantita) return null;
                    return (
                      <p className="w-full text-xs tabular-nums text-muted-foreground">
                        {previsto != null && t("Previsto {n}", { n: `${numeroCampo(previsto)}${unita ? ` ${unita}` : ""}` })}
                        {gia?.quantita ? `${previsto != null ? " · " : ""}${t("già usati {n}", { n: numeroCampo(gia.quantita) })}` : ""}
                        {gia?.unitaDiscordi ? ` · ${t("usato con unità diverse: il totale non si somma")}` : ""}
                        {(() => {
                          const saldo = saldoMateriale(resta, unita);
                          return saldo ? <b className={cn("ms-1", saldo.tono)}>{`· ${saldo.testo}`}</b> : null;
                        })()}
                      </p>
                    );
                  })()}
                  {sceltaFasePerOgniCosa && (
                    <label className="flex w-full items-center gap-2 text-xs text-muted-foreground">
                      <span className="shrink-0">{t("Fase")}</span>
                      <UniformSelect aria-label={t("Fase di {nome}", { nome: m.nome })}
                        value={m.faseId && fasiSelezionate.some(f => f.id === m.faseId) ? m.faseId : ""}
                        onChange={e => setMaterialiSel(prev => ({ ...prev, [key]: { ...m, faseId: e.target.value || undefined } }))}
                        className="h-11 min-w-0 flex-1 rounded-lg border bg-background px-2 text-base text-foreground">
                        <option value="">{t("Nessuna fase")}</option>
                        {fasiSelezionate.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                      </UniformSelect>
                    </label>
                  )}
                  <button
                    type="button"
                    aria-label={t("Riduci quantità {nome}", { nome: m.nome })}
                    onClick={() =>
                      setMaterialiSel(prev => ({
                        ...prev,
                        [key]: { ...m, quantita: Math.max(0.01, m.quantita - 1) },
                      }))
                    }
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted"
                  >
                    <Minus className="w-4 h-4 text-foreground" />
                  </button>
                  <input type="number" min="0.01" step="any" inputMode="decimal"
                    aria-label={t("Quantità {nome}", { nome: m.nome })} value={m.quantita}
                    onChange={e => setMaterialiSel(prev => ({ ...prev, [key]: { ...m, quantita: Number(e.target.value) } }))}
                    className="h-11 min-w-0 w-20 rounded-lg border bg-background px-2 text-center text-base" />
                  <UniformSelect aria-label={t("Unità {nome}", { nome: m.nome })} value={m.unita || ""}
                    onChange={e => setMaterialiSel(prev => ({ ...prev, [key]: { ...m, unita: e.target.value } }))}
                    className="h-11 min-w-0 max-w-full rounded-lg border bg-background px-2 text-base">
                    <option value="" disabled>{t("Scegli unità")}</option>
                    {unitaDelModulo(configMateriali, m.unita).map(unit => <option key={unit} value={unit}>{unit}</option>)}
                  </UniformSelect>
                  {key.startsWith("libero_") && !m.stockItemId && !m.orderItemId && (
                    <UniformSelect aria-label={t("Provenienza di {nome}", { nome: m.nome })}
                      className="h-11 w-full rounded-lg border bg-background px-2 text-base"
                      value={m.provenienza ?? ""}
                      onChange={e => setMaterialiSel(prev => ({ ...prev, [key]: { ...m, provenienza: e.target.value } }))}>
                      <option value="">{t("Origine da verificare")}</option>
                      <option value="acquistato">{t("Comprato direttamente")}</option>
                      <option value="fornitore">{t("Consegnato dal fornitore")}</option>
                      <option value="cliente">{t("Fornito dal cliente")}</option>
                      <option value="magazzino">{t("Da magazzino")}</option>
                      <option value="cantiere">{t("Già in cantiere")}</option>
                    </UniformSelect>
                  )}
                  {!m.unita && <p className="w-full text-xs text-amber-700">{t("Unità non disponibile: scegli come hai misurato il materiale.")}</p>}
                  {campiDiRigaMateriale.length > 0 && (
                    <div className="w-full">
                      <CampiModulo campi={campiDiRigaMateriale} valori={m.campi ?? {}} mostraErrori={erroriCampi}
                        onChange={(chiave, valore) => cambiaCampoRiga(key, chiave, valore)} />
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label={t("Aumenta quantità {nome}", { nome: m.nome })}
                    onClick={() =>
                      setMaterialiSel(prev => ({
                        ...prev,
                        [key]: { ...m, quantita: m.quantita + 1 },
                      }))
                    }
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary"
                  >
                    <Plus className="w-4 h-4 text-primary-foreground" />
                  </button>
                  <button
                    type="button"
                    aria-label={t("Rimuovi materiale {nome}", { nome: m.nome })}
                    onClick={() =>
                      setMaterialiSel(prev => {
                        const next = { ...prev };
                        delete next[key];
                        return next;
                      })
                    }
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-500/10"
                  >
                    <X className="w-4 h-4 text-red-500" />
                  </button>
                </div>
              ))}

              {materialeLiberoAmmesso && <p className="mt-3 text-xs text-muted-foreground">
                {t(erroreListino ? "Listino non disponibile. Puoi comunque scrivere il materiale." : "Cerca per nome o codice, oppure scrivi un nuovo materiale. Puoi registrarlo anche senza ordine, bolla o magazzino.")}
              </p>}
              {materialeLiberoAmmesso && <div className="mt-3 flex items-center gap-2">
                <input
                  type="text"
                  className="min-w-0 flex-1 rounded-xl border border-border bg-muted/60 px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                  placeholder={t("Altro materiale…")}
                  list={prodottiListino.length > 0 ? listaProdottiId : undefined}
                  value={materialeLibero}
                  onChange={e => setMaterialeLibero(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") aggiungiMaterialeLibero(); }}
                />
                <button
                  type="button"
                  onClick={aggiungiMaterialeLibero}
                  disabled={!materialeLibero.trim()}
                  className="flex h-11 shrink-0 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-40"
                >
                  {t("Aggiungi")}
                </button>
              </div>}
              {materialeLiberoAmmesso && prodottiListino.length > 0 && (
                <datalist id={listaProdottiId}>
                  {prodottiListino.map(p => <option key={p.id} value={etichettaProdottoCampo(p)} />)}
                </datalist>
              )}
            </div>

    </>
  );
  // Compare solo dove il magazzino si usa: chi non ce l'ha riceve un rifiuto e non vede una domanda in più.
  const bloccoReso = (reso.elenco.isSuccess || reso.materiali.length > 0) && (
    <details className="rounded-2xl border bg-background px-3 shadow-sm sm:px-4">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">{t("È avanzato del materiale?")}{reso.scelti.length > 0 ? ` · ${reso.scelti.length}` : ""}</summary>
      <div className="space-y-2 pb-3">
        <p className="text-xs text-muted-foreground">{t("Tocca quello che torna in magazzino: parte insieme al rapportino.")}</p>
        <ElencoReso materiali={reso.materiali} scelte={resoSel} bloccato={saving} onChange={setResoSel} />
      </div>
    </details>
  );
  // Mezzi e attrezzi si spostano solo per oggi e ieri: per un giorno più vecchio non si chiede dove restano.
  const mezziAmmessi = workDay >= shiftWorkDay(campoWorkDay(), -1);
  const compilaArrivo = !lavoro_completato && (parti.mezzi || (daRifare && arrivo.length > 0));
  // Flusso semplice (collaudo 23/11, «più minimale»): il trasporto si segna di rado, sta in «Altro da segnalare»
  // con straordinario, fasi, materiali e mezzi. Resta in vista solo se si corregge un rapportino che lo aveva.
  const mezziPerArrivo = useMezziDellaGiornata(compilaArrivo && !!companyId && !!user?.id ? orderId : undefined);
  const rilevazioniMezziInVista = Object.values(moduloCantiere.rilevazioni_mezzi ?? {}).some(Boolean);
  const numeroMezziUsati = Object.values(mezziSel).filter(m => m.usato).length;
  const arrivoInAltro = semplice && !daRifare;
  // Il mezzo scelto per il trasporto è un mezzo usato oggi: si segna anche tra i mezzi del giorno (24/11/2026).
  const cambiaArrivo = (righe: typeof arrivo) => {
    setArrivo(righe);
    const nuovi = righe.map(r => r.mezzoId).filter(id => id && !(id in mezziSel));
    if (nuovi.length) setMezziSel(p => ({ ...p, ...Object.fromEntries(nuovi.map(id => [id, { usato: true, dove: "invariato" as const }])) }));
  };
  const bloccoArrivo = <ArrivoRapportino valore={arrivo} onChange={cambiaArrivo}
    mezzi={(mezziPerArrivo.data ?? []).filter(mezzoStradale)} caricamento={mezziPerArrivo.isLoading}
    suggeriti={(mezziPerArrivo.data ?? []).filter(m => mezziSel[m.id]?.usato || (workDay === campoWorkDay() && m.dove_ora === "con_te")).map(m => m.id)}
    errore={mezziPerArrivo.isError} riprova={() => void mezziPerArrivo.refetch()} />;
  const bloccoMezzi = orderId ? <>
    <MezziFineGiornata storico={!mezziAmmessi} orderId={orderId} companyId={companyId ?? undefined} valori={mezziSel} onChange={setMezziSel} rilevazioni={moduloCantiere.rilevazioni_mezzi} />
    {/* Il mezzo preso al volo dal deposito (24/11/2026). */}
    {mezziAmmessi && <MezzoAlVolo orderId={orderId} onUsato={id => setMezziSel(p => ({ ...p, [id]: { ...(p[id] ?? { dove: "invariato" as const }), usato: true } }))} />}
  </> : null;
  const bloccoCampiFase = campiDiFase.length > 0 ? fasiPerCampi.map(f => (
    <div key={f.id} className="space-y-2 rounded-2xl border bg-background p-4 shadow-sm">
      <p className="text-sm font-semibold">{f.nome}</p>
      <CampiModulo campi={campiDiFase} phaseId={f.id} valori={campiValori} onChange={cambiaCampo} mostraErrori={erroriCampi} />
    </div>
  )) : null;
  const bloccoStraordinario = (
              <details open={oreStraordinario > 0 ? true : undefined} className={semplice ? "rounded-xl border bg-muted/30 px-3 py-1 [&[open]]:pb-3" : "border-t border-border pt-1"}>
                <summary className="cursor-pointer py-2.5 text-sm font-semibold">{t("Straordinario · facoltativo")}{oreStraordinario > 0 ? ` · ${oreStraordinario}h` : ""}</summary>
                <p className="mb-2 text-xs text-muted-foreground">{t("Sono ore aggiuntive: se incluse nelle ore rilevate, sottraile dalle ordinarie qui sopra.")}</p>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm text-muted-foreground">{t("Ore straordinario")}</p>
                  <span className="text-primary font-bold">{oreStraordinario}h</span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button" aria-label={t("Riduci ore straordinario")}
                    onClick={() => setOreStraordinario(o => Math.max(0, o - 0.5))}
                    className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center"
                  >
                    <Minus className="w-4 h-4 text-foreground" />
                  </button>
                  <input
                    type="range"
                    aria-label={t("Ore straordinario")}
                    min={0}
                    max={6}
                    step={0.5}
                    value={oreStraordinario}
                    onChange={e => setOreStraordinario(Number(e.target.value))}
                    className="flex-1 accent-primary"
                  />
                  <button
                    type="button" aria-label={t("Aumenta ore straordinario")}
                    onClick={() => setOreStraordinario(o => Math.min(6, o + 0.5))}
                    className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center"
                  >
                    <Plus className="w-4 h-4 text-primary-foreground" />
                  </button>
                </div>
              </details>
  );
  // Chi fa la squadra dichiara le ore con le presenze: le sue ore personali compaiono solo se in cantiere non c'è nessuno da segnare.
  const mostraOrePersonali = !registraSquadra || (!squadraLoading && (squadra.length === 0 || Object.keys(presenzeSel).length === 0));
  // La proposta completa i campi disponibili senza sostituire ore, materiali o testo già inseriti.
  const puoSuggerireOre = !oreNonMie && mostraOrePersonali && oreRilevate == null && oreLavorate === "";
  const puoSuggerireMateriali = parti.materiali && Object.keys(materialiSel).length === 0;
  // ── La voce compila tutto (24/11/2026) ──
  // Cosa conviene dire dipende dal rapportino di questa azienda: chi c'era solo se si registra la squadra,
  // i materiali solo se il modulo li usa, e così via.
  const cosaDireAVoce = [
    t("cosa avete fatto"),
    registraSquadra ? t("chi c'era") : null,
    puoSuggerireOre || registraSquadra ? t("quante ore") : null,
    parti.materiali ? t("i materiali usati") : null,
  ].filter(Boolean).join(", ");
  const [riepilogoVoce, setRiepilogoVoce] = useState<{ voci: string[]; titolo?: string; prima: {
    descrizione: string; oreLavorate: number | ""; materialiSel: typeof materialiSel; presenzeSel: typeof presenzeSel;
    fasiDichiarate: typeof fasiDichiarate; sottofasiLavorate: string[]; mezziSel: typeof mezziSel;
  } } | null>(null);
  const fotografia = () => ({ descrizione, oreLavorate, materialiSel, presenzeSel, fasiDichiarate, sottofasiLavorate, mezziSel });
  const applicaDaVoce = (draft: RapportinoVocaleDraft) => {
    if (!puoCompilareAVoce) return;
    const e = draft.dati_estratti;
    const prima = fotografia();
    const voci: string[] = [];
    const testo = [e.lavorazione, e.note].filter(Boolean).join(" — ") || draft.trascrizione;
    if (testo) { setDescrizione(d => accodaTesto(d, testo)); voci.push(t("descrizione")); }
    const ore = typeof e.ore_lavorate === "number" ? e.ore_lavorate : null;
    // Con la squadra le ore vanno sulle persone (chi parla compreso): scriverle anche come ore personali le contava
    // due volte (prova del 24/11/2026). Le ore personali solo se la voce non ha segnato nessuno.
    const segneraPersone = registraSquadra && !!e.team_presenti?.length;
    if (puoSuggerireOre && ore !== null && !segneraPersone) { modificaOre(ore); voci.push(t("{ore} ordinarie", { ore: oreInTesto(ore) })); }
    const materiali = (e.materiali ?? []).filter(m => m.nome?.trim() && m.quantita > 0);
    if (puoSuggerireMateriali && materiali.length) {
      // Collegati agli articoli del cantiere quando il nome è chiaro: così il costo si calcola da solo (24/11/2026).
      setMaterialiSel(restoreRapportinoMaterials(collegaMateriali(materiali, articoliPerVoce)));
      voci.push(t(materiali.length === 1 ? "{n} materiale" : "{n} materiali", { n: materiali.length }));
    }
    if (registraSquadra && e.team_presenti?.length) {
      const liberi = squadra.filter(m => !giaCoperto(m) && !(m.key in presenzeSel));
      const chiavi = presenzeDaVoce(e.team_presenti, liberi.map(m => ({ key: m.key, nome: m.nome })));
      // «Eravamo io, Davide e Matteo»: chi parla c'era anche lui (24/11/2026, prova del founder).
      const io = liberi.find(m => m.sono_io);
      if (io && !chiavi.includes(io.key) && chiParlaCera(e.team_presenti, draft.trascrizione)) chiavi.push(io.key);
      if (chiavi.length) {
        segnaPresenzeModificate(chiavi);
        setPresenzeSel(p => {
          const next = { ...p };
          for (const k of chiavi) {
            const m = squadra.find(x => x.key === k)!;
            next[k] = ore ?? (regole.oreDalle === "timbrature" ? proponiOre(m.ore_timbrate, m.timbratura_aperta) : "");
          }
          return next;
        });
        voci.push(t(chiavi.length === 1 ? "{n} persona" : "{n} persone", { n: chiavi.length }));
      }
    }
    // Fasi, voci del computo e mezzi detti a voce (24/11/2026): solo quelli indicati chiaramente (lib/campo/voceCose).
    const racconto = [draft.trascrizione, e.lavorazione, e.note].filter(Boolean).join(". ");
    const fasiDette = new Set(trovaNelleFrasi(racconto, fasiDichiarabili.map(f => ({ key: f.id, nome: f.name }))));
    const vociComputo = fasiDichiarabili.flatMap(f => (sottofasiDi.get(f.id) ?? []).filter(v => !v.fatta).map(v => ({ key: v.id, nome: v.name, fase: f.id })));
    const vociDette = trovaNelleFrasi(racconto, vociComputo);
    for (const id of vociDette) fasiDette.add(vociComputo.find(v => v.key === id)!.fase);
    const fasiNuoveVoce = [...fasiDette].filter(id => !(id in fasiDichiarate));
    if (fasiNuoveVoce.length) {
      setFasiDichiarate(p => ({ ...p, ...Object.fromEntries(fasiNuoveVoce.map(id => [id, progressPermissions.defaultPercentage(id, fasiDichiarabili.find(f => f.id === id)!.percentuale)])) }));
      voci.push(t(fasiNuoveVoce.length === 1 ? "{n} fase" : "{n} fasi", { n: fasiNuoveVoce.length }));
    }
    if (vociDette.length) setSottofasiLavorate(p => [...new Set([...p, ...vociDette])]);
    const mezziDetti = parti.mezzi ? trovaNelleFrasi(racconto, (mezziPerArrivo.data ?? []).map(m => ({ key: m.id, nome: m.nome }))) : [];
    if (mezziDetti.length) {
      setMezziSel(p => ({ ...p, ...Object.fromEntries(mezziDetti.map(id => [id, { ...(p[id] ?? { dove: "invariato" as const }), usato: true }])) }));
      voci.push(t(mezziDetti.length === 1 ? "{n} mezzo" : "{n} mezzi", { n: mezziDetti.length }));
    }
    if (!voci.length) { toast.error(t("Non ho capito abbastanza: riprova parlando un po' di più.")); return; }
    setRiepilogoVoce({ voci, prima });
  };
  // Dal foglio fotografato: stessi campi della voce, più fasi e mezzi (il foglio li nomina coi nomi del cantiere).
  const applicaDaCarta = (r: RapportinoLetto, avvisi: string[]) => {
    if (!puoCompilareAVoce) return;
    const prima = fotografia();
    const voci: string[] = [];
    if (r.descrizione) { setDescrizione(d => accodaTesto(d, r.descrizione)); voci.push(t("descrizione")); }
    const fasiNuove = r.fasi.filter(id => fasiDichiarabili.some(f => f.id === id) && !(id in fasiDichiarate));
    if (fasiNuove.length) {
      setFasiDichiarate(p => ({ ...p, ...Object.fromEntries(fasiNuove.map(id => [id, progressPermissions.defaultPercentage(id, fasiDichiarabili.find(f => f.id === id)!.percentuale)])) }));
      voci.push(t(fasiNuove.length === 1 ? "{n} fase" : "{n} fasi", { n: fasiNuove.length }));
    }
    if (registraSquadra) {
      const liberi = squadra.filter(m => !giaCoperto(m) && !(m.key in presenzeSel));
      const trovate = r.persone.flatMap(p => {
        const m = (p.employee_id && liberi.find(x => x.employee_id === p.employee_id))
          || liberi.find(x => presenzeDaVoce([p.nome], [{ key: x.key, nome: x.nome }]).length > 0);
        return m ? [{ key: m.key, ore: p.ore }] : [];
      });
      if (trovate.length) {
        segnaPresenzeModificate(trovate.map(x => x.key));
        setPresenzeSel(p => ({ ...p, ...Object.fromEntries(trovate.map(x => [x.key, x.ore > 0 ? x.ore : ""])) }));
        voci.push(t(trovate.length === 1 ? "{n} persona" : "{n} persone", { n: trovate.length }));
      }
    } else if (puoSuggerireOre) {
      const mie = r.persone.find(p => p.ore > 0);
      if (mie) { modificaOre(mie.ore); voci.push(t("{ore} ordinarie", { ore: oreInTesto(mie.ore) })); }
    }
    if (puoSuggerireMateriali && r.materiali.length) {
      setMaterialiSel(restoreRapportinoMaterials(r.materiali.map(m => m.order_item_id
        ? { nome: m.nome, quantita: m.quantita, order_item_id: m.order_item_id }
        : collegaMateriali([{ nome: m.nome, quantita: m.quantita }], articoliPerVoce)[0])));
      voci.push(t(r.materiali.length === 1 ? "{n} materiale" : "{n} materiali", { n: r.materiali.length }));
    }
    const ammessi = new Set((mezziPerArrivo.data ?? []).map(m => m.id));
    const mezziUsati = r.mezzi.filter(m => ammessi.has(m.mezzo_id));
    if (parti.mezzi && mezziUsati.length) {
      setMezziSel(p => ({ ...p, ...Object.fromEntries(mezziUsati.map(m => [m.mezzo_id, { ...(p[m.mezzo_id] ?? { dove: "invariato" as const }), usato: true }])) }));
      voci.push(t(mezziUsati.length === 1 ? "{n} mezzo" : "{n} mezzi", { n: mezziUsati.length }));
    }
    if (avvisi.length) toast.warning(avvisi.slice(0, 2).join(" · "));
    if (!voci.length) { toast.error(t("Non ho trovato niente da compilare nel foglio.")); return; }
    setRiepilogoVoce({ voci, prima });
  };
  // «Come ieri»: l'ultimo rapportino mandato da me su questo cantiere, prima della giornata scelta (24/11/2026).
  const { data: ultimoMio } = useQuery({
    queryKey: ["campo-come-ieri", orderId, user?.id, workDay],
    enabled: !!orderId && !!user?.id && tipo === "daily" && validWorkDay(workDay),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<UltimoRapportino | null> => {
      const { data, error } = await supabase.from("campo_rapportini")
        .select("data_lavoro, ore_lavorate, presenze, fasi_lavorate")
        .eq("order_id", orderId!).eq("user_id", user!.id).lt("data_lavoro", workDay).is("annullato_at", null).in("stato", ["inviato","approvato"])
        .order("data_lavoro", { ascending: false }).limit(1).maybeSingle();
      if (error || !data) return null;
      const mezzi = await supabase.from("mezzi_giornate").select("mezzo_id")
        .eq("user_id", user!.id).eq("order_id", orderId!).eq("giorno", data.data_lavoro).eq("usato", true);
      return { ...data, ore_lavorate: data.ore_lavorate == null ? null : Number(data.ore_lavorate),
        mezzi: (mezzi.data ?? []).map(m => m.mezzo_id as string) } as UltimoRapportino;
    },
  });
  const applicaComeIeri = () => {
    if (!ultimoMio) return;
    const prima = fotografia();
    const copia = daRicopiare(ultimoMio, {
      persone: registraSquadra ? squadra.filter(m => !giaCoperto(m)) : [],
      fasiAperte: fasiDichiarabili.map(f => f.id),
      mezziAmmessi: (mezziPerArrivo.data ?? []).map(m => m.id),
    });
    const voci: string[] = [];
    const chiavi = Object.keys(copia.presenze);
    if (chiavi.length) {
      segnaPresenzeModificate(chiavi);
      setPresenzeSel(p => ({ ...p, ...copia.presenze }));
      voci.push(t(chiavi.length === 1 ? "{n} persona" : "{n} persone", { n: chiavi.length }));
    } else if (!registraSquadra && puoSuggerireOre && copia.ore) {
      modificaOre(copia.ore); voci.push(t("{ore} ordinarie", { ore: oreInTesto(copia.ore) }));
    }
    if (copia.fasi.length) {
      setFasiDichiarate(p => ({ ...p, ...Object.fromEntries(copia.fasi.filter(id => !(id in p)).map(id => [id, progressPermissions.defaultPercentage(id, fasiDichiarabili.find(f => f.id === id)!.percentuale)])) }));
      setSottofasiLavorate(p => [...new Set([...p, ...copia.sottofasiLavorate])]);
      voci.push(t(copia.fasi.length === 1 ? "{n} fase" : "{n} fasi", { n: copia.fasi.length }));
    }
    if (parti.mezzi && copia.mezzi.length) {
      setMezziSel(p => ({ ...p, ...Object.fromEntries(copia.mezzi.map(id => [id, { ...(p[id] ?? { dove: "invariato" as const }), usato: true }])) }));
      voci.push(t(copia.mezzi.length === 1 ? "{n} mezzo" : "{n} mezzi", { n: copia.mezzi.length }));
    }
    if (!voci.length) { toast.error(t("Nell'ultimo rapportino non c'è niente da ricopiare per oggi.")); return; }
    setRiepilogoVoce({ voci, prima, titolo: t("Ricopiato dal rapportino del {data}", { data: new Date(`${ultimoMio.data_lavoro}T12:00:00`).toLocaleDateString(intlCampo(), { weekday: "short", day: "numeric", month: "short" }) }) });
  };
  const annullaVoce = () => {
    if (!riepilogoVoce) return;
    const { prima } = riepilogoVoce;
    setDescrizione(prima.descrizione);
    modificaOre(prima.oreLavorate);
    setMaterialiSel(prima.materialiSel);
    setPresenzeSel(prima.presenzeSel);
    setFasiDichiarate(prima.fasiDichiarate);
    setSottofasiLavorate(prima.sottofasiLavorate);
    setMezziSel(prima.mezziSel);
    setRiepilogoVoce(null);
  };


  const inviaPersistito=useMutation({
    mutationFn:async()=>{
      if(!reportAuthorization.send||!companyId||!orderId||!user?.id||!daRifare||!rapportinoGiaOggi)throw Error(t("Non puoi inviare questo rapportino. La bozza resta sul dispositivo."));
      await sendUnchangedOwnReport(companyId,orderId,user.id,rapportinoGiaOggi.id,rapportinoGiaOggi.updated_at??null);
      return rapportinoGiaOggi.id;
    },
    onSuccess:(id)=>{void refreshCommessaCampoQueries(queryClient,orderId,companyId);if(orderId)void notifyRapportinoPdf(id,orderId,queryClient);navigate("/campo/lavoro/"+orderId+"?tab=rapportini");},
    onError:(error:unknown)=>toast.error(error instanceof Error?error.message:t("Invio non riuscito")),
  });
  if (reportAuthorization.loading) return <p role="status">{t("Caricamento…")}</p>;
  if (!(daRifare ? reportAuthorization.edit : reportAuthorization.create)) return <section className="mx-auto max-w-lg space-y-3 rounded-2xl border p-4">
    <p role="status">{t("Non puoi compilare o modificare questo rapportino. La bozza resta sul dispositivo.")}</p>
    {daRifare && reportAuthorization.send && !verificaInCorso && !verificaFallita && <>
      <p className="text-sm text-muted-foreground">{t("Puoi inviare il rapportino già salvato senza modificarlo. Le modifiche sul dispositivo restano nella bozza.")}</p>
      <button type="button" className="min-h-11 rounded-xl bg-primary px-4 font-semibold text-primary-foreground" disabled={inviaPersistito.isPending} onClick={()=>inviaPersistito.mutate()}>{t("Invia il rapportino salvato")}</button>
    </>}
    <button type="button" className="min-h-11 underline" onClick={() => navigate("/campo/lavoro/"+orderId+"?tab=rapportini")}>{t("Torna al cantiere")}</button>
  </section>;
  if (!verificaInCorso && !verificaFallita && !lavoro_completato && flusso.soloTimbratura && !daRifare) return (
    <section className="mx-auto max-w-lg space-y-4 rounded-2xl border bg-background p-4 shadow-sm">
      <h1 className="text-lg font-bold leading-snug">{t("Il giornaliero lo compila il responsabile")}</h1>
      <RapportinoSiteContext orderId={orderId} companyId={companyId} />
      <p className="text-sm text-muted-foreground">{t("Registra entrata e uscita. Puoi aggiungere foto e segnalazioni dalla scheda del cantiere.")}</p>
      <div className="space-y-2">
        <button type="button" className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 font-semibold text-primary-foreground" onClick={() => navigate(`/campo/timbratura?order_id=${orderId}`)}>
          <LogIn className="size-5" aria-hidden="true" /> {t("Entrata e uscita")}
        </button>
        <button type="button" className="min-h-12 w-full rounded-xl border px-4 font-semibold" onClick={() => navigate(`/campo/lavoro/${orderId}`)}>{t("Apri il cantiere")}</button>
      </div>
    </section>
  );

  const titoloRapportino = t(lavoro_completato ? "Collaudo col cliente" : registraSquadra ? "Rapportino di squadra" : soloOreAllOperaio ? "Rapportino ore" : "Rapportino giornaliero");
  const titoloPasso = t(step === 1 ? (parti.foto ? "Lavoro e foto" : "Dati della giornata") : step === 2 ? "Controlla i dati" : "Firma del cliente");
  const bloccaFoto = !fotoPronte || uploadingFoto || fotoAlCompleto || !dayAllowed;
  const presenzeIndicate = registraSquadra ? Object.keys(presenzeSel).length : 0;
  const riepilogoRapido = [
    presenzeIndicate ? t(presenzeIndicate === 1 ? "{n} presenza" : "{n} presenze", { n: presenzeIndicate })
      : !confermaCliente && !oreNonMie && oreLavorate !== "" ? t("{ore} ordinarie", { ore: oreInTesto(oreLavorate) }) : "",
    parti.foto && !soloOreAllOperaio && fotoUrls.length ? t(fotoUrls.length === 1 ? "{n} foto allegata" : "{n} foto allegate", { n: fotoUrls.length }) : "",
  ].filter(Boolean).join(" · ");
  const dettagliDaAggiungere = new Intl.ListFormat(intlCampo(), { type: "conjunction" })
    .format([t("la descrizione"), ...(parti.foto ? [t("le foto")] : []), ...(parti.materiali ? [t("i materiali")] : [])]);

  if (inCoda && !modificaCoda) {
    const foto = inCoda.payload.campi.foto_urls?.length ?? 0;
    return (
      <section className="mx-auto max-w-2xl space-y-2 rounded-xl border bg-background p-4">
        <h1 className="text-lg font-bold">{t(inCoda.status === "failed" ? "Rapportino da verificare" : "Rapportino in coda")}</h1>
        <RapportinoSiteContext orderId={orderId} companyId={companyId} dettagli />
        <p role="status" className="text-sm text-muted-foreground">
          {dayLabel}
          {inCoda.payload.campi.ore_lavorate != null && Number.isFinite(Number(inCoda.payload.campi.ore_lavorate)) &&
            " · " + t("{ore} ordinarie", { ore: oreInTesto(Number(inCoda.payload.campi.ore_lavorate)) })}
          {foto > 0 && " · " + t("{n} foto", { n: foto })}
        </p>
        <p className="text-sm">{inCoda.status === "failed" ? inCoda.lastError
          : t(!online ? "Il rapportino e le foto partono quando torna la rete."
            : inCoda.status === "syncing" ? "Il telefono sta inviando il rapportino e le foto."
            : "Salvato sul dispositivo. In attesa di invio all’ufficio.")}</p>
        {inCoda.payload.campi.descrizione_lavori && <p dir="auto" className="whitespace-pre-wrap break-words rounded-xl bg-muted p-2.5 text-sm">{inCoda.payload.campi.descrizione_lavori}</p>}
        {!!fotoInCoda.length && <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-5" aria-label={t("Foto del rapportino in coda")}>
          {fotoInCoda.map(({ url, file }, i) => <li key={url}><AnteprimaFotoCampo foto={file} etichetta={t("foto in coda {n}", { n: i + 1 })} className="aspect-square h-auto" /></li>)}
        </ul>}
        <div className="flex flex-wrap gap-3">
          {inCoda.status === "failed" && inCoda.payload.bozzaCompilata && (
            <button type="button" disabled={!online || !fotoPronte || verificaCoda} className="min-h-11 font-semibold text-primary underline disabled:opacity-50"
              onClick={() => void correggiInvio(inCoda)}>{t(verificaCoda ? "Verifico l’invio…" : online ? "Correggi il rapportino" : "Correggi quando torna la rete")}</button>
          )}
          {inCoda.status === "failed" && (
            <button type="button" disabled={!online || verificaCoda} className="min-h-11 font-semibold text-primary underline disabled:opacity-50"
              onClick={() => void syncQueue.retryFailed(voce => voce.id === inCoda.id)
                .then(syncQueue.processQueue).catch(() => toast.error(t("Non riesco a riprovare l’invio.")))}>{t("Riprova invio")}</button>
          )}
          <button type="button" className="min-h-11 font-semibold text-primary underline"
            onClick={() => navigate("/campo/lavoro/" + orderId + "?tab=rapportini")}>{t("Torna al cantiere")}</button>
        </div>
      </section>
    );
  }

  return (
    <div ref={inizioRapportino} style={altezzaBarra ? { paddingBottom: altezzaBarra + 8 } : undefined}
      className="mx-auto flex w-full max-w-3xl flex-col rounded-t-2xl bg-background pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:!pb-0">
      {/* Header */}
      <div className="flex items-start gap-3 rounded-t-2xl border-b border-border bg-background px-3 py-3 shadow-sm md:sticky md:top-0 md:z-10 md:px-4">
        <button type="button"
          onClick={() => void goBack()}
          aria-label={t("Indietro nel rapportino")}
          disabled={saving || uploadingFoto}
          className="flex size-11 shrink-0 items-center justify-center rounded-full border bg-muted/60 disabled:opacity-50"
        >
          <ArrowLeft className="size-5 text-foreground" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold leading-tight text-foreground">{titoloRapportino}</h1>
          <RapportinoSiteContext orderId={orderId} companyId={companyId} />
          {totalSteps > 1 && <>
            <p className="mt-2 text-xs font-semibold text-muted-foreground">{t("{step} di {totale}", { step, totale: totalSteps })} · {titoloPasso}</p>
            <div role="progressbar" aria-label={t("Avanzamento del modulo")} aria-valuemin={0} aria-valuemax={totalSteps} aria-valuenow={step}
              className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full origin-left rounded-full bg-primary motion-safe:transition-transform motion-safe:duration-200"
                style={{ transform: `scaleX(${step / totalSteps})` }} />
            </div>
          </>}
        </div>
        <div data-silvio-editor="rapportino" className="shrink-0 empty:hidden" />
      </div>

      {/* Contenuto — spacing denso su mobile (regola no-spazio-vuoto) */}
      <div className="space-y-3 px-3 py-3 md:space-y-4 md:px-4 md:py-5 [@media(max-height:800px)]:py-2">
        {!lavoro_completato && progressPermissions.guardRequired && (
          <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" role="status">
            <p>{t("L’avanzamento segue i permessi delle singole fasi. Puoi continuare a compilare le ore.")}</p>
            {progressPermissions.unavailable && <button type="button" className="underline" onClick={() => void progressPermissions.retry()}>{t("Riprova")}</button>}
            <button type="button" className="block rounded-lg border border-amber-300 px-3 py-2 font-medium"
              onClick={rimuoviAvanzamentiDallaBozza}>{t("Rimuovi solo quantità e percentuali dalla bozza")}</button>
          </div>
        )}
        {lavoro_completato && <p className="rounded-xl bg-primary/5 px-3 py-2 text-sm text-muted-foreground">{t("Documento da mostrare al cliente prima della firma. Non è il normale riepilogo di fine giornata.")}</p>}
        {verificaInCorso && <p role="status" className="text-sm text-muted-foreground">{t("Verifico cantiere e rapporti già inviati…")}</p>}
        {!ripresaDecisa && !daRifare && <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm">
          <p role="status"><strong>{t("Bozza sul telefono.")}</strong> {t("Puoi riprendere il rapportino di questa giornata.")}</p>
          <div className="flex flex-wrap gap-x-3">
            <button type="button" className="min-h-11 rounded-full bg-primary px-4 font-semibold text-primary-foreground" onClick={riprendiBozza}>{t("Riprendi la bozza")}</button>
            <button type="button" className="min-h-11 font-semibold text-primary" onClick={() => {
              if (!bozza.isCurrent()) return;
              void Promise.resolve().then(() => del(chiaveBozza, fotoBozze)).then(() => {
                setFotoLocali({});
                setFotoUrls([]);
                if (bozza.clearDraft()) setRipresaDecisa(true);
              }).catch(() => toast.error(t("Non riesco a svuotare la bozza sul telefono.")));
            }}>{t("Parti da un modulo vuoto")}</button>
          </div>
        </div>}
        {!bozza.conflict && bozza.saveError && <p role="alert" className="text-sm text-destructive">{bozza.saveError}</p>}
        {ripresaDecisa && bozza.lastSaved && <p role="status" className="text-xs text-muted-foreground">{t("Bozza salvata sul telefono · non ancora inviata all’ufficio")}{tipo === "client" ? `. ${t("La firma del cliente va raccolta di nuovo.")}` : ""}</p>}
        {verificaFallita && <div role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm">
          <p>{t("Non riesco a verificare i rapporti o il tuo ruolo. I dati inseriti restano qui; l’invio è sospeso per evitare doppioni.")}</p>
          <button type="button" className="min-h-11 font-semibold text-primary underline" onClick={() => { void ricaricaRuolo(); void ricaricaEsistente(); void ricaricaRegole?.(); void protocollo.refetch?.(); }}>{t("Riprova la verifica")}</button>
        </div>}
        {clienteNonConsentito && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t("La conferma del cliente è gestita dal capocantiere. Per raccontare la tua giornata torna al rapportino giornaliero.")}</p>}
        {!lavoro_completato && flusso.soloTimbratura && !daRifare && <div role="status" className="space-y-2 rounded-xl border bg-muted/40 p-3 text-sm">
          <p>{t("In questa azienda il giornaliero lo invia il responsabile. Tu registra entrata e uscita; puoi aggiungere foto e segnalare problemi dal cantiere.")}</p>
          <button type="button" className="min-h-11 text-primary underline" onClick={() => navigate(`/campo/lavoro/${orderId}`)}>{t("Torna al cantiere")}</button>
        </div>}
        {!dayAllowed && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm">{msgScadenza} {t("I dati compilati restano visibili, ma non vengono spostati a oggi.")}</p>}
        {daRifare && <div role="status" className="space-y-1 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <p className="font-semibold">{t(rapportinoGiaOggi?.stato === "bozza" ? "Questo rapportino è rimasto in bozza" : "L’ufficio ha respinto questo rapportino")}</p>
          {rapportinoGiaOggi?.motivo_rifiuto?.trim() && <p dir="auto">{t("Motivo: {motivo}", { motivo: rapportinoGiaOggi.motivo_rifiuto.trim() })}</p>}
          <p>{t(rapportinoGiaOggi?.stato === "bozza" ? "È già compilato: correggi quello che serve e invialo." : "È già compilato: correggi quello che serve e rimandalo.")}</p>
        </div>}

        {/* ── Step 1: Descrizione ── */}
        <fieldset disabled={saving || (!ripresaDecisa && !daRifare)} className="min-w-0 space-y-3 border-0 p-0 md:space-y-4 [@media(max-height:800px)]:!space-y-2">
        {step === 1 && (
          <>
            <div className="flex items-center gap-2 rounded-xl border bg-muted/25 px-2.5 py-1.5">
              <label htmlFor="rapportino-giornata" className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-semibold">
                <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden="true" /> {t("Giornata di lavoro")}
              </label>
              <UniformSelect id="rapportino-giornata" value={workDay} disabled={bozza.conflict || saving || uploadingFoto || vocaleVisibile}
                onChange={async e => {
                  const giorno = e.target.value;
                  if (datiInseriti && !(await conferma({ title: t("Cambiare giornata?"), description: t("Si apre il rapportino di un altro giorno. Questa bozza e le foto restano sul telefono; le firme vanno raccolte di nuovo."), confirmLabel: t("Cambia giornata"), cancelLabel: t("Resta") }))) return;
                  const next = new URLSearchParams(params); next.set("data", giorno); setParams(next, { replace: true });
                }} className="h-11 w-[47%] min-w-0 rounded-lg border bg-background px-2 text-base md:text-sm">
                {!dayAllowed && <option value={workDay}>{t("{data} — non inviabile", { data: dayLabel })}</option>}
                {giorniSelezionabili.map((g) => (
                  <option key={g} value={g}>
                    {g === today ? t("Oggi") : g === yesterday ? t("Ieri") : format(new Date(`${g}T12:00:00`), "EEEE", { locale: dateFnsCampo() })} · {format(new Date(`${g}T12:00:00`), "dd/MM")}
                  </option>
                ))}
              </UniformSelect>
            </div>
            {/* La scadenza si dice solo quando conta: oggi per oggi non serve leggerla. */}
            {(daRifare || workDay !== today) && <p className="text-xs text-muted-foreground">{daRifare ? t("Correzione richiesta dall’ufficio: puoi rimandarla anche dopo la scadenza originale.") : dayAllowed ? ultimoGiornoInvio === today ? t("Da inviare entro oggi alle 23:59.") : ultimoGiornoInvio === shiftWorkDay(today, 1) ? t("Da inviare entro domani alle 23:59.") : t("Da inviare entro il {data} alle 23:59.", { data: format(new Date(`${ultimoGiornoInvio}T12:00:00`), "dd/MM") }) : t("Giornata fuori termine.")}</p>}
            {/* Ogni nuovo invio ha una propria ricevuta, anche nella stessa giornata. */}
            <fieldset className="min-w-0 space-y-3 border-0 p-0 md:space-y-4 [@media(max-height:800px)]:!space-y-2">
            {/* Titolo e «Compila parlando» su una riga: la descrizione sotto non ripete il titolo (collaudo 23/11). */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-foreground md:text-xl">
                {lavoro_completato ? t("Quali lavori conferma il cliente?") : soloOreAllOperaio
                  ? t(workDay === today ? "Le tue ore di oggi" : "Le tue ore di questa giornata")
                  : t(workDay === today ? "Cosa hai fatto oggi?" : "Cosa hai fatto in questa giornata?")}
              </h2>
            </div>
            {/* Un bottone solo per la voce (24/11/2026): tocchi, racconti, ritocchi e il rapportino si compila. */}
            {puoCompilareAVoce && orderId && !riepilogoVoce && (
              <RegistraGiornata orderId={orderId} workDay={workDay} disabilitato={saving} onCompilato={applicaDaVoce}
                suggerimento={t("Tocca e parla: {cosa}. Compilo io.", { cosa: cosaDireAVoce })} />
            )}
            {/* Stessa squadra, stesso lavoro di ieri: un tocco (24/11/2026). */}
            {puoCompilareAVoce && ultimoMio && !riepilogoVoce && Object.keys(presenzeSel).length === 0 && Object.keys(fasiDichiarate).length === 0 && (
              <button type="button" onClick={applicaComeIeri} disabled={saving}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-4 text-sm font-semibold text-primary active:bg-primary/15">
                <CopyCheck className="size-4 shrink-0" aria-hidden="true" />
                {t("Come l'ultimo rapportino ({data})", { data: new Date(`${ultimoMio.data_lavoro}T12:00:00`).toLocaleDateString(intlCampo(), { weekday: "short", day: "numeric", month: "short" }) })}
              </button>
            )}
            {/* Il rapportino scritto sul foglio: una foto e si compila (24/11/2026). */}
            {puoCompilareAVoce && orderId && companyId && !riepilogoVoce && (
              <FotoRapportinoCarta orderId={orderId} companyId={companyId} workDay={workDay} disabilitato={saving} onLetto={applicaDaCarta} />
            )}
            {riepilogoVoce && (
              <section role="status" aria-label={t("Compilato dalla voce")} className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                <p className="flex items-center gap-2 text-[15px] font-bold"><Check className="size-4 shrink-0" aria-hidden="true" />{riepilogoVoce.titolo ?? t("Ho compilato il rapportino")}</p>
                <ul className="flex flex-wrap gap-1.5">
                  {riepilogoVoce.voci.map(v => <li key={v} className="rounded-full bg-white/80 px-2.5 py-1 text-xs font-semibold">{v}</li>)}
                </ul>
                <p className="text-[13px]">{t("Controlla qui sotto e correggi se serve.")}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={annullaVoce} className="min-h-10 rounded-full border border-emerald-300 bg-white px-4 text-[13px] font-semibold">{t("Annulla")}</button>
                  <button type="button" onClick={() => setRiepilogoVoce(null)} className="min-h-10 rounded-full border border-emerald-300 bg-white px-4 text-[13px] font-semibold">{t("Registra ancora")}</button>
                </div>
              </section>
            )}
            {/* Con «ore_proprie» l'operaio manda solo le ore: il racconto, le foto
                e i materiali li scrive il capocantiere per tutto il cantiere. */}
            {soloOreAllOperaio ? (
              <p className="text-sm text-muted-foreground">{t("Qui segni solo le tue ore. Il racconto del cantiere, le foto e i materiali li scrive il capocantiere.")}</p>
            ) : !vocaleVisibile && (
              <div className="space-y-2 rounded-2xl border border-primary/15 bg-background p-3 shadow-sm">
                <label htmlFor="rapportino-lavori" className="flex items-center gap-2 text-sm font-semibold">
                  <ClipboardPenLine className="size-4 text-primary" aria-hidden="true" /> {t("Descrizione dei lavori")}
                </label>
                <textarea
                  ref={campoDescrizione}
                  dir="auto"
                  id="rapportino-lavori"
                  aria-label={t(lavoro_completato ? "Lavori da confermare con il cliente" : "Lavori svolti nella giornata")}
                  className="block w-full max-md:h-20 [@media(max-height:800px)]:h-20 resize-y rounded-xl border border-border bg-muted/35 px-3 py-2.5 text-base leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 md:text-sm"
                  rows={4}
                  placeholder={t(lavoro_completato ? "Descrivi i lavori conclusi e le note concordate." : "Es. Installati i telai delle finestre al primo piano.")}
                  value={descrizione}
                  onChange={e => setDescrizione(e.target.value)}
                />
                {/* Un microfono solo: se c'è «Compila parlando» (riempie anche ore e materiali), il dettato semplice è un doppione. */}
                {!puoCompilareAVoce && <DettaTesto value={descrizione} onChange={setDescrizione} companyId={companyId} contesto="rapportino" campo="descrizione" etichetta={t("Descrizione dei lavori")} disabled={saving || verificaInCorso || verificaFallita || !dayAllowed} />}
              </div>
            )}
            {!confermaCliente && registraSquadra && squadraLoading && <p role="status" className="text-sm text-muted-foreground">{t("Carico chi c’era in cantiere…")}</p>}
            {!confermaCliente && registraSquadra && bloccoSquadra}
            {/* Il meteo non si sceglie: si compila da solo dalle previsioni del cantiere (vedi sopra). Se uno lo scrive nella descrizione va bene. */}
            {/* Ore del solo cantiere: proposta verificabile, mai 8 ore implicite. */}
            {confermaCliente ? <p className="rounded-xl bg-muted/40 p-3 text-sm text-muted-foreground">{t("Ore e presenze si registrano nel giornaliero. Questa conferma non aggiunge altre ore e non le conta una seconda volta.")}</p> : oreNonMie ? (
              <div role="status" className="space-y-2 rounded-2xl border bg-background p-4 shadow-sm">
                <p className="text-sm font-semibold">{t("Le tue ore le registra il capocantiere")}</p>
                <p className="text-xs text-muted-foreground">
                  {oreRegistrateDalCapo
                    ? t("{chi} ha già segnato le tue ore di questa giornata ({ore}).", { chi: oreGiaRegistrate?.da || t("Il tuo capo"), ore: oreInTesto(Number(oreGiaRegistrate?.ore) || 0) })
                    : t("Il capocantiere registra le ore della squadra.")}{" "}
                  {soloOreAllOperaio ? t("Puoi indicare eventuali ore aggiuntive.") : t("Qui puoi aggiungere {dettagli}.", { dettagli: dettagliDaAggiungere })}
                </p>
                <button type="button" className="min-h-11 text-sm text-primary underline" onClick={() => setOreMieForzate(true)}>
                  {oreRegistrateDalCapo
                    ? t("Ho fatto altre ore, non comprese in queste")
                    : t("Oggi il capocantiere non c’era? Scrivo io le mie ore")}
                </button>
              </div>
            ) : mostraOrePersonali ? (
            <div className="space-y-3 rounded-2xl border bg-background p-3 shadow-sm sm:p-4">
              <div>
                {oreRegistrateDalCapo && (
                  <p role="status" className="mb-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">
                    {t("{chi} ha già segnato {ore} per te in questa giornata: scrivi qui solo le ore in più, non quelle già segnate.", { chi: oreGiaRegistrate?.da || t("Il tuo capo"), ore: oreInTesto(Number(oreGiaRegistrate?.ore) || 0) })}
                  </p>
                )}
                <label htmlFor="ore-cantiere" className="text-sm font-semibold">{t("Ore ordinarie su questo cantiere")}</label>
                <p id="rapportino-ore-aiuto" className="mt-1 text-xs text-muted-foreground">
                  {dayTime.isError ? t("Timbrature non disponibili. Inserisci le ore effettive.") :
                    anomalieTimbrature ? t("Verifica le timbrature e indica le ore effettive.") :
                    oreRilevate != null ? t("Da timbrature, pause escluse: {ore}.", { ore: oreInTesto(oreRilevate) }) :
                    soloOreAllOperaio ? t("Indica le ore effettive.") :
                    t(parti.foto ? "Per registrare solo foto o note, indica 0 ore." : "Per registrare solo una nota, indica 0 ore.")}
                </p>
                {dayTime.isError && <button type="button" className="mt-2 min-h-11 text-sm text-primary underline" onClick={() => dayTime.refetch()}>{t("Riprova timbrature")}</button>}
                <div className="mt-3 flex items-center gap-3">
                  <button type="button" aria-label={t("Riduci ore ordinarie")}
                    onClick={() => modificaOre(Math.max(0, Math.round(((oreLavorate === "" ? 0 : oreLavorate) - 0.5) * 10) / 10))}
                    className="h-11 w-11 shrink-0 rounded-full bg-muted flex items-center justify-center">
                    <Minus className="w-4 h-4" />
                  </button>
                  <input ref={campoOre} id="ore-cantiere" type="number" min={0} max={24} step={0.1} inputMode="decimal"
                    aria-invalid={!!erroreOre && !registraSquadra}
                    aria-describedby={erroreOre ? "rapportino-ore-aiuto rapportino-ore-errore" : "rapportino-ore-aiuto"}
                    value={oreLavorate} placeholder={t("Da indicare")}
                    onChange={e => modificaOre(e.target.value === "" ? "" : Number(e.target.value))}
                    className="h-12 w-full min-w-0 rounded-xl border bg-background px-2 text-center text-base font-semibold tabular-nums" />
                  <span className="text-sm text-muted-foreground">h</span>
                  <button type="button" aria-label={t("Aumenta ore ordinarie")}
                    onClick={() => modificaOre(Math.min(24, Math.round(((oreLavorate === "" ? 0 : oreLavorate) + 0.5) * 10) / 10))}
                    className="h-11 w-11 shrink-0 rounded-full border border-primary/40 bg-background text-primary flex items-center justify-center">
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
              {!semplice && parti.straordinario && bloccoStraordinario}
            </div>
            ) : null}
            {erroreOre && <p id="rapportino-ore-errore" role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 p-2.5 text-sm text-destructive">{erroreOre}</p>}

            {!soloOreAllOperaio && parti.foto && (
            <section className="space-y-2 rounded-2xl border bg-background p-3 shadow-sm sm:p-4" aria-label={t("Foto del rapportino")}>
              <div className="flex items-center justify-between gap-2">
                {/* Le foto non sono mai obbligatorie (founder, 24/11/2026): si dice, così nessuno si ferma a cercarle. */}
                <h3 className="text-[15px] font-semibold md:text-sm">{t("Foto cantiere")} <span className="text-xs font-normal text-muted-foreground">· {t("facoltative")}</span></h3>
                <p className="text-xs tabular-nums text-muted-foreground">{fotoUrls.length}/{MAX_FOTO_PER_RAPPORTINO}</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className={cn(
                  "relative flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2 text-sm font-semibold text-primary focus-within:ring-2 focus-within:ring-primary",
                  bloccaFoto && "cursor-not-allowed opacity-60",
                )}>
                  <input type="file" aria-label={t("Scatta una foto")} accept="image/*" capture="environment" className="sr-only"
                    onChange={handleFotoChange} disabled={bloccaFoto} />
                  <Camera className="size-5 shrink-0" aria-hidden="true" />{t(fotoUrls.length ? "Altra foto" : "Scatta foto")}
                </label>
                <label className={cn("relative flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-2 text-sm font-semibold focus-within:ring-2 focus-within:ring-primary", bloccaFoto && "cursor-not-allowed opacity-60")}>
                  <input type="file" aria-label={t("Scegli foto dalla galleria")} accept="image/*" multiple className="sr-only"
                    onChange={handleFotoChange} disabled={bloccaFoto} />
                  <Images className="size-4 shrink-0" aria-hidden="true" /> {t("Galleria")}
                </label>
              </div>
              {/* Le foto già scattate sul cantiere (anche ieri, anche dai colleghi) si scelgono qui (24/11/2026). */}
              {orderId && (
                <ScegliDalRullino orderId={orderId} giaNelRapportino={fotoUrls} posti={postiLiberi(fotoUrls.length)} disabilitato={bloccaFoto}
                  onAggiungi={rif => setFotoUrls(prima => [...prima, ...rif.filter(r => !prima.includes(r))].slice(0, MAX_FOTO_PER_RAPPORTINO))} />
              )}
              {uploadingFoto ? (
                <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />{fotoProgresso ?? t("Caricamento in corso…")}
                </p>
              ) : fotoAlCompleto ? (
                <p className="text-xs text-muted-foreground">{t("Limite raggiunto. Rimuovi una foto per aggiungerne un’altra.")}</p>
              ) : null}
              {fotoUrls.length > 0 && (
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {fotoUrls.map((url, i) => (
                    <li key={url} className="min-w-0">
                      <AnteprimaFotoCampo foto={anteprimeLocali[url] ?? url} etichetta={t("foto {n}", { n: i + 1 })} className="aspect-[4/3] h-auto" />
                      <button
                        type="button"
                        aria-label={t("Togli la foto {n}", { n: i + 1 })}
                        disabled={uploadingFoto}
                        onClick={() => void togliFoto(url)}
                        className="flex min-h-11 w-full items-center justify-center gap-1 rounded-lg text-xs font-medium text-muted-foreground hover:bg-muted disabled:opacity-50"
                      >
                        <Trash2 className="size-3.5 shrink-0" aria-hidden="true" /> {t("Rimuovi")}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            )}

            {campiSulRapportino.length > 0 && (
              <section aria-labelledby="campi-azienda" className="rounded-2xl border bg-background p-4 shadow-sm">
                {/* Collaudo 23/11: i campi che l'azienda chiede stavano in fondo senza titolo, non si capiva che fossero richiesti. */}
                <h3 id="campi-azienda" className="text-[15px] font-bold">{t("Richiesto dalla tua azienda")}</h3>
                {campiSulRapportino.some(c => c.obbligatorio) && <p className="mb-3 text-xs text-muted-foreground">{t("I campi con * sono obbligatori.")}</p>}
                <CampiModulo campi={campiSulRapportino} valori={campiValori} onChange={cambiaCampo} mostraErrori={erroriCampi} />
              </section>
            )}

            {compilaArrivo && !arrivoInAltro && bloccoArrivo}

            {semplice && !soloOreAllOperaio && parti.mezzi && rilevazioniMezziInVista && bloccoMezzi}
            {semplice && !soloOreAllOperaio && (parti.fasi || parti.materiali || (parti.mezzi && !rilevazioniMezziInVista) || (parti.straordinario && !oreNonMie) || (parti.avanzamento && puoDichiararePercentuali)) && (
              <details className="rounded-2xl border bg-background px-3 shadow-sm sm:px-4">
                <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">{t("Altro da segnalare (facoltativo)")}</summary>
                <div className="space-y-3 pb-3">
                  {compilaArrivo && arrivoInAltro && bloccoArrivo}
                  {!oreNonMie && parti.straordinario && bloccoStraordinario}
                  {parti.avanzamento && puoAggiornareOrdine && bloccoAvanzamento}
                  {parti.fasi && bloccoFasi}
                  {parti.materiali && bloccoMateriali}
                  {parti.mezzi && !rilevazioniMezziInVista && bloccoMezzi}
                </div>
              </details>
            )}
            {semplice && bloccoReso}
            {semplice && bloccoCampiFase}
            {/* «Ognuno le sue ore»: anche lo straordinario è un'ora propria. */}
            {semplice && soloOreAllOperaio && !oreNonMie && parti.straordinario && (
              <div className="rounded-2xl border bg-background p-4 shadow-sm">{bloccoStraordinario}</div>
            )}
            </fieldset>
          </>
        )}

        {/* ── Step 2 (a): fasi, squadra e materiali del cantiere ── */}
        {step === 2 && !semplice && (
          <>
            <h2 className="text-lg font-black text-foreground md:text-xl">{t("Controlla prima di inviare")}</h2>
            {erroreOre && (
              <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 p-2.5 text-sm text-destructive">
                <p>{erroreOre}</p>
                <button type="button" onClick={() => void goBack()} className="min-h-11 font-semibold underline">{t("Modifica ore e presenze")}</button>
              </div>
            )}
            {compilaArrivo && arrivo.length > 0 && <p className="text-sm text-muted-foreground">{t("Trasporto")} · {arrivo.map(a =>
              [(mezziPerArrivo.data ?? []).find(m => m.id === a.mezzoId)?.nome ?? t("Mezzo dichiarato"), a.km.trim() && t("{km} km all’andata", { km: a.km })].filter(Boolean).join(" · ")
            ).join(", ")}</p>}
            {!confermaCliente && <>{(parti.avanzamento || parti.fasi) && <details open className="rounded-2xl border px-3 py-1 [&[open]]:pb-3">
              <summary className="cursor-pointer py-2.5 text-sm font-semibold">{t(parti.fasi && parti.avanzamento ? "Lavorazioni e avanzamento" : parti.fasi ? "Lavorazioni" : "Avanzamento")}{Object.keys(fasiDichiarate).length > 0 ? " · " + t("{n} selezionate", { n: Object.keys(fasiDichiarate).length }) : ""}</summary>
              <div className="space-y-3">{parti.avanzamento && bloccoAvanzamento}{parti.fasi && bloccoFasi}</div>
            </details>}
            {bloccoCampiFase}
            {parti.materiali && <details className="rounded-2xl border px-3 py-1 [&[open]]:pb-3">
              <summary className="cursor-pointer py-2.5 text-sm font-semibold">{t("Materiali usati · facoltativo")}{Object.keys(materialiSel).length > 0 ? ` · ${Object.keys(materialiSel).length}` : ""}</summary>
              {bloccoMateriali}
            </details>}
            {bloccoReso}
            {parti.mezzi && bloccoMezzi && <details className="rounded-2xl border px-3 py-1 [&[open]]:pb-3">
              <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-semibold">{t("Mezzi e attrezzature")} · {numeroMezziUsati ?
                (numeroMezziUsati === 1 ? t("1 usato") : t("{n} usati", { n: numeroMezziUsati })) : t("facoltativo")}</summary>
              {bloccoMezzi}
            </details>}
            </>}
          </>
        )}

        {/* ── Step 2 (b): riepilogo, fine lavori e firma dell'autore ── */}
        {step === 2 && !semplice && (
          <>
            <h3 className="text-base font-black text-foreground">{t("Riepilogo")}</h3>

            {/* Riepilogo a blocchi: la giornata, poi una scheda per ogni fase con i suoi materiali e le sue foto
                (le stesse schede del PDF), poi quello che non è legato a nessuna fase. */}
            <BloccoRiepilogo titolo={t("Giornata")}>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{t("Data")}</span>
                <span className="text-foreground">{dayLabel}</span>
              </div>
              {/* Con le presenze della squadra le ore sono lì sotto: la riga «Vedi presenze squadra» era un doppione. */}
              {!confermaCliente && !(oreLavorate === "" && Object.keys(presenzeSel).length > 0) && <div className="flex justify-between gap-3 text-sm">
                <span className="text-muted-foreground">{t("Le tue ore ordinarie")}</span>
                <span className="text-primary font-bold">{oreNonMie ? t("Le registra il capocantiere") : oreLavorate === "" ? t("Da indicare") : oreBrevi(Number(oreLavorate))}</span>
              </div>}
              {confermaCliente && <p className="text-xs text-muted-foreground">{t("Conferma del cliente, senza nuove ore o presenze.")}</p>}
              {Object.keys(presenzeSel).length > 0 && (
                <div className="space-y-1 border-t border-border pt-2">
                  <p className="text-xs font-medium text-muted-foreground">{t("Presenze squadra")}</p>
                  {squadra.filter(m => m.key in presenzeSel).map(m => (
                    <div key={m.key} className="flex items-start justify-between gap-3 text-sm">
                      <span className="min-w-0 break-words">{m.nome}{m.subappaltatore_id ? " · sub" : ""}</span>
                      <span className="shrink-0 font-semibold">{presenzeSel[m.key] === "" ? t("Da indicare") : `${presenzeSel[m.key]} h`}</span>
                    </div>
                  ))}
                </div>
              )}
              {!confermaCliente && !oreNonMie && straordinarioDaInviare > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">{t("Ore straordinario")}</span>
                  <span className="text-primary font-bold">{oreInTesto(straordinarioDaInviare)}</span>
                </div>
              )}
              {!confermaCliente && parti.avanzamento && puoDichiararePercentuali && !fasiCommessa.length && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">{t("Avanzamento")}</span>
                  <span className="text-primary font-bold">{percentuale}%</span>
                </div>
              )}
            </BloccoRiepilogo>

            {!confermaCliente && parti.mezzi && numeroMezziUsati>0 && <BloccoRiepilogo titolo={t("Mezzi e attrezzature")}>
              {!mezziAmmessi && <p className="text-xs text-muted-foreground">{t("Viene registrato solo l’utilizzo, senza spostare i mezzi.")}</p>}
              {Object.entries(mezziSel).filter(([,v])=>v.usato).map(([id,v])=><p key={id} className="text-sm">
                {[(mezziPerArrivo.data??[]).find(m=>m.id===id)?.nome ?? t("Mezzo dichiarato"),
                  v.ore_lavorate && moduloCantiere.rilevazioni_mezzi?.ore && v.ore_lavorate+" h",
                  v.litri_consumati && moduloCantiere.rilevazioni_mezzi?.consumo && v.litri_consumati+" l"].filter(Boolean).join(" · ")}
              </p>)}
            </BloccoRiepilogo>}
            {fasiSelezionate.map(f => {
              const materialiFase = Object.values(materialiSel).filter(m => faseDiAppartenenza(m.faseId, idsFasiDichiarate) === f.id);
              const fotoFaseConto = fotoUrls.filter(u => faseDiAppartenenza(fotoFase[u], idsFasiDichiarate) === f.id).length;
              const finale = percentualiFinali.get(f.id) ?? fasiDichiarate[f.id];
              const esito = !puoDichiararePercentuali ? t(workDay === today ? "lavorata oggi" : "lavorata nella giornata") : finale === 100 ? t("✓ completata") : `→ ${finale}%`;
              return (
                <BloccoRiepilogo key={f.id} titolo={f.name} dettaglio={<span className="shrink-0 text-xs font-semibold text-primary">{esito}</span>}>
                  {materialiFase.length === 0 && fotoFaseConto === 0 && <p className="text-xs text-muted-foreground">{t("Nessun materiale né foto legati a questa fase.")}</p>}
                  {materialiFase.map((m, i) => (
                    <p key={i} className="text-sm text-foreground">
                      {m.nome} <span className="font-semibold text-primary">× {m.quantita} {m.unita || t("· unità da scegliere")}</span>
                    </p>
                  ))}
                  {fotoFaseConto > 0 && <p className="text-sm text-foreground">{t("{n} foto di questa fase", { n: fotoFaseConto })}</p>}
                </BloccoRiepilogo>
              );
            })}

            {(materialiGenerali.length > 0 || fotoGenerali > 0 || fasiSelezionate.length === 0) && (
              <BloccoRiepilogo titolo={t(fasiSelezionate.length ? "Altro" : "Foto e materiali")}>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">{t("Foto")}</span>
                  <span className="text-foreground">{t("{n} foto", { n: fasiSelezionate.length ? fotoGenerali : fotoUrls.length })}</span>
                </div>
                {materialiGenerali.length > 0 && (
                  <div className="border-t border-border pt-2">
                    <p className="mb-1 text-xs text-muted-foreground">{t("Materiali usati")}</p>
                    {materialiGenerali.map((m, i) => (
                      <p key={i} className="text-sm text-foreground">
                        {m.nome} <span className="font-semibold text-primary">× {m.quantita} {m.unita || t("· unità da scegliere")}</span>
                      </p>
                    ))}
                  </div>
                )}
              </BloccoRiepilogo>
            )}

            {reso.righe.length > 0 && (
              <BloccoRiepilogo titolo={t("Torna in magazzino")}>
                {reso.righe.map(r => (
                  <p key={idRigaReso(r)} className="text-sm text-foreground">
                    {r.name} <span className="font-semibold text-primary">× {formatoQuantitaMagazzino.format(r.quantita)} {r.unita}</span>
                  </p>
                ))}
              </BloccoRiepilogo>
            )}

            {valoriDaRivedere.length > 0 && (
              <BloccoRiepilogo titolo={t("Altre informazioni")}>
                {valoriDaRivedere.map(v => (
                  <div key={`${v.chiave}@${v.phase_id ?? ""}`} className="flex justify-between gap-3 text-sm">
                    <span className="min-w-0 text-muted-foreground">{v.etichetta}{v.fase_nome ? ` · ${v.fase_nome}` : ""}</span>
                    <span className="min-w-0 break-words text-right text-foreground">{valoreInTesto(v)}</span>
                  </div>
                ))}
              </BloccoRiepilogo>
            )}

            {descrizione && (
              <BloccoRiepilogo titolo={t("Descrizione")}>
                <p dir="auto" className="whitespace-pre-line text-sm text-foreground">{descrizione}</p>
              </BloccoRiepilogo>
            )}

            {/* Firma dell'autore su OGNI rapportino: finisce nel PDF generato
                all'invio. Facoltativa, ma il pad qui la rende un gesto solo. */}
            <details className="rounded-2xl border px-3 py-1 [&[open]]:pb-3">
              <summary className="cursor-pointer py-2.5 text-sm font-semibold">{t("La tua firma · facoltativa")}{firmaOperaio ? " · " + t("aggiunta") : ""}</summary>
              <p className="mb-2 text-xs text-muted-foreground">{t("Questa è la firma di chi compila, non del cliente.")}</p>
              <FirmaPad
                label={t(isCapocantiere ? "Firma del capocantiere (facoltativa)" : isCaposquadra ? "Firma del caposquadra (facoltativa)" : "Firma dell'operaio (facoltativa)")}
                onChange={setFirmaOperaio}
              />
            </details>
          </>
        )}

        {/* ── Step 3: Firma del cliente (solo fine lavori) ── */}
        {step === 3 && lavoro_completato && (
          <>
            <h2 className="text-lg font-black text-foreground md:text-xl">{t("Firma del cliente")}</h2>
            <p className="text-sm text-muted-foreground">
              {t("La firma conferma i lavori indicati. Non approva costi extra: il verbale formale con eventuali riserve si manda da firmare via email, dal tab Collaudo.")}
            </p>

            <BloccoRiepilogo titolo={t("Da mostrare al cliente")}>
              <p className="text-sm font-semibold">{dayLabel}</p>
              <p dir="auto" className="whitespace-pre-line text-sm">{descrizione}</p>
              <p className="text-xs text-muted-foreground">{t("{n} foto allegate · I dati completi sono nel PDF del rapporto.", { n: fotoUrls.length })}</p>
            </BloccoRiepilogo>

            <div className="rounded-2xl border border-border bg-background p-4 shadow-sm">
              <label htmlFor="firma-cliente-nome" className="mb-2 block text-sm font-semibold text-foreground">{t("Nome e cognome del cliente")}</label>
              <input
                id="firma-cliente-nome"
                autoComplete="name"
                type="text"
                className="w-full rounded-xl border border-border bg-muted/60 px-4 py-3 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                placeholder={t("Es: Mario Rossi")}
                value={firmaClienteNome}
                onChange={e => setFirmaClienteNome(e.target.value)}
              />
            </div>

            <FirmaPad label={t("Firma del cliente")} onChange={setFirmaCliente} />

            {firmeMancanti && (
              <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-700">
                {t("Per inviare il collaudo servono la firma del cliente e il suo nome e cognome.")}
              </p>
            )}
          </>
        )}
        </fieldset>
      </div>

      {/* On mobile the actions stay at the viewport bottom, even when the
          outer page and main have different scroll heights. The pb-24 above
          keeps the last field visible; CampoLayout hides the app bottom nav. */}
      <div ref={barraInBasso} className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-background px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_24px_rgba(15,23,42,0.06)] md:sticky md:inset-x-auto md:z-20 md:px-4 md:pb-3">
        {bozza.conflict && <p role="alert" className="mb-1 text-sm font-semibold text-red-800 dark:text-red-200">{bozza.saveError}</p>}
        {!reportAuthorization.send && <p role="status" className="mb-1.5 text-xs text-muted-foreground">{t("Non puoi inviare questo rapportino. La bozza resta sul dispositivo.")}</p>}
        {/* Avanti grigio senza spiegazione (collaudo 24/11): ora si dice cosa manca. */}
        {!saving && !ripresaDecisa && !daRifare && (
          <p role="status" className="mb-1.5 text-xs font-semibold text-primary">{t("Prima scegli in alto: riprendi la bozza o parti da un modulo vuoto.")}</p>
        )}
        {!saving && ripresaDecisa && !dayAllowed && (
          <p role="status" className="mb-1.5 text-xs font-semibold text-amber-700">{t("Questa giornata non si può più inviare: scegline un'altra.")}</p>
        )}
        <div className="mb-1.5 flex min-w-0 items-center gap-2">
          <RapportinoSiteContext orderId={orderId} companyId={companyId} compatto dettagli />
          {riepilogoRapido && isUltimoStep && <p className="max-w-[40%] truncate text-xs text-muted-foreground" title={riepilogoRapido}>{riepilogoRapido}</p>}
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => void goBack()}
            aria-label={t(step === 1 ? "Esci dal modulo" : "Passo precedente")}
            disabled={saving || uploadingFoto}
            className="bg-muted border border-border text-foreground font-semibold py-3.5 px-6 rounded-full active:bg-muted transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            disabled={bozza.conflict || saving || uploadingFoto || vocaleVisibile || verificaInCorso || verificaFallita || clienteNonConsentito || (!lavoro_completato && flusso.soloTimbratura && !daRifare) || !dayAllowed || (!ripresaDecisa && !daRifare) || (lavoro_completato && !descrizione.trim()) || (isUltimoStep && (!reportAuthorization.send || firmeMancanti || (lavoro_completato && !online)))}
            className="flex min-h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-2 py-2.5 text-center text-sm font-bold text-primary-foreground disabled:opacity-60 motion-safe:transition-transform motion-safe:active:scale-[0.98] sm:text-base"
          >
            {saving ? (
              <><Loader2 className="size-5 motion-safe:animate-spin" aria-hidden="true" /> {t("Invio in corso…")}</>
            ) : isUltimoStep && !online ? (
              <><WifiOff className="size-4 shrink-0" aria-hidden="true" /> {t(lavoro_completato ? "Torna online per il collaudo" : "Metti il rapportino in coda")}</>
            ) : !isUltimoStep ? (
              <>
                {t("Avanti")}
                <ChevronRight className="w-5 h-5" />
              </>
            ) : (
              <>
                <Send className="w-5 h-5" />
                {t(lavoro_completato ? "Invia il collaudo" : daRifare ? "Rimanda il rapportino" : chiudeGiornata ? "Invia e chiudi la giornata" : "Invia rapportino")}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
