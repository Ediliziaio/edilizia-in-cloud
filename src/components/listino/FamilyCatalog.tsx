/**
 * Listino prodotti — il contenitore della pagina.
 *
 * Carica prodotti, tipologie (macrocategorie) e linee (categorie), li
 * ricompone in area → tipologia → linea → prodotti (lib/listino/lineeListino)
 * e li passa al navigatore. Qui stanno lo stato che deve sopravvivere (la
 * selezione nell'indirizzo, la vista, i filtri) e tutte le azioni che
 * scrivono: attiva/disattiva, duplica, sposta, elimina, cestino, crea le
 * tipologie standard e le linee, collega una tipologia al preventivatore
 * della sua area.
 */
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  FileSpreadsheet,
  ImageOff,
  Info,
  Layers,
  Loader2,
  Package,
  Sparkles,
  Trash,
  Trash2,
  Undo2,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useListinoAuthorization } from "@/hooks/useListinoAuthorization";
import { useOrganizzaListino } from "@/hooks/useOrganizzaListino";
import { FamilyTemplatePicker } from "./FamilyTemplatePicker";
import { ImpostaStandardSerramentiDialog } from "./ImpostaStandardSerramentiDialog";
import { ImportaSerieDialog } from "./ImportaSerieDialog";
import { AssegnaDisegniDialog } from "./AssegnaDisegniDialog";
import { ModelliInfissiDialog } from "./ModelliInfissiDialog";
import { CompletaPrezziInfissiDialog } from "./CompletaPrezziInfissiDialog";
import { TIPOLOGIE_DISEGNO } from "@/lib/serramenti/disegnoSerramento";
import { AssociazioniListino } from "./AssociazioniListino";
import { ListinoBarra, type AzioneImporta, type VistaListino } from "./ListinoBarra";
import { ListinoNavigatore } from "./ListinoNavigatore";
import { NuovaAreaDialog } from "./NuovaAreaDialog";
import { NuovaLineaDialog, type DatiLineaAsse } from "./NuovaLineaDialog";
import { NuovaTipologiaDialog, type DatiCopiaTipologia, type ModoNuovaTipologia } from "./NuovaTipologiaDialog";
import { PrezziLineeDialog, type DatiPrezziLinee } from "./PrezziLineeDialog";
import { VariantiTipologiaDialog } from "./VariantiTipologiaDialog";
import { SchedaLineaDialog } from "./SchedaLineaDialog";
import { toGallerySlug } from "@/lib/verticalMapping";
import { CompletaProdotto } from "./CompletaProdotto";
import { useFamilies, useFamiliesCestino } from "@/hooks/useFamilies";
import { useFamilyMutations } from "@/hooks/useFamilyMutations";
import {
  useListinoMacrocategorie,
  useMacrocategorieMutations,
  type MacrocategoriaPayload,
} from "@/hooks/useListinoMacrocategorie";
import { useCategorieMutations, useListinoCategorie } from "@/hooks/useListinoCategorie";
import { useSchedeLinea } from "@/hooks/useSchedeLinea";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ArticleFamily, FamilyWithAxes } from "@/types/articleFamily";
import { areaDiVerticale, nomeArea, chiaveTesto, type AreaStandard, type TipologiaStandard } from "@/lib/listino/areeStandard";
import { FILTRI_LISTINO_INIZIALI, rigaPassa, type FiltriListino } from "@/lib/listino/filtriListino";
import {
  costruisciListino,
  filtraListino,
  risolviSelezione,
  type AreaListino,
  type LineaListino,
  type SelezioneListino,
  type TipologiaListino,
} from "@/lib/listino/lineeListino";
import { trovaSchedaLinea } from "@/lib/listino/schedeLinea";
import {
  lineeDaAsse,
  nomeTipologiaLibero,
  percentualeVariante,
  prezzoMqPrevalente,
  riepilogoVarianti,
  tipologiaDaRiusare,
  tipologiaDiArea,
  type AsseVariantiDati,
} from "@/lib/listino/organizzaListino";
import { CODICE_ASSE, VALORE_COLORE, VALORE_VETRO } from "@/lib/listino/standardSerramenti";
import { messaggioErroreListino, translateListinoError } from "@/lib/listinoErrors";
import { parseDecimalField } from "@/lib/listino/numeriEditor";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { testoGrezzoErrore } from "@/lib/messaggioErrore";

/** Valore dei select per «nessuna tipologia» e «nessuna linea». */
const NESSUNA = "__nessuna__";
const LS_VISTA = "listino:view";

/**
 * Un prezzo scritto a mano: «550,50», «1.200,50», «550.50» o «1.200» (il punto
 * con tre cifre dopo è delle migliaia). NaN se non è un numero.
 */
export function leggiPrezzoScritto(testo: string): number {
  const s = testo.trim().replace(/[\s€]/g, "");
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ""));
  return parseDecimalField(s, Number.NaN);
}

// Gli errori si leggono in italiano: nome già in uso, permessi, rete. Il testo del database non si mostra.
const messaggioErrore = messaggioErroreListino;

interface FamilyCatalogProps {
  /** Apre la gestione delle tipologie, che vive nella pagina che ospita il listino. */
  onGestisciTipologie?: () => void;
  /** «Come funziona»: sta in fondo a destra della barra, accanto a «Nuovo prodotto». */
  guida?: ReactNode;
}

export function FamilyCatalog({ onGestisciTipologie, guida }: FamilyCatalogProps = {}) {
  const tr = useT();
  const navigate = useNavigate();
  const [parametri, setParametri] = useSearchParams();
  const { role, effectiveCompany } = useAuth();
  const permessi = usePermissions();
  // Prodotti, linee, prezzi, tipologie e aree: chi ha il permesso di modificare il listino,
  // non solo l'amministratore (25/11/2026, stessa regola nel database). Restano all'amministratore
  // i disegni e i modelli dei serramenti, che installano listini interi.
  const gestore = role === "company_admin" || role === "super_admin";
  const azioniListino = useListinoAuthorization();
  const isAdmin = (gestore || permessi.canEditSettingsPricing) && azioniListino.modifica;
  const gestoreTipologie = isAdmin;
  const companyId = effectiveCompany?.id ?? null;

  // Carica anche i disattivati, ma li mostra solo con un filtro esplicito.
  // Restano recuperabili senza confonderli con le linee utilizzabili.
  const {
    families,
    isLoading,
    isError: errorFamilies,
    schede,
    refetch: refetchFamilies,
  } = useFamilies({ includeInactive: true, conSchede: true });
  const {
    cestino,
    isLoading: loadingCestino,
    isError: errorCestino,
    refetch: refetchCestino,
  } = useFamiliesCestino();
  const { macrocategorie, isLoading: caricamentoTipologie, isError: erroreTipologie, refetch: ricaricaTipologie } = useListinoMacrocategorie();
  const { categorie } = useListinoCategorie();
  const { deleteFamily, restoreFamily, hardDeleteFamily, duplicateFamily, updateFamily } = useFamilyMutations();
  const { createMacrocategoria, updateMacrocategoria } = useMacrocategorieMutations();
  const { createCategoria } = useCategorieMutations();
  const { creaArea: creaAreaListino, aggiungiLinea, allineaLinee, prezziLinee, copiaTipologia, variantiTipologia, completaInfissi } = useOrganizzaListino();
  const { indice: schedeLinea } = useSchedeLinea();

  const [vista, setVistaStato] = useState<VistaListino>(() => {
    try {
      return localStorage.getItem(LS_VISTA) === "table" ? "table" : "cards";
    } catch {
      return "cards";
    }
  });
  const setVista = (valore: VistaListino) => {
    setVistaStato(valore);
    try {
      localStorage.setItem(LS_VISTA, valore);
    } catch {
      // localStorage non disponibile: la vista vale fino al prossimo caricamento
    }
  };
  const [disegniAperto, setDisegniAperto] = useState(false);
  const [modelliAperto, setModelliAperto] = useState(false);
  const [prezziMancantiAperto, setPrezziMancantiAperto] = useState(false);
  const [cerca, setCerca] = useState("");
  const [filtri, setFiltri] = useState<FiltriListino>(FILTRI_LISTINO_INIZIALI);

  const aree = useMemo(
    () => costruisciListino(families, macrocategorie, categorie),
    [families, macrocategorie, categorie],
  );
  const cercando = cerca.trim() !== "" || filtri.modalita !== "all" || filtri.margine !== "all" || filtri.preventivo !== "all" || filtri.foto !== "all" || filtri.stato === "disattivi";
  const visibili = useMemo(
    () => filtraListino(aree, (r) => rigaPassa(r, cerca, filtri), !cercando),
    [aree, cercando, cerca, filtri],
  );

  // La selezione sta nell'indirizzo: il tasto indietro e un link mandato a un
  // collega riportano alla stessa linea.
  const selezione: SelezioneListino = {
    area: parametri.get("area"),
    tipologia: parametri.get("tipologia"),
    linea: parametri.get("linea"),
  };
  const scelta = risolviSelezione(visibili, selezione);
  const cambiaSelezione = (nuova: SelezioneListino) => {
    setParametri(
      (prima) => {
        const dopo = new URLSearchParams(prima);
        for (const chiave of ["area", "tipologia", "linea"] as const) {
          const valore = nuova[chiave];
          if (valore) dopo.set(chiave, valore);
          else dopo.delete(chiave);
        }
        return dopo;
      },
      { replace: true },
    );
  };

  // Chi apre un prodotto dal listino, finito torna alla stessa area, tipologia e linea: l'editor riceve
  // l'indirizzo di partenza e lo riusa per «Torna al listino».
  const apriProdotto = (id: string, suffisso = "") =>
    navigate(`/azienda/impostazioni/listino/famiglie/${id}${suffisso}`, { state: { ritorno: parametri.toString() } });

  const haSerramenti = useMemo(
    () => families.some((f) => areaDiVerticale(f.vertical) === "serramenti"),
    [families],
  );

  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [standardSerramentiOpen, setStandardSerramentiOpen] = useState(false);
  const [serieOpen, setSerieOpen] = useState(false);
  const [legami,setLegami] = useState(false);
  const [rapido, setRapido] = useState<{ prodotto: FamilyWithAxes; campo: "descrizione" | "foto" | "schede" } | null>(null);
  const [toDelete, setToDelete] = useState<FamilyWithAxes | null>(null);
  const [toDuplicate, setToDuplicate] = useState<FamilyWithAxes | null>(null);
  const [dupName, setDupName] = useState("");
  // Destinazione della copia. "same" = resta dov'è: il caso vero è la stessa
  // Finestra 2 Ante in un altro materiale, copiata con il suo prezzo.
  const [dupMacroId, setDupMacroId] = useState<string>("same");
  const [dupPrezzo, setDupPrezzo] = useState("");
  const [toMove, setToMove] = useState<FamilyWithAxes | null>(null);
  const [moveMacroId, setMoveMacroId] = useState<string>(NESSUNA);
  const [moveLineaId, setMoveLineaId] = useState<string>(NESSUNA);
  const [cestinoOpen, setCestinoOpen] = useState(false);
  // L'ora si legge quando si apre il cestino, non a ogni disegno della pagina:
  // i giorni residui sono quelli del momento in cui lo si guarda.
  const [aperturaCestino, setAperturaCestino] = useState(0);
  const [toHardDelete, setToHardDelete] = useState<ArticleFamily | null>(null);
  const [nuovaLinea, setNuovaLinea] = useState<{ area: AreaListino; tipologia: TipologiaListino } | null>(null);
  const [nuovaArea, setNuovaArea] = useState(false);
  const [nuovaTipologia, setNuovaTipologia] = useState<{
    area: AreaListino;
    modo: ModoNuovaTipologia;
    origine: TipologiaListino | null;
  } | null>(null);
  const [prezziAperti, setPrezziAperti] = useState<TipologiaListino | null>(null);
  const [variantiAperte, setVariantiAperte] = useState<TipologiaListino | null>(null);
  const [daAllineare, setDaAllineare] = useState<TipologiaListino | null>(null);
  const [creazioneInCorso, setCreazioneInCorso] = useState(false);
  const invioAreaInCorso = useRef(false);
  const [schedaAperta, setSchedaAperta] = useState<{ tipologia: TipologiaListino; linea: LineaListino } | null>(null);
  // Ogni riga resta bloccata finché la SUA modifica non è conclusa: con
  // l'isPending della mutation un secondo clic veloce annullava il primo.
  const [togglePendingIds, setTogglePendingIds] = useState<Set<string>>(() => new Set());

  const macroScelta = scelta.tipologia?.macrocategoriaId ?? null;

  // La tipologia «Serramenti» dell'area serramenti: le sue linee e il suo prezzo
  // sono il punto di partenza di «Prezzi delle linee infissi», e lì finiscono i
  // modelli installati con una serie di profilo.
  const tipologiaSerramenti = useMemo(
    () =>
      aree
        .find((a) => a.chiave === "serramenti")
        ?.tipologie.find((t) => t.standard?.nome === "Serramenti" && !!t.macrocategoriaId) ?? null,
    [aree],
  );
  const lineeSerramenti = useMemo(() => {
    if (!tipologiaSerramenti) return undefined;
    const linee = lineeDaAsse(tipologiaSerramenti).filter((l) => l.scostamentoPct != null);
    return [...linee.filter((l) => l.base), ...linee.filter((l) => !l.base)].map((l) => ({
      nome: l.nome,
      materiale: "",
      differenzaPct: l.scostamentoPct ?? 0,
    }));
  }, [tipologiaSerramenti]);
  const prezzoSerramenti = useMemo(
    () => (tipologiaSerramenti ? prezzoMqPrevalente(tipologiaSerramenti) : null),
    [tipologiaSerramenti],
  );
  // Colore e vetro di oggi: «Imposta il listino infissi» parte da questi e non da zero.
  const opzioniSerramenti = useMemo(() => {
    if (!tipologiaSerramenti) return null;
    const varianti = riepilogoVarianti(tipologiaSerramenti);
    return {
      coloreStandard: percentualeVariante(varianti, CODICE_ASSE.colore, VALORE_COLORE.standard),
      coloreFuori: percentualeVariante(varianti, CODICE_ASSE.colore, VALORE_COLORE.fuoriStandard),
      antisonoro: percentualeVariante(varianti, CODICE_ASSE.vetro, VALORE_VETRO.antisonoro),
      antisfondamento: percentualeVariante(varianti, CODICE_ASSE.vetro, VALORE_VETRO.antisfondamento),
    };
  }, [tipologiaSerramenti]);

  /** Le tipologie per i select, divise per area; quelle vuote e senza area in fondo. */
  const opzioniTipologie = useMemo(() => {
    const viste = new Set<string>();
    const gruppi = aree
      .map((a) => ({
        etichetta: tr("Area {nome}", { nome: a.nome }),
        tipologie: a.tipologie.flatMap((t) => {
          if (!t.macrocategoriaId) return [];
          viste.add(t.macrocategoriaId);
          return [{ id: t.macrocategoriaId, nome: t.nome }];
        }),
      }))
      .filter((g) => g.tipologie.length > 0);
    const altre = macrocategorie.filter((m) => !viste.has(m.id)).map((m) => ({ id: m.id, nome: m.nome }));
    return altre.length > 0 ? [...gruppi, { etichetta: tr("Altre tipologie"), tipologie: altre }] : gruppi;
  }, [aree, macrocategorie, tr]);

  /** Le linee in cui si può spostare un prodotto: le categorie vere della tipologia. */
  const lineeDi = (macroId: string): Array<{ id: string; nome: string }> => {
    const tipologia = aree.flatMap((a) => a.tipologie).find((t) => t.macrocategoriaId === macroId);
    if (tipologia) {
      return tipologia.linee.flatMap((l) => (l.categoriaId ? [{ id: l.categoriaId, nome: l.nome }] : []));
    }
    return categorie.filter((c) => c.macrocategoria_id === macroId).map((c) => ({ id: c.id, nome: c.nome }));
  };

  const markTogglePending = (id: string, pending: boolean) => {
    setTogglePendingIds((prev) => {
      const next = new Set(prev);
      if (pending) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const toggleAttivo = async (f: FamilyWithAxes) => {
    if (togglePendingIds.has(f.id)) return;
    markTogglePending(f.id, true);
    try {
      await updateFamily.mutateAsync({ id: f.id, patch: { attivo: !f.attivo } });
      toast.success(f.attivo ? tr("Prodotto disattivato") : tr("Prodotto riattivato"));
    } catch (e) {
      toast.error(tr("Modifica non riuscita"), { description: messaggioErrore(e) });
    } finally {
      markTogglePending(f.id, false);
    }
  };

  const togglePreventivo = async (f: FamilyWithAxes) => {
    if (togglePendingIds.has(f.id)) return;
    const eraVisibile = f.mostra_preventivo !== false;
    markTogglePending(f.id, true);
    try {
      await updateFamily.mutateAsync({ id: f.id, patch: { mostra_preventivo: !eraVisibile } });
      toast.success(eraVisibile ? tr("Nascosto dai preventivi") : tr("Proposto nei preventivi"));
    } catch (e) {
      toast.error(tr("Modifica non riuscita"), { description: messaggioErrore(e) });
    } finally {
      markTogglePending(f.id, false);
    }
  };

  const chiudiDuplica = () => {
    setToDuplicate(null);
    setDupName("");
    setDupMacroId("same");
    setDupPrezzo("");
  };

  const handleDuplicate = async () => {
    if (!toDuplicate || !dupName.trim()) return;
    // "450,50", "1.200,50", "450.50" e "1.200" (migliaia all'italiana). Prima
    // si toglieva ogni punto e «550.50» diventava 55.050 € (05/10/2026).
    const prezzoParsed = dupPrezzo.trim() === "" ? undefined : leggiPrezzoScritto(dupPrezzo);
    if (prezzoParsed != null && (!Number.isFinite(prezzoParsed) || prezzoParsed < 0)) {
      toast.error(tr("Prezzo non valido"), { description: tr("Scrivi un numero, per esempio 800 o 550,50") });
      return;
    }
    try {
      const newId = await duplicateFamily.mutateAsync({
        sourceId: toDuplicate.id,
        newName: dupName.trim(),
        targetMacrocategoriaId: dupMacroId !== "same" ? dupMacroId : undefined,
        newPrezzoVendita: prezzoParsed,
      });
      toast.success(tr("Prodotto duplicato"));
      chiudiDuplica();
      apriProdotto(newId);
    } catch (err) {
      toast.error(tr("Duplicazione non riuscita"), { description: messaggioErrore(err) });
    }
  };

  const handleDelete = async () => {
    if (!toDelete) return;
    try {
      await deleteFamily.mutateAsync(toDelete.id);
      toast.success(tr("Prodotto eliminato"), {
        description: tr("Spostato nel cestino. Verrà cancellato per sempre fra 15 giorni."),
      });
      setToDelete(null);
    } catch (err) {
      toast.error(tr("Eliminazione non riuscita"), { description: messaggioErrore(err) });
    }
  };

  const openMove = (f: FamilyWithAxes) => {
    const categoria = f.categoria_id ? categorie.find((c) => c.id === f.categoria_id) : undefined;
    const macroId = f.macrocategoria_id ?? categoria?.macrocategoria_id ?? null;
    setMoveMacroId(macroId ?? NESSUNA);
    setMoveLineaId(macroId && categoria && lineeDi(macroId).some((l) => l.id === categoria.id) ? categoria.id : NESSUNA);
    setToMove(f);
  };

  const destinazione = macrocategorie.find(m => m.id === moveMacroId);
  const areaDestinazione = aree.find(a => a.tipologie.some(t => t.macrocategoriaId === moveMacroId));
  const areeAbilitate = Array.from(new Set((destinazione?.verticali_abilitati ?? [])
    .filter(v => v.trim()).map(v => nomeArea(areaDiVerticale(v) ?? v))));

  const handleMove = async (familyId: string) => {
    try {
      const macro = moveMacroId === NESSUNA ? null : moveMacroId;
      const linea = macro && moveLineaId !== NESSUNA ? moveLineaId : null;
      await updateFamily.mutateAsync({
        id: familyId,
        patch: { macrocategoria_id: macro, categoria_id: linea } as never,
      });
      toast.success(tr("Prodotto spostato"));
      setToMove(null);
    } catch (err) {
      toast.error(tr("Spostamento non riuscito"), { description: messaggioErrore(err) });
    }
  };

  const handleRestore = async (id: string) => {
    try {
      await restoreFamily.mutateAsync(id);
      toast.success(tr("Prodotto ripristinato"));
    } catch (err) {
      // Il caso del nome doppio si riconosce dal testo del database, prima di tradurlo.
      const grezzo = testoGrezzoErrore(err);
      toast.error(tr("Ripristino non riuscito"), {
        description: /duplicate key|23505/i.test(grezzo)
          ? tr("C'è già un prodotto attivo con lo stesso nome: rinominalo o disattivalo, poi ripristina questo.")
          : messaggioErrore(err),
      });
    }
  };

  const handleHardDelete = async () => {
    if (!toHardDelete) return;
    try {
      await hardDeleteFamily.mutateAsync(toHardDelete.id);
      toast.success(tr("Prodotto eliminato definitivamente"));
      setToHardDelete(null);
    } catch (err) {
      toast.error(tr("Eliminazione definitiva non riuscita"), { description: messaggioErrore(err) });
    }
  };

  /** Il conto alla rovescia dei 15 giorni del cestino. */
  const formatTempoResiduo = (deletedAt: string): string => {
    const delta = aperturaCestino - new Date(deletedAt).getTime();
    const giorniPassati = Math.floor(delta / (1000 * 60 * 60 * 24));
    const giorniResidui = Math.max(0, 15 - giorniPassati);
    if (giorniResidui <= 0) return tr("eliminazione imminente");
    if (giorniResidui === 1) return tr("1 giorno residuo");
    return tr("{giorniResidui} giorni residui", { giorniResidui });
  };

  const prossimoOrdine = () => Math.max(0, ...macrocategorie.map((m) => Number(m.sort_order) || 0)) + 10;

  /**
   * Una tipologia standard nasce già collegata al preventivatore della sua area
   * (verticali_abilitati) e, nel fotovoltaico, allo slot del configuratore.
   * Il nome è unico nell'azienda: «Accessori» in una seconda area diventa
   * «Accessori Fotovoltaico», invece di finire in un errore del database. Una
   * vecchia tipologia vuota con lo stesso nome, che il listino non mostra, si
   * riusa.
   */
  const creaStandard = async (
    areaStd: AreaStandard,
    standard: TipologiaStandard,
    ordine: number,
    nomiGiaUsati: Array<{ nome: string }>,
  ): Promise<string> => {
    const collegamento = {
      verticali_abilitati: [areaStd.verticale],
      tipologia: tipologiaDiArea(areaStd.chiave),
      fv_categoria: standard.fvCategoria,
      categoria_tipo: standard.accessorio ? ("accessorio" as const) : ("principale" as const),
    };
    const daRiusare = tipologiaDaRiusare(standard.nome, macrocategorie, aree);
    if (daRiusare) {
      const riusata = await updateMacrocategoria.mutateAsync({
        id: daRiusare.id,
        patch: { ...collegamento, attivo: true, sort_order: ordine },
      });
      return riusata.id;
    }
    const nome = nomeTipologiaLibero(standard.nome, nomiGiaUsati, areaStd.nome);
    nomiGiaUsati.push({ nome });
    const payload: MacrocategoriaPayload = { nome, ...collegamento, sort_order: ordine };
    const creata = await createMacrocategoria.mutateAsync(payload);
    return creata.id;
  };

  const creaTipologia = async (area: AreaListino, standard: TipologiaStandard) => {
    if (creazioneInCorso || !area.standard) return;
    setCreazioneInCorso(true);
    try {
      const id = await creaStandard(area.standard, standard, prossimoOrdine(), [...macrocategorie]);
      toast.success(tr("Tipologia «{nome}» aggiunta all'area {nome2}", { nome: standard.nome, nome2: area.nome }));
      setNuovaTipologia(null);
      cambiaSelezione({ area: area.chiave, tipologia: `macro:${id}` });
    } catch (err) {
      toast.error(tr("Tipologia non creata"), { description: translateListinoError(err).message });
    } finally {
      setCreazioneInCorso(false);
    }
  };

  const creaTutteStandard = async (area: AreaListino) => {
    if (creazioneInCorso || !area.standard) return;
    setCreazioneInCorso(true);
    const base = prossimoOrdine();
    const nomi = [...macrocategorie];
    let create = 0;
    try {
      for (const [i, standard] of area.mancanti.entries()) {
        await creaStandard(area.standard, standard, base + i * 10, nomi);
        create += 1;
      }
      toast.success(tr("{create} tipologie standard aggiunte all'area {nome}", { create, nome: area.nome }));
      setNuovaTipologia(null);
    } catch (err) {
      toast.error(create > 0 ? tr("Aggiunte {create} tipologie su {n}", { create, n: area.mancanti.length }) : tr("Tipologie non create"), {
        description: translateListinoError(err).message,
      });
    } finally {
      setCreazioneInCorso(false);
    }
  };

  /** «+ Area»: le tipologie standard scelte, e l'area c'è. */
  const creaArea = async (areaStd: AreaStandard, tipologie: TipologiaStandard[]) => {
    if (invioAreaInCorso.current || creazioneInCorso || caricamentoTipologie || erroreTipologie || tipologie.length === 0) return;
    invioAreaInCorso.current = true;
    setCreazioneInCorso(true);
    try {
      const esito = await creaAreaListino.mutateAsync({ area: areaStd, tipologie });
      toast.success(tr(esito.tipologie === 1 ? "Area {nome} aggiunta con {n} tipologia" : "Area {nome} aggiunta con {n} tipologie", { nome: areaStd.nome, n: esito.tipologie }));
      setCerca("");
      setFiltri(FILTRI_LISTINO_INIZIALI);
      setNuovaArea(false);
      cambiaSelezione({ area: areaStd.chiave, tipologia: `macro:${esito.prima_id}` });
    } catch (err) {
      toast.error(tr("Area non aggiunta"), { description: translateListinoError(err).message });
    } finally {
      invioAreaInCorso.current = false;
      setCreazioneInCorso(false);
    }
  };

  /** Una tipologia su misura nell'area che si sta guardando. */
  const creaTipologiaSuMisura = async (area: AreaListino, dati: { nome: string; accessorio: boolean }) => {
    if (creazioneInCorso) return;
    setCreazioneInCorso(true);
    try {
      // L'etichetta dell'area fa vedere la tipologia anche vuota. «Generale» non ne ha una.
      const etichetta = area.standard?.verticale ?? (area.chiave !== "generale" ? area.chiave : null);
      const payload: MacrocategoriaPayload = {
        nome: dati.nome,
        verticali_abilitati: etichetta ? [etichetta] : [],
        tipologia: etichetta ? tipologiaDiArea(area.chiave) : null,
        categoria_tipo: dati.accessorio ? "accessorio" : "principale",
        sort_order: prossimoOrdine(),
      };
      const creata = await createMacrocategoria.mutateAsync(payload);
      toast.success(
        tr("Tipologia «{nome}» creata nell'area {nome2}", { nome: creata.nome, nome2: area.nome }),
        etichetta ? undefined : { description: tr("Compare nel listino quando ci metti il primo prodotto.") },
      );
      setNuovaTipologia(null);
      cambiaSelezione({ area: area.chiave, tipologia: `macro:${creata.id}` });
    } catch (err) {
      toast.error(tr("Tipologia non creata"), { description: translateListinoError(err).message });
    } finally {
      setCreazioneInCorso(false);
    }
  };

  const copia = async (area: AreaListino, dati: DatiCopiaTipologia) => {
    const origineId = dati.origine.macrocategoriaId;
    if (!origineId || copiaTipologia.isPending) return;
    try {
      const esito = await copiaTipologia.mutateAsync({
        macrocategoriaId: origineId,
        nome: dati.nome,
        suffissoProdotti: dati.suffisso || null,
        variazionePct: dati.variazionePct,
        conProdotti: dati.conProdotti,
      });
      toast.success(tr("Tipologia «{nome}» creata da {nome2}", { nome: esito.nome, nome2: dati.origine.nome }), {
        description: dati.conProdotti
          ? `${tr(esito.prodotti === 1 ? "{n} prodotto copiato" : "{n} prodotti copiati", { n: esito.prodotti })}${esito.linee > 0 ? `, ${tr("{n} linee", { n: esito.linee })}` : ""}.`
          : tr("Senza prodotti: la trovi vuota, con le sue linee."),
      });
      setNuovaTipologia(null);
      cambiaSelezione({ area: area.chiave, tipologia: `macro:${esito.id}` });
    } catch (err) {
      toast.error(tr("Tipologia non copiata"), { description: messaggioErrore(err) });
    }
  };

  /** Fuori dai preventivi o di nuovo dentro: la tipologia resta nel listino con i suoi prodotti. */
  const attivaTipologia = async (tipologia: TipologiaListino) => {
    if (!tipologia.macrocategoriaId) return;
    try {
      await updateMacrocategoria.mutateAsync({ id: tipologia.macrocategoriaId, patch: { attivo: !tipologia.attiva } });
      toast.success(
        tipologia.attiva ? tr("«{nome}» tolta dai preventivi", { nome: tipologia.nome }) : tr("«{nome}» di nuovo nei preventivi", { nome: tipologia.nome }),
        tipologia.attiva
          ? { description: tr("Resta nel listino con i suoi prodotti; i preventivi già fatti non cambiano.") }
          : undefined,
      );
    } catch (err) {
      toast.error(tr("Modifica non riuscita"), { description: messaggioErrore(err) });
    }
  };

  const collega = async (area: AreaListino, tipologia: TipologiaListino) => {
    if (!area.standard || !tipologia.macrocategoriaId) return;
    try {
      await updateMacrocategoria.mutateAsync({
        id: tipologia.macrocategoriaId,
        patch: { verticali_abilitati: [area.standard.verticale] },
      });
      toast.success(tr("«{nome}» ora compare nel {preventivatore}", { nome: tipologia.nome, preventivatore: (area.standard.preventivatore ?? tr("preventivatore")).toLowerCase() }));
    } catch (err) {
      toast.error(tr("Collegamento non riuscito"), { description: messaggioErrore(err) });
    }
  };

  /** Tapparelle, zanzariere, cassonetti: nel preventivatore si aggiungono alla finestra. */
  const mettiFraGliAccessori = async (tipologia: TipologiaListino) => {
    if (!tipologia.macrocategoriaId) return;
    try {
      await updateMacrocategoria.mutateAsync({
        id: tipologia.macrocategoriaId,
        patch: { categoria_tipo: "accessorio" },
      });
      toast.success(tr("«{nome}» ora si aggiunge alla finestra, fra gli accessori del preventivatore", { nome: tipologia.nome }));
    } catch (err) {
      toast.error(tr("Modifica non riuscita"), { description: messaggioErrore(err) });
    }
  };

  const chiudiNuovaLinea = () => setNuovaLinea(null);

  /** Linea-cartella: prodotti diversi dentro la tipologia (tapparelle in PVC e in alluminio). */
  const salvaLineaCartella = async (nome: string) => {
    const macroId = nuovaLinea?.tipologia.macrocategoriaId;
    if (!nuovaLinea || !macroId) return;
    // In fondo alle linee che ci sono: prima l'ordine era il numero di linee e
    // poteva coincidere con quello di una linea esistente.
    const ordine =
      Math.max(-1, ...categorie.filter((c) => c.macrocategoria_id === macroId).map((c) => Number(c.sort_order) || 0)) + 1;
    try {
      if (nuovaLinea.area.chiave === "serramenti" && chiaveTesto(nuovaLinea.tipologia.nome) === "serramenti") {
        const esito = await completaInfissi.mutateAsync({ macrocategoriaId: macroId, nomeLinea: nome });
        toast.success(tr("Linea «{nome}» pronta: {configurazioni_standard} configurazioni", { nome, configurazioni_standard: esito.configurazioni_standard }), { description: tr("Compila i tuoi prezzi e verifica la gamma del fornitore. I listini esistenti non cambiano.") });
        cambiaSelezione({ area: nuovaLinea.area.chiave, tipologia: nuovaLinea.tipologia.chiave, linea: `cat:${esito.categoria_id}` });
        chiudiNuovaLinea();
        return;
      }
      const creata = await createCategoria.mutateAsync({ nome, macrocategoria_id: macroId, sort_order: ordine });
      toast.success(tr("Linea «{nome}» creata in {nome2}", { nome: creata.nome, nome2: nuovaLinea.tipologia.nome }), {
        description: tr("Sposta i prodotti nella linea dal menu di ogni prodotto."),
      });
      cambiaSelezione({ area: nuovaLinea.area.chiave, tipologia: nuovaLinea.tipologia.chiave, linea: `cat:${creata.id}` });
      chiudiNuovaLinea();
    } catch (err) {
      toast.error(tr("Linea non creata"), { description: translateListinoError(err).message });
    }
  };

  /** Linea sugli stessi modelli: un valore dell'asse «Linea» di ogni prodotto, con lo scostamento. */
  const salvaLineaAsse = async (dati: DatiLineaAsse) => {
    const macroId = nuovaLinea?.tipologia.macrocategoriaId;
    if (!nuovaLinea || !macroId) return;
    try {
      const esito = await aggiungiLinea.mutateAsync({ macrocategoriaId: macroId, ...dati });
      const parti = [
        esito.aggiunte > 0 ? `aggiunta a ${esito.aggiunte} ${esito.aggiunte === 1 ? "prodotto" : "prodotti"}` : null,
        esito.riattivate > 0 ? tr("riaccesa su {riattivate}", { riattivate: esito.riattivate }) : null,
        esito.gia_presenti > 0 ? tr("c'era già su {gia_presenti}", { gia_presenti: esito.gia_presenti }) : null,
        esito.saltati > 0 ? tr("{saltati} senza linee non l'hanno ricevuta", { saltati: esito.saltati }) : null,
      ].filter(Boolean);
      const testo = parti.join(", ");
      toast.success(tr("Linea «{linea}» in {nome}", { linea: esito.linea, nome: nuovaLinea.tipologia.nome }), {
        description: testo ? `${testo.charAt(0).toUpperCase()}${testo.slice(1)}.` : undefined,
      });
      cambiaSelezione({
        area: nuovaLinea.area.chiave,
        tipologia: nuovaLinea.tipologia.chiave,
        linea: `linea:${chiaveTesto(dati.nome)}`,
      });
      chiudiNuovaLinea();
    } catch (err) {
      toast.error(tr("Linea non creata"), { description: messaggioErrore(err) });
    }
  };

  const salvaPrezzi = async (dati: DatiPrezziLinee) => {
    const tipologia = prezziAperti;
    if (!tipologia?.macrocategoriaId) return;
    try {
      const esito = await prezziLinee.mutateAsync({ macrocategoriaId: tipologia.macrocategoriaId, ...dati });
      // I prodotti a ricarico non prendono il prezzo di vendita al m² (lo
      // calcola il ricarico): prima diventavano «vendita diretta» in silenzio.
      const aRicarico = esito.prodotti_a_ricarico ?? 0;
      toast.success(tr("Prezzi delle linee di {nome} salvati", { nome: tipologia.nome }), {
        description:
          [
            esito.prodotti_prezzo > 0 ? tr("Nuovo prezzo al m² su {prodotti_prezzo} prodotti.", { prodotti_prezzo: esito.prodotti_prezzo }) : null,
            aRicarico > 0
              ? (aRicarico === 1 ? tr("1 prodotto si vende a costo + ricarico: per loro conta il prezzo d'acquisto.") : tr("{n} prodotti si vendono a costo + ricarico: per loro conta il prezzo d'acquisto.", { n: aRicarico }))
              : null,
          ].filter(Boolean).join(" ") || undefined,
      });
      setPrezziAperti(null);
    } catch (err) {
      toast.error(tr("Prezzi non salvati"), { description: messaggioErrore(err) });
    }
  };

  const salvaVarianti = async (assi: AsseVariantiDati[], familyIds?: string[]) => {
    const tipologia = variantiAperte;
    if (!tipologia?.macrocategoriaId) return;
    try {
      const esito = await variantiTipologia.mutateAsync({ macrocategoriaId: tipologia.macrocategoriaId, assi, familyIds });
      const dettagli = [
        esito.valori > 0 ? tr("{valori} valori aggiornati", { valori: esito.valori }) : null,
        esito.elenchi > 0 ? `${esito.elenchi} ${esito.elenchi === 1 ? "elenco aggiornato" : "elenchi aggiornati"}` : null,
        esito.aggiunti > 0 ? tr("{aggiunti} aggiunti dove mancavano", { aggiunti: esito.aggiunti }) : null,
        esito.assi > 0 ? tr(esito.assi === 1 ? "variante messa in {n} prodotto" : "variante messa in {n} prodotti", { n: esito.assi }) : null,
      ].filter(Boolean);
      toast.success(tr("Colori e varianti di {nome} salvati", { nome: tipologia.nome }), {
        description: dettagli.length > 0 ? `${dettagli.join(", ")}.` : undefined,
      });
      setVariantiAperte(null);
    } catch (err) {
      toast.error(tr("Varianti non salvate"), { description: messaggioErrore(err) });
    }
  };

  const allinea = async () => {
    const tipologia = daAllineare;
    if (!tipologia?.macrocategoriaId) return;
    try {
      const esito = await allineaLinee.mutateAsync(tipologia.macrocategoriaId);
      toast.success(
        tr(esito.prodotti === 1 ? "{n} prodotto ha ora le {linee} linee di {tipologia}" : "{n} prodotti hanno ora le {linee} linee di {tipologia}", { n: esito.prodotti, linee: esito.linee, tipologia: tipologia.nome }),
      );
      setDaAllineare(null);
    } catch (err) {
      toast.error(tr("Linee non assegnate"), { description: messaggioErrore(err) });
    }
  };

  const nuovoProdotto = (_area: AreaListino | null, tipologia: TipologiaListino | null, linea: LineaListino | null) => {
    const q = new URLSearchParams();
    if (tipologia?.macrocategoriaId) q.set("tipologia", tipologia.macrocategoriaId);
    if (linea?.categoriaId) q.set("linea", linea.categoriaId);
    // Nei listini senza tipologie la «tipologia» è una categoria: il prodotto nuovo
    // ci va dentro, invece di finire in «Senza tipologia».
    else if (tipologia?.fonte === "categoria" && tipologia.categoriaId) q.set("linea", tipologia.categoriaId);
    const suffisso = q.toString();
    apriProdotto("nuova", suffisso ? `?${suffisso}` : "");
  };

  // «Importa» porta dati nel listino. Gli altri tre non importano niente: organizzano il listino (modelli pronti,
  // serie di profilo, prezzi delle linee), quindi stanno in «Imposta».
  const azioniImporta: AzioneImporta[] = [
    { etichetta: tr("Excel o CSV"), descrizione: tr("Da un foglio di calcolo"), icona: FileSpreadsheet, href: "/azienda/impostazioni/listino/import" },
    { etichetta: tr("Listino fornitore in PDF"), descrizione: tr("Letto dall'intelligenza artificiale"), icona: Sparkles, href: "/azienda/impostazioni/listino/import?tab=ai" },
  ];
  const globale = parametri.get("elenco") === "tutti";
  const strumentiInfissi = !globale && scelta.area?.chiave === "serramenti";
  const azioniImposta: AzioneImporta[] = companyId
    ? [
        { etichetta: tr("Associazioni"), descrizione: tr("Aree, kit e manodopera"), icona: Layers, onClick: () => setLegami(true) },
        { etichetta: tr("Modelli pronti"), descrizione: tr("Tipologie con disegno e variabili"), icona: Package, onClick: () => setTemplatePickerOpen(true) },
        ...(strumentiInfissi ? [{ etichetta: tr("Serie di profilo"), descrizione: tr("Marca e serie diventano una linea"), icona: Layers, onClick: () => setSerieOpen(true) }] : []),
        ...(strumentiInfissi && haSerramenti
          ? [{ etichetta: tr("Prezzi delle linee infissi"), descrizione: tr("Prezzo al metro quadro e scostamenti"), icona: Wand2, onClick: () => setStandardSerramentiOpen(true) }]
          : []),
      ]
    : [];

  const lineaContenitore = scelta.linea?.fonte === "categoria" ? scelta.linea : null;
  const prezziMancanti = lineaContenitore?.righe.filter(({ famiglia: f }) => f.attivo && f.mostra_preventivo && !f.deleted_at && f.modalita_prezzo_base === "mq" && f.prezzo_base_mode === "vendita" && Number(f.prezzo_base_vendita || 0) === 0 && TIPOLOGIE_DISEGNO.some((t) => t.id === f.disegno_tipologia)).length ?? 0;

  return (
    <div className="space-y-3">
      {isAdmin && !globale && scelta.area?.chiave === "serramenti" && scelta.tipologia?.macrocategoriaId && chiaveTesto(scelta.tipologia.nome) === "serramenti" && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 max-md:hidden">
          <p className="text-xs text-muted-foreground">{tr("Configurazioni comuni. Prezzi mancanti dalla base della stessa linea, se presente; fattibilità da verificare col fornitore.")}</p>
          <div className="flex flex-wrap gap-2">
          {!!prezziMancanti && <Button size="sm" variant="outline" onClick={() => setPrezziMancantiAperto(true)}>{tr("Completa prezzi mancanti ({prezziMancanti})", { prezziMancanti })}</Button>}
          <Button size="sm" variant="outline" disabled={completaInfissi.isPending} onClick={async () => {
            try {
              const esito = await completaInfissi.mutateAsync({ macrocategoriaId: scelta.tipologia!.macrocategoriaId!, categoriaId: lineaContenitore?.categoriaId });
              toast.success(esito.prodotti_nuovi ? tr("{prodotti_nuovi} configurazioni aggiunte", { prodotti_nuovi: esito.prodotti_nuovi }) : tr("Configurazioni già presenti"), { description: tr("{prezzi_completati} prezzi mancanti completati dalla base della linea. Importi già impostati e preventivi salvati invariati.", { prezzi_completati: esito.prezzi_completati ?? 0 }) });
            } catch (err) { toast.error(tr("Configurazioni non completate"), { description: messaggioErrore(err) }); }
          }}>{completaInfissi.isPending ? tr("Completamento…") : tr("Completa configurazioni")}</Button>
          </div>
        </div>
      )}
      {prezziMancantiAperto && lineaContenitore?.categoriaId && scelta.tipologia?.macrocategoriaId && <CompletaPrezziInfissiDialog
        key={lineaContenitore.categoriaId} categoriaId={lineaContenitore.categoriaId} macrocategoriaId={scelta.tipologia.macrocategoriaId}
        nomeLinea={lineaContenitore.nome} mancanti={prezziMancanti} onClose={() => setPrezziMancantiAperto(false)} />}
      {legami && companyId && isAdmin && <AssociazioniListino key={companyId} companyId={companyId}
        prodotti={families} tipi={macrocategorie} linee={categorie} puoKit={gestore || !!permessi.canViewSettingsBundle}
        chiudi={() => setLegami(false)} apri={id => apriProdotto(id)} sposta={f => { setLegami(false); openMove(f); }} />}
      <ListinoBarra
        cerca={cerca}
        onCerca={setCerca}
        filtri={filtri}
        onFiltri={setFiltri}
        vista={globale ? "table" : vista}
        onVista={v => {
          if (globale) {
            const dopo = new URLSearchParams(parametri);
            dopo.delete("elenco");
            setParametri(dopo, { replace: true });
          }
          setVista(v);
        }}
        isAdmin={isAdmin}
        cestino={cestino.length}
        onCestino={() => {
          setAperturaCestino(Date.now());
          setCestinoOpen(true);
          void refetchCestino();
        }}
        onTipologie={onGestisciTipologie}
        onDisegni={gestore && strumentiInfissi && haSerramenti ? () => setDisegniAperto(true) : undefined}
        onModelli={gestore && strumentiInfissi && haSerramenti ? () => setModelliAperto(true) : undefined}
        azioniImporta={azioniImporta}
        azioniImposta={azioniImposta}
        onNuovoProdotto={() => globale ? nuovoProdotto(null, null, null) : nuovoProdotto(scelta.area, scelta.tipologia, lineaContenitore)}
        guida={guida}
      />

      <ModelliInfissiDialog
        open={modelliAperto}
        onOpenChange={setModelliAperto}
        companyId={companyId}
        giaPresenti={Array.from(new Set(categorie.filter((c) => (macrocategorie.find((m) => m.id === c.macrocategoria_id)?.nome ?? "").toLowerCase() === "serramenti").map((c) => c.nome)))}
      />
      <AssegnaDisegniDialog
        open={disegniAperto}
        onOpenChange={setDisegniAperto}
        companyId={companyId}
        articoli={families.filter((f) => areaDiVerticale(f.vertical) === "serramenti")}
        onFatto={() => void refetchFamilies()}
      />

      {!isAdmin && (
        <p className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm text-muted-foreground" role="note">
          <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
          Stai consultando il listino: lo modifica chi ha il permesso «Listino &amp; Prezzi» in modifica.
        </p>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" />
          {tr("Caricamento del listino…")}
        </div>
      ) : errorFamilies ? (
        // Un errore di caricamento non è un listino vuoto: si dice e si riprova.
        <Card>
          <CardContent className="px-4 py-10 text-center sm:py-14">
            <AlertTriangle className="mx-auto mb-3 h-12 w-12 text-destructive/70" aria-hidden="true" />
            <p className="font-medium">{tr("Il listino non si è caricato")}</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              {tr("Controlla la connessione e riprova. Se il problema resta, ricarica la pagina.")}
            </p>
            <Button variant="outline" className="mt-4 h-10 w-full sm:w-auto" onClick={() => void refetchFamilies()}>
              {tr("Riprova")}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <ListinoNavigatore
          aree={visibili}
          selezione={selezione}
          onSelezione={cambiaSelezione}
          vista={vista}
          cercando={cercando}
          isAdmin={isAdmin}
          inAttesa={togglePendingIds}
          onAzzera={() => {
            setCerca("");
            setFiltri(FILTRI_LISTINO_INIZIALI);
          }}
          azioni={{
            onApri: (f) => apriProdotto(f.id),
            schede,
            globale,
            cambiaAmbito: tutti => {
              const dopo = new URLSearchParams(parametri);
              if (tutti) dopo.set("elenco", "tutti");
              else dopo.delete("elenco");
              setParametri(dopo, { replace: true });
            },
            filtroDati: parametri.get("datiProdotto"),
            cambiaFiltroDati: valore => {
              const dopo = new URLSearchParams(parametri);
              if (valore === "tutti") dopo.delete("datiProdotto");
              else dopo.set("datiProdotto", valore);
              setParametri(dopo, { replace: true });
            },
            onCompleta: isAdmin ? (prodotto, campo) => setRapido({ prodotto, campo }) : undefined,
            onDuplica: (f) => {
              setToDuplicate(f);
              setDupName(`${f.nome} (copia)`);
            },
            onSposta: openMove,
            onElimina: setToDelete,
            onAttivo: (f) => void toggleAttivo(f),
            onPreventivo: (f) => void togglePreventivo(f),
          }}
          onCreaTipologia={gestoreTipologie ? (area, standard) => void creaTipologia(area, standard) : undefined}
          onCreaTutteStandard={gestoreTipologie ? (area) => void creaTutteStandard(area) : undefined}
          onNuovaArea={gestoreTipologie ? () => setNuovaArea(true) : undefined}
          onNuovaTipologia={
            gestoreTipologie
              ? (area) => setNuovaTipologia({ area, modo: area.mancanti.length > 0 ? "standard" : "nuova", origine: null })
              : undefined
          }
          onCopiaTipologia={gestoreTipologie ? (area, tipologia) => setNuovaTipologia({ area, modo: "copia", origine: tipologia }) : undefined}
          onAttivaTipologia={gestoreTipologie ? (_area, tipologia) => void attivaTipologia(tipologia) : undefined}
          onNuovaLinea={isAdmin && azioniListino.crea ? (area, tipologia) => setNuovaLinea({ area, tipologia }) : undefined}
          onNuovoProdotto={isAdmin && azioniListino.crea ? nuovoProdotto : undefined}
          onPrezziLinee={isAdmin ? (tipologia) => setPrezziAperti(tipologia) : undefined}
          onVariantiTipologia={isAdmin ? (tipologia) => setVariantiAperte(tipologia) : undefined}
          onAllineaLinee={isAdmin ? (_area, tipologia) => setDaAllineare(tipologia) : undefined}
          onCollega={gestoreTipologie ? (area, tipologia) => void collega(area, tipologia) : undefined}
          onAccessorio={gestoreTipologie ? (_area, tipologia) => void mettiFraGliAccessori(tipologia) : undefined}
          schedaDi={(tipologia, linea) => trovaSchedaLinea(schedeLinea, tipologia.macrocategoriaId, linea.nome)}
          onSchedaLinea={
            isAdmin && companyId ? (_area, tipologia, linea) => setSchedaAperta({ tipologia, linea }) : undefined
          }
        />
      )}

      {isAdmin && rapido && rapido.prodotto.company_id === companyId && (
        <CompletaProdotto {...rapido} key={rapido.prodotto.id}
          chiudi={() => setRapido(null)}
          apri={() => apriProdotto(rapido.prodotto.id, "?completa=" + rapido.campo)} />
      )}

      {/* Duplica: la copia può andare in un'altra tipologia con un altro prezzo. */}
      <Dialog
        open={!!toDuplicate}
        onOpenChange={(open) => {
          if (duplicateFamily.isPending) return;
          if (!open) chiudiDuplica();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("Duplica prodotto")}</DialogTitle>
            <DialogDescription>
              Crea una copia di &quot;{toDuplicate?.nome}&quot; con variabili, valori e griglia prezzi. Potrai
              modificarla separatamente.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="dup-name">{tr("Nome della copia")}</Label>
              <Input
                id="dup-name"
                value={dupName}
                onChange={(e) => setDupName(e.target.value)}
                autoFocus
                className="h-10"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && dupName.trim() && !duplicateFamily.isPending) {
                    e.preventDefault();
                    void handleDuplicate();
                  }
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dup-macro">{tr("Tipologia di destinazione")}</Label>
              <Select value={dupMacroId} onValueChange={setDupMacroId}>
                <SelectTrigger id="dup-macro" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="same">{tr("Stessa tipologia")}</SelectItem>
                  {opzioniTipologie.map((gruppo) => (
                    <SelectGroup key={gruppo.etichetta}>
                      <SelectLabel>{gruppo.etichetta}</SelectLabel>
                      {gruppo.tipologie.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.nome}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="dup-prezzo">
                {tr("Prezzo base della copia")} <span className="font-normal text-muted-foreground">{tr("(facoltativo)")}</span>
              </Label>
              <Input
                id="dup-prezzo"
                inputMode="decimal"
                value={dupPrezzo}
                onChange={(e) => setDupPrezzo(e.target.value)}
                placeholder={
                  toDuplicate && Number(toDuplicate.prezzo_base_vendita) > 0
                    ? tr("Vuoto = {prezzo} € (come l'originale)", { prezzo: Number(toDuplicate.prezzo_base_vendita).toLocaleString(intlCampo()) })
                    : tr("Vuoto = come l'originale")
                }
                className="h-10"
              />
            </div>
          </div>
          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:gap-2">
            <Button variant="ghost" onClick={chiudiDuplica} disabled={duplicateFamily.isPending} className="h-10 w-full sm:w-auto">
              {tr("Annulla")}
            </Button>
            <Button
              onClick={() => void handleDuplicate()}
              disabled={!dupName.trim() || duplicateFamily.isPending}
              className="h-10 w-full sm:w-auto"
            >
              {duplicateFamily.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  {tr("Duplicazione…")}
                </>
              ) : (
                tr("Duplica")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sposta: tipologia (decide il preventivatore) e linea dentro la tipologia. */}
      <Dialog
        open={!!toMove}
        onOpenChange={(open) => {
          if (updateFamily.isPending) return;
          if (!open) setToMove(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("Sposta prodotto")}</DialogTitle>
            <DialogDescription>
              Scegli la tipologia e la linea per «{toMove?.nome}». Lo spostamento non modifica prezzi e varianti.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="move-tipologia">{tr("Tipologia")}</Label>
              <Select
                value={moveMacroId}
                onValueChange={(valore) => {
                  setMoveMacroId(valore);
                  setMoveLineaId(NESSUNA);
                }}
              >
                <SelectTrigger id="move-tipologia" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NESSUNA}>{tr("Senza tipologia")}</SelectItem>
                  {opzioniTipologie.map((gruppo) => (
                    <SelectGroup key={gruppo.etichetta}>
                      <SelectLabel>{gruppo.etichetta}</SelectLabel>
                      {gruppo.tipologie.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.nome}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {moveMacroId !== NESSUNA && (
              <div className="space-y-1.5">
                <Label htmlFor="move-linea">{tr("Linea")}</Label>
                <Select value={moveLineaId} onValueChange={setMoveLineaId}>
                  <SelectTrigger id="move-linea" className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NESSUNA}>{tr("Nessuna linea")}</SelectItem>
                    {lineeDi(moveMacroId).map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {areaDestinazione?.chiave === "serramenti" && (
                  <p className="text-xs text-muted-foreground">{tr("Le serie di profilo si modificano nelle variabili del prodotto.")}</p>
                )}
              </div>
            )}
            {destinazione && (
              <div aria-live="polite" className="space-y-1 rounded-md border bg-muted/30 p-3 text-sm">
                <p className="font-medium">{[areaDestinazione?.nome, destinazione.nome,
                  lineeDi(moveMacroId).find(l => l.id === moveLineaId)?.nome].filter(Boolean).join(" › ")}</p>
                <p className="text-xs text-muted-foreground">
                  {areeAbilitate.length ? tr("Aree abilitate dalla tipologia") + " · " + areeAbilitate.join(", ")
                    : tr("La tipologia non limita le aree di utilizzo.")}
                </p>
                {destinazione.fv_categoria && <p className="text-xs">{tr("Categoria fotovoltaico")} · {destinazione.fv_categoria}</p>}
                <p className="text-xs text-muted-foreground">{tr("La disponibilità nei preventivi dipende anche dallo stato del prodotto e dalle regole del configuratore.")}</p>
              </div>
            )}
          </div>
          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:gap-2">
            <Button variant="ghost" onClick={() => setToMove(null)} disabled={updateFamily.isPending} className="h-10 w-full sm:w-auto">
              {tr("Annulla")}
            </Button>
            <Button
              onClick={() => toMove && void handleMove(toMove.id)}
              disabled={updateFamily.isPending}
              className="h-10 w-full sm:w-auto"
            >
              {updateFamily.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  {tr("Spostamento…")}
                </>
              ) : (
                tr("Sposta")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* AlertDialog elimina (soft delete) */}
      <AlertDialog
        open={!!toDelete}
        onOpenChange={(open) => {
          if (deleteFamily.isPending) return;
          if (!open) setToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Eliminare &quot;{toDelete?.nome}&quot;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Il prodotto va nel")} <strong>{tr("cestino per 15 giorni")}</strong>{tr(", poi viene cancellato per sempre. Fino ad allora lo puoi ripristinare. I preventivi già fatti non cambiano.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:gap-2">
            <AlertDialogCancel
              disabled={deleteFamily.isPending}
              className="h-10 mt-0 w-full sm:w-auto"
            >
              {tr("Annulla")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleteFamily.isPending}
              className="h-10 w-full sm:w-auto bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteFamily.isPending ? (
                <>
                  <Loader2
                    className="h-4 w-4 mr-2 animate-spin"
                    aria-hidden="true"
                  />
                  {tr("Eliminazione…")}
                </>
              ) : (
                tr("Elimina")
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog Cestino: lista prodotti soft-deleted + restore + hard-delete */}
      <Dialog
        open={cestinoOpen}
        onOpenChange={(open) => {
          if (restoreFamily.isPending || hardDeleteFamily.isPending) return;
          setCestinoOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash className="h-5 w-5" aria-hidden="true" />
              {tr("Cestino")}
            </DialogTitle>
            <DialogDescription>
              {tr("I prodotti eliminati restano")} <strong>{tr("15 giorni")}</strong> {tr("nel cestino, poi vengono cancellati per sempre. Puoi ripristinarli con un clic o cancellarli subito.")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto -mx-6 px-6 py-2">
            {loadingCestino ? (
              <div className="flex items-center justify-center py-10 text-muted-foreground text-sm">
                <Loader2 className="h-4 w-4 animate-spin mr-2" aria-hidden="true" />
                {tr("Caricamento cestino…")}
              </div>
            ) : errorCestino ? (
              // M-D (audit): l'errore query mostrava "Il cestino è vuoto" —
              // l'utente poteva credere che gli articoli eliminati fossero
              // già stati purgati. Stato errore esplicito con riprova.
              <div className="flex flex-col items-center justify-center py-10 text-center text-muted-foreground">
                <AlertTriangle className="h-10 w-10 mb-3 text-destructive/70" aria-hidden="true" />
                <p className="text-sm font-medium">{tr("Il cestino non si è caricato")}</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 h-9"
                  onClick={() => void refetchCestino()}
                >
                  {tr("Riprova")}
                </Button>
              </div>
            ) : cestino.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center text-muted-foreground">
                <ImageOff className="h-10 w-10 mb-3 opacity-40" aria-hidden="true" />
                <p className="text-sm font-medium">{tr("Il cestino è vuoto")}</p>
                <p className="text-xs mt-1">
                  {tr("I prodotti eliminati compaiono qui per 15 giorni.")}
                </p>
              </div>
            ) : (
              <ul className="divide-y" aria-label={tr("Prodotti nel cestino")}>
                {cestino.map((f) => (
                  <li
                    key={f.id}
                    className="py-3 flex items-start gap-3"
                  >
                    {/* Thumbnail mini */}
                    <div className="w-12 h-12 rounded bg-muted shrink-0 overflow-hidden flex items-center justify-center">
                      {f.immagine_url ? (
                        <img
                          src={f.immagine_url}
                          alt=""
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <Package
                          className="h-5 w-5 text-muted-foreground/40"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm truncate">{f.nome}</p>
                      <p className="text-xs text-muted-foreground">
                        {tr("Eliminato il")}{" "}
                        {f.deleted_at
                          ? new Date(f.deleted_at).toLocaleDateString(intlCampo(), {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "—"}
                        {" · "}
                        <span className="text-amber-700 dark:text-amber-400 font-medium">
                          {f.deleted_at
                            ? formatTempoResiduo(f.deleted_at)
                            : ""}
                        </span>
                      </p>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8"
                        onClick={() => void handleRestore(f.id)}
                        disabled={
                          restoreFamily.isPending || hardDeleteFamily.isPending
                        }
                        aria-label={tr("Ripristina {nome}", { nome: f.nome })}
                      >
                        <Undo2 className="h-4 w-4 sm:mr-1" aria-hidden="true" />
                        <span className="hidden sm:inline">{tr("Ripristina")}</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                        onClick={() => setToHardDelete(f)}
                        disabled={
                          restoreFamily.isPending || hardDeleteFamily.isPending
                        }
                        aria-label={tr("Elimina definitivamente {nome}", { nome: f.nome })}
                      >
                        <Trash2
                          className="h-4 w-4 sm:mr-1"
                          aria-hidden="true"
                        />
                        <span className="hidden sm:inline">{tr("Elimina")}</span>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setCestinoOpen(false)}
              className="h-10"
              disabled={restoreFamily.isPending || hardDeleteFamily.isPending}
            >
              {tr("Chiudi")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* AlertDialog conferma hard-delete dal cestino */}
      <AlertDialog
        open={!!toHardDelete}
        onOpenChange={(open) => {
          if (hardDeleteFamily.isPending) return;
          if (!open) setToHardDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Eliminare definitivamente &quot;{toHardDelete?.nome}&quot;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Non si può tornare indietro. Il prodotto e le sue opzioni vengono cancellati subito, senza aspettare i 15 giorni. I preventivi già fatti non cambiano.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:gap-2">
            <AlertDialogCancel
              disabled={hardDeleteFamily.isPending}
              className="h-10 mt-0 w-full sm:w-auto"
            >
              {tr("Annulla")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleHardDelete}
              disabled={hardDeleteFamily.isPending}
              className="h-10 w-full sm:w-auto bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {hardDeleteFamily.isPending ? (
                <>
                  <Loader2
                    className="h-4 w-4 mr-2 animate-spin"
                    aria-hidden="true"
                  />
                  {tr("Eliminazione…")}
                </>
              ) : (
                tr("Elimina definitivamente")
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Scheda della linea: si monta a ogni apertura, così il modulo parte dalla scheda salvata. */}
      {isAdmin && companyId && schedaAperta && (
        <SchedaLineaDialog
          tipologia={schedaAperta.tipologia}
          linea={schedaAperta.linea}
          scheda={trovaSchedaLinea(schedeLinea, schedaAperta.tipologia.macrocategoriaId, schedaAperta.linea.nome)}
          onChiudi={() => setSchedaAperta(null)}
        />
      )}

      {/* Si monta a ogni apertura: parte dalle linee e dal prezzo di oggi dei serramenti. */}
      {isAdmin && companyId && standardSerramentiOpen && (
        <ImpostaStandardSerramentiDialog
          open
          onOpenChange={setStandardSerramentiOpen}
          companyId={companyId}
          famiglie={families.map((f) => ({
            id: f.id,
            nome: f.nome,
            vertical: f.vertical,
            modalita_prezzo_base: f.modalita_prezzo_base,
            prezzo_base_mode: f.prezzo_base_mode,
          }))}
          lineeIniziali={lineeSerramenti}
          prezzoIniziale={prezzoSerramenti}
          opzioniIniziali={opzioniSerramenti}
        />
      )}

      {/* Anche questo si monta a ogni apertura, così la spunta parte giusta. I
          modelli nuovi vanno nella tipologia Serramenti, non in quella aperta:
          con Tapparelle aperta finivano fra le tapparelle. */}
      {isAdmin && companyId && serieOpen && (
        <ImportaSerieDialog
          open
          onOpenChange={setSerieOpen}
          companyId={companyId}
          macrocategoriaId={
            tipologiaSerramenti?.macrocategoriaId ?? (scelta.area?.chiave === "serramenti" ? macroScelta : null)
          }
          installaMancantiIniziale={!tipologiaSerramenti || tipologiaSerramenti.articoli === 0}
        />
      )}

      {nuovaLinea && (
        <NuovaLineaDialog
          area={nuovaLinea.area}
          tipologia={nuovaLinea.tipologia}
          inCorso={createCategoria.isPending || aggiungiLinea.isPending || completaInfissi.isPending}
          onChiudi={chiudiNuovaLinea}
          onCreaCategoria={(nome) => void salvaLineaCartella(nome)}
          onCreaAsse={(dati) => void salvaLineaAsse(dati)}
        />
      )}

      {nuovaArea && (
        <NuovaAreaDialog
          aree={aree}
          macrocategorie={macrocategorie}
          inCorso={creazioneInCorso || caricamentoTipologie}
          erroreCaricamento={erroreTipologie}
          onRiprova={() => void ricaricaTipologie()}
          onChiudi={() => setNuovaArea(false)}
          onCrea={(areaStd, tipologie) => void creaArea(areaStd, tipologie)}
          onAreaDaModello={(area) => cambiaSelezione({ area })}
        />
      )}

      {nuovaTipologia && (
        <NuovaTipologiaDialog
          area={nuovaTipologia.area}
          macrocategorie={macrocategorie}
          modoIniziale={nuovaTipologia.modo}
          origineIniziale={nuovaTipologia.origine}
          inCorso={creazioneInCorso || copiaTipologia.isPending}
          onChiudi={() => setNuovaTipologia(null)}
          onCreaStandard={
            nuovaTipologia.area.standard ? (standard) => void creaTipologia(nuovaTipologia.area, standard) : undefined
          }
          onCreaTutteStandard={() => void creaTutteStandard(nuovaTipologia.area)}
          onCreaNuova={(dati) => void creaTipologiaSuMisura(nuovaTipologia.area, dati)}
          onCopia={(dati) => void copia(nuovaTipologia.area, dati)}
        />
      )}

      {prezziAperti && (
        <PrezziLineeDialog
          tipologia={prezziAperti}
          inCorso={prezziLinee.isPending}
          onChiudi={() => setPrezziAperti(null)}
          onSalva={(dati) => void salvaPrezzi(dati)}
        />
      )}

      {variantiAperte && (
        <VariantiTipologiaDialog
          tipologia={variantiAperte}
          area={aree.find((a) => a.tipologie.some((t) => t.chiave === variantiAperte.chiave))?.chiave ?? null}
          inCorso={variantiTipologia.isPending}
          onChiudi={() => setVariantiAperte(null)}
          onSalva={(assi, ids) => void salvaVarianti(assi, ids)}
        />
      )}

      <AlertDialog
        open={!!daAllineare}
        onOpenChange={(open) => {
          if (!open && !allineaLinee.isPending) setDaAllineare(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Dare le linee di {nome} ai prodotti che non le hanno?", { nome: daAllineare?.nome })}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Ognuno riceve le stesse linee e gli stessi scostamenti del prodotto che ne ha di più. La «Linea base» dei modelli pronti si spegne. I preventivi già fatti non cambiano.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:gap-2">
            <AlertDialogCancel disabled={allineaLinee.isPending} className="mt-0 h-10 w-full sm:w-auto">
              {tr("Annulla")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void allinea();
              }}
              disabled={allineaLinee.isPending}
              className="h-10 w-full sm:w-auto"
            >
              {allineaLinee.isPending ? tr("Assegno le linee…") : tr("Dai le linee")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Modelli pronti dalla libreria di piattaforma: si aprono sull'area e
          sulla tipologia che si stanno guardando. */}
      {isAdmin && companyId && templatePickerOpen && (
        <FamilyTemplatePicker
          open={templatePickerOpen}
          onOpenChange={setTemplatePickerOpen}
          companyId={companyId}
          initialVertical={globale ? undefined : toGallerySlug(scelta.area?.standard?.verticale ?? null)}
          targetMacrocategoriaId={globale ? null : macroScelta}
          onImported={(familyId) => {
            apriProdotto(familyId);
          }}
        />
      )}
    </div>
  );
}
