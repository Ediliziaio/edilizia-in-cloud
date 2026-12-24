/** Le voci italiane di ElevenLabs con cui parlano gli assistenti: quali si usano, per cosa e quale è la predefinita. */
import { useEffect, useMemo, useRef, useState } from "react";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Stato } from "@/components/admin/ai-shared/Pezzi";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Download, RefreshCw, Square, ToggleLeft, ToggleRight, Volume2 } from "lucide-react";
import {
  useElevenLabsVoicesDB, useElevenLabsVoicesAPI, useSyncVoicesToDB,
  useToggleVoiceActive, useSetDefaultVoice, useUpdateVoiceUseCase,
} from "@/hooks/useAdminElevenLabsVoices";
import { toast } from "sonner";

const USE_CASE_LABELS: Record<string, string> = {
  agent: "Assistenti",
  narration: "Narrazione",
  general: "Generale",
};

const GENDER_LABELS: Record<string, string> = {
  male: "Uomo",
  female: "Donna",
  neutral: "Neutro",
};

/** Si ascolta una voce alla volta: aprirne un'altra ferma quella in corso. */
type PreviewSubscriber = (playingId: string | null) => void;
const subscribers = new Set<PreviewSubscriber>();
let currentAudio: HTMLAudioElement | null = null;
let currentId: string | null = null;

function notifyAll(id: string | null) {
  currentId = id;
  subscribers.forEach((s) => s(id));
}

function playPreview(id: string, url: string) {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  const audio = new Audio(url);
  currentAudio = audio;
  notifyAll(id);
  audio
    .play()
    .catch((err) => {
      notifyAll(null);
      currentAudio = null;
      toast.error(
        "Impossibile riprodurre l'anteprima: " +
          (err instanceof Error ? err.message : "autoplay bloccato?"),
      );
    });
  audio.onended = () => {
    if (currentAudio === audio) {
      currentAudio = null;
      notifyAll(null);
    }
  };
  audio.onerror = () => {
    if (currentAudio === audio) {
      currentAudio = null;
      notifyAll(null);
    }
  };
}

function stopPreview() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
    notifyAll(null);
  }
}

function usePlayingPreview(): string | null {
  const [id, setId] = useState<string | null>(currentId);
  useEffect(() => {
    const sub: PreviewSubscriber = (v) => setId(v);
    subscribers.add(sub);
    return () => {
      subscribers.delete(sub);
    };
  }, []);
  return id;
}

export function ElevenLabsVoiceConfig() {
  const { data: dbVoices = [], isLoading: dbLoading, error: dbError } = useElevenLabsVoicesDB();
  const {
    data: apiVoices = [],
    isLoading: apiLoading,
    isError: apiError,
    refetch: refetchAPI,
  } = useElevenLabsVoicesAPI();

  const syncMutation = useSyncVoicesToDB();
  const toggleActiveMutation = useToggleVoiceActive();
  const setDefaultMutation = useSetDefaultVoice();
  const updateUseCaseMutation = useUpdateVoiceUseCase();

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [filterUseCase, setFilterUseCase] = useState<string>("all");
  const [search, setSearch] = useState("");

  // Uscendo dalla pagina l'ascolto si ferma.
  const stopRef = useRef(stopPreview);
  useEffect(() => stopRef.current, []);

  const handleToggleActive = (id: string, val: boolean) => {
    setTogglingId(id);
    toggleActiveMutation.mutate(
      { id, is_active: val },
      { onSettled: () => setTogglingId(null) },
    );
  };

  const handleSync = () => {
    syncMutation.mutate(apiVoices);
  };

  const filteredVoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dbVoices.filter((v) => {
      if (filterUseCase !== "all" && v.use_case !== filterUseCase) return false;
      if (q) {
        const hay = `${v.name} ${v.voice_id} ${v.language}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dbVoices, filterUseCase, search]);

  const defaultVoiceId = dbVoices.find((v) => v.is_default)?.id ?? null;

  const activeCount = filteredVoices.filter((v) => v.is_active).length;
  const allActive = filteredVoices.length > 0 && activeCount === filteredVoices.length;
  const inAscolto = usePlayingPreview();

  const bulkToggle = async (activate: boolean) => {
    // Solo le voci in elenco: quelle nascoste dai filtri non si toccano.
    const targets = filteredVoices.filter((v) => v.is_active !== activate);
    if (targets.length === 0) return;
    for (const v of targets) {
      toggleActiveMutation.mutate({ id: v.id, is_active: activate });
    }
    toast.success(
      `${targets.length} voci ${activate ? "attivate" : "disattivate"}`,
    );
  };

  const apiKeyMissing = apiError && apiVoices.length === 0;

  return (
    <>
      <ComandiPagina
        azioni={
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={handleSync} disabled={syncMutation.isPending || apiVoices.length === 0}>
            <Download aria-hidden="true" />{syncMutation.isPending ? "Importo…" : `Importa le voci (${apiVoices.length})`}
          </Button>
        }
        altre={[
          { etichetta: "Rileggi da ElevenLabs", icona: RefreshCw, onSelect: () => void refetchAPI(), disabled: apiLoading },
          { etichetta: "Attiva le voci in elenco", icona: ToggleRight, onSelect: () => void bulkToggle(true), disabled: !filteredVoices.length || allActive || toggleActiveMutation.isPending },
          { etichetta: "Spegni le voci in elenco", icona: ToggleLeft, onSelect: () => void bulkToggle(false), disabled: activeCount === 0 || toggleActiveMutation.isPending },
        ]}
      />
      {apiKeyMissing && <Avviso critico>Non riesco a leggere le voci da ElevenLabs: di solito manca la chiave ELEVENLABS_API_KEY tra i segreti di Supabase.</Avviso>}
      {dbError && <Avviso critico>Non riesco a leggere le voci salvate: {(dbError as Error).message}</Avviso>}

      <NumeriPagina inAttesa={dbLoading} numeri={[
        { nome: "Voci salvate", valore: dbVoices.length },
        { nome: "Attive", valore: dbVoices.filter((v) => v.is_active).length },
        { nome: "Su ElevenLabs", valore: apiLoading ? "…" : apiError ? "—" : apiVoices.length, spiega: "Le voci italiane del nostro conto ElevenLabs" },
        { nome: "Predefinita", valore: dbVoices.find((v) => v.is_default)?.name ?? "—" },
      ]} />

      {dbVoices.length > 0 && (
        <BarraElenco label="Filtra le voci" destra={<p className="flex h-8 items-center text-xs text-muted-foreground">{activeCount} attive su {filteredVoices.length}</p>}>
          <CampoRicerca etichetta="Cerca una voce" placeholder="Nome, codice, lingua…" valore={search} onCambia={setSearch} />
          <Select value={filterUseCase} onValueChange={setFilterUseCase}>
            <SelectTrigger aria-label="Uso" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutti gli usi</SelectItem>
              {Object.entries(USE_CASE_LABELS).map(([k, nome]) => <SelectItem key={k} value={k}>{nome} ({dbVoices.filter((v) => v.use_case === k).length})</SelectItem>)}
            </SelectContent>
          </Select>
        </BarraElenco>
      )}

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {dbLoading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : filteredVoices.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              <p>{dbError ? "Elenco non disponibile." : dbVoices.length === 0 ? "Nessuna voce salvata: importale da ElevenLabs." : "Nessuna voce con questi filtri."}</p>
              {dbVoices.length > 0 && (search || filterUseCase !== "all") && (
                <Button variant="link" size="sm" className="text-xs" onClick={() => { setSearch(""); setFilterUseCase("all"); }}>Togli i filtri</Button>
              )}
            </div>
          ) : (
            <ElencoTabella
              nome="Voci"
              righe={filteredVoices}
              chiave={(v) => v.id}
              classeRiga={(v) => !v.is_active && "text-muted-foreground"}
              colonne={[
                { titolo: "Voce", cella: (v) => v.name },
                { titolo: "Predefinita", telefono: "destra", cella: (v) => v.id === defaultVoiceId ? <Stato tono="buono">Predefinita</Stato> : (
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setDefaultMutation.mutate(v.id)} disabled={setDefaultMutation.isPending}>Usa questa</Button>
                ) },
                { titolo: "Tipo", cella: (v) => v.gender ? GENDER_LABELS[v.gender] ?? v.gender : "—" },
                { titolo: "Lingua", cella: (v) => v.language.toUpperCase() },
                { titolo: "Codice", cella: (v) => v.voice_id, classe: "text-xs text-muted-foreground" },
              ]}
              comandi={(v) => (
                <>
                  {v.preview_url && (
                    <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={inAscolto === v.id ? `Ferma ${v.name}` : `Ascolta ${v.name}`}
                      onClick={() => inAscolto === v.id ? stopPreview() : playPreview(v.id, v.preview_url as string)}>
                      {inAscolto === v.id ? <Square className="h-4 w-4 text-primary" /> : <Volume2 className="h-4 w-4" />}
                    </Button>
                  )}
                  <Select value={v.use_case ?? "general"} onValueChange={(uso) => updateUseCaseMutation.mutate({ id: v.id, use_case: uso as "agent" | "narration" | "general" })}>
                    <SelectTrigger aria-label={`Uso di ${v.name}`} className="h-8 w-28 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>{Object.entries(USE_CASE_LABELS).map(([k, nome]) => <SelectItem key={k} value={k}>{nome}</SelectItem>)}</SelectContent>
                  </Select>
                  <Switch aria-label={`Voce attiva: ${v.name}`} checked={v.is_active} onCheckedChange={(x) => handleToggleActive(v.id, x)} disabled={togglingId === v.id} />
                </>
              )}
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}
