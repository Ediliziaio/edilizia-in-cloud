/**
 * ManualArticleAdder — picker articoli "senza scansione" per UscitaMerceSheet.
 *
 * Permette di cercare articoli del magazzino sorgente per nome/codice,
 * impostare la quantità e aggiungerli alla lista entries. Alternativa al
 * BatchBarcodeScanner per chi non ha barcode o vuole essere veloce.
 *
 * UX:
 *   - Combobox con search server-side debounced (warehouse_stock by name/code)
 *   - Mostra giacenza disponibile per articolo
 *   - Input quantità + pulsante "Aggiungi"
 *   - Lista entries con possibilità di rimuovere/modificare quantità
 */
import { useState, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X, Loader2, PackageCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { Label } from "@/components/ui/label";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { termineDiRicerca } from "@/lib/ricercaPostgrest";
import { normalizzaUnita } from "@/lib/prezzario/confronto";
import { aumentoAcquisto, daConfezioni, erroreQuantitaMovimento, formattaQuantitaMovimento, quantitaScritta, quantitaScrittaOZero } from "@/lib/magazzino/quantitaMovimento";
import { quantitaLeggibile } from "@/lib/distinta/statoMateriale";
import { formatCurrency } from "@/lib/formatters";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { supabase } from "@/integrations/supabase/client";
import type { BatchScanEntry } from "./BatchBarcodeScanner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface StockItem {
  id: string;
  name: string;
  internal_code: string | null;
  quantity: number;
  quantity_available?: number;
  unita_misura?: string | null;
  tracking_mode: "fungible" | "serialized";
  /** Costo standard a magazzino (per precompilare il prezzo d'acquisto in entrata). */
  unit_cost?: number;
  /** v8.6.112 — Origine dell'item: 'warehouse' (gia a magazzino) o 'listino'
   *  (nel catalogo prodotti article_families ma non ancora a stock). Quando
   *  'listino', il click creera lo stock_item al volo. */
  source?: "warehouse" | "listino";
  /** Solo per source='listino': il family_id originale per tracking */
  family_id?: string;
  /** Solo per source='listino': prezzo base acquisto suggerito */
  suggested_unit_cost?: number;
  /** Solo per source='listino': vat_rate suggerita */
  suggested_vat?: number;
}

interface Props {
  companyId: string | undefined;
  warehouseId: string | undefined;
  entries: BatchScanEntry[];
  onEntriesChange: (next: BatchScanEntry[]) => void;
  /** Entrata merce: mostra il campo prezzo d'acquisto (precompilato dal listino)
   *  e lo salva su entry.purchasePrice. Default false (uscita: nessun prezzo). */
  showPurchasePrice?: boolean;
  mode?: "carico" | "scarico";
  availabilityOverrides?: ReadonlyMap<string, number>;
}

export function ManualArticleAdder({ companyId, warehouseId, entries, onEntriesChange, showPurchasePrice = false, mode = "scarico", availabilityOverrides }: Props) {
  const tr = useT();
  const cache = useQueryClient();
  const incoming = mode === "carico";
  const availableFor = useCallback((item: StockItem) => availabilityOverrides?.get(item.id) ?? Number(item.quantity_available ?? item.quantity), [availabilityOverrides]);
  const [adding, setAdding] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [pendingItem, setPendingItem] = useState<StockItem | null>(null);
  const [pendingQty, setPendingQty] = useState("1");
  const [pendingPrice, setPendingPrice] = useState("");
  const [contenuto, setContenuto] = useState("");
  const [prezzoCollo, setPrezzoCollo] = useState("");
  const [colli, setColli] = useState("1");
  const conversione = daConfezioni(colli, contenuto, prezzoCollo);
  const aumento = aumentoAcquisto(pendingItem?.unit_cost, pendingPrice);
  // Bozza seriale per-entry: per articoli serializzati (codice univoco per pezzo,
  // es. pannelli FV) l'utente inserisce i seriali a mano qui, oppure li scansiona.
  const [serialDraft, setSerialDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 200);
    return () => clearTimeout(t);
  }, [search]);

  // v8.6.112 — Query DUAL: warehouse_stock + article_families (listino prodotti).
  // L'utente puo selezionare articoli sia gia a magazzino, sia presenti nel
  // listino prodotti ma mai ricevuti. Al pick di un listino item, lo
  // stock_item viene creato al volo con i dati pre-popolati.
  const { data: items = [], isLoading, isError, refetch } = useQuery<StockItem[]>({
    queryKey: ["manual-adder-stock-listino", companyId, warehouseId, debouncedSearch, mode, showPurchasePrice],
    enabled: !!companyId && !!warehouseId && pickerOpen,
    staleTime: 30_000,
    queryFn: async () => {
      const termine = termineDiRicerca(debouncedSearch);
      const filter = termine ? `%${termine}%` : null;

      // ── Query 1: warehouse_stock (articoli a magazzino) ─────────────────
      const stock = supabase.from("warehouse_stock");
      const campi = "id, name, internal_code, quantity, quantity_available, unita_misura, tracking_mode, article_family_id";
      const selezione = showPurchasePrice
        ? stock.select(`${campi}, unit_cost, prezzo_da_definire` as const)
        : stock.select(campi);
      let wsQ = selezione.eq("company_id", companyId!).eq("warehouse_id", warehouseId!);
      if (filter) {
        wsQ = wsQ.or(`name.ilike.${filter},internal_code.ilike.${filter}`);
      }
      wsQ = wsQ.order("quantity", { ascending: false }).order("name", { ascending: true }).limit(150);

      // ── Query 2: article_families (listino prodotti) ────────────────────
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let afQ = (supabase as any)
        .from("article_families")
        .select(showPurchasePrice ? "id, nome, codice, descrizione, unit_of_measure, prezzo_base_acquisto, vat_rate" : "id, nome, codice, descrizione, unit_of_measure, vat_rate")
        .is("deleted_at", null)
        .eq("company_id", companyId!)
        .eq("attivo", true);
      if (filter) {
        // Cerca per nome OR codice (come la query warehouse_stock sopra).
        afQ = afQ.or(`nome.ilike.${filter},codice.ilike.${filter}`);
      }
      afQ = afQ.order("nome", { ascending: true }).limit(50);

      const [wsRes, afRes] = await Promise.all([wsQ, incoming ? afQ : Promise.resolve({ data: [], error: null })]);
      if (wsRes.error) throw wsRes.error;

      const warehouseItems: StockItem[] = (wsRes.data ?? []).map((r) => ({
        id: r.id,
        name: r.name,
        internal_code: r.internal_code,
        quantity: r.quantity,
        quantity_available: r.quantity_available,
        unita_misura: r.unita_misura,
        tracking_mode: r.tracking_mode as "fungible" | "serialized",
        family_id: r.article_family_id,
        unit_cost: "unit_cost" in r && typeof r.unit_cost === "number" && "prezzo_da_definire" in r && !r.prezzo_da_definire ? r.unit_cost : undefined,
        source: "warehouse" as const,
      }));

      // Skip listino se la query fallisce (es. tabella non esiste in qualche
      // company) -> mostriamo solo warehouse, no errore bloccante.
      if (afRes.error) {
        console.warn("[ManualArticleAdder] article_families query failed:", afRes.error);
        return warehouseItems;
      }

      // Due prodotti omonimi possono avere codici e unità differenti.
      const famigliePresenti = new Set(warehouseItems.map(i => i.family_id));

      const listinoItems: StockItem[] = (afRes.data as Array<{
        id: string; nome: string; unit_of_measure: string | null; codice: string | null; descrizione: string | null;
        prezzo_base_acquisto: number | null; vat_rate: number | null;
      }>)
        .filter((r) => !famigliePresenti.has(r.id))
        .map((r) => ({
          id: `listino:${r.id}`, // prefix per distinguere al pick
          name: r.nome,
          unita_misura: r.unit_of_measure ?? undefined,
          // Codice listino → internal_code: persiste come codice magazzino al pick.
          internal_code: r.codice,
          quantity: 0,
          tracking_mode: "fungible" as const,
          source: "listino" as const,
          family_id: r.id,
          suggested_unit_cost: r.prezzo_base_acquisto ?? undefined,
          suggested_vat: r.vat_rate ?? undefined,
        }));

      return [...warehouseItems, ...listinoItems];
    },
  });

  const handlePickItem = useCallback((item: StockItem) => {
    setPendingItem(item);
    setColli("1");
    setContenuto("");
    setPrezzoCollo("");
    setPendingQty("1");
    setPendingPrice(testoDelNumero(item.suggested_unit_cost ?? item.unit_cost));
    setPickerOpen(false);
  }, []);

  const handleAddEntry = useCallback(async () => {
    if (!pendingItem) return;
    if (adding) return;
    const qty = quantitaScritta(pendingQty);
    const existingQuantity = entries.filter((e) => e.stockItemId === pendingItem.id).reduce((sum, e) => sum + e.quantity, 0);
    const error = erroreQuantitaMovimento(qty, pendingItem.tracking_mode === "serialized", incoming ? undefined : Math.max(0, availableFor(pendingItem) - existingQuantity));
    if (error || qty == null) { toast.error(error || tr("Quantità non valida")); return; }

    const parsedPrice = showPurchasePrice && pendingPrice.trim() ? quantitaScrittaOZero(pendingPrice) : undefined;
    if (parsedPrice === null) { toast.error(tr("Prezzo non valido")); return; }
    // v8.6.112 — Se l'item viene dal listino (no warehouse_stock yet),
    // crea lo stock_item al volo con i dati del listino.
    let realStockItemId = pendingItem.id;
    if (incoming && pendingItem.source === "listino" && pendingItem.family_id && companyId && warehouseId) {
      setAdding(true);
      try {
        // Il primo elenco è paginato e può essere in cache mentre un collega crea la scorta.
        const chiave = ["manual-adder-stock-listino", companyId, warehouseId];
        const esistenti = await supabase.from("warehouse_stock").select("name")
          .eq("company_id", companyId).eq("warehouse_id", warehouseId)
          .eq("article_family_id", pendingItem.family_id).limit(1);
        if (esistenti.error) throw esistenti.error;
        if (esistenti.data?.length) {
          await cache.invalidateQueries({ queryKey: chiave });
          setSearch(esistenti.data[0].name);
          setDebouncedSearch(esistenti.data[0].name);
          setPendingItem(null);
          setPickerOpen(true);
          toast.warning(tr("Articolo già presente in magazzino. Selezionalo per confermare il carico."));
          return;
        }
        const { data: inserted, error } = await supabase
          .from("warehouse_stock")
          .insert({
            company_id: companyId,
            warehouse_id: warehouseId,
            name: pendingItem.name,
            unita_misura: pendingItem.unita_misura || undefined,
            internal_code: pendingItem.internal_code ?? null,
            // Fase A: collega l'articolo di magazzino al prodotto di listino.
            article_family_id: pendingItem.family_id ?? null,
            quantity: 0,
            unit_cost: parsedPrice ?? 0,
            prezzo_da_definire: parsedPrice == null,
            vat_rate: pendingItem.suggested_vat ?? 22,
            tracking_mode: "fungible",
            min_stock_level: 0,
          })
          .select("id")
          .single();
        if (error) throw error;
        realStockItemId = inserted.id;
        void cache.invalidateQueries({ queryKey: chiave });
      } catch (err) {
        toast.error(tr("Articolo non aggiunto"), { description: (err as Error).message });
        return;
      } finally { setAdding(false); }
    }

    const safeQty = qty;
    // Un prezzo diverso resta sulla propria riga. Una scansione non si somma a tutte le righe omonime.
    const existing = entries.find(e => e.stockItemId === realStockItemId && (!incoming || e.purchasePrice === parsedPrice));
    if (existing) {
      onEntriesChange(
        entries.map((e) =>
          e.clientUuid === existing.clientUuid
            ? { ...e, quantity: e.quantity + safeQty }
            : e,
        ),
      );
    } else {
      const uuid = crypto.randomUUID();
      onEntriesChange([
        ...entries,
        {
          clientUuid: uuid,
          stockItemId: realStockItemId,
          itemName: pendingItem.name,
          quantity: safeQty,
          serialNumbers: [],
          rawCode: pendingItem.internal_code ?? "",
          trackingMode: pendingItem.tracking_mode,
          purchasePrice: parsedPrice,
          unitOfMeasure: pendingItem.unita_misura,
          scannedAt: Date.now(),
        },
      ]);
    }

    setPendingItem(null);
    setPendingQty("1");
    setPendingPrice("");
    setSearch("");
  }, [pendingItem, pendingQty, pendingPrice, showPurchasePrice, entries, onEntriesChange, companyId, warehouseId, incoming, adding, availableFor, tr, cache]);

  const handleRemoveEntry = useCallback(
    (entryId: string) => {
      onEntriesChange(entries.filter((e) => e.clientUuid !== entryId));
    },
    [entries, onEntriesChange],
  );

  const handleUpdateQty = useCallback(
    (entryId: string, newQty: number) => {
      onEntriesChange(
        entries.map((e) => (e.clientUuid === entryId ? { ...e, quantity: Math.max(0, newQty) } : e)),
      );
    },
    [entries, onEntriesChange],
  );

  // Seriali manuali per articoli serializzati: la quantità segue il numero di
  // seriali inseriti (1 seriale = 1 pezzo). Niente duplicati.
  const addSerial = useCallback(
    (entry: BatchScanEntry, code: string) => {
      const trimmed = code.trim();
      if (!trimmed || entry.serialNumbers.includes(trimmed)) return;
      const nextSerials = [...entry.serialNumbers, trimmed];
      onEntriesChange(
        entries.map((e) =>
          e.clientUuid === entry.clientUuid ? { ...e, serialNumbers: nextSerials, quantity: nextSerials.length } : e,
        ),
      );
      setSerialDraft((d) => ({ ...d, [entry.clientUuid]: "" }));
    },
    [entries, onEntriesChange, setSerialDraft],
  );

  const removeSerial = useCallback(
    (entry: BatchScanEntry, code: string) => {
      const nextSerials = entry.serialNumbers.filter((s) => s !== code);
      onEntriesChange(
        entries.map((e) =>
          e.clientUuid === entry.clientUuid
            ? { ...e, serialNumbers: nextSerials, quantity: nextSerials.length > 0 ? nextSerials.length : e.quantity }
            : e,
        ),
      );
    },
    [entries, onEntriesChange],
  );

  const priceInvalid = showPurchasePrice && !!pendingPrice.trim() && quantitaScrittaOZero(pendingPrice) == null;
  const quantityError = pendingItem ? erroreQuantitaMovimento(quantitaScritta(pendingQty), pendingItem.tracking_mode === "serialized", incoming ? undefined : Math.max(0, availableFor(pendingItem) - entries.filter((e) => e.stockItemId === pendingItem.id).reduce((sum, e) => sum + e.quantity, 0))) : null;


  if (!warehouseId) {
    return (
      <div className="rounded-lg border border-dashed bg-muted/20 p-4 text-center text-xs text-muted-foreground">
        {tr("Seleziona prima il magazzino per aggiungere gli articoli.")}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* v8.6.105 — Layout mobile-first: su mobile picker articolo full-width,
          quantità + bottone su seconda riga. Su desktop torna 3-col compatto. */}
      <div className="grid grid-cols-1 md:grid-cols-[1fr_5rem_auto] gap-2 items-end">
        <div className="space-y-1 md:col-span-1">
          <Label className="text-xs">{tr("Articolo")}</Label>
          <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
            <div className="relative">
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  className="h-11 w-full justify-start truncate pr-9 text-left font-normal sm:h-9"
                >
                  {pendingItem ? (
                    <span className="truncate">{pendingItem.name}</span>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5 opacity-50 shrink-0" />
                      <span className="text-muted-foreground truncate">
                        {tr("Cerca articolo per nome o codice…")}
                      </span>
                    </>
                  )}
                </Button>
              </PopoverTrigger>
              {pendingItem && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPendingItem(null);
                    setPendingQty("1");
                    setSearch("");
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition"
                  aria-label={tr("Cancella selezione")}
                >
                  <XCircle className="h-4 w-4" />
                </button>
              )}
            </div>
            <PopoverContent
              className="w-[var(--radix-popover-trigger-width)] p-0"
              align="start"
              side="bottom"
              sideOffset={4}
              avoidCollisions={false}
            >
              <Command shouldFilter={false}>
                <CommandInput
                  placeholder={tr("Filtra per nome o codice…")}
                  value={search}
                  onValueChange={setSearch}
                />
                {/* Altezza compatta + scroll. Wheel handler manuale: dentro
                    un Dialog, cmdk a volte intercetta gli eventi wheel per
                    la navigazione frecce. Scrolliamo programmaticamente. */}
                <CommandList
                  className="!max-h-[280px] overscroll-contain"
                >
                  {isLoading ? (
                    <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin mr-2" />
                      {tr("Caricamento…")}
                    </div>
                  ) : items.length === 0 ? (
                    <CommandEmpty className="py-6 text-center text-xs text-muted-foreground">
                      {debouncedSearch
                        ? tr("Nessun articolo trovato per \"{debouncedSearch}\"", { debouncedSearch: String(debouncedSearch ?? "") })
                        : tr("Nessun articolo in questo magazzino")}
                    </CommandEmpty>
                  ) : (
                    <CommandGroup>
                      {items.map((item) => {
                        const noStock = availableFor(item) <= 0;
                        return (
                          <CommandItem
                            key={item.id}
                            value={item.id}
                            onSelect={() => handlePickItem(item)}
                            className="flex flex-col items-start gap-0.5 py-2 cursor-pointer"
                          >
                            <div className="flex items-center gap-2 w-full">
                              <span className={`font-medium text-sm truncate ${noStock && item.source !== "listino" ? "text-muted-foreground" : ""}`}>
                                {item.name}
                              </span>
                              {/* v8.6.112 — Badge source: distingue articoli magazzino
                                  da articoli del listino prodotti (mai ricevuti). */}
                              {item.source === "listino" ? (
                                <Badge variant="outline" className="text-[10px] h-4 shrink-0 ml-auto bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300">
                                  {tr("📋 Listino")}
                                </Badge>
                              ) : item.internal_code ? (
                                <Badge variant="outline" className="text-[10px] h-4 shrink-0 ml-auto">
                                  {item.internal_code}
                                </Badge>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-2 text-[11px]">
                              {item.source === "listino" ? (
                                <>
                                  <PackageCheck className="h-2.5 w-2.5 text-blue-600" />
                                  <span className="text-blue-700 dark:text-blue-300">
                                    {tr("Da listino · l'articolo verrà creato a magazzino")}
                                    {showPurchasePrice && item.suggested_unit_cost != null ? ` · ${formatCurrency(item.suggested_unit_cost)}` : ""}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <PackageCheck className={`h-2.5 w-2.5 ${noStock ? "text-destructive" : "text-emerald-600"}`} />
                                  <span className={noStock ? "text-destructive" : "text-muted-foreground"}>
                                    {incoming ? tr("Giacenza attuale:") : tr("Disponibile:")}{" "}
                                    <span className="font-semibold tabular-nums">{quantitaLeggibile(incoming ? item.quantity : availableFor(item), item.unita_misura).numero}</span>{" "}
                                    {item.unita_misura || tr("unità")}
                                  </span>
                                  {noStock && (
                                    <Badge variant="destructive" className="text-[9px] h-4">{tr("esaurito")}</Badge>
                                  )}
                                  {item.tracking_mode === "serialized" && (
                                    <Badge variant="secondary" className="text-[9px] h-4">SN</Badge>
                                  )}
                                </>
                              )}
                            </div>
                          </CommandItem>
                        );
                      })}
                    </CommandGroup>
                  )}
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </div>

        {/* Su mobile: qtà + bottone su 2a riga con il bottone full-width.
            Su desktop: layout 3-col inline come prima. */}
        <div className="flex gap-2 items-end md:contents">
          <div className="space-y-1 flex-1 md:flex-none">
            <Label className="text-xs">{tr("Qtà")}</Label>
            <Input
              type="text"
              inputMode={pendingItem?.tracking_mode === "serialized" ? "numeric" : "decimal"}
              aria-label={tr("Quantità da aggiungere")}
              value={pendingQty}
              onChange={(e) => setPendingQty(e.target.value)}
              disabled={!pendingItem}
              className="h-11 text-right tabular-nums md:h-9"
            />
          </div>

          {/* Il pulsante pieno è quello che registra, in fondo alla finestra. */}
          <Button
            type="button"
            variant="outline"
            onClick={handleAddEntry}
            disabled={!pendingItem || !!quantityError || priceInvalid || adding}
            className="h-11 shrink-0 flex-1 gap-1.5 text-sm md:flex-none md:h-9"
          >
            <Plus className="h-4 w-4" />
            {tr("Aggiungi")}
          </Button>
        </div>
      </div>

      {priceInvalid && <p role="alert" className="text-xs text-destructive">{tr("Inserisci un prezzo valido maggiore o uguale a zero.")}</p>}
      {quantityError && <p role="alert" className="text-xs text-destructive">{quantityError}</p>}
      {pendingItem && !quantityError && (() => {
        // Le righe già in lista contano: «ne resteranno» è alla fine del movimento, non dopo questa riga sola.
        const inLista = entries.filter((e) => e.stockItemId === pendingItem.id).reduce((sum, e) => sum + e.quantity, 0);
        const ora = incoming ? Number(pendingItem.quantity ?? 0) : availableFor(pendingItem);
        const dopo = ora + (incoming ? 1 : -1) * (inLista + (quantitaScritta(pendingQty) ?? 0));
        return <p role="status" className="text-xs text-muted-foreground">{incoming ? tr("Giacenza attuale:") : tr("Disponibile:")} <span className="tabular-nums">{formattaQuantitaMovimento(ora)}</span> → <strong className="font-semibold tabular-nums text-foreground">{formattaQuantitaMovimento(dopo)}</strong> {pendingItem.unita_misura}</p>;
      })()}
      {isError && <p role="alert" className="text-sm text-destructive">{tr("Articoli non disponibili.")} <Button variant="link" onClick={() => void refetch()}>{tr("Riprova articoli")}</Button></p>}
      {showPurchasePrice && pendingItem && (
        <div className="flex items-center gap-2">
          <Label className="text-xs shrink-0">{tr("Prezzo acquisto €")}</Label>
          <Input
            type="text"
            inputMode="decimal"
            value={pendingPrice}
            onChange={(e) => setPendingPrice(e.target.value)}
            placeholder={tr("dal listino")}
            className="h-11 w-32 text-right tabular-nums sm:h-9"
          />
          <span className="text-[11px] text-muted-foreground">
            {pendingItem.source === "listino" ? tr("Prezzo di listino") : pendingItem.unit_cost == null ? tr("Prezzo da definire") : tr("Costo medio") + " " + formatCurrency(pendingItem.unit_cost)}
            {!!aumento && <strong role="status" className="block text-orange-800">{tr("+{perc}% sul medio", { perc: testoDelNumero(aumento) })}</strong>}
          </span>
        </div>
      )}

      {incoming && pendingItem && normalizzaUnita(pendingItem.unita_misura) === "cad" && (
        <details className="rounded-md border p-2 text-sm">
          <summary className="cursor-pointer">{tr("confezioni")} → {tr("Pezzi")}</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <label>{tr("confezioni")}<Input inputMode="numeric" value={colli} onChange={e => setColli(e.target.value)} /></label>
            <label>{tr("Contenuto confezione")}<Input inputMode="numeric" value={contenuto} onChange={e => setContenuto(e.target.value)} /></label>
            {showPurchasePrice && <label>{tr("Prezzo acquisto €")} / {tr("Unità della confezione")}<Input inputMode="decimal" value={prezzoCollo} onChange={e => setPrezzoCollo(e.target.value)} /></label>}
          </div>
          <p role="status" className="my-2">{conversione
            ? `${testoDelNumero(conversione.quantita)} ${tr("Pezzi")} · ${conversione.prezzo ? conversione.prezzo + " €/pz" : tr("Prezzo da definire")}`
            : contenuto && tr("Verifica quantità e prezzo. Il costo per pezzo deve essere esatto al centesimo.")}</p>
          <Button type="button" disabled={!conversione} onClick={() => {
            if (!conversione) return;
            setPendingQty(testoDelNumero(conversione.quantita));
            setPendingPrice(conversione.prezzo);
          }}>{tr("Applica")}</Button>
        </details>
      )}

      {/* Lista entries aggiunte */}
      {entries.length > 0 && (
        <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
          {incoming && <p className="text-xs font-semibold">{tr("Articoli da caricare")} ({entries.length})</p>}
          <div className="space-y-1.5 max-h-[200px] overflow-y-auto">
            {entries.map((entry) => {
              const isSerialized = entry.trackingMode === "serialized";
              const qtyLocked = isSerialized && entry.serialNumbers.length > 0;
              return (
                <div
                  key={entry.clientUuid}
                  className="bg-background rounded-md border px-2 py-1.5 text-xs space-y-1.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="flex flex-1 min-w-0 items-center gap-1">
                      <span className="truncate">{entry.itemName ?? entry.rawCode ?? "—"}</span>
                      {isSerialized && (
                        <span className="shrink-0 rounded bg-secondary px-1 text-[9px] font-semibold text-secondary-foreground">SN</span>
                      )}
                    </span>
                    <CampoDecimale leggi={numeroScritto}
                      aria-label={tr("Quantità {articolo}", { articolo: entry.itemName || tr("articolo") })}
                      value={entry.quantity}
                      onCommit={(n) => handleUpdateQty(entry.clientUuid, n ?? 0)}
                      disabled={qtyLocked}
                      title={qtyLocked ? tr("Quantità = numero di seriali inseriti") : undefined}
                      className="h-8 w-20 text-right tabular-nums text-sm disabled:opacity-70"
                    />
                    <span className="w-9 shrink-0 truncate text-muted-foreground" title={entry.unitOfMeasure || undefined}>{entry.unitOfMeasure}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0"
                      onClick={() => handleRemoveEntry(entry.clientUuid)}
                      aria-label={tr("Rimuovi")}
                    >
                      <X className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>

                  {showPurchasePrice && <div className="flex flex-wrap items-center gap-2">
                    <Label htmlFor={`prezzo-riga-${entry.clientUuid}`} className="text-xs">{tr("Prezzo unitario d’acquisto €")}</Label>
                    <CampoDecimale leggi={numeroScritto} id={`prezzo-riga-${entry.clientUuid}`} aria-label={tr("Prezzo unitario {articolo}", { articolo: entry.itemName || tr("articolo") })} className="h-9 w-28 text-right tabular-nums"
                      value={entry.purchasePrice}
                      onCommit={(n, illeggibile) => onEntriesChange(entries.map(row => row.clientUuid === entry.clientUuid ? { ...row, purchasePrice: illeggibile ? Number.NaN : n ?? undefined } : row))} />
                  </div>}
                  {/* Articoli serializzati: inserimento manuale dei codici univoci
                      (in alternativa allo scanner). 1 seriale = 1 pezzo. */}
                  {isSerialized && (
                    <div className="space-y-1.5 border-t pt-1.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] text-muted-foreground">{tr("Seriali / codici univoci ({n})", { n: entry.serialNumbers.length })}</span>
                        {entry.serialNumbers.map((sn) => (
                          <span key={sn} className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-mono">
                            {sn}
                            <button
                              type="button"
                              onClick={() => removeSerial(entry, sn)}
                              aria-label={tr("Rimuovi seriale {sn}", { sn: String(sn ?? "") })}
                              className="text-muted-foreground hover:text-destructive"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                      <div className="flex gap-1">
                        <Input
                          value={serialDraft[entry.clientUuid] ?? ""}
                          onChange={(e) => setSerialDraft((d) => ({ ...d, [entry.clientUuid]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addSerial(entry, serialDraft[entry.clientUuid] ?? "");
                            }
                          }}
                          placeholder={tr("Codice univoco del pezzo + Invio (oppure scansiona)")}
                          className="h-7 text-xs font-mono"
                        />
                        <Button aria-label={tr("Aggiungi")}
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 shrink-0"
                          onClick={() => addSerial(entry, serialDraft[entry.clientUuid] ?? "")}
                          disabled={!(serialDraft[entry.clientUuid] ?? "").trim()}
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
