/**
 * StepBom — Step 4 wizard: composizione serramenti (BOM).
 *
 * Tabella editabile: tipologia, materiale, vetro, misure, quantità, prezzo.
 * Aggiungi/duplica/elimina riga. Import da sopralluogo Infissi v6 (Wave 4).
 *
 * Ogni finestra ha in fondo al box i suoi complementi (tapparella, zanzariera,
 * cassonetto, persiana), con le sue misure e il modello già usato nel
 * preventivo: vedi ComplementiFinestra e lib/serramenti/complementiFinestra.
 */
import { toast } from "sonner";
import { DisegnoDellaRiga, MiniaturaDisegnoRiga } from "@/components/serramenti/AnteprimaDisegnoFamiglia";
import { AiSerramentiDraftLauncher } from './AiSerramentiDraftLauncher';
import { useAuth } from '@/contexts/AuthContext';
import { consentiPreventivoConversazionale } from '@/lib/preventivi/quoteRollout';
import { configDaFamiglia, disegnoDaConfig, formaDaConfig } from "@/lib/serramenti/disegnoDaFamiglia";
import { MisureForma, chiedeMisureForma } from "@/components/serramenti/MisureForma";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { RectangleVertical, Plus, Trash2, Copy, Loader2, Upload, HelpCircle, Package, Sparkles, Gift, Euro, FileText, ChevronDown } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import { ListinoPickerDialog, type ListinoPickResult } from "./ListinoPickerDialog";
import { calcolaPrezzoProdotto, calcolaPosaInclusa, applyMaggiorazioniAssi, listinoSenzaPrezzoDiVendita } from "@/lib/serramenti/pricing";
import { useFamilies, useFamily } from "@/hooks/useFamilies";
import type { FamilyWithAxes } from "@/types/articleFamily";
import { useSupplierProductLines } from "@/features/serramenti-listini/hooks/useSupplierProductLines";
import type { SupplierProductLine } from "@/features/serramenti-listini/types";
import { ServiziSection } from "./ServiziSection";
import { AccessoriSection } from "./AccessoriSection";
import {
  useAddSerramento, useUpdateSerramento, useDeleteSerramento, useImportDaSopralluogo,
  useListinoFamiliesByIds, useListinoGriglia, useTariffeManodopera,
  useAddAccessori, useUpdateAccessorio, useDeleteAccessorio,
} from "@/lib/serramenti/queries";
import { useListinoMacrocategorie } from "@/hooks/useListinoMacrocategorie";
import {
  SR_TIPOLOGIE_SERRAMENTO, SR_MATERIALI,
} from "@/types/serramenti";
import type { SrProgettoDetail, SrSerramentoRow, SrMaterialePrincipale } from "@/types/serramenti";
import { calcolaM2 } from "@/lib/serramenti/calcoli";
import { SrCard, SrCallout } from "@/lib/serramenti/wizardUI";
import { formatEuro, formatNumero } from "@/lib/serramenti/format";
import type { ListinoFamily } from "@/lib/serramenti/api";
import { DynamicFieldsRenderer } from "@/components/listino/DynamicFieldsRenderer";
import { useListinoCategorie } from "@/hooks/useListinoCategorie";
import { useSchedeLinea } from "@/hooks/useSchedeLinea";
import { lineaDellaRiga, schedaVuota, trovaSchedaLinea } from "@/lib/listino/schedeLinea";
import { SchedaLineaCompatta } from "./SchedaLineaCompatta";
import { SceltaVariante } from "./SceltaVariante";
import { SceltaColoriDentroFuori } from "./SceltaColoriDentroFuori";
import { CHIAVE_CATALOGO_COLORI, leggiCatalogoColori, guidaPrezzoColori, testiColoriCatalogo, verificaColori } from "@/lib/serramenti/catalogoColori";
import { snapshotColori } from "@/lib/serramenti/coloriDentroFuori";
import { gruppiColori, pulisciVoci, scelteDopo, testoScelta, vociDi } from "@/lib/listino/scelteVariante";
import {
  CODICE_ASSE_COLORE, MISURA_DI_CONFRONTO_MM, PREZZO_DI_CONFRONTO, cambiaLato, fasceDeiLati, leggiColori, sceltaPerIlPrezzo, type LatoColore,
} from "@/lib/serramenti/coloriDentroFuori";
import { Checkbox } from "@/components/ui/checkbox";
import { misuraDaTesto, prezzoDaTesto, quantitaDaTesto } from "@/lib/serramenti/righePreventivo";
import { arrotondaPrezzo, cambiaLeScelte, haPrezzoAMano, scelteDellaRiga, segnaPrezzoAMano, toccaLaFornitura } from "@/lib/serramenti/prezzoAManoRiga";
import { ATTESA_MISURA_MS, CampoNumeroVivo } from "@/components/serramenti/CampoNumeroVivo";
import { TornaAlListino } from "@/components/serramenti/TornaAlListino";
import { IntestazioneRigheSerramenti, RigaSerramentoChiusa } from "@/components/serramenti/RigaSerramentoChiusa";
import { salvaPoiSincronizza } from "@/lib/serramenti/salvataggioSequenziale";
import { preferenzeDaRiga } from "@/lib/serramenti/pickerListino";
import { conAssiVisibili, normalizzaSelezione, codiciVisibili } from "@/lib/serramenti/assiCondizionati";
import { ComplementiFinestra, ComplementiSuTutteLeFinestre, EliminaComplementoDialog } from "./ComplementiFinestra";
import { useComplementiFinestre } from "./useComplementiFinestre";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  progettoId: string;
  detail: SrProgettoDetail;
  modelId?: import("@/lib/serramenti/quoteModel").SrQuoteModelId;
}

type ManualPricingMode = "prodotto" | "corpo";

export function StepBom({ progettoId, detail, modelId }: Props) {
  const tr = useT();
  const {effectiveCompany}=useAuth();
  const localAi=consentiPreventivoConversazionale(effectiveCompany?.id);
  const addMut = useAddSerramento(progettoId);
  const updateMut = useUpdateSerramento(progettoId);
  const deleteMut = useDeleteSerramento(progettoId);
  const importMut = useImportDaSopralluogo(progettoId);
  const [toDelete, setToDelete] = useState<SrSerramentoRow | null>(null);
  // Con la finestra si tolgono anche i suoi accessori (la tapparella di quella
  // finestra), salvo scelta contraria: il database li lascerebbe scollegati.
  const [eliminaAccessori, setEliminaAccessori] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [listinoOpen, setListinoOpen] = useState(false);
  // Dialog "Aggiungi a mano": form libero per voci off-listino con
  // possibilita' di marcare come Regalo/Omaggio (prezzo=0).
  const [manualDialogOpen, setManualDialogOpen] = useState(false);
  // Conferma import sopralluogo: invece di `confirm()` nativo (UX scadente,
  // bloccante, brutto su mobile) usiamo un AlertDialog gestito.
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  // La scelta fatta una volta per tutte le righe: la applica ogni riga con il
  // proprio ricalcolo (vedi BulkAssiActions).
  const [richiestaBulk, setRichiestaBulk] = useState<RichiestaBulkAsse | null>(null);
  const [richiestaBulkColore, setRichiestaBulkColore] = useState<RichiestaBulkColore | null>(null);
  const [richiestaBulkPosa, setRichiestaBulkPosa] = useState<RichiestaBulkPosa | null>(null);

  const serramenti = detail.serramenti;

  // Le famiglie con assi e valori: servono per sapere quali variabili sono
  // comuni alle righe e si possono decidere in una volta sola.
  const { families: famiglieConAssi } = useFamilies();

  // Configurazione rapida: la posizione nuova parte dalle scelte dell'ultima
  // presa dal listino (linea, colore, vetro) e dai suoi colori scritti a mano.
  const ultimaDaListino = useMemo(
    () => [...serramenti].sort((a, b) => (b.position ?? 0) - (a.position ?? 0)).find((s) => s.family_id),
    [serramenti],
  );
  const preferenzeAssi = useMemo(
    () => preferenzeDaRiga(ultimaDaListino, famiglieConAssi),
    [ultimaDaListino, famiglieConAssi],
  );

  // Pre-fetch SOLO le famiglie referenziate dalle righe BOM correnti: un
  // elenco generico si fermava ai primi 100 articoli, e una riga con un
  // articolo oltre quelli appariva "off-listino", coi campi
  // Materiale/Serie/Vetro/Colore.
  const familyIdsBOM = useMemo(
    () => Array.from(new Set(serramenti.map((s) => s.family_id).filter(Boolean) as string[])),
    [serramenti],
  );
  const { data: allFamilies = [] } = useListinoFamiliesByIds(familyIdsBOM);
  const familiesById = useMemo(() => {
    const m = new Map<string, ListinoFamily>();
    allFamilies.forEach((f) => m.set(f.id, f));
    return m;
  }, [allFamilies]);

  // Mappa tariffaId -> prezzo vendita, per ricalcolare la POSA inclusa nel
  // prezzo unitario quando l'utente modifica L/A/Q in una riga BOM da listino.
  // Senza, la posa configurata sull'articolo veniva sottratta silenziosamente
  // dal ricalcolo -> margine eroso.
  const { data: tariffe = [] } = useTariffeManodopera();
  const tariffePrezzi = useMemo(() => {
    const m = new Map<string, number>();
    tariffe.forEach((t) => { if (t.prezzo_vendita != null) m.set(t.id, Number(t.prezzo_vendita)); });
    return m;
  }, [tariffe]);

  const { lines: supplierLines = [] } = useSupplierProductLines({
    enabled: familyIdsBOM.length > 0,
  });
  const supplierLineMap = useMemo(() => {
    const m = new Map<string, SupplierProductLine>();
    supplierLines.forEach((line) => m.set(line.id, line));
    return m;
  }, [supplierLines]);

  // Mappa categoria → macrocategoria_id per lookup scheda tecnica nella row.
  const { categorie } = useListinoCategorie();
  const catToMacro = useMemo(() => {
    const m = new Map<string, string>();
    categorie.forEach((c) => {
      if (c.macrocategoria_id) m.set(c.id, c.macrocategoria_id);
    });
    return m;
  }, [categorie]);

  // Mappa macroId → nome macrocategoria per breadcrumb header riga
  // ("MACROCATEGORIA · ARTICOLO"). Le macro sono gia' fetched in alto
  // tramite useListinoMacrocategorie (caching React Query).
  // Il hook dà `macrocategorie`, non `data`: prima la mappa restava vuota e la
  // pillola della macrocategoria non compariva mai nella testata della riga.
  const { macrocategorie: macrosAll } = useListinoMacrocategorie();
  const macroIdToNome = useMemo(() => {
    const m = new Map<string, string>();
    macrosAll.forEach((mc) => m.set(mc.id, mc.nome));
    return m;
  }, [macrosAll]);

  // ─── Complementi delle finestre ──────────────────────────────────────────
  // Tapparella, zanzariera, cassonetto e persiana stanno nel box della loro
  // finestra: la logica è in useComplementiFinestre, qui solo dove si salvano.
  const addComplementiMut = useAddAccessori(progettoId);
  const updateComplementoMut = useUpdateAccessorio(progettoId);
  const deleteComplementoMut = useDeleteAccessorio(progettoId);
  const complementi = useComplementiFinestre({
    serramenti,
    accessori: detail.accessori,
    famiglie: famiglieConAssi,
    macrocategorie: macrosAll,
    categorie,
    tariffePrezzi,
    supplierLineMap,
    salvataggi: {
      aggiungi: (righe) => addComplementiMut.mutateAsync(righe),
      aggiorna: (id, patch) => updateComplementoMut.mutate({ id, patch }),
      elimina: (id) => deleteComplementoMut.mutate(id),
      inCorso: addComplementiMut.isPending,
    },
  });

  // Nuovo flow: ListinoPicker ritorna già misure + prezzo unitario calcolato
  // (incluso eventuale posa configurata sul prodotto). Niente più auto-create
  // riga manodopera separata — la posa è dentro il prezzo della posizione.
  const handlePickFromListino = (item: ListinoPickResult) => {
    const qty = item.quantita || 1;
    const prezzoUnitarioFinal = item.prezzo_unitario ?? 0;
    addMut.mutate(
      {
        tipologia: "finestra_2ante",
        tipologia_label: item.family_nome,
        ambiente: item.ambiente ?? null,
        // Materiale: NON forzato qui. La riga da listino legge il materiale
        // dalla scheda tecnica della family (custom_field_values.materiale_profilo)
        // -> evitiamo l'inconsistenza "header dice Alluminio ma scheda dice PVC".
        // L'header SerramentoRow gestisce il fallback su isFromListino.
        materiale: null,
        larghezza_mm: item.larghezza_mm,
        altezza_mm: item.altezza_mm,
        quantita: qty,
        prezzo_unitario: prezzoUnitarioFinal,
        prezzo_totale: prezzoUnitarioFinal * qty,
        position: serramenti.length,
        family_id: item.family_id,
        listino_voce_id: item.griglia_id ?? null,
        supplier_catalog_id: item.supplier_catalog_id ?? null,
        supplier_product_line_id: item.supplier_product_line_id ?? null,
        fornitura_listino: item.fornitura_listino,
        serie: item.fornitura_listino?.serie ?? null,
        valori_assi: item.valori_assi ?? {},
        // Il colore vero scelto dentro la fascia (Grigio antracite dentro «Colore Standard»).
        scelte_assi: item.scelte_assi ?? {},
        // Il disegno si congela ora: un listino cambiato dopo non cambia il PDF di questo preventivo.
        disegno_config: item.disegno_config ?? null,
        // Una finestra con la variabile «Colore»: il popup scrive sempre i due colori (anche se uguali) e valgono quelli.
        // Un complemento con la variabile ha una scelta sola e i due testi vuoti; senza la variabile si ereditano
        // dall'ultima riga da listino.
        colore_interno: item.colore_interno ?? (item.valori_assi?.colore ? null : (ultimaDaListino?.colore_interno ?? null)),
        colore_esterno: item.colore_esterno ?? (item.valori_assi?.colore ? null : (ultimaDaListino?.colore_esterno ?? null)),
        // La nota della riga è quella del commerciale e il PDF la stampa come
        // «Note tecniche». Il conto del prezzo non è una nota: finiva nel PDF in
        // formato inglese («1.68 m² × €600.00/m²») e restava vecchio appena si
        // cambiavano linea, colore o misure, accanto a un prezzo diverso.
        note: item.note_tecniche?.join("\n") || null,
      },
      { onSuccess: (created) => setExpanded(created.id) },
    );
  };

  /**
   * Submit del dialog "Aggiungi a mano": crea una riga BOM off-listino
   * con i campi liberi inseriti dal commerciale. Se `isOmaggio` e' true
   * forza prezzo a 0 e aggiunge marcatore nelle note (riconosciuto dal
   * badge "Omaggio" nell'header riga).
   */
  const handleManualSubmit = (form: {
    mode: ManualPricingMode;
    nome: string;
    descrizione: string;
    quantita: number;
    prezzo_unitario: number;
    isOmaggio: boolean;
    ambiente?: string | null;
    poiUnAltra?: boolean;
  }) => {
    const q = form.mode === "corpo" ? 1 : Math.max(1, form.quantita || 1);
    const prezzo = form.isOmaggio ? 0 : form.prezzo_unitario;
    const noteParts: string[] = [];
    if (form.isOmaggio) noteParts.push("🎁 OMAGGIO");
    if (form.mode === "corpo") noteParts.push("A CORPO");
    if (form.descrizione.trim()) noteParts.push(form.descrizione.trim());
    addMut.mutate(
      {
        // Tipologie interne per righe non agganciate al listino. Evitano di
        // confondere voci libere / importi a corpo con una "vetrata fissa".
        tipologia: form.mode === "corpo" ? "a_corpo" : "voce_manuale",
        tipologia_label: form.nome.trim() || "Voce custom",
        materiale: null,
        quantita: q,
        prezzo_unitario: prezzo,
        prezzo_totale: prezzo * q,
        position: serramenti.length,
        note: noteParts.join(" · ") || null,
        ambiente: form.ambiente?.trim() || null,
      },
      {
        onSuccess: (created) => {
          // «Aggiungi e un'altra»: il popup resta aperto e la riga nuova non si apre sotto.
          if (form.poiUnAltra) return;
          setExpanded(created.id);
          setManualDialogOpen(false);
        },
      },
    );
  };

  const handleDuplicate = (s: SrSerramentoRow) => {
    // Duplica TUTTI i campi rilevanti, inclusi i link al listino. Prima
    // family_id / listino_voce_id / macrocategoria_override_id / metri_quadri
    // venivano persi -> duplicando una riga "da listino" la copia finiva
    // off-listino (stessa root cause del bug INSERT in api.ts).
    addMut.mutate({
      tipologia: s.tipologia,
      tipologia_label: s.tipologia_label,
      ambiente: s.ambiente,
      materiale: s.materiale,
      serie: s.serie,
      vetro: s.vetro,
      apertura: s.apertura,
      colore_interno: s.colore_interno,
      colore_esterno: s.colore_esterno,
      larghezza_mm: s.larghezza_mm,
      altezza_mm: s.altezza_mm,
      quantita: s.quantita,
      metri_quadri: s.metri_quadri,
      prezzo_unitario: s.prezzo_unitario,
      prezzo_totale: s.prezzo_totale,
      family_id: s.family_id,
      listino_voce_id: s.listino_voce_id,
      supplier_catalog_id: s.supplier_catalog_id,
      supplier_product_line_id: s.supplier_product_line_id,
      fornitura_listino: s.fornitura_listino,
      macrocategoria_override_id: s.macrocategoria_override_id,
      valori_assi: s.valori_assi ?? {},
      scelte_assi: s.scelte_assi ?? {},
      disegno_config: s.disegno_config ?? null,
      // «Solo fornitura» segue la copia: il prezzo copiato è già senza posa.
      posa_esclusa: s.posa_esclusa ?? false,
      position: serramenti.length,
      note: s.note,
    }, {
      // La copia nasce coi complementi della finestra: la sua tapparella, la sua zanzariera.
      onSuccess: (creata) => complementi.duplicaComplementi(s.id, creata.id),
    });
  };

  const onPatch = (id: string, patch: Partial<SrSerramentoRow>) => {
    // Ricalcola prezzo totale e m² se cambia qty/misure/prezzo unitario
    const orig = serramenti.find((s) => s.id === id);
    if (orig?.fornitura_listino && toccaLaFornitura(orig, patch)) {
      toast.error(tr("La posizione è legata a un listino fornitore. Per cambiare misure o varianti, aggiungi una nuova posizione dal listino."));
      return;
    }
    if (orig) {
      const next = { ...orig, ...patch };
      if (
        patch.larghezza_mm !== undefined ||
        patch.altezza_mm !== undefined ||
        patch.quantita !== undefined
      ) {
        patch.metri_quadri = calcolaM2(
          next.larghezza_mm ?? 0,
          next.altezza_mm ?? 0,
          next.quantita ?? 1,
        );
      }
      if (
        patch.prezzo_unitario !== undefined ||
        patch.quantita !== undefined
      ) {
        patch.prezzo_totale = (next.prezzo_unitario ?? 0) * (next.quantita ?? 1);
      }
    }
    // Cambiando le scelte (apertura, colore, vetro…) il disegno congelato si aggiorna con loro.
    if (orig && orig.family_id && !orig.disegno_config?.nessuno && ((patch.valori_assi !== undefined && cambiaLeScelte(orig.valori_assi, patch.valori_assi)) || patch.scelte_assi !== undefined || patch.colore_interno !== undefined || patch.colore_esterno !== undefined)) {
      const dopo = { ...orig, ...patch };
      // Serve il prodotto CON gli assi: `familiesById` è la scheda breve (senza assi né tipo di disegno) e non bastava,
      // così il disegno congelato restava quello di quando la riga era stata aggiunta.
      const famigliaConAssi = famiglieConAssi.find((f) => f.id === orig.family_id);
      patch.disegno_config = configDaFamiglia(famigliaConAssi, (dopo.valori_assi ?? {}) as Record<string, string>, { coloreInterno: dopo.colore_interno, coloreEsterno: dopo.colore_esterno, voci: dopo.scelte_assi, forma: formaDaConfig(orig.disegno_config) }) ?? orig.disegno_config ?? null;
    }
    // Non cambiare i complementi se il salvataggio della finestra fallisce.
    // mutateAsync conserva la sequenza anche con più richieste contemporanee.
    void salvaPoiSincronizza(
      () => updateMut.mutateAsync({ id, patch }),
      () => orig ? complementi.seguiLaFinestra(orig, { ...orig, ...patch }) : undefined,
    ).catch(() => { /* L'errore della mutation è già mostrato dal relativo hook. */ });
  };

  const accessoriDaEliminare = toDelete ? detail.accessori.filter((a) => a.serramento_id === toDelete.id) : [];

  return (
    <div className="space-y-3">
      {localAi && detail.progetto.stato==='bozza' && <AiSerramentiDraftLauncher progettoId={progettoId} detail={detail} context="bom"/>}
      <SrCard
        title={tr("Composizione offerta")}
        description={tr("Finestre, porte e persiane dal listino, voci fuori listino o importi a corpo. Tapparelle, zanzariere e cassonetti si aggiungono nel box della loro finestra, con le sue misure.")}
        icon={<RectangleVertical className="h-4 w-4" />}
      >
        {detail.progetto.sopralluogo_id && (
          <SrCallout variant="info" icon={<Upload className="h-3.5 w-3.5" />} title={tr("Sopralluogo collegato")} className="mb-3">
            {tr("Questo progetto è collegato a un sopralluogo Infissi. Puoi importare automaticamente la composizione dei serramenti rilevati (tipologia, materiale, apertura, misure, complementi).")}
            <Button
              size="sm" variant="outline" className="mt-2"
              disabled={importMut.isPending}
              onClick={() => {
                if (!detail.progetto.sopralluogo_id) return;
                // Se ci sono già serramenti chiediamo all'utente cosa fare
                // tramite AlertDialog gestito (vedi sotto). Altrimenti import
                // diretto senza domande inutili.
                if (serramenti.length > 0) {
                  setImportDialogOpen(true);
                } else {
                  importMut.mutate({
                    sopralluogo_id: detail.progetto.sopralluogo_id,
                    replace: false,
                  });
                }
              }}
            >
              {importMut.isPending ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Upload className="h-3.5 w-3.5 mr-1" />}
              {tr("Importa da sopralluogo")}
            </Button>
          </SrCallout>
        )}

        {/* Lista serramenti (se presenti). Box hint se vuota. */}
        {serramenti.length === 0 ? (
          <div className="space-y-3 mb-3">
            <div className="border-2 border-dashed border-slate-200 rounded-md p-6 text-center">
              <RectangleVertical className="h-8 w-8 mx-auto text-slate-300 mb-2" />
              <p className="text-sm text-muted-foreground">
                {tr("Aggiungi dal listino (consigliato) o a mano coi bottoni sotto.")}
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Bulk action manodopera: utili quando il commerciale vuole
                applicare lo stesso flag a tutte le righe (preventivo "solo
                fornitura" o "tutti con posa"). Visibile solo se ci sono >=2
                righe — su 1 sola riga il toggle nel singolo card e' piu' veloce. */}
            <BulkAssiActions
              serramenti={serramenti}
              famiglie={famiglieConAssi}
              onApplica={(codice, valore, scelta) =>
                setRichiestaBulk({ codice, valore, scelta, nonce: Date.now() })
              }
              onColore={(lato, valore, scelta) =>
                setRichiestaBulkColore({ lato, valore, scelta, nonce: Date.now() })
              }
            />
            <BulkPosaActions
              serramenti={serramenti}
              conPosaAListino={(s) => {
                const f = s.family_id ? familiesById.get(s.family_id) : undefined;
                return !!f?.manodopera_modalita && f.manodopera_modalita !== "nessuna";
              }}
              // Come per le variabili: ogni riga toglie o rimette la posa col suo
              // ricalcolo. Prima si cambiava solo il segno «solo fornitura» e il
              // prezzo restava quello con la posa dentro.
              onBulkUpdate={(esclusa) => setRichiestaBulkPosa({ esclusa, nonce: Date.now() })}
            />
            {complementi.barraTutte && <ComplementiSuTutteLeFinestre {...complementi.barraTutte} />}
            <div className="space-y-2 mb-3">
              <IntestazioneRigheSerramenti />
              {serramenti.map((s, idx) => {
              const family = s.family_id ? familiesById.get(s.family_id) : undefined;
              // Post-refactor 20270513200000: usa macrocategoria_id diretto,
              // fallback via categoria_id per articoli legacy.
              const familyAny = family as unknown as { macrocategoria_id?: string | null };
              const macroId = familyAny?.macrocategoria_id
                ?? (family?.categoria_id ? catToMacro.get(family.categoria_id) : undefined);
              const macroNome = macroId ? macroIdToNome.get(macroId) : undefined;
              const bloccoComplementi = complementi.blocco(s, idx);
              return (
                <SerramentoRow
                  key={s.id}
                  serramento={s}
                  index={idx}
                  expanded={expanded === s.id}
                  onToggle={() => setExpanded((prev) => prev === s.id ? null : s.id)}
                  onPatch={(patch) => onPatch(s.id, patch)}
                  onDuplicate={() => handleDuplicate(s)}
                  onDelete={() => {
                    setEliminaAccessori(true);
                    setToDelete(s);
                  }}
                  family={family}
                  macroId={macroId}
                  macroNome={macroNome}
                  tariffePrezzi={tariffePrezzi}
                  supplierLineMap={supplierLineMap}
                  richiestaBulk={richiestaBulk}
                  richiestaBulkColore={richiestaBulkColore}
                  richiestaBulkPosa={richiestaBulkPosa}
                  testoComplementi={complementi.riepilogo(s.id)}
                  importoComplementi={complementi.importo(s.id)}
                  complementi={bloccoComplementi ? <ComplementiFinestra {...bloccoComplementi} /> : null}
                />
              );
            })}
            </div>
            <RiepilogoComposizione serramenti={serramenti} />
          </>
        )}

        {/* Bottoni di aggiunta — sempre visibili SOTTO la lista (o sotto
            il box vuoto). Stile dashed/outline meno invasivo dei CTA pieni:
            l'utente vede chiaramente la lista come elemento primario e i
            bottoni come "aggiungi un altro". */}
        <div className="flex flex-col sm:flex-row gap-2">
          <Button
            onClick={() => setListinoOpen(true)}
            variant="outline"
            className="flex-1 gap-1 border-dashed border-2 border-orange-300 hover:bg-orange-50"
            disabled={addMut.isPending}
          >
            <Package className="h-4 w-4" /> {tr("Aggiungi dal listino")}
          </Button>
          <Button
            onClick={() => setManualDialogOpen(true)}
            variant="outline"
            className="flex-1 gap-1 border-dashed border-2 border-slate-300"
            disabled={addMut.isPending}
          >
            {addMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {tr("Aggiungi voce manuale")}
          </Button>
        </div>

        <ListinoPickerDialog
          key={modelId ?? "general"}
          open={listinoOpen}
          onOpenChange={setListinoOpen}
          onSelect={handlePickFromListino}
          preferenzeAssi={preferenzeAssi}
          modelId={modelId}
        />

        {/* Il listino per un complemento: sulla sua tipologia, con le misure della finestra. */}
        <ListinoPickerDialog {...complementi.picker} />

        <ManualAddDialog
          open={manualDialogOpen}
          onOpenChange={setManualDialogOpen}
          onSubmit={handleManualSubmit}
          submitting={addMut.isPending}
        />

      </SrCard>

      {/* I complementi rimasti senza finestra, da agganciare: gli altri stanno nel box della loro finestra. */}
      <AccessoriSection progettoId={progettoId} detail={detail} finestre={complementi.finestrePerAggancio} />

      {/* Sezione Servizi aggiuntivi — trasporto, ENEA, smaltimento, ecc.
          La manodopera/posa è inclusa nel prezzo del singolo prodotto. */}
      <ServiziSection progettoId={progettoId} detail={detail} />

      <AlertDialog
        open={!!toDelete}
        onOpenChange={(o) => {
          if (!o && !deleteMut.isPending) setToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare {nome}?", { nome: toDelete?.tipologia_label ?? tr("serramento") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Non è reversibile. Le foto collegate restano nel preventivo.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {accessoriDaEliminare.length > 0 && (
            <label className="flex items-start gap-2 rounded-md border border-slate-200 p-3 text-sm">
              <Checkbox
                checked={eliminaAccessori}
                onCheckedChange={(v) => setEliminaAccessori(v === true)}
                className="mt-0.5"
              />
              <span>
                {accessoriDaEliminare.length === 1 ? tr("Elimina anche il complemento collegato") : tr("Elimina anche i {n} complementi collegati", { n: accessoriDaEliminare.length })}
                <span className="block text-xs text-muted-foreground">
                  {accessoriDaEliminare.map((a) => a.descrizione || a.tipo).join(", ")}
                </span>
              </span>
            </label>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMut.isPending}>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 hover:bg-rose-700"
              disabled={deleteMut.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (!toDelete) return;
                deleteMut.mutate(
                  { id: toDelete.id, conAccessori: eliminaAccessori && accessoriDaEliminare.length > 0 },
                  { onSettled: () => setToDelete(null) },
                );
              }}
            >
              {deleteMut.isPending && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
              {tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <EliminaComplementoDialog {...complementi.eliminazione} />

      {/* AlertDialog: import sopralluogo con serramenti già esistenti.
          Tre opzioni esplicite (Annulla / Aggiungi in coda / Sostituisci tutto)
          → niente più `confirm()` ambiguo "OK=sostituisci, Annulla=appendi". */}
      <AlertDialog
        open={importDialogOpen}
        onOpenChange={(o) => {
          if (!o && !importMut.isPending) setImportDialogOpen(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Importa serramenti dal sopralluogo")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr(serramenti.length === 1 ? "Hai già {n} serramento in composizione. Come vuoi unire l'import del sopralluogo?" : "Hai già {n} serramenti in composizione. Come vuoi unire l'import del sopralluogo?", { n: serramenti.length })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel disabled={importMut.isPending}>{tr("Annulla")}</AlertDialogCancel>
            <Button
              variant="outline"
              disabled={importMut.isPending}
              onClick={() => {
                if (!detail.progetto.sopralluogo_id) return;
                importMut.mutate(
                  { sopralluogo_id: detail.progetto.sopralluogo_id, replace: false },
                  { onSettled: () => setImportDialogOpen(false) },
                );
              }}
            >
              {importMut.isPending && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
              {tr("Aggiungi in coda")}
            </Button>
            <AlertDialogAction
              className="bg-orange-500 hover:bg-orange-600"
              disabled={importMut.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (!detail.progetto.sopralluogo_id) return;
                importMut.mutate(
                  { sopralluogo_id: detail.progetto.sopralluogo_id, replace: true },
                  { onSettled: () => setImportDialogOpen(false) },
                );
              }}
            >
              {importMut.isPending && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
              {tr("Sostituisci tutto")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ─── Riepilogo della composizione ────────────────────────────────────────────

/** Sotto le righe: quante posizioni e pezzi, quanti m², la somma e quante righe aspettano ancora il prezzo. */
function RiepilogoComposizione({ serramenti }: { serramenti: SrSerramentoRow[] }) {
  const tr = useT();
  const pezzi = serramenti.reduce((n, s) => n + (s.quantita ?? 1), 0);
  const mq = serramenti.reduce((n, s) => n + (s.metri_quadri ?? calcolaM2(s.larghezza_mm ?? 0, s.altezza_mm ?? 0, s.quantita ?? 1)), 0);
  const somma = serramenti.reduce((n, s) => n + (s.prezzo_totale ?? 0), 0);
  const senzaPrezzo = serramenti.filter((s) => !s.prezzo_totale && !s.note?.startsWith("🎁 OMAGGIO")).length;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700" role="status">
      <span>{tr(serramenti.length === 1 ? "{n} posizione" : "{n} posizioni", { n: serramenti.length })} · {tr(pezzi === 1 ? "{n} pezzo" : "{n} pezzi", { n: pezzi })}</span>
      {mq > 0 && <span className="tabular-nums">{formatNumero(mq, 2)} m²</span>}
      {senzaPrezzo > 0 && (
        <span className="rounded border border-orange-200 bg-orange-100 px-1.5 py-0.5 font-semibold text-orange-800">
          {tr(senzaPrezzo === 1 ? "{n} riga senza prezzo" : "{n} righe senza prezzo", { n: senzaPrezzo })}
        </span>
      )}
      <span className="ml-auto font-semibold tabular-nums text-slate-900">{tr("Somma delle righe")} {formatEuro(somma, 2)}</span>
    </div>
  );
}

// ─── Bulk action manodopera (toggle massivo posa inclusa/esclusa) ────────────

/**
 * Toolbar leggera sopra la lista BOM per applicare un flag posa_esclusa
 * a TUTTE le righe in un colpo solo. Casi tipici:
 *   - Preventivo "solo fornitura" (cliente fa installare da altri)
 *   - Cambio idea: riattivare la posa su tutte dopo averla esclusa
 *
 * Visibile solo con >=2 serramenti (per 1 il toggle nel card singolo basta).
 * Mostra contestualmente lo stato attuale aggregato (X di Y con posa).
 */
function BulkPosaActions({
  serramenti, conPosaAListino, onBulkUpdate,
}: {
  serramenti: SrSerramentoRow[];
  /** L'articolo della riga ha una posa a listino: le altre righe non hanno posa da includere o togliere. */
  conPosaAListino: (s: SrSerramentoRow) => boolean;
  onBulkUpdate: (esclusa: boolean) => void;
}) {
  const t = useT();
  if (serramenti.length < 2) return null;
  // Contano solo le righe con una posa a listino: una finestra senza posa non è
  // «con posa inclusa», e la barra diceva «tutte le 2 righe con posa inclusa».
  const righe = serramenti.filter(conPosaAListino);
  if (righe.length === 0) return null;
  const senzaPosaAListino = serramenti.length - righe.length;
  const senzaPosa = righe.filter((s) => s.posa_esclusa).length;
  const conPosa = righe.length - senzaPosa;
  const stato =
    senzaPosa === 0 ? "tutte_con" :
    conPosa === 0 ? "tutte_senza" :
    "miste";
  const quante = (n: number) =>
    n === serramenti.length ? t("tutte le {n} righe", { n }) : t(n === 1 ? "{n} riga" : "{n} righe", { n });

  return (
    <div className="rounded-md border border-slate-200 bg-slate-50/60 p-2.5 mb-3 flex items-center justify-between gap-2 flex-wrap">
      <div className="text-xs text-slate-700 min-w-0">
        <span className="font-semibold">{t("Manodopera:")}</span>{" "}
        {stato === "tutte_con" && (
          <span className="text-emerald-700">{t("{conPosa} con posa inclusa", { conPosa: quante(conPosa) })}</span>
        )}
        {stato === "tutte_senza" && (
          <span className="text-orange-700">{t("{senzaPosa} senza posa (solo fornitura)", { senzaPosa: quante(senzaPosa) })}</span>
        )}
        {stato === "miste" && (
          <span className="text-slate-600">{t("{conPosa} con posa · {senzaPosa} senza posa", { conPosa: String(conPosa ?? ""), senzaPosa: String(senzaPosa ?? "") })}</span>
        )}
        {senzaPosaAListino > 0 && (
          <span className="text-muted-foreground">{" "}{t("· {senzaPosaAListino} senza posa a listino", { senzaPosaAListino: String(senzaPosaAListino ?? "") })}</span>
        )}
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <Button
          variant="outline"
          size="sm"
          className="tap-compact h-7 text-[11px] gap-1 border-emerald-200 text-emerald-700 hover:bg-emerald-50"
          onClick={() => onBulkUpdate(false)}
          disabled={stato === "tutte_con"}
        >
          {t("🔧 Tutti con posa")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="tap-compact h-7 text-[11px] gap-1 border-orange-200 text-orange-700 hover:bg-orange-50"
          onClick={() => onBulkUpdate(true)}
          disabled={stato === "tutte_senza"}
        >
          {t("⊘ Solo fornitura")}
        </Button>
      </div>
    </div>
  );
}

/** Posa inclusa o esclusa su tutte le righe; `nonce` distingue due clic uguali. */
export interface RichiestaBulkPosa {
  esclusa: boolean;
  nonce: number;
}

/** Una scelta da applicare a tutte le righe; `nonce` distingue due clic uguali. */
export interface RichiestaBulkAsse {
  codice: string;
  valore: string;
  /** La voce dentro il valore (il colore di una fascia); null = solo il valore. */
  scelta: string | null;
  nonce: number;
}

/** Il colore interno o esterno deciso una volta per tutte le righe; `nonce` distingue due clic uguali. */
export interface RichiestaBulkColore {
  lato: LatoColore;
  valore: string;
  scelta: string | null;
  nonce: number;
}

/**
 * Le variabili prodotto decise una volta per tutte le righe.
 *
 * Su un rilievo da venti finestre la linea di profilo e il colore sono gli
 * stessi ovunque, ma andavano scelti riga per riga: sessanta menu aperti per
 * dire tre volte la stessa cosa. Qui si sceglie in cima, e ogni riga applica
 * la scelta con il proprio ricalcolo — chi ha una tipologia che quella variante
 * non ce l'ha resta com'è.
 */
export function BulkAssiActions({
  serramenti, famiglie, onApplica, onColore,
}: {
  serramenti: SrSerramentoRow[];
  famiglie: FamilyWithAxes[];
  onApplica: (codice: string, valore: string, scelta: string | null) => void;
  /** Il colore interno o esterno per tutte le righe: «Colore» sono due scelte, una per lato. */
  onColore: (lato: LatoColore, valore: string, scelta: string | null) => void;
}) {
  const t = useT();
  // Telefono: il blocco parte chiuso (una riga), se no copre mezza pagina prima delle righe.
  const isMobile = useIsMobile();
  const [apertoSulTelefono, setApertoSulTelefono] = useState(false);
  // Computer: con tante variabili (colori, vetro, tapparella, cassonetto…) le tendine coprivano mezza pagina prima
  // delle righe. Oltre sei parte chiuso; aperto o chiuso a mano, resta così la prossima volta (in questo browser).
  const [sceltaSulComputer, setSceltaSulComputer] = useState<boolean | null>(() => {
    try { const v = localStorage.getItem("sr_stesse_scelte_aperto"); return v === null ? null : v === "1"; } catch { return null; }
  });
  const assi = useMemo(() => {
    const perId = new Map(famiglie.map((f) => [f.id, f]));
    const perCodice = new Map<
      string,
      { nome: string; righe: number; valori: Map<string, { label: string; voci: string[] }>; adesso: Set<string>; interni: Set<string>; esterni: Set<string> }
    >();
    for (const s of serramenti) {
      const f = s.family_id ? perId.get(s.family_id) : undefined;
      if (!f) continue;
      // Solo le variabili che su questa riga si vedono: con «Senza monoblocco» cassonetto, tapparella e zanzariera
      // non si chiedono, e una tendina di gruppo per loro non cambierebbe niente.
      const visibili = codiciVisibili(f.axes, s.valori_assi);
      for (const asse of f.axes) {
        if (!visibili.has(asse.codice)) continue;
        const voce = perCodice.get(asse.codice) ?? { nome: asse.nome, righe: 0, valori: new Map(), adesso: new Set<string>(), interni: new Set<string>(), esterni: new Set<string>() };
        voce.righe += 1;
        for (const v of asse.values) {
          if (!v.attivo) continue;
          const presente = voce.valori.get(v.valore);
          // Le voci della fascia (i colori di «Colore Standard») di tutte le tipologie usate.
          voce.valori.set(v.valore, {
            label: presente?.label ?? v.label,
            voci: pulisciVoci([...(presente?.voci ?? []), ...vociDi(v)]),
          });
        }
        // Cosa ha adesso questa riga: si legge nella tendina chiusa («Bianco», oppure «valori diversi»).
        const scelto = asse.values.find((v) => v.id === s.valori_assi?.[asse.codice]);
        voce.adesso.add(scelto ? testoScelta(scelto.label, s.scelte_assi?.[asse.codice] ?? null) : "");
        voce.interni.add((s.colore_interno ?? "").trim());
        voce.esterni.add((s.colore_esterno ?? "").trim());
        perCodice.set(asse.codice, voce);
      }
    }
    const unico = (valori: Set<string>) => (valori.size === 1 ? [...valori][0] : null);
    // Una variabile che tocca una riga sola non merita un'azione di gruppo.
    return [...perCodice.entries()]
      .filter(([, v]) => v.righe >= 2 && (v.valori.size > 1 || [...v.valori.values()].some((x) => x.voci.length > 0)))
      .map(([codice, v]) => ({
        codice,
        nome: v.nome,
        valori: [...v.valori.entries()].map(([valore, x]) => ({ valore, label: x.label, voci: x.voci })),
        // null = le righe hanno valori diversi; "" = nessuna ha ancora scelto.
        adesso: unico(v.adesso),
        adessoInterno: unico(v.interni),
        adessoEsterno: unico(v.esterni),
      }));
  }, [serramenti, famiglie]);
  // Le tendine: una per variabile, e per «Colore» due, interno ed esterno (le righe hanno due colori, non uno).
  const tendine = useMemo(
    () => assi.flatMap((asse) =>
      asse.codice === CODICE_ASSE_COLORE
        ? (["interno", "esterno"] as const).map((lato) => ({ chiave: `${asse.codice}:${lato}`, nome: lato === "interno" ? t("Colore interno") : t("Colore esterno"), asse, lato }))
        : [{ chiave: asse.codice, nome: asse.nome, asse, lato: null }],
    ),
    [assi],
  );
  // Cosa si è scelto in ogni tendina, per scriverlo chiuso («Grigio antracite · Colore Standard»).
  const [sceltiGruppo, setSceltiGruppo] = useState<Record<string, string>>({});

  if (serramenti.length < 2 || assi.length === 0) return null;

  const aperto = isMobile ? apertoSulTelefono : (sceltaSulComputer ?? tendine.length <= 8);
  const cambiaAperto = () => {
    if (isMobile) { setApertoSulTelefono((v) => !v); return; }
    try { localStorage.setItem("sr_stesse_scelte_aperto", aperto ? "0" : "1"); } catch { /* vale per questa visita */ }
    setSceltaSulComputer(!aperto);
  };

  return (
    <div className="rounded-md border border-blue-200 bg-blue-50/50 p-2.5 mb-3">
      <button
        type="button"
        onClick={cambiaAperto}
        aria-expanded={aperto}
        className={"tap-compact flex w-full items-center justify-between gap-2 font-semibold uppercase tracking-wide text-blue-800 " + (isMobile ? "text-[11px]" : "text-[10px]") + (aperto && !isMobile ? " mb-2" : "")}
      >
        <span>
          {t("Stesse scelte per tutte le {n} righe", { n: serramenti.length })}
          {!aperto && !isMobile && <span className="ml-2 font-normal normal-case tracking-normal text-blue-700">{t("colori, vetro, apertura… in un colpo solo")}</span>}
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${aperto ? "rotate-180" : ""}`} />
      </button>
      {aperto && (
      <>
      <p className="mb-2 text-[11px] leading-snug text-slate-600 max-md:mt-2">{t("Ogni tendina mostra cosa hanno adesso le righe. Cambiala e la scelta vale per tutte, col prezzo ricalcolato.")}</p>
      <div className="grid grid-cols-2 items-end gap-x-2 gap-y-2.5 md:grid-cols-3 lg:grid-cols-4">
        {tendine.map(({ chiave, nome, asse, lato }) => {
          // Cosa c'è adesso sulle righe: uguale per tutte, diverso, o ancora da scegliere.
          const adesso = lato === "interno" ? asse.adessoInterno : lato === "esterno" ? asse.adessoEsterno : asse.adesso;
          const diversi = adesso === null;
          const codiceScelto = sceltiGruppo[chiave] ?? "";
          const [tipoScelto, indiceValore, indiceVoce] = codiceScelto.split(":");
          const valoreScelto = codiceScelto ? asse.valori[Number(indiceValore)] : undefined;
          const testoChiuso = valoreScelto
            ? testoScelta(valoreScelto.label, tipoScelto === "o" ? valoreScelto.voci[Number(indiceVoce)] : null)
            : undefined;
          return (
            <div key={chiave} className="min-w-0 space-y-1">
              <Label className="flex items-center gap-1 text-[10px] text-slate-700">
                <span className="truncate">{nome}</span>
                {diversi && !codiceScelto && <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" />}
              </Label>
              <Select
                value={codiceScelto}
                onValueChange={(codice) => {
                  const [tipo, a, b] = codice.split(":");
                  const voce = asse.valori[Number(a)];
                  if (!voce) return;
                  setSceltiGruppo((prima) => ({ ...prima, [chiave]: codice }));
                  const scelta = tipo === "o" ? voce.voci[Number(b)] ?? null : null;
                  if (lato) onColore(lato, voce.valore, scelta);
                  else onApplica(asse.codice, voce.valore, scelta);
                }}
              >
                <SelectTrigger
                  aria-label={nome}
                  title={diversi ? t("Le righe hanno valori diversi: scegline uno per tutte") : undefined}
                  className={"h-8 bg-white text-xs [&>span]:truncate " + (diversi ? "border-orange-300 data-[placeholder]:italic data-[placeholder]:text-orange-700" : adesso ? "data-[placeholder]:text-slate-900" : "")}
                >
                  <SelectValue placeholder={diversi ? t("valori diversi") : adesso || t("da scegliere…")}>{testoChiuso}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {asse.valori.map((voce, a) =>
                    voce.voci.length === 0 ? (
                      <SelectItem key={voce.valore} value={`v:${a}`} className="text-xs">
                        {voce.label}
                      </SelectItem>
                    ) : (
                      <SelectGroup key={voce.valore}>
                        <SelectLabel className="py-1 text-[11px] text-muted-foreground">{voce.label}</SelectLabel>
                        <SelectItem value={`v:${a}`} className="text-xs italic">
                          {t("Da decidere")}
                        </SelectItem>
                        {voce.voci.map((testoVoce, b) => (
                          <SelectItem key={testoVoce} value={`o:${a}:${b}`} className="text-xs">
                            {testoVoce}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ),
                  )}
                </SelectContent>
              </Select>
            </div>
          );
        })}
      </div>
      </>
      )}
    </div>
  );
}

// ─── Singola riga serramento (collassabile) ─────────────────────────────────

export function SerramentoRow({
  serramento: s, index, expanded, onToggle, onPatch, onDuplicate, onDelete,
  family, macroId, macroNome, tariffePrezzi, supplierLineMap, richiestaBulk, richiestaBulkColore, richiestaBulkPosa,
  testoComplementi, importoComplementi, complementi,
}: {
  serramento: SrSerramentoRow;
  index: number;
  expanded: boolean;
  onToggle: () => void;
  onPatch: (patch: Partial<SrSerramentoRow>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** Family del listino corrispondente (se la riga è stata aggiunta dal listino). */
  family?: ListinoFamily;
  /** macroId della family per leggere lo schema scheda tecnica. */
  macroId?: string;
  /** Nome macrocategoria per breadcrumb header riga BOM. */
  macroNome?: string;
  /** Mappa tariffe → prezzo vendita per ricalcolare posa nel prezzo unitario. */
  tariffePrezzi: Map<string, number>;
  /** Mappa linee fornitore → ricarico per ricalcolare griglie avanzate. */
  supplierLineMap: Map<string, SupplierProductLine>;
  /** Scelta applicata a tutte le righe dall'azione di gruppo. */
  richiestaBulk: RichiestaBulkAsse | null;
  /** Colore interno o esterno applicato a tutte le righe dall'azione di gruppo. */
  richiestaBulkColore?: RichiestaBulkColore | null;
  /** Posa inclusa o esclusa su tutte le righe dall'azione di gruppo. */
  richiestaBulkPosa: RichiestaBulkPosa | null;
  /** «Tapparella · Zanzariera»: cosa ha la finestra, visibile anche a box chiuso. */
  testoComplementi?: string;
  /** Il loro totale: l'importo della riga è della sola finestra. */
  importoComplementi?: number;
  /** Il blocco dei complementi, in fondo al box aperto. */
  complementi?: ReactNode;
}) {
  const tr = useT();
  // Label header riga:
  //   - off-listino: usa SR_TIPOLOGIE_SERRAMENTO (Finestra a 1 anta, ecc.)
  //   - da listino: usa il nome dell'articolo (es. "COSTRUZIONE 3 IT —
  //     PORTA BALCONE 1 ANTA"). family.nome e' gia' salvato in
  //     s.tipologia_label dal picker quindi e' preferito.
  const tipoLabel = family
    ? (family.nome || s.tipologia_label || s.tipologia)
    : (s.tipologia_label || SR_TIPOLOGIE_SERRAMENTO.find((t) => t.value === s.tipologia)?.label || s.tipologia);
  // Materiale label: per righe da listino legge dalla scheda tecnica della
  // family (`custom_field_values.materiale_profilo`) -> sempre coerente con
  // quello che il commerciale vede nel blocco "Caratteristiche da listino".
  // Per righe off-listino, fallback al campo `materiale` editato a mano.
  const materialeListinoMap: Record<string, string> = {
    pvc: "PVC",
    pvc_alluminio: "PVC-alluminio",
    alluminio: "Alluminio",
    alluminio_tt: "Alluminio TT",
    legno: "Legno",
    legno_alluminio: "Legno-alluminio",
  };
  const materialeProfiloListino = family?.custom_field_values?.materiale_profilo as string | undefined;
  const matLabel = family
    ? (materialeProfiloListino ? (materialeListinoMap[materialeProfiloListino] ?? materialeProfiloListino) : null)
    : (s.materiale ? SR_MATERIALI.find((m) => m.value === s.materiale)?.label : null);
  const mq = s.metri_quadri ?? calcolaM2(s.larghezza_mm ?? 0, s.altezza_mm ?? 0, s.quantita ?? 1);
  // Modalita' prezzo: serve per spiegare all'utente perche' modificando
  // L/A in alcuni casi il prezzo non cambia (es. listino "a pezzo").
  const modalitaPrezzo = family?.modalita_prezzo_base ?? null;
  const isFromListino = !!family;
  const isManualCorpo = !family && (s.tipologia === "a_corpo" || /\bA CORPO\b/i.test(s.note ?? ""));
  // Prezzo scritto sul preventivo: per «misura libera» sempre, e per un articolo
  // a pezzo o al m² che nel listino non ha ancora un prezzo (anche col ricarico
  // sull'acquisto). Prima restava a 0 € in sola lettura, e un'azienda senza
  // listino non poteva fare il preventivo. Funzione condivisa con
  // ListinoPickerDialog (src/lib/serramenti/pricing.ts), che ne aveva bisogno
  // per non bloccare "Aggiungi al preventivo" su questi stessi prodotti.
  const isListinoManualPrice = listinoSenzaPrezzoDiVendita(family);
  // Il listino un prezzo ce l'ha, ma su questo preventivo ne è stato scritto un altro.
  const prezzoAMano = isFromListino && !isListinoManualPrice && haPrezzoAMano(s);
  // Il prezzo lo ha deciso il commerciale: misure, varianti, posa e quantità non lo toccano.
  const prezzoFermo = isListinoManualPrice || prezzoAMano;
  // Riga dove il prezzo lo scrive l'utente e non c'è ancora (un omaggio a zero è voluto, non mancante).
  const prezzoDaScrivere = (isListinoManualPrice || !family) && !Number(s.prezzo_unitario) && !/OMAGGIO/.test(s.note ?? "");

  // Carico griglia listino della family per ricalcolo prezzo on-the-fly su
  // modifica L/A/Q. enabled solo se family esiste con modalità griglia.
  const { data: griglia = [], isLoading: grigliaInCaricamento } = useListinoGriglia(family?.id);
  const selectedSupplierProductLineId = s.supplier_product_line_id
    ?? griglia.find((g) => g.id === s.listino_voce_id)?.supplier_product_line_id
    ?? null;

  // Carica family completa (con axes+values) per applicare le maggiorazioni
  // delle Variabili Prodotto al ricalcolo prezzo. Solo per righe listino.
  const { family: familyCompleta, isLoading: assiInCaricamento } = useFamily(family?.id);
  // Solo le varianti che si vedono con le scelte di questa riga (il monoblocco accende altezza cassonetto, tapparella…).
  const familyWithAxes = useMemo(() => conAssiVisibili(familyCompleta ?? null, s.valori_assi), [familyCompleta, s.valori_assi]);
  // Griglia o varianti non ancora arrivate: un ricalcolo chiesto adesso aspetta
  // (vedi l'effetto dopo i gestori) invece di lasciare il prezzo vecchio.
  const datiInArrivo = !!family && (grigliaInCaricamento || assiInCaricamento);
  // «Colore» sono due tendine, interno ed esterno. La riga ricorda i due testi e, per il prezzo, UNA scelta (valori_assi e
  // scelte_assi: la fascia più cara dei due al momento della scelta). Le righe vecchie, monocolore o con i colori scritti a
  // mano, si leggono come le scrive il PDF; la loro fascia e il loro prezzo non cambiano finché non si tocca una tendina.
  const asseColore = useMemo(() => familyWithAxes?.axes.find((a) => a.codice === CODICE_ASSE_COLORE), [familyWithAxes]);
  const catalogoColori = useMemo(() => leggiCatalogoColori(familyWithAxes?.custom_field_values), [familyWithAxes?.custom_field_values]);
  const catalogoNonValido = familyWithAxes?.custom_field_values?.[CHIAVE_CATALOGO_COLORI] != null && !catalogoColori;
  const colori = useMemo(
    () => (asseColore ? leggiColori(asseColore, s) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- conta solo quello che la riga ricorda dei colori
    [asseColore, s.valori_assi, s.scelte_assi, s.colore_interno, s.colore_esterno],
  );
  const ricalcoloInSospeso = useRef<{
    L: number | null;
    H: number | null;
    Q: number;
    selections: Record<string, string>;
    posaEsclusa: boolean;
  } | null>(null);

  // La scheda della linea scelta (PVC Salamander 76), come nel picker: il
  // valore dell'asse Linea della riga, altrimenti la categoria del prodotto.
  const { indice: schedeLinea } = useSchedeLinea();
  const { categorie } = useListinoCategorie();
  const schedaLinea = useMemo(() => {
    if (!family) return null;
    const categoria = family.categoria_id ? categorie.find((c) => c.id === family.categoria_id) : undefined;
    const linea = lineaDellaRiga({ assi: familyWithAxes?.axes, valoriAssi: s.valori_assi, categoria: categoria?.nome });
    const scheda = trovaSchedaLinea(schedeLinea, family.macrocategoria_id ?? categoria?.macrocategoria_id ?? null, linea);
    return schedaVuota(scheda) ? null : scheda;
  }, [family, familyWithAxes, categorie, s.valori_assi, schedeLinea]);

  /**
   * Ricalcola prezzo unitario in base a L/A/Q correnti + Variabili Prodotto
   * (axes) snapshotted sulla riga. Usa il sistema esistente
   * `calcolaPrezzoFamiglia` (stesso del wizard preventivatore generico).
   *
   * Include: prezzo base (griglia/mq/pz) + maggiorazioni assi (percentuale
   * e fisse mq/ml/pz) + posa inclusa (tariffe). Prima la posa scompariva
   * dal ricalcolo -> margine eroso.
   *
   * PROTEZIONI:
   *   - modalita="griglia" e griglia vuota (loading) -> return null
   *     (prezzo precedente resta finche' griglia non disponibile).
   *   - family completa con axes ancora in loading -> return null.
   */
  const ricalcolaPrezzoUnitario = (
    L: number | null,
    H: number | null,
    Q: number,
    selections?: Record<string, string>,
    posaEsclusaOverride?: boolean,
  ): number | null => {
    if (s.fornitura_listino) {
      const esclusa = posaEsclusaOverride ?? s.posa_esclusa;
      const q = Q > 0 ? Q : 1;
      const posa = !esclusa && family ? calcolaPosaInclusa(family, q, tariffePrezzi) / q : 0;
      return s.fornitura_listino.vendita_unitaria + posa;
    }
    if (!family) return null;
    if (family.modalita_prezzo_base === "griglia" && griglia.length === 0) return null;
    // A m² o a griglia senza una delle due misure il prezzo non si calcola:
    // prima restava la sola posa (una finestra a 90 €).
    if ((family.modalita_prezzo_base === "griglia" || family.modalita_prezzo_base === "mq") && (!L || !H)) return null;
    const Qsafe = Q || 1;
    const sels = scelteDellaRiga(selections ?? s.valori_assi);
    if (catalogoNonValido) return null;
    if (asseColore && catalogoColori) {
      const stato = verificaColori(asseColore, leggiColori(asseColore, { valori_assi: sels }), catalogoColori);
      if (stato.blocca || (stato.fasciaId && sels[CODICE_ASSE_COLORE] !== stato.fasciaId)) return null;
    }
    // Varianti non ancora caricate: il prezzo senza le loro maggiorazioni sarebbe
    // sbagliato (un colore a +15% sparirebbe dal totale). Meglio aspettare.
    if (!familyWithAxes && Object.keys(sels).length > 0) return null;
    // Override per supportare il toggle UI: l'utente cambia il flag e vuole
    // un ricalcolo IMMEDIATO senza aspettare il roundtrip onPatch → DB → re-fetch.
    const posaEsclusa = posaEsclusaOverride ?? s.posa_esclusa ?? false;

    // 1. Prezzo BASE prodotto via la stessa strategia del picker
    //    (calcolaPrezzoProdotto: filter quadrante che contiene le misure,
    //    cella contenente piu' piccola). Source of truth coerente.
    const result = calcolaPrezzoProdotto(family, L, H, Qsafe, griglia, {
      supplierProductLineId: selectedSupplierProductLineId,
      supplierLines: supplierLineMap,
    });
    // Misura fuori dal listino: il prezzo resta quello di prima e la riga lo
    // segnala. Prima diventava zero più la posa, e il totale crollava in silenzio.
    if (result.requiresSupplierLine || result.missingSupplierLinePricing || result.fuoriRange) return null;

    // 2. Maggiorazioni assi (Variabili Prodotto) applicate sopra il prezzo
    //    base. Senza varianti caricate si arriva qui solo se la riga non ha scelte.
    const prezzoProdotto = familyWithAxes
      ? applyMaggiorazioniAssi(result.prezzo, sels, familyWithAxes.axes, L, H, Qsafe, family.modalita_prezzo_base)
      : result.prezzo;

    // 3. Posa indipendente (tariffa cantiere, non scala con maggiorazioni).
    //    Se l'utente ha attivato "Escludi manodopera" per questa riga, la
    //    posa NON viene sommata → vendita "solo fornitura".
    const posa = posaEsclusa ? 0 : calcolaPosaInclusa(family, Qsafe, tariffePrezzi);
    const totale = prezzoProdotto + posa;
    return Qsafe > 0 ? totale / Qsafe : totale;
  };

  /**
   * Check live "misure fuori standard" per riga listino con modalità griglia.
   * Espone fuoriRange + range disponibile per alert UI. Senza questo l'utente
   * inseriva misure non producibili e vedeva il prezzo crollare a 0 senza
   * spiegazione.
   */
  const priceCheck = useMemo(() => {
    if (!isFromListino || !family) return null;
    if (family.modalita_prezzo_base !== "griglia") return null;
    if (griglia.length === 0) return null;
    const L = s.larghezza_mm ?? null;
    const H = s.altezza_mm ?? null;
    if (L == null || H == null) return null;
    const r = calcolaPrezzoProdotto(family, L, H, s.quantita ?? 1, griglia, {
      supplierProductLineId: selectedSupplierProductLineId,
      supplierLines: supplierLineMap,
    });
    return {
      fuoriRange: r.fuoriRange === true,
      range: r.range,
      note: r.note,
      requiresSupplierLine: r.requiresSupplierLine === true,
      missingSupplierLinePricing: r.missingSupplierLinePricing === true,
    };
  }, [
    isFromListino,
    family,
    griglia,
    selectedSupplierProductLineId,
    supplierLineMap,
    s.larghezza_mm,
    s.altezza_mm,
    s.quantita,
  ]);

  /**
   * Quanto costa la posizione con quella fascia di «Colore», per scegliere la più cara fra i due lati. Se un prezzo
   * non si calcola (misure ancora da scrivere, fuori listino, griglia in arrivo) si confronta su un prezzo e su misure
   * di riferimento: senza, le fasce sembrerebbero pari e vincerebbe l'esterno anche se costa meno.
   */
  const prezzoPerFascia = (L: number | null, H: number | null, Q: number) => (id: string): number | null => {
    const scelte = { ...((s.valori_assi ?? {}) as Record<string, string>), [CODICE_ASSE_COLORE]: id };
    const prezzo = ricalcolaPrezzoUnitario(L, H, Q, scelte);
    if (prezzo != null && Number.isFinite(prezzo)) return prezzo;
    if (!familyWithAxes || !family) return null;
    return applyMaggiorazioniAssi(
      PREZZO_DI_CONFRONTO, scelte, familyWithAxes.axes, L ?? MISURA_DI_CONFRONTO_MM, H ?? MISURA_DI_CONFRONTO_MM, Q || 1, family.modalita_prezzo_base,
    );
  };

  /**
   * Wrapper che, se la riga è del listino e cambiano L/A/Q, ricalcola anche
   * il prezzo unitario coerente. Fix del bug "modifico larghezza ma prezzo
   * resta vecchio". Il prezzo si rifà con le scelte già salvate sulla riga:
   * la fascia di «Colore» non si rilegge dai testi dei colori, cambia solo
   * quando si tocca una delle due tendine.
   */
  const handleMisurePatch = (patch: Partial<SrSerramentoRow>) => {
    if (!isFromListino) {
      onPatch(patch);
      return;
    }
    if (prezzoFermo) {
      onPatch(patch);
      return;
    }
    const next = { ...s, ...patch };
    const L = next.larghezza_mm ?? null;
    const H = next.altezza_mm ?? null;
    const Q = next.quantita ?? 1;
    const nuovoPrezzo = ricalcolaPrezzoUnitario(L, H, Q);
    if (nuovoPrezzo != null && Number.isFinite(nuovoPrezzo)) {
      onPatch({ ...patch, prezzo_unitario: Number(nuovoPrezzo.toFixed(2)) });
    } else {
      if (datiInArrivo) {
        ricalcoloInSospeso.current = {
          L,
          H,
          Q,
          selections: (next.valori_assi ?? {}) as Record<string, string>,
          posaEsclusa: next.posa_esclusa ?? false,
        };
      }
      onPatch(patch);
    }
  };

  /**
   * Cambio di una variabile prodotto (asse) sulla riga BOM esistente.
   * Aggiorna la mappa valori_assi e ricalcola il prezzo unitario con
   * le maggiorazioni della nuova combinazione, lasciando L/A/Q invariati.
   */
  const handleAxisPatch = (axisCodice: string, valueId: string, scelta: string | null = null) => {
    const scelteMesse = { ...(s.valori_assi ?? {}), [axisCodice]: valueId };
    if (axisCodice === CODICE_ASSE_COLORE) {
      delete scelteMesse.__colore_interno;
      delete scelteMesse.__colore_esterno;
    }
    // Le varianti che compaiono o spariscono (monoblocco sì/no) mettono in ordine le scelte della riga.
    const ordinate = familyCompleta ? normalizzaSelezione(familyCompleta.axes, scelteMesse, scelteDopo(s.scelte_assi, axisCodice, scelta)) : null;
    const nextSelections = ordinate ? ordinate.valori : scelteMesse;
    // La voce dentro il valore: il colore vero di «Colore Standard».
    const nextScelte = ordinate ? ordinate.voci : scelteDopo(s.scelte_assi, axisCodice, scelta);
    // Stesso valore, un'altra voce (un altro colore della stessa fascia): il prezzo non cambia.
    if ((s.valori_assi ?? {})[axisCodice] === valueId) {
      onPatch({ scelte_assi: nextScelte });
      return;
    }
    // Prezzo manuale («misura libera»): la scelta si salva e il prezzo resta
    // quello del commerciale. Prima lo sostituiva il prezzo base del listino.
    if (prezzoFermo) {
      onPatch({ valori_assi: nextSelections, scelte_assi: nextScelte });
      return;
    }
    const L = s.larghezza_mm ?? null;
    const H = s.altezza_mm ?? null;
    const Q = s.quantita ?? 1;
    const nuovoPrezzo = ricalcolaPrezzoUnitario(L, H, Q, nextSelections);
    if (nuovoPrezzo != null && Number.isFinite(nuovoPrezzo)) {
      onPatch({ valori_assi: nextSelections, scelte_assi: nextScelte, prezzo_unitario: Number(nuovoPrezzo.toFixed(2)) });
    } else {
      if (datiInArrivo) {
        ricalcoloInSospeso.current = { L, H, Q, selections: nextSelections, posaEsclusa: s.posa_esclusa ?? false };
      }
      onPatch({ valori_assi: nextSelections, scelte_assi: nextScelte });
    }
  };

  /**
   * La scelta fatta in cima per tutte le righe arriva qui e passa dallo stesso
   * `handleAxisPatch` del menu singolo: il prezzo si ricalcola con la griglia e
   * le tariffe di QUESTA riga, non con una copia della logica. Se la tipologia
   * non ha quella variante (una tapparella non ha il vetro), non succede nulla.
   */
  const ultimaBulk = useRef<number>(0);
  useEffect(() => {
    if (!richiestaBulk || richiestaBulk.nonce === ultimaBulk.current) return;
    // Varianti ancora in arrivo: la scelta si applica appena arrivano. Prima la
    // richiesta risultava già fatta e la riga restava con la scelta vecchia.
    if (!familyWithAxes) return;
    ultimaBulk.current = richiestaBulk.nonce;
    const asse = familyWithAxes.axes.find((a) => a.codice === richiestaBulk.codice);
    const valore = asse?.values.find((v) => v.valore === richiestaBulk.valore && v.attivo);
    if (!asse || !valore) return;
    // Il colore scelto in cima solo se questa tipologia ce l'ha nell'elenco di quella fascia.
    const scelta = richiestaBulk.scelta && vociDi(valore).includes(richiestaBulk.scelta) ? richiestaBulk.scelta : null;
    if ((s.valori_assi ?? {})[asse.codice] === valore.id && ((s.scelte_assi ?? {})[asse.codice] ?? null) === scelta) return;
    handleAxisPatch(asse.codice, valore.id, scelta);
    // handleAxisPatch dipende da stato che cambia a ogni render: l'effetto deve
    // scattare solo sul nonce, non a ogni ricalcolo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [richiestaBulk, familyWithAxes]);

  /**
   * Cambio del colore interno o esterno della riga: è l'unico gesto che può cambiare la fascia del prezzo. La riga
   * ricorda i due testi; la variabile «Colore» (valori_assi e scelte_assi) resta UNA scelta, la fascia più cara dei
   * due (a parità l'esterno), che decide il prezzo: si ricalcola con le misure, la griglia e le tariffe di questa
   * riga, come per le altre variabili. Conta anche l'altro lato, con la fascia che dice il suo testo.
   */
  const handleColorePatch = (lato: LatoColore, valueId: string, voce: string | null) => {
    if (!asseColore || !colori || !familyCompleta) return;
    const nuovi = cambiaLato(colori, lato, valueId, voce);
    const verifica = verificaColori(asseColore, nuovi, catalogoColori);
    // Una combinazione ancora da quotare si può descrivere, ma non si inventa un nuovo prezzo.
    if (verifica.blocca || catalogoNonValido) {
      const testi = testiColoriCatalogo(asseColore, nuovi, catalogoColori);
      onPatch({ valori_assi: { ...(s.valori_assi ?? {}), ...snapshotColori(nuovi, testi) }, colore_interno: testi.interno, colore_esterno: testi.esterno });
      return;
    }
    const L = s.larghezza_mm ?? null;
    const H = s.altezza_mm ?? null;
    const Q = s.quantita ?? 1;
    const attuali = (s.valori_assi ?? {}) as Record<string, string>;
    const guida = guidaPrezzoColori(asseColore, nuovi, catalogoColori, prezzoPerFascia(L, H, Q)) ?? { valueId, voce };
    const ordinate = normalizzaSelezione(familyCompleta.axes, { ...attuali, [CODICE_ASSE_COLORE]: guida.valueId }, scelteDopo(s.scelte_assi, CODICE_ASSE_COLORE, guida.voce));
    const testi = testiColoriCatalogo(asseColore, nuovi, catalogoColori);
    const scelte = { valori_assi: { ...ordinate.valori, ...snapshotColori(nuovi, testi) }, scelte_assi: ordinate.voci, colore_interno: testi.interno, colore_esterno: testi.esterno };
    // Prezzo manuale («misura libera»): la scelta si salva e il prezzo resta quello del commerciale.
    if (prezzoFermo) {
      onPatch(scelte);
      return;
    }
    const nuovoPrezzo = ricalcolaPrezzoUnitario(L, H, Q, scelte.valori_assi);
    if (nuovoPrezzo != null && Number.isFinite(nuovoPrezzo)) {
      onPatch({ ...scelte, prezzo_unitario: Number(nuovoPrezzo.toFixed(2)) });
    } else {
      if (datiInArrivo) {
        ricalcoloInSospeso.current = { L, H, Q, selections: scelte.valori_assi, posaEsclusa: s.posa_esclusa ?? false };
      }
      onPatch(scelte);
    }
  };

  /**
   * «Altro colore (scrivi)…»: il colore scritto resta su quel lato (`colore_interno` / `colore_esterno`) e tiene la
   * fascia della riga. Scrivere non cambia mai il prezzo né la variante: la riga riceve il testo e basta.
   */
  const handleColoreScritto = (lato: LatoColore, testo: string) => {
    onPatch(lato === "interno" ? { colore_interno: testo } : { colore_esterno: testo });
  };

  /**
   * Un lato scritto torna a un colore del listino: quello che decide il prezzo (fascia e colore della riga), così il
   * prezzo non cambia. Una riga senza una scelta salvata riparte dal colore di serie.
   */
  const handleColoreElenco = (lato: LatoColore) => {
    if (!asseColore) return;
    const salvato = (s.valori_assi ?? {})[CODICE_ASSE_COLORE];
    if (salvato) {
      handleColorePatch(lato, salvato, (s.scelte_assi ?? {})[CODICE_ASSE_COLORE] || null);
      return;
    }
    const diSerie = asseColore.values.find((v) => v.is_default && v.attivo);
    if (diSerie) handleColorePatch(lato, diSerie.id, null);
  };

  // La nota «il prezzo segue il colore più caro» solo se è vera: la fascia della riga deve essere quella del lato più
  // caro adesso (una riga vecchia può avere una fascia più bassa di un colore scritto: lì la nota non si scrive).
  const fasciaPiuCara = (() => {
    if (!asseColore || !colori || !fasceDeiLati(asseColore, colori)) return null;
    return sceltaPerIlPrezzo(colori, prezzoPerFascia(s.larghezza_mm ?? null, s.altezza_mm ?? null, s.quantita ?? 1))?.valueId ?? null;
  })();

  /** Il colore interno o esterno scelto in cima per tutte le righe: passa dallo stesso `handleColorePatch` del menu singolo. */
  const ultimaBulkColore = useRef<number>(0);
  useEffect(() => {
    if (!richiestaBulkColore || richiestaBulkColore.nonce === ultimaBulkColore.current) return;
    // Varianti ancora in arrivo: la scelta si applica appena arrivano.
    if (!familyWithAxes) return;
    ultimaBulkColore.current = richiestaBulkColore.nonce;
    if (!asseColore || !colori) return;
    const valore = asseColore.values.find((v) => v.valore === richiestaBulkColore.valore && v.attivo);
    if (!valore) return;
    // Il colore scelto in cima solo se questa tipologia ce l'ha nell'elenco di quella fascia.
    const scelta = richiestaBulkColore.scelta && vociDi(valore).includes(richiestaBulkColore.scelta) ? richiestaBulkColore.scelta : null;
    const attuale = colori[richiestaBulkColore.lato];
    if (!attuale.scritto && attuale.valueId === valore.id && (attuale.voce ?? null) === scelta) return;
    handleColorePatch(richiestaBulkColore.lato, valore.id, scelta);
    // Come per le variabili: l'effetto scatta solo sulla richiesta, non a ogni ricalcolo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [richiestaBulkColore, familyWithAxes]);

  /**
   * Toggle "Escludi manodopera" — Use case "solo fornitura": cliente fa
   * installare da altro installatore, articolo a ricambio, sconto commerciale.
   * Quando ON, il prezzo unitario viene ricalcolato SENZA sommare la posa
   * configurata sul listino (calcolaPosaInclusa → 0). Quando torna OFF,
   * la posa viene ri-aggiunta. Aggiornamento atomico {posa_esclusa, prezzo_unitario}.
   */
  const handlePosaEsclusaToggle = (escludi: boolean) => {
    const L = s.larghezza_mm ?? null;
    const H = s.altezza_mm ?? null;
    const Q = s.quantita ?? 1;
    // Col prezzo manuale la posa è un'informazione: il prezzo non si tocca.
    const nuovoPrezzo = prezzoFermo ? null : ricalcolaPrezzoUnitario(L, H, Q, undefined, escludi);
    if (isFromListino && nuovoPrezzo != null && Number.isFinite(nuovoPrezzo)) {
      onPatch({
        posa_esclusa: escludi,
        prezzo_unitario: Number(nuovoPrezzo.toFixed(2)),
      });
    } else {
      if (isFromListino && !prezzoFermo && datiInArrivo) {
        ricalcoloInSospeso.current = {
          L,
          H,
          Q,
          selections: (s.valori_assi ?? {}) as Record<string, string>,
          posaEsclusa: escludi,
        };
      }
      onPatch({ posa_esclusa: escludi });
    }
  };

  // «Tutti con posa» / «Solo fornitura» dalla barra in cima: stesso ricalcolo del
  // toggle della riga, così il prezzo perde o riprende la posa insieme al segno.
  const ultimaBulkPosa = useRef<number>(0);
  useEffect(() => {
    if (!richiestaBulkPosa || richiestaBulkPosa.nonce === ultimaBulkPosa.current) return;
    ultimaBulkPosa.current = richiestaBulkPosa.nonce;
    if ((s.posa_esclusa ?? false) === richiestaBulkPosa.esclusa) return;
    handlePosaEsclusaToggle(richiestaBulkPosa.esclusa);
    // Come per le variabili: l'effetto scatta solo sul nonce della richiesta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [richiestaBulkPosa]);

  // Il ricalcolo chiesto mentre griglia o varianti erano in arrivo si rifà
  // appena arrivano, usando la riga attuale: la richiesta precedente non deve
  // ripristinare quantità, misure o scelte ormai modificate dal commerciale.
  useEffect(() => {
    const attesa = ricalcoloInSospeso.current;
    if (!attesa || datiInArrivo) return;
    ricalcoloInSospeso.current = null;
    if (prezzoFermo) return; // nel frattempo il prezzo è stato scritto a mano
    const nuovo = ricalcolaPrezzoUnitario(
      s.larghezza_mm ?? null,
      s.altezza_mm ?? null,
      s.quantita ?? 1,
      (s.valori_assi ?? {}) as Record<string, string>,
      s.posa_esclusa ?? false,
    );
    if (nuovo == null || !Number.isFinite(nuovo)) return;
    onPatch({
      prezzo_unitario: Number(nuovo.toFixed(2)),
    });
    // Scatta solo quando i dati arrivano; aggiorna esclusivamente il prezzo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datiInArrivo]);

  // Posa configurata sull'articolo? (per decidere se mostrare il toggle).
  // Se la family non ha manodopera (modalita="nessuna" o null), il toggle
  // non ha senso → lo nascondiamo del tutto per non confondere.
  const hasPosaConfigured =
    !!family &&
    family.manodopera_modalita != null &&
    family.manodopera_modalita !== "nessuna";

  // Con spazio il disegno sta a destra delle scelte; con la colonna stretta (PDF aperto a lato) va sopra, compatto.
  const [riquadroLargo, setRiquadroLargo] = useState(false);
  // Un prodotto senza la variabile «Colore» (né un'altra che lo sia: colore del profilo, essenza…) ha i due colori da scrivere
  // a mano, come prima; ci sono anche se la riga li aveva già scritti.
  const coloriScrittiAMano = !asseColore && (gruppiColori(familyWithAxes?.axes ?? []).length === 0 || !!(s.colore_interno || s.colore_esterno));
  const riquadroRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = riquadroRef.current;
    if (!el) return;
    const misura = () => setRiquadroLargo(el.clientWidth >= 580);
    misura();
    const osservatore = new ResizeObserver(misura);
    osservatore.observe(el);
    return () => osservatore.disconnect();
  }, [expanded]);

  // Il disegno della riga: da dentro e da fuori, con le misure e le scelte fatte.
  const anteprimaDisegno = useMemo(
    () => {
      if (!familyWithAxes || !s.larghezza_mm || !s.altezza_mm) return null;
      if (s.disegno_config?.nessuno) return null; // riga già consegnata, congelata con la foto
      const config = configDaFamiglia(familyWithAxes, (s.valori_assi ?? {}) as Record<string, string>, { coloreInterno: s.colore_interno, coloreEsterno: s.colore_esterno, voci: s.scelte_assi, forma: formaDaConfig(s.disegno_config) });
      return config ? disegnoDaConfig(config, s.larghezza_mm, s.altezza_mm) : null;
    },
    [familyWithAxes, s.valori_assi, s.scelte_assi, s.larghezza_mm, s.altezza_mm, s.colore_interno, s.colore_esterno, s.disegno_config],
  );

  // Sotto il nome, a riga chiusa: come si apre e di che colore è, senza doverla aprire.
  const sintesiScelte = [
    anteprimaDisegno?.tipo === "serramento" ? anteprimaDisegno.aperturaNome : null,
    s.colore_interno && s.colore_esterno && s.colore_interno !== s.colore_esterno
      ? tr("{interno} dentro, {esterno} fuori", { interno: s.colore_interno, esterno: s.colore_esterno })
      : (s.colore_interno ?? s.colore_esterno),
  ].filter(Boolean).join(" · ");

  /** Il prezzo scritto dal commerciale; un importo a corpo è sempre un pezzo solo. */
  const salvaPrezzo = (scritto: number | null) => {
    if (!isFromListino || isListinoManualPrice) {
      onPatch(isManualCorpo ? { prezzo_unitario: scritto, quantita: 1 } : { prezzo_unitario: scritto });
      return;
    }
    if (scritto === null) return;
    const prezzo = arrotondaPrezzo(scritto);
    ricalcoloInSospeso.current = null;
    // Riscritto uguale a quello del listino: torna a seguirlo.
    onPatch({ prezzo_unitario: prezzo, valori_assi: segnaPrezzoAMano(s.valori_assi, prezzo === prezzoDelListino() ? null : prezzo) });
  };
  /** Il prezzo del listino con le misure e le scelte di adesso; `null` se non si calcola (misure fuori listino, dati in arrivo). */
  const prezzoDelListino = () => {
    const calcolato = ricalcolaPrezzoUnitario(s.larghezza_mm ?? null, s.altezza_mm ?? null, s.quantita ?? 1);
    return calcolato != null && Number.isFinite(calcolato) ? arrotondaPrezzo(calcolato) : null;
  };
  const daListino = prezzoAMano ? prezzoDelListino() : null;
  const campoPrezzo = {
    valore: prezzoDaScrivere || s.prezzo_unitario == null ? null : arrotondaPrezzo(Number(s.prezzo_unitario)),
    // Una voce col suo prezzo di listino non resta senza prezzo: il campo svuotato riprende quello di prima.
    daTesto: (testo: string) => {
      const scritto = prezzoDaTesto(testo);
      return scritto === null && isFromListino && !isListinoManualPrice ? undefined : scritto;
    },
    onCambia: salvaPrezzo,
  };
  const tornaAlListino = daListino == null ? undefined : {
    importo: formatEuro(daListino, 2),
    onClick: () => onPatch({ prezzo_unitario: daListino, valori_assi: segnaPrezzoAMano(s.valori_assi, null) }),
  };
  const etichettaPrezzo = isManualCorpo ? tr("Importo vendita totale (€)") : isListinoManualPrice ? tr("Prezzo vendita (€)") : tr("Prezzo unitario (€)");

  // Omaggio: solo il prefisso esatto «🎁 OMAGGIO» scritto da ManualAddDialog, una nota libera con la stessa parola non conta.
  const etichettaImporto = s.note?.startsWith("🎁 OMAGGIO") && (s.prezzo_totale ?? 0) === 0 ? (
    <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-100 border border-emerald-200 rounded px-1.5 py-0.5 inline-flex items-center gap-1">
      {tr("🎁 Omaggio")}
    </span>
  ) : s.prezzo_totale ? null : (
    <span className="text-[10px] font-semibold text-orange-700 bg-orange-100 border border-orange-200 rounded px-1.5 py-0.5">
      {tr("Prezzo da impostare")}
    </span>
  );
  const avvisi = (
    <>
      {/* Misure che la griglia non produce: senza, il prezzo restava fermo e non si capiva perché. */}
      {priceCheck?.fuoriRange && (
        <span
          className="text-[9px] font-semibold text-rose-700 bg-rose-100 border border-rose-300 rounded px-1.5 py-0.5 inline-flex items-center gap-1"
          title={priceCheck.note ?? tr("Misure non in griglia listino")}
        >
          {tr("⚠ MISURE FUORI STANDARD")}
        </span>
      )}
      {(priceCheck?.requiresSupplierLine || priceCheck?.missingSupplierLinePricing) && (
        <span
          className="text-[9px] font-semibold text-orange-700 bg-orange-100 border border-orange-300 rounded px-1.5 py-0.5 inline-flex items-center gap-1"
          title={priceCheck.note ?? tr("Linea fornitore richiesta per il ricalcolo")}
        >
          {tr("⚠ LINEA FORNITORE")}
        </span>
      )}
      {/* La posa tolta si vede prima della firma: il cliente capisce che non è inclusa per questo articolo. */}
      {s.posa_esclusa && hasPosaConfigured && (
        <span className="text-[9px] font-semibold text-orange-700 bg-orange-100 border border-orange-300 rounded px-1.5 py-0.5 inline-flex items-center gap-1">
          {tr("⊘ Solo fornitura (no posa)")}
        </span>
      )}
    </>
  );
  // Duplica ed elimina, sempre visibili.
  const azioni = (
    <>
      <Button
        size="icon" variant="ghost"
        onClick={onDuplicate}
        // tap-compact: da telefono i due bottoni a 44px stringevano il nome della finestra.
        className="tap-compact h-8 w-8"
        title={tr("Duplica posizione")}
      >
        <Copy className="h-4 w-4 text-slate-500" />
      </Button>
      <Button
        size="icon" variant="ghost"
        onClick={onDelete}
        className="tap-compact h-8 w-8"
        title={tr("Elimina posizione")}
      >
        <Trash2 className="h-4 w-4 text-rose-600" />
      </Button>
    </>
  );

  if (!expanded) {
    return (
      <Card className="border-orange-100 hover:border-orange-200">
        <RigaSerramentoChiusa
          numero={index + 1}
          // La riga si riconosce dal suo disegno: aperta, il disegno grande è già nel dettaglio.
          miniatura={anteprimaDisegno && <MiniaturaDisegnoRiga disegno={anteprimaDisegno} className="h-10 w-10 shrink-0 rounded border border-slate-200 bg-white" />}
          nome={
            <>
              {tipoLabel}
              {matLabel && <span className="text-muted-foreground font-normal"> · {matLabel}</span>}
              {s.serie && <span className="text-muted-foreground font-normal"> · {s.serie}</span>}
            </>
          }
          dettagli={
            <>
              {s.ambiente && <span className="font-medium text-slate-700">{s.ambiente}</span>}
              {[s.ambiente ? null : macroNome, mq > 0 && !isManualCorpo ? `${formatNumero(mq, 2)} m²` : null, sintesiScelte || null,
                // Solo dove le misure non cambiano il prezzo.
                !s.fornitura_listino && modalitaPrezzo === "pz" ? tr("a pezzo") : null]
                .filter(Boolean)
                .map((testo, i) => <span key={String(testo)}>{i > 0 || s.ambiente ? " · " : ""}{testo}</span>)}
              {testoComplementi && <span className="font-medium text-orange-800"> · {tr("con {squadra}", { squadra: testoComplementi })}{importoComplementi ? ` + ${formatEuro(importoComplementi, 2)}` : ""}</span>}
            </>
          }
          avvisi={avvisi}
          onApri={onToggle}
          larghezza={s.larghezza_mm ?? null}
          altezza={s.altezza_mm ?? null}
          quantita={s.quantita}
          onLarghezza={(mm) => handleMisurePatch({ larghezza_mm: mm })}
          onAltezza={(mm) => handleMisurePatch({ altezza_mm: mm })}
          onQuantita={(pezzi) => handleMisurePatch({ quantita: pezzi })}
          misureFerme={!!s.fornitura_listino}
          aCorpo={isManualCorpo}
          prezzo={{ ...campoPrezzo, etichetta: etichettaPrezzo, manca: prezzoDaScrivere, aMano: prezzoAMano, tornaAlListino }}
          // Dove il prezzo si scrive nella riga, il campo giallo dice già che manca.
          importo={prezzoDaScrivere ? "—" : etichettaImporto ?? formatEuro(s.prezzo_totale, 2)}
          azioni={azioni}
        />
      </Card>
    );
  }

  return (
    <Card className="border-orange-100">
      <CardHeader className="p-3 hover:bg-orange-50/30">
        <CardTitle className="flex items-start gap-2 text-sm">
          <button
            type="button"
            onClick={onToggle}
            className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-start gap-x-2 gap-y-1 text-left"
            aria-expanded={expanded}
          >
            <span className="h-6 w-6 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center text-[11px] font-bold shrink-0">
              {index + 1}
            </span>
            <span className="min-w-[190px] flex-1 max-md:min-w-0 max-md:basis-[calc(100%-2rem)] max-md:text-[13px] max-md:leading-snug">
              {/* Breadcrumb: Macrocategoria > Articolo. La macro viene
                  visualizzata in stile pillola/uppercase per gerarchia. */}
              {macroNome && (
                <span className="text-[10px] font-semibold uppercase tracking-wide text-blue-800 bg-blue-50 border border-blue-100 rounded px-1.5 py-0.5 mr-1.5 max-md:hidden">
                  {macroNome}
                </span>
              )}
              {tipoLabel}
              {matLabel && <span className="text-muted-foreground font-normal"> · {matLabel}</span>}
              {s.serie && <span className="text-muted-foreground font-normal"> · {s.serie}</span>}
              {(s.ambiente || sintesiScelte) && (
                <span className="mt-0.5 block text-[11px] font-normal leading-snug text-muted-foreground">
                  {s.ambiente && <span className="font-medium text-slate-700">{s.ambiente}</span>}
                  {s.ambiente && sintesiScelte ? " · " : ""}
                  {sintesiScelte}
                </span>
              )}
            </span>
            <span className="text-xs font-normal text-muted-foreground">
              ×{s.quantita}
            </span>
            {s.larghezza_mm && s.altezza_mm && (
              <span className="text-[11px] font-normal text-muted-foreground">{tr("{larghezza_mm}×{altezza_mm} mm", { larghezza_mm: String(s.larghezza_mm ?? ""), altezza_mm: String(s.altezza_mm ?? "") })}</span>
            )}
            {mq > 0 && (
              <span className="text-[11px] font-normal text-orange-600">
                {formatNumero(mq, 2)} m²
              </span>
            )}
            {etichettaImporto ?? <span className="font-semibold text-orange-600 tabular-nums">{formatEuro(s.prezzo_totale, 2)}</span>}
            {/* Badge modalita' prezzo: spiega all'utente quando il prezzo
                cambia (a m² / da griglia) e quando NO (a pezzo / a corpo).
                Senza, modificare L/H su un articolo "a pezzo" sembrava
                un bug ("ho cambiato la larghezza ma il prezzo non cambia"). */}
            {prezzoFermo && (
              <span className="text-[9px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5 max-md:hidden">
                {tr("prezzo manuale")}
              </span>
            )}
            {!prezzoFermo && modalitaPrezzo === "pz" && (
              <span className="text-[9px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5 max-md:hidden">
                {tr("a pezzo (prezzo fisso)")}
              </span>
            )}
            {!prezzoFermo && modalitaPrezzo === "mq" && (
              <span className="text-[9px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5 max-md:hidden">
                a m²
              </span>
            )}
            {!prezzoFermo && modalitaPrezzo === "griglia" && (
              <span className="text-[9px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5 max-md:hidden">
                {tr("da griglia")}
              </span>
            )}
            {avvisi}
            {modalitaPrezzo === "misura_libera" && (
              <span className="text-[9px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5 max-md:hidden">
                {tr("a corpo")}
              </span>
            )}
            {isManualCorpo && (
              <span className="text-[9px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-1.5 py-0.5 max-md:hidden">
                {tr("importo a corpo")}
              </span>
            )}
            {testoComplementi && (
              <span className="text-[10px] font-medium text-orange-800 bg-orange-50 border border-orange-200 rounded px-1.5 py-0.5">{tr("con {squadra}", { squadra: testoComplementi })}</span>
            )}
          </button>

          <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>{azioni}</div>
        </CardTitle>
      </CardHeader>
        <CardContent ref={riquadroRef} className={"grid gap-3 border-t p-3 pt-3 sm:gap-2 " + (anteprimaDisegno && riquadroLargo ? "grid-cols-[168px_minmax(0,1fr)]" : "grid-cols-12")}>
          {/* A sinistra la composizione della riga (misure → variabili → colori); a destra, piccolo e fermo, il disegno. */}
          <div className={"col-span-12 grid grid-cols-12 gap-3 sm:gap-2" + (anteprimaDisegno && riquadroLargo ? " !col-span-1" : "")}>
          {/* Tipologia editabile SOLO off-listino. Per le righe da listino
              la "tipologia" coincide con il nome dell'articolo (gia' nella
              riga 1 dell'header) -> il dropdown sarebbe ridondante e
              confondente (es. articolo "PORTA BALCONE 1 ANTA" mostrava la
              dropdown delle tipologie generiche). */}
          {isFromListino ? (
            <div className="col-span-12 md:col-span-6">
              <Label className="flex h-5 items-center text-xs">{tr("Articolo (da listino)")}</Label>
              <div className="h-9 rounded-md border bg-slate-50 border-slate-200 px-3 flex items-center text-xs font-medium text-slate-800 truncate">
                {family?.nome ?? s.tipologia_label ?? "—"}
              </div>
            </div>
          ) : (
            <div className="col-span-12 md:col-span-6">
              <Label className="text-xs">{tr("Nome voce manuale")}</Label>
              <Input
                defaultValue={s.tipologia_label ?? ""}
                onBlur={(e) => onPatch({ tipologia_label: e.target.value.trim() || "Voce manuale" })}
                placeholder={tr("Es. Fornitura infissi a corpo, Davanzale extra...")}
                className="h-9 text-xs"
              />
            </div>
          )}
          <div className="col-span-12 md:col-span-6">
            <Label className="flex h-5 items-center text-xs">{tr("Ambiente")}</Label>
            <Input
              defaultValue={s.ambiente ?? ""}
              onBlur={(e) => onPatch({ ambiente: e.target.value || null })}
              placeholder={tr("Soggiorno / Cucina / ...")}
              className="h-9 text-xs"
            />
          </div>
          {s.fornitura_listino && (
            <div className="order-2 col-span-12 space-y-1 rounded-md border bg-muted/25 p-3 text-xs">
              <p className="font-medium">{s.fornitura_listino.fornitore} · {s.fornitura_listino.serie} · {s.fornitura_listino.codice}</p>
              <p className="whitespace-pre-line">{s.fornitura_listino.specifiche}</p>
              <p className="text-muted-foreground">{tr("Per cambiare misure o varianti, aggiungi una nuova posizione dal listino.")}</p>
            </div>
          )}
          {/* Scheda tecnica auto-popolata se la riga è da listino. Read-only:
              le caratteristiche intrinseche del modello (materiale profilo, vetro,
              Uw…) non si modificano qui ma in Listino → Articolo. */}
          {!s.fornitura_listino && isFromListino && macroId && family && Object.keys(family.custom_field_values ?? {}).length > 0 && (
            <div className="order-4 col-span-12">
              <DynamicFieldsRenderer
                macroId={macroId}
                values={family.custom_field_values ?? {}}
                mode="display"
                intorno={(caratteristiche) => (
                  <div className="rounded-md border border-orange-100 bg-orange-50/40 p-2.5">
                    <div className="text-[10px] uppercase tracking-wide text-orange-600 font-semibold mb-1.5 flex items-center gap-1">
                      <Sparkles className="h-3 w-3" />
                      {tr("Caratteristiche da listino")}
                    </div>
                    {caratteristiche}
                  </div>
                )}
              />
            </div>
          )}

          {/* Variabili Prodotto editabili: dropdown per ogni asse con i
              valori configurati a listino. Cambiando una scelta, il prezzo
              unitario si aggiorna in automatico applicando le maggiorazioni
              (es. cambio Profilo da Etrum 70 a Etrum 82 +€30/m²). */}
          {!s.fornitura_listino && isFromListino && s.disegno_config && s.larghezza_mm && s.altezza_mm && chiedeMisureForma(s.disegno_config.tipologia, s.disegno_config.definizione) && (
            <div className="order-2 col-span-12">
              <MisureForma
                tipologia={s.disegno_config.tipologia}
                definizione={s.disegno_config.definizione}
                larghezzaMm={s.larghezza_mm}
                altezzaMm={s.altezza_mm}
                valori={formaDaConfig(s.disegno_config)}
                onChange={(v) => onPatch({ disegno_config: { ...s.disegno_config!, frecciaMm: v.frecciaMm, altezzaMinoreMm: v.altezzaMinoreMm, latoMinore: v.latoMinore, sopraluceMm: v.sopraluceMm, sottoluceMm: v.sottoluceMm } })}
              />
            </div>
          )}
          {!s.fornitura_listino && isFromListino && familyWithAxes && familyWithAxes.axes.length > 0 && (
            <div className="order-2 col-span-12">
              <div className="rounded-md border border-blue-100 bg-blue-50/40 p-2.5">
                <div className="text-[10px] uppercase tracking-wide text-blue-800 font-semibold mb-2">
                  {tr("Variabili Prodotto")}
                </div>
                {catalogoNonValido && <p role="alert" className="mb-2 text-xs text-orange-800">{tr("Catalogo colori non valido. Il prezzo salvato resta invariato: correggi il listino prima di ricalcolarlo.")}</p>}
                <div className="grid grid-flow-row-dense grid-cols-1 gap-2 md:grid-cols-2">
                  {familyWithAxes.axes
                    .slice()
                    // Prima l'apertura, poi gli altri nell'ordine del listino.
                    .sort((a, b) => Number(b.codice === "apertura") - Number(a.codice === "apertura") || a.sort_order - b.sort_order)
                    .map((axis) => {
                      // Al posto di «Colore» due tendine, interno ed esterno (con «Altro colore» per un colore fuori
                      // listino). Il prezzo segue la fascia salvata sulla riga, che cambia solo toccando una tendina.
                      if (asseColore && colori && axis.codice === CODICE_ASSE_COLORE) {
                        return (
                          // I due colori sempre uno accanto all'altro, su una riga loro.
                          <div key={axis.id} className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:col-span-2">
                          <SceltaColoriDentroFuori
                            asse={axis}
                            catalogo={catalogoColori}
                            colori={colori}
                            guidaId={(s.valori_assi ?? {})[CODICE_ASSE_COLORE]}
                            piuCaraId={fasciaPiuCara}
                            prezzoFermo={prezzoFermo}
                            formato="riga"
                            mostraStandard
                            onChange={handleColorePatch}
                            onScrivi={handleColoreScritto}
                            onElenco={handleColoreElenco}
                          />
                          </div>
                        );
                      }
                      const currentId = (s.valori_assi ?? {})[axis.codice] ?? "";
                      const isMissing = axis.obbligatorio && !currentId;
                      return (
                        <div key={axis.id} className="space-y-1">
                          <Label className={
                            "text-[10px] flex items-center gap-1 " +
                            (isMissing ? "text-rose-700 font-semibold" : "text-slate-700")
                          }>
                            {axis.nome}
                            {axis.obbligatorio && <span className="text-rose-500">*</span>}
                          </Label>
                          {/* I valori del listino e, dentro le fasce con un elenco, il
                              colore vero. Anche il valore scelto e poi spento nel listino
                              resta: senza, la riga sembrava senza scelta pur avendola nel prezzo. */}
                          <SceltaVariante
                            values={axis.values}
                            valueId={currentId}
                            scelta={(s.scelte_assi ?? {})[axis.codice]}
                            onChange={(valueId, scelta) => handleAxisPatch(axis.codice, valueId, scelta)}
                            mostraStandard
                            aria-label={axis.nome}
                            className={"h-8 text-xs bg-white " + (isMissing ? "border-rose-300" : "")}
                          />
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          )}

          {schedaLinea && (
            <div className="order-4 col-span-12">
              <SchedaLineaCompatta scheda={schedaLinea} />
            </div>
          )}

          {/* Materiale / Serie / Vetro: editabili solo se la riga è "off-listino"
              (aggiunta a mano). Per le righe dal listino, sono già definite
              dalla scheda tecnica e ridondanti. */}
          {!isFromListino && (
            <div className="col-span-12 -mb-1">
              <p className="text-[10px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded px-2 py-1 leading-tight">
                <span className="font-semibold">{isManualCorpo ? tr("Importo a corpo:") : tr("Voce fuori listino:")}</span>{" "}
                {tr("questo prezzo è salvato solo nel preventivo e non modifica il listino aziendale.")}
                {!isManualCorpo && ` ${tr("Se vuoi grafica/foto nel PDF, collega una macrocategoria qui sotto.")}`}
              </p>
            </div>
          )}

          {!isFromListino && !isManualCorpo && (
            <>
              {/* Macrocategoria override — permette di collegare un BOM manuale
                  ad una macrocategoria del listino. Nel PDF carica così la foto
                  prodotto + la pagina dedicata (se la macro ha mostra_pagina=true). */}
              <MacroOverrideSelect
                value={s.macrocategoria_override_id}
                onChange={(v) => onPatch({ macrocategoria_override_id: v })}
              />
              <div className="col-span-12 sm:col-span-6 md:col-span-4">
                <Label className="text-xs">{tr("Materiale")}</Label>
                <Select
                  value={s.materiale ?? ""}
                  onValueChange={(v) => onPatch({ materiale: v as SrMaterialePrincipale })}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder={tr("Scegli...")} />
                  </SelectTrigger>
                  <SelectContent>
                    {SR_MATERIALI.map((m) => (
                      <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-12 sm:col-span-6 md:col-span-4">
                <Label className="text-xs">{tr("Serie")}</Label>
                <Input
                  defaultValue={s.serie ?? ""}
                  onBlur={(e) => onPatch({ serie: e.target.value || null })}
                  placeholder={tr("es. Serie 90")}
                  className="h-9 text-xs"
                />
              </div>
              <div className="col-span-12 md:col-span-4">
                <Label className="text-xs flex items-center gap-1">
                  {tr("Vetro")}
                  <TooltipProvider delayDuration={200}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button aria-label={tr("Informazioni")} type="button" className="text-muted-foreground hover:text-orange-600">
                          <HelpCircle className="h-3 w-3" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs">
                        <p className="text-xs font-semibold mb-1">{tr("Tipologie di vetro più comuni")}</p>
                        <ul className="text-[11px] space-y-1">
                          <li>• <strong>{tr("Vetrocamera basso-emissiva")}</strong>{tr(": 4-16-4 con argon (standard moderno)")}</li>
                          <li>• <strong>{tr("Triplo vetro")}</strong>{tr(": 4-16-4-16-4 per massimo isolamento (Uw 0.8)")}</li>
                          <li>• <strong>{tr("Stratificato di sicurezza")}</strong>{tr(": 3+3 mm con PVB (antieffrazione RC2)")}</li>
                          <li>• <strong>{tr("Acustico")}</strong>{tr(": spessori asimmetrici 6-12-44.1 (fino a 42 dB Rw)")}</li>
                        </ul>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </Label>
                <Input
                  defaultValue={s.vetro ?? ""}
                  onBlur={(e) => onPatch({ vetro: e.target.value || null })}
                  placeholder={tr("es. Vetrocamera basso-emissiva")}
                  className="h-9 text-xs"
                />
              </div>
            </>
          )}

          {/* Note: `key` rimossa dagli input numerici sotto. Prima la key
              includeva il valore corrente del campo → ad ogni patch l'input si
              re-montava, perdendo focus e caret. Ora usiamo `key={s.id}-*` solo
              dove serve un reset cross-record (cambio serramento), così il
              caret resta dove l'utente sta scrivendo. */}
          {/* Hint contestuale per articoli a prezzo fisso (pz / corpo):
              spiega all'utente che L/H sono solo descrittive e non
              influenzano il prezzo. Senza, l'utente cambiava larghezza
              e si chiedeva "come mai il prezzo non si aggiorna?". */}
          {isFromListino && (
            <p className="order-1 col-span-12 mt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{tr("Misure e prezzo")}</p>
          )}
          {isFromListino && (modalitaPrezzo === "pz" || modalitaPrezzo === "misura_libera" || isListinoManualPrice) && (
            <div className="order-1 col-span-12 -mb-1">
              <p className="text-[10px] text-slate-600 bg-slate-50 border border-slate-200 rounded px-2 py-1">
                {isListinoManualPrice ? (
                  <>
                    <span className="font-semibold">{tr("Prezzo manuale:")}</span> {tr("il listino non ha una tariffa per questo articolo: il prezzo a pezzo lo scrivi tu. Cambiare le misure non lo modifica.")}
                  </>
                ) : (
                  <>
                    <span className="font-semibold">{tr("Prezzo fisso:")}</span> {tr("questo articolo del listino e' venduto a pezzo. Larghezza e altezza sono indicative e non modificano il prezzo unitario.")}
                  </>
                )}
              </p>
            </div>
          )}
          {/* Alert "MISURE FUORI STANDARD": esplicativo + actionable. Si
              mostra solo quando lo stato priceCheck.fuoriRange è true (modalità
              griglia + L×H fuori range producibile). Indica chiaramente il
              range disponibile per guidare l'utente a una correzione. */}
          {isFromListino && priceCheck?.fuoriRange && priceCheck.range && (
            <div className="order-1 col-span-12 -mb-1">
              <p className="text-[11px] text-rose-800 bg-rose-50 border border-rose-200 rounded px-2.5 py-1.5 leading-tight">
                <span className="font-semibold">{tr("⚠ Misure fuori standard:")}</span> {tr("queste misure non sono producibili da listino.")}
                {priceCheck.range.minL != null && priceCheck.range.maxL != null && priceCheck.range.minH != null && priceCheck.range.maxH != null && (
                  <>
                    {" "}{tr("Range disponibile:")} <strong>{tr("{minL}×{minH} mm", { minL: String(priceCheck.range.minL ?? ""), minH: String(priceCheck.range.minH ?? "") })}</strong> → <strong>{tr("{maxL}×{maxH} mm", { maxL: String(priceCheck.range.maxL ?? ""), maxH: String(priceCheck.range.maxH ?? "") })}</strong>.
                  </>
                )}
                {" "}{tr("Il prezzo resta quello di prima: riduci le misure o contatta il fornitore per una lavorazione speciale.")}
              </p>
            </div>
          )}
          {!isManualCorpo && (
            <>
              <div className="order-1 col-span-12 sm:col-span-4 md:col-span-3">
                <Label className="flex h-5 items-center text-xs">{tr("Largh. (mm)")}</Label>
                {/* Non valida torna quella salvata; uguale non ricalcola, che riporterebbe il prezzo al listino di oggi. */}
                <CampoNumeroVivo
                  key={`L-${s.id}`}
                  readOnly={!!s.fornitura_listino}
                  aria-label={tr("Larghezza in mm")}
                  valore={s.larghezza_mm ?? null}
                  daTesto={misuraDaTesto}
                  attesaMs={ATTESA_MISURA_MS}
                  onCambia={(mm) => handleMisurePatch({ larghezza_mm: mm })}
                  className="h-9 text-xs"
                />
              </div>
              <div className="order-1 col-span-12 sm:col-span-4 md:col-span-3">
                <Label className="flex h-5 items-center text-xs">{tr("Altezza (mm)")}</Label>
                <CampoNumeroVivo
                  key={`H-${s.id}`}
                  readOnly={!!s.fornitura_listino}
                  aria-label={tr("Altezza in mm")}
                  valore={s.altezza_mm ?? null}
                  daTesto={misuraDaTesto}
                  attesaMs={ATTESA_MISURA_MS}
                  onCambia={(mm) => handleMisurePatch({ altezza_mm: mm })}
                  className="h-9 text-xs"
                />
              </div>
              <div className="order-1 col-span-12 sm:col-span-4 md:col-span-2">
                <Label className="flex h-5 items-center text-xs">{tr("Quantità")}</Label>
                <CampoNumeroVivo
                  key={`Q-${s.id}`}
                  aria-label={tr("Quantità")}
                  min={1}
                  step={1}
                  valore={s.quantita}
                  daTesto={quantitaDaTesto}
                  onCambia={(pezzi) => { if (pezzi !== null) handleMisurePatch({ quantita: pezzi }); }}
                  className="h-9 text-xs"
                />
              </div>
            </>
          )}
          <div className={"order-1 " + (isManualCorpo ? "col-span-12 md:col-span-6" : "col-span-12 md:col-span-4")}>
            <Label className="flex h-5 items-center justify-between gap-1 whitespace-nowrap text-xs">
              <span>{etichettaPrezzo}</span>
              {isFromListino && !prezzoFermo && (
                <Badge variant="outline" className="text-[10px] h-4 px-1 border-orange-200 bg-orange-50 text-orange-600">
                  {tr("da listino · auto")}
                </Badge>
              )}
              {prezzoFermo && (
                <Badge variant="outline" className="text-[10px] h-4 px-1 border-indigo-200 bg-indigo-50 text-indigo-700">
                  {tr("manuale")}
                </Badge>
              )}
            </Label>
            {/* Il prezzo si scrive sempre sul preventivo. Quello del listino segue L/A/Q finché nessuno lo cambia: poi resta
                quello scritto, con accanto il modo di tornare al listino. */}
            <CampoNumeroVivo
              step="0.01"
              inputMode="decimal"
              // Prezzo ancora da scrivere: campo vuoto ed evidenziato, non uno «0» che sembra un prezzo.
              placeholder={prezzoDaScrivere ? tr("es. 850") : undefined}
              aria-label={etichettaPrezzo}
              attesaMs={ATTESA_MISURA_MS}
              {...campoPrezzo}
              className={"h-9 text-xs" + (prezzoDaScrivere ? " border-orange-400 bg-orange-50/60 placeholder:text-orange-700/70" : "")}
            />
            {tornaAlListino && <TornaAlListino {...tornaAlListino} />}
            {prezzoDaScrivere ? (
              <p className="mt-1 text-[10px] font-medium text-orange-800">{tr("Manca il prezzo: scrivilo qui.")}</p>
            ) : !isManualCorpo && Number(s.prezzo_unitario) > 0 && Number(s.quantita) > 1 ? (
              <p className="mt-1 text-right text-[10px] text-slate-600">
                {tr("Totale riga")} <span className="font-semibold tabular-nums text-slate-900">{formatEuro(Number(s.prezzo_unitario) * Number(s.quantita), 2)}</span>
              </p>
            ) : null}
          </div>

          {/* TOGGLE "INCLUDI MANODOPERA" — visibile SOLO se la family ha
              effettivamente una manodopera configurata (modalita != nessuna).
              Default ON = posa inclusa nel prezzo (comportamento standard).
              OFF = solo fornitura, prezzo unitario ricalcolato sottraendo
              automaticamente la quota posa. Cambio prezzo immediato senza
              roundtrip DB. */}
          {hasPosaConfigured && (
            <div className="order-5 col-span-12">
              <div className={
                "rounded-md border px-3 py-2 flex items-center justify-between gap-3 " +
                (s.posa_esclusa
                  ? "bg-orange-50 border-orange-200"
                  : "bg-emerald-50/40 border-emerald-200")
              }>
                <div className="min-w-0 flex-1">
                  <Label className="text-xs font-semibold flex items-center gap-1.5">
                    {s.posa_esclusa ? tr("⊘ Solo fornitura") : tr("🔧 Manodopera inclusa")}
                  </Label>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    {s.posa_esclusa
                      ? tr("Il cliente dovrà occuparsi della posa di questo articolo. Il prezzo unitario non include manodopera.")
                      : family?.manodopera_modalita === "tariffa"
                        ? tr("Manodopera applicata dalla tariffa configurata sull'articolo del listino.")
                        : tr("Manodopera applicata dall'importo fisso configurato sull'articolo del listino.")}
                  </p>
                </div>
                <Switch
                  checked={!s.posa_esclusa}
                  onCheckedChange={(checked) => handlePosaEsclusaToggle(!checked)}
                  aria-label={tr("Includi manodopera per questo articolo")}
                />
              </div>
            </div>
          )}

          {/* Prodotto senza la variabile «Colore»: i due colori si scrivono qui, come prima. Con la variabile sono
              le due tendine fra le variabili, e basta: un posto solo dove scegliere il colore. */}
          {coloriScrittiAMano && (
            <div className="order-5 col-span-12 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(["interno", "esterno"] as const).map((lato) => {
                const attuale = (lato === "interno" ? s.colore_interno : s.colore_esterno) ?? "";
                return (
                  <div key={lato}>
                    <Label className="flex h-5 items-center text-xs">{(lato === "interno" ? tr("Colore interno") : tr("Colore esterno"))}</Label>
                    <Input
                      key={`${s.id}-${lato}-${attuale}`}
                      defaultValue={attuale}
                      aria-label={(lato === "interno" ? tr("Colore interno") : tr("Colore esterno"))}
                      placeholder={lato === "interno" ? tr("es. Bianco RAL 9010") : tr("es. Antracite RAL 7016")}
                      onBlur={(e) => {
                        const scritto = e.target.value.trim();
                        if (scritto === attuale) return;
                        onPatch(lato === "interno" ? { colore_interno: scritto || null } : { colore_esterno: scritto || null });
                      }}
                      className="h-9 text-xs"
                    />
                  </div>
                );
              })}
            </div>
          )}
          {complementi && <div className="order-5 col-span-12">{complementi}</div>}
          {/* Duplica/Elimina sono ora sempre visibili nell'header (icone) —
              evitiamo bottoni duplicati nel dettaglio espanso. */}
          </div>
          {anteprimaDisegno && (
            <aside className={"order-first " + (riquadroLargo ? "col-span-1" : "col-span-12")}>
              <div className={riquadroLargo ? "sticky top-24" : ""}>
                <DisegnoDellaRiga disegno={anteprimaDisegno} colonna={riquadroLargo} />
              </div>
            </aside>
          )}
        </CardContent>
    </Card>
  );
}

// ─── MacroOverrideSelect ─────────────────────────────────────────────────────
//
// Select per assegnare manualmente una macrocategoria del listino a un BOM
// creato manualmente. Nel PDF questo abilita:
//   - foto prodotto dalla macro (fallback automatico)
//   - pagina dedicata macrocategoria (se la macro ha mostra_pagina_dedicata_pdf)
//
// Solo macro attive vengono mostrate. Lo "Nessuna" rimuove l'override.

function MacroOverrideSelect({
  value, onChange,
}: {
  value: string | null;
  onChange: (next: string | null) => void;
}) {
  const t = useT();
  const { macrocategorie: macros } = useListinoMacrocategorie();
  const macrosAttive = macros.filter(m => m.attivo);
  return (
    <div className="col-span-12">
      <div className="rounded-md border border-dashed border-slate-200 bg-muted/20 p-2.5">
        <Label className="text-[11px] flex items-center justify-between mb-1.5">
          <span className="font-semibold">
            {t("Collega a una macrocategoria del listino")}{" "}
            <span className="text-muted-foreground font-normal">{t("(opzionale)")}</span>
          </span>
          {value && (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="text-[10px] text-rose-600 hover:underline"
            >
              {t("Rimuovi")}
            </button>
          )}
        </Label>
        <Select
          value={value ?? "__none__"}
          onValueChange={(v) => onChange(v === "__none__" ? null : v)}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder={t("Nessuna")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__" className="text-xs italic text-muted-foreground">
              {t("Nessuna macrocategoria")}
            </SelectItem>
            {macrosAttive.map((m: any) => (
              <SelectItem key={m.id} value={m.id} className="text-xs">
                {m.nome}
                {m.mostra_pagina_dedicata_pdf && (
                  <span className="ml-1.5 text-[9px] text-orange-600">{t("+ pagina PDF")}</span>
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[10px] text-muted-foreground mt-1">
          {t("Nel PDF caricherà")} <strong>{t("foto prodotto")}</strong> {t("e, se la macro ha la pagina dedicata attiva, anche la sua")} <strong>{t("scheda descrittiva")}</strong>.
        </p>
      </div>
    </div>
  );
}


// ─── Dialog "Aggiungi a mano" ────────────────────────────────────────────────
//
// Form libero per voci off-listino: il commerciale inserisce manualmente
// nome, descrizione, quantita' e prezzo. Supporta due casi distinti:
// prodotto fuori listino (qta x prezzo unitario) e importo a corpo (totale
// libero del preventivo). Toggle "Omaggio/Regalo" forza il prezzo a 0 e
// aggiunge marcatore visivo nella riga BOM (badge verde).
//
// Use case tipici:
//   - "Sostituzione vetro singolo" (servizio one-off)
//   - "Davanzale incluso gratis" (omaggio commerciale)
//   - "Sopralluogo extra" (voce custom)
//   - "Stipite supplementare" (componente fuori catalogo)

function ManualAddDialog({
  open, onOpenChange, onSubmit, submitting,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (form: {
    mode: ManualPricingMode;
    nome: string;
    descrizione: string;
    quantita: number;
    prezzo_unitario: number;
    isOmaggio: boolean;
    ambiente?: string | null;
    poiUnAltra?: boolean;
  }) => void;
  submitting: boolean;
}) {
  const t = useT();
  const [mode, setMode] = useState<ManualPricingMode>("prodotto");
  const [nome, setNome] = useState("");
  const [descrizione, setDescrizione] = useState("");
  const [quantita, setQuantita] = useState("1");
  const [prezzo, setPrezzo] = useState("");
  const [isOmaggio, setIsOmaggio] = useState(false);
  // Condizioni regalo: testo libero che appare SOLO se isOmaggio=true.
  // Use case: "Solo con ordine > 5000 €", "Valido fino al 31/12",
  // "Sostituzione gratuita primo guasto in 24 mesi", ecc.
  // Viene concatenato nelle note della riga BOM dopo "🎁 OMAGGIO" cosi'
  // l'utente puo' rileggerle e il PDF puo' stamparle.
  const [condizioniRegalo, setCondizioniRegalo] = useState("");
  const [ambiente, setAmbiente] = useState("");
  // Quante voci sono state aggiunte di fila senza chiudere il popup.
  const [aggiunte, setAggiunte] = useState(0);
  const campoNome = useRef<HTMLInputElement>(null);

  // Reset form alla chiusura del dialog (evita pre-fill con valori vecchi
  // al prossimo apri).
  useEffect(() => {
    if (!open) {
      setMode("prodotto");
      setNome("");
      setDescrizione("");
      setQuantita("1");
      setPrezzo("");
      setIsOmaggio(false);
      setCondizioniRegalo("");
      setAmbiente("");
      setAggiunte(0);
    }
  }, [open]);

  const quantitaValida = mode === "corpo" || Number(quantita) > 0;
  const isValid = nome.trim().length > 0 && quantitaValida;

  const pezzi = mode === "corpo" ? 1 : Math.max(1, Number(quantita) || 1);
  const totale = isOmaggio ? 0 : (Number(prezzo) || 0) * pezzi;
  const handleSubmit = (poiUnAltra = false) => {
    if (!isValid || submitting) return;
    // Se omaggio + condizioni: prepend "Condizioni: <testo>" alla
    // descrizione cosi' arriva fino alle note (vedi handleManualSubmit
    // che concatena descrizione dopo "🎁 OMAGGIO").
    const descrizioneFinale = isOmaggio && condizioniRegalo.trim()
      ? `Condizioni: ${condizioniRegalo.trim()}${descrizione.trim() ? " · " + descrizione.trim() : ""}`
      : descrizione.trim();
    onSubmit({
      mode,
      nome: nome.trim(),
      descrizione: descrizioneFinale,
      quantita: mode === "corpo" ? 1 : Math.max(1, Number(quantita) || 1),
      prezzo_unitario: isOmaggio ? 0 : (Number(prezzo) || 0),
      isOmaggio,
      ambiente: mode === "corpo" ? null : ambiente,
      poiUnAltra,
    });
    if (poiUnAltra) {
      // Stesso tipo di voce e stesso ambiente, il resto pulito: pronta la prossima.
      setNome(""); setDescrizione(""); setQuantita("1"); setPrezzo(""); setIsOmaggio(false); setCondizioniRegalo("");
      setAggiunte((n) => n + 1);
      campoNome.current?.focus();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-[calc(100vw-1.5rem)] overflow-y-auto sm:max-w-md md:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Plus className="h-4 w-4 text-orange-600" />
            {t("Aggiungi voce manuale")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("Per un prodotto non presente nel listino, oppure per un importo forfettario «a corpo». Il prezzo resta salvato solo su questo preventivo.")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 md:grid-cols-[1.25fr_1fr] md:gap-5">
          <div className="space-y-3">
          <div>
            <Label className="text-xs mb-1.5 block font-semibold">{t("Come vuoi quotare questa voce?")}</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setMode("prodotto")}
                className={
                  "rounded-md border px-3 py-2.5 text-left transition-colors " +
                  (mode === "prodotto"
                    ? "border-orange-300 bg-orange-50 text-orange-900"
                    : "border-slate-200 bg-white hover:bg-slate-50")
                }
              >
                <span className="flex items-center gap-1.5 text-xs font-semibold">
                  <Package className="h-3.5 w-3.5" /> {t("Prodotto fuori listino")}
                </span>
                <span className="mt-1 block text-[10px] text-muted-foreground">
                  {t("Prezzo al pezzo × quantità")}
                </span>
                <span className="mt-1 block text-[10px] text-slate-500">
                  {t("Es. 3 davanzali × 80 € = 240 €")}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMode("corpo")}
                className={
                  "rounded-md border px-3 py-2.5 text-left transition-colors " +
                  (mode === "corpo"
                    ? "border-indigo-300 bg-indigo-50 text-indigo-950"
                    : "border-slate-200 bg-white hover:bg-slate-50")
                }
              >
                <span className="flex items-center gap-1.5 text-xs font-semibold">
                  <FileText className="h-3.5 w-3.5" /> {t("Importo a corpo")}
                </span>
                <span className="mt-1 block text-[10px] text-muted-foreground">
                  {t("Un unico totale forfettario")}
                </span>
                <span className="mt-1 block text-[10px] text-slate-500">
                  {t("Es. «Opere di completamento» = 500 €")}
                </span>
              </button>
            </div>
          </div>

          <div>
            <Label className="text-xs">{mode === "corpo" ? t("Titolo importo a corpo *") : t("Nome prodotto / voce *")}</Label>
            <Input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder={mode === "corpo" ? t("Es. Fornitura e posa serramenti a corpo") : t("Es. Davanzale in marmo, Sopralluogo extra...")}
              className="h-9"
              autoFocus
              ref={campoNome}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleSubmit(); } }}
            />
          </div>

          {mode === "prodotto" && (
            <div>
              <Label className="text-xs">{t("Ambiente (opzionale)")}</Label>
              <Input
                value={ambiente}
                onChange={(e) => setAmbiente(e.target.value)}
                placeholder={t("Soggiorno, cucina, camera…")}
                className="h-9"
              />
            </div>
          )}

          <div>
            <Label className="text-xs">{t("Descrizione (opzionale)")}</Label>
            <Textarea
              value={descrizione}
              onChange={(e) => setDescrizione(e.target.value)}
              placeholder={t("Dettagli aggiuntivi che compariranno nelle note")}
              rows={3}
              className="text-xs"
            />
          </div>
          </div>

          <div className="space-y-3 md:rounded-lg md:border md:border-slate-200 md:bg-slate-50/60 md:p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 max-md:hidden">{t("Quantità e prezzo")}</p>
          <div className="grid grid-cols-2 gap-3">
            {mode === "prodotto" ? (
              <div>
                <Label className="text-xs flex items-center h-4">{t("Quantità *")}</Label>
                <Input
                  type="number"
                  min={1}
                  value={quantita}
                  onChange={(e) => setQuantita(e.target.value)}
                  className="h-9 bg-white"
                />
              </div>
            ) : (
              <div>
                <Label className="text-xs text-muted-foreground flex items-center h-4">{t("Quantità")}</Label>
                <div className="h-9 rounded-md border bg-slate-50 px-3 flex items-center text-xs text-slate-700">
                  {t("1 importo unico")}
                </div>
              </div>
            )}
            <div>
              <Label className="text-xs flex items-center justify-between h-4">
                <span>{mode === "corpo" ? t("Importo totale (€)") : t("Prezzo unitario (€)")}</span>
                {isOmaggio && <span className="text-[10px] text-emerald-700 font-semibold">{t("In omaggio")}</span>}
              </Label>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={isOmaggio ? "0" : prezzo}
                onChange={(e) => setPrezzo(e.target.value)}
                disabled={isOmaggio}
                placeholder="0,00"
                className={"h-9 " + (isOmaggio ? "bg-emerald-50 text-emerald-800" : "bg-white")}
              />
            </div>
          </div>

          {/* Il conto fatto, prima di aggiungere: «3 × € 80,00 = € 240,00». */}
          {!isOmaggio && totale > 0 && (
            <div className="flex items-center justify-between rounded-md border border-orange-200 bg-white px-3 py-2.5 text-xs">
              <span className="text-slate-600">
                {mode === "prodotto" && pezzi > 1 ? `${pezzi} × ${formatEuro(Number(prezzo) || 0, 2)}` : t("Totale voce")}
              </span>
              <span className="text-sm font-bold tabular-nums text-slate-900">{formatEuro(totale, 2)}</span>
            </div>
          )}
          {!isOmaggio && totale === 0 && (
            <p className="text-[11px] text-slate-500">{t("Senza prezzo la voce si aggiunge lo stesso: resta segnata «Prezzo da impostare» finché non lo scrivi.")}</p>
          )}

          {mode === "corpo" && !isOmaggio && (
            <div className="rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] text-indigo-900 leading-relaxed">
              <Euro className="h-3.5 w-3.5 inline mr-1 align-[-2px]" />
              {t("Perfetto quando l'azienda non ha ancora caricato il listino o vuole quotare una lavorazione unica. Il margine potrà essere verificato meglio quando verranno inseriti costi o listino.")}
            </div>
          )}

          {/* Toggle Regalo/Omaggio: forza prezzo a 0, badge dedicato sul BOM.
              Quando attivo si espande con campo "Condizioni regalo" per
              dettagliare l'offerta commerciale (es. "solo con ordine
              > 5000 €", "valido fino al 31/12"). */}
          <div className="rounded-md border border-emerald-200 bg-emerald-50/50 px-3 py-2 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Gift className="h-4 w-4 shrink-0 text-emerald-700" />
                <div>
                  <p className="text-xs font-semibold text-emerald-900">{t("Regalo / Omaggio")}</p>
                  <p className="text-[10px] text-emerald-700/80">{t("Prezzo forzato a 0. Comparira' con badge \"Omaggio\".")}</p>
                </div>
              </div>
              <Switch checked={isOmaggio} onCheckedChange={setIsOmaggio} />
            </div>
            {isOmaggio && (
              <div className="pl-6 pt-1 border-t border-emerald-200/50">
                <Label className="text-[11px] text-emerald-900 font-semibold">
                  {t("Condizioni regalo (opzionale)")}
                </Label>
                <Textarea
                  value={condizioniRegalo}
                  onChange={(e) => setCondizioniRegalo(e.target.value)}
                  placeholder={t("Es. Valido solo con ordine completo · Spedizione gratuita inclusa · Sostituzione 24 mesi")}
                  rows={2}
                  className="text-xs bg-white"
                />
                <p className="text-[10px] text-emerald-700/80 mt-1">
                  {t("Comparira' nelle note della riga e nel PDF cliente.")}
                </p>
              </div>
            )}
          </div>
          </div>
        </div>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:items-center">
          {/* Hint contestuale: spiega all'utente perche' il bottone "Aggiungi"
              e' disabled. Senza, l'utente cliccca senza capire. */}
          {!isValid ? (
            <p className={"flex-1 text-left text-[11px] " + (nome.trim().length === 0 ? "text-slate-500" : "text-orange-700")}>
              {nome.trim().length === 0
                ? t("Inserisci almeno il nome della voce.")
                : t("Quantita' deve essere almeno 1.")}
            </p>
          ) : aggiunte > 0 ? (
            <p className="flex-1 text-left text-[11px] font-medium text-emerald-700">
              {aggiunte === 1 ? t("1 voce aggiunta") : t("{n} voci aggiunte", { n: aggiunte })}
            </p>
          ) : <span className="flex-1" />}
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting} className="w-full sm:w-auto">
            {aggiunte > 0 ? t("Chiudi") : t("Annulla")}
          </Button>
          <Button variant="outline" onClick={() => handleSubmit(true)} disabled={!isValid || submitting} className="w-full sm:w-auto">
            {t("Aggiungi e un'altra")}
          </Button>
          <Button
            onClick={() => handleSubmit()}
            disabled={!isValid || submitting}
            className="w-full gap-1 bg-orange-500 hover:bg-orange-600 sm:w-auto"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t("Aggiungi")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
