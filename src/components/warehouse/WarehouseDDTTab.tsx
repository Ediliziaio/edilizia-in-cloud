import { useState, type ReactNode } from "react";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { BolleInBloccoDialog } from "@/components/ddt/BolleInBloccoDialog";
import { usePermissions } from "@/hooks/usePermissions";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  Table, TableBody, TableCell, TableHeader, TableRow,
} from "@/components/ui/table";
import { FileText, AlertTriangle, RefreshCw, Download, Loader2 , Files } from "lucide-react";
import { format } from "date-fns";
import { useDocumentiFiscali } from "@/hooks/useDocumentiFiscali";
import { useShipmentDDTPDF } from "@/hooks/useShipmentDDTPDF";
import { useBillingMode } from "@/contexts/BillingModeContext";
import { formatCurrency } from "@/lib/formatters";

import { useIsMobile } from "@/hooks/use-mobile";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import {riepilogoQuantitaDDT, type DocumentoQuantitaDDT} from "@/lib/ddt/riepilogoConsegne";
import { DDTStatusBadge, metaStatoDDT } from "@/components/ddt/DDTStatusBadge";
import { useArrivoBolle } from "@/hooks/useStatoConfermaBolle";
import type { DDTStato } from "@/hooks/useDDTRicezione";
import { valoreUscita } from "@/hooks/warehouse/useWarehouseUscita";

interface Props {
  /** id magazzino selezionato in UI; null = tutti i magazzini visibili via RLS. */
  warehouseFilter: string | null;
  onRegisterArrival?: () => void;
  /** Pulsanti della pagina, in testata. */
  comandi?: ReactNode;
  nuovo?: ReactNode;
  /** Bolle in arrivo | Uscite, a destra nella barra. */
  sottoViste?: ReactNode;
}

interface DDTRow extends DocumentoQuantitaDDT {
  id: string;
  numero_ddt: string;
  data_ricezione: string;
  stato: DDTStato;
  quantita_ricevuta: number | null;
  warehouse_id: string | null;
  purchase_order_id: string;
  note: string | null;
  warehouse: { name: string } | null;
  purchase_order: { oda_number: string | null; supplier_id: string | null } | null;
}

/** 26/11/2026: stati a colori tenui, come nel resto dell'app (prima «ricevuto» era un blu pieno). */
const STATO_COLORE: Record<string, string> = {
  emessa: "border-emerald-200 bg-emerald-50 text-emerald-700",
  bozza: "border-slate-200 bg-slate-50 text-slate-600",
  annullata: "border-red-200 bg-red-50 text-red-700",
};
const BADGE_STATO = "px-1.5 py-0 text-[11px] font-medium capitalize";
const RIGA = "[&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5 [&>td]:text-sm";

/** Stato → variante badge per i DDT in uscita (documenti_fiscali). */
const STATO_USCITA_BADGE: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
  emessa: "default",
  bozza: "outline",
  annullata: "destructive",
};

function fmtDate(d: string | null | undefined) {
  if (!d) return "—";
  const parsed = new Date(d);
  return isNaN(parsed.getTime()) ? "—" : format(parsed, "dd MMM yyyy", { locale: dateFnsCampo() });
}

/**
 * Tab "DDT" dentro la pagina Warehouse.tsx, con due sezioni a tabella:
 *  - In entrata: DDT di ricezione (ddt_ricezione, da ordini di acquisto).
 *  - In uscita:  DDT emessi verso cantiere/cliente (documenti_fiscali tipo='ddt',
 *                generati da "Spedisci a cantiere" / Uscita merce).
 *
 * RLS applica già i filtri di visibilità. Il filtro `warehouseFilter` è solo UI
 * e si applica ai soli DDT in entrata (i DDT in uscita non sono legati a un
 * magazzino nella tabella documenti_fiscali).
 *
 * "Apri" usa la navigazione SPA (useNavigate) per evitare reload completi:
 *  - entrata → ordine di acquisto collegato
 *  - uscita  → editor documento (/azienda/documenti/:id), stessa rotta usata
 *              dal flusso "Spedisci a cantiere" alla generazione del DDT.
 */
export function WarehouseDDTTab({ warehouseFilter, onRegisterArrival, comandi, nuovo, sottoViste }: Props) {
  const t = useT();
  const [sezione, setSezione] = useState<"entrata" | "uscita">("entrata");
  const isMobile = useIsMobile();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permessi = usePermissions();
  const [caricaPiu, setCaricaPiu] = useState(false);
  const navigate = useNavigate();
  // DDT in uscita: il PDF si genera dal record documenti_fiscali e funziona in
  // QUALSIASI modalità fatturazione (l'editor /azienda/documenti/:id è invece
  // riservato alla modalità "native" — su aziende "external" redirige).
  const { generate: generateDDT, isGenerating } = useShipmentDDTPDF();
  const { isNative } = useBillingMode();

  // ── DDT in entrata (ricezione) ──────────────────────────────────────────
  const {
    data: ddts = [],
    isLoading,
    error,
    refetch,
    isRefetching,
  } = useQuery<DDTRow[]>({
    queryKey: ["ddt-ricezione", companyId, warehouseFilter],
    enabled: !!companyId,
    staleTime: 60 * 1000,
    queryFn: async () => {
      let q = supabase
        .from("ddt_ricezione")
        .select(`
          id, numero_ddt, data_ricezione, stato, quantita_ricevuta,
          warehouse_id, purchase_order_id, note, ricezione_esplicita,
          righe_quantita:ddt_righe(quantita,unita_misura),
          consegne:ddt_consegne(tipo,quantita,unita_misura,destinazione,warehouses(name)),
          warehouse:warehouses (name),
          purchase_order:purchase_orders (oda_number, supplier_id)
        `)
        .eq("company_id", companyId!)
        .order("data_ricezione", { ascending: false })
        .order("created_at", { ascending: false });

      if (warehouseFilter) {
        q = q.eq("warehouse_id", warehouseFilter);
      }

      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as unknown as DDTRow[];
    },
  });

  // In testata resta «atteso» anche a merce confermata: lo stato si dice come nell'elenco delle bolle.
  const arrivoBolle = useArrivoBolle();
  const arrivoDi = (d: DDTRow) => arrivoBolle.arrivoDi(d.id, !!d.consegne?.length);

  // ── DDT in uscita (emessi) ──────────────────────────────────────────────
  const {
    data: usciteData,
    isLoading: isLoadingUscite,
    error: errorUscite,
    refetch: refetchUscite,
    isRefetching: isRefetchingUscite,
  } = useDocumentiFiscali({ tipo: "ddt", perPage: 100 });
  const uscite = usciteData?.documenti ?? [];
  // La commessa è quella collegata al documento: «codice commessa/convenzione» serve solo alla PA e qui è vuoto.
  const idCommesse = [...new Set(uscite.map((d) => d.ordine_id).filter((id): id is string => !!id))].sort();
  const commesse = useQuery({
    queryKey: ["warehouse-ddt-commesse", companyId, idCommesse],
    enabled: !!companyId && idCommesse.length > 0,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.from("orders").select("id, order_code, description")
        .eq("company_id", companyId!).in("id", idCommesse);
      if (error) throw error;
      return data ?? [];
    },
  });
  const commessaDi = (id: string | undefined) => {
    const o = commesse.data?.find((c) => c.id === id);
    return o?.order_code || o?.description || null;
  };
  // Le righe di un DDT di magazzino portano il costo d'acquisto: lo vede chi vede i costi o le fatture.
  const vedeValore = permessi.canViewCosts || permessi.canViewBilling;
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026).
  const entrata = useTabellaAScelta<DDTRow>("magazzino_ddt_entrata", [
    { chiave: "numero", titolo: t("N° bolla"), valore: (d) => d.numero_ddt, prima: true },
    { chiave: "stato", titolo: t("Stato"), valore: (d) => metaStatoDDT(d.stato, arrivoDi(d)).label },
    { chiave: "data", titolo: t("Data"), valore: (d) => d.data_ricezione },
    { chiave: "oda", titolo: "ODA", valore: (d) => d.purchase_order?.oda_number },
    { chiave: "magazzino", titolo: t("Magazzino"), valore: (d) => d.warehouse?.name },
    { chiave: "qta", titolo: t("Qtà"), destra: true },
    { chiave: "azioni", titolo: t("Azioni"), ultima: true, destra: true },
  ]);
  type Uscita = (typeof uscite)[number];
  const uscita = useTabellaAScelta<Uscita>("magazzino_ddt_uscita", [
    { chiave: "numero", titolo: t("N° bolla"), valore: (d) => d.numero, prima: true },
    { chiave: "stato", titolo: t("Stato"), valore: (d) => d.stato },
    { chiave: "data", titolo: t("Data"), valore: (d) => d.data_emissione },
    { chiave: "destinatario", titolo: t("Destinatario"), valore: (d) => d.cliente_snapshot?.ragione_sociale },
    { chiave: "commessa", titolo: t("Commessa"), valore: (d) => commessaDi(d.ordine_id) },
    // Il DDT nato da un'uscita ha le righe ma non i totali: il valore si somma dalle righe, IVA esclusa.
    ...(vedeValore ? [{ chiave: "totale", titolo: t("Valore merce"), destra: true, valore: (d: Uscita) => valoreUscita(d.righe) }] : []),
    { chiave: "azioni", titolo: t("Azioni"), ultima: true, destra: true },
  ]);

  return (
    <Tabs value={sezione} className="space-y-3">
      <ComandiPagina
        azioni={<>
          {!permessi.solaLettura && <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden max-lg:w-8 max-lg:px-0")} title={t("Carica più bolle")} onClick={() => setCaricaPiu(true)}><Files aria-hidden="true" className="lg:hidden" /><span className="max-lg:sr-only">{t("Carica più bolle")}</span></Button>}
          {comandi}
        </>}
        nuovo={nuovo}
      />
      <BarraElenco label={t("Bolle in arrivo")} destra={<><SceltaColonne colonne={(sezione === "entrata" ? entrata : uscita).scelta} compatto />{sottoViste}</>}>
        <VisteElenco comeSchede label={t("Bolle in arrivo")} valore={sezione} onCambia={setSezione} viste={[
          { id: "entrata", nome: ddts.length > 0 ? `${t("In entrata")} (${ddts.length})` : t("In entrata") },
          { id: "uscita", nome: uscite.length > 0 ? `${t("Bolle emesse")} (${uscite.length})` : t("Bolle emesse") },
        ]} />
      </BarraElenco>

      {/* ───────────────── In entrata ───────────────── */}
      <TabsContent value="entrata" className="mt-0">
        {caricaPiu && <BolleInBloccoDialog open onOpenChange={setCaricaPiu} destinazione="magazzino" warehouseId={warehouseFilter} />}
        {isLoading ? (
          <p className="text-muted-foreground text-center py-8" role="status" aria-live="polite">
            {t("Caricamento bolle…")}
          </p>
        ) : error ? (
          <Card>
            <CardContent className="py-10 flex flex-col items-center gap-3 text-center" role="alert" aria-live="assertive">
              <AlertTriangle className="h-10 w-10 text-destructive/70" aria-hidden="true" />
              <p className="text-sm text-destructive">{t("Errore nel caricamento delle bolle. Riprova tra qualche secondo.")}</p>
              <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isRefetching}>
                <RefreshCw className={`h-4 w-4 ${isRefetching ? "animate-spin" : ""}`} aria-hidden="true" />
                {t("Riprova")}
              </Button>
            </CardContent>
          </Card>
        ) : ddts.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center space-y-2">
              <FileText className="h-12 w-12 mx-auto text-muted-foreground/40" aria-hidden="true" />
              <p className="text-muted-foreground">{t("Nessuna bolla di ricezione registrata.")}</p>
              <p className="text-xs text-muted-foreground">
                {t("Le bolle in entrata compaiono qui quando ricevi merce su un ordine di acquisto.")}
              </p>
              {onRegisterArrival && (
                <Button className="mt-3" onClick={onRegisterArrival}>
                  {t("Registra arrivo merce")}
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {entrata.teste("h-9 px-3 align-middle text-xs font-medium text-muted-foreground")}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entrata.ordina(ddts).map((d) => {
                    const qta = riepilogoQuantitaDDT(d);
                    // Clic sulla riga = la bolla (righe, verifica, collegamenti); l'ordine resta su «Apri ODA».
                    return (
                      <TableRow key={d.id} className={cn(RIGA, "cursor-pointer")}
                        onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a")) navigate(`/azienda/ddt/${d.id}`); }}>
                        {entrata.celle({
                          numero: (
                        <TableCell className="max-w-[360px] overflow-hidden text-ellipsis whitespace-nowrap">
                          <span className="font-medium">{d.numero_ddt}</span>
                          {d.note && (
                            <span className="ml-2 text-xs text-muted-foreground" title={d.note}>{d.note}</span>
                          )}
                        </TableCell>
                          ),
                          stato: (
                        <TableCell>
                          <DDTStatusBadge stato={d.stato} arrivo={arrivoDi(d)} size="sm" />
                        </TableCell>
                          ),
                          data: (
                        <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                          {fmtDate(d.data_ricezione)}
                        </TableCell>
                          ),
                          oda: (
                        <TableCell className="text-sm">{d.purchase_order?.oda_number ?? "—"}</TableCell>
                          ),
                          magazzino: (
                        <TableCell className="text-sm text-muted-foreground">{d.warehouse?.name ?? "—"}</TableCell>
                          ),
                          qta: (
                        <TableCell className="whitespace-nowrap text-right text-sm tabular-nums">{qta === "0" ? "—" : qta}</TableCell>
                          ),
                          azioni: (
                        <TableCell className="text-right">
                          {/* Solo se c'è un ordine: senza, il bottone portava a una pagina vuota. */}
                          {d.purchase_order_id ? <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => navigate(`/azienda/ordini-acquisto/${d.purchase_order_id}`)}
                            aria-label={t("Apri ordine di acquisto collegato alla bolla {numero_ddt}", { numero_ddt: String(d.numero_ddt ?? "") })}
                          >
                            {t("Apri ODA")}
                          </Button> : <span className="text-xs text-muted-foreground">—</span>}
                        </TableCell>
                          ),
                        })}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}
      </TabsContent>

      {/* ───────────────── In uscita ───────────────── */}
      <TabsContent value="uscita" className="mt-0">
        {isLoadingUscite ? (
          <p className="text-muted-foreground text-center py-8" role="status" aria-live="polite">
            {t("Caricamento bolle…")}
          </p>
        ) : errorUscite ? (
          <Card>
            <CardContent className="py-10 flex flex-col items-center gap-3 text-center" role="alert" aria-live="assertive">
              <AlertTriangle className="h-10 w-10 text-destructive/70" aria-hidden="true" />
              <p className="text-sm text-destructive">{t("Errore nel caricamento delle bolle in uscita. Riprova tra qualche secondo.")}</p>
              <Button variant="outline" size="sm" onClick={() => refetchUscite()} disabled={isRefetchingUscite}>
                <RefreshCw className={`h-4 w-4 ${isRefetchingUscite ? "animate-spin" : ""}`} aria-hidden="true" />
                {t("Riprova")}
              </Button>
            </CardContent>
          </Card>
        ) : uscite.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center space-y-2">
              <FileText className="h-12 w-12 mx-auto text-muted-foreground/40" aria-hidden="true" />
              <p className="text-muted-foreground">{t("Nessuna bolla in uscita.")}</p>
              <p className="text-xs text-muted-foreground">
                {t("Le bolle in uscita si generano da “Spedisci a cantiere” / Uscita merce: lo scarico crea la bolla in bozza con le righe scansionate.")}
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {uscita.teste("h-9 px-3 align-middle text-xs font-medium text-muted-foreground")}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {uscita.ordina(uscite).map((d) => (
                    <TableRow key={d.id} className={RIGA}>
                      {uscita.celle({
                        numero: (
                      <TableCell className="max-w-[360px] overflow-hidden text-ellipsis whitespace-nowrap">
                        <span className="font-medium">{d.numero}</span>
                        {d.note_documento && (
                          <span className="ml-2 text-xs text-muted-foreground" title={d.note_documento}>{d.note_documento}</span>
                        )}
                      </TableCell>
                        ),
                        stato: (
                      <TableCell>
                        <Badge variant={STATO_USCITA_BADGE[d.stato] ?? "outline"} className={cn(BADGE_STATO, STATO_COLORE[d.stato])}>{d.stato}</Badge>
                      </TableCell>
                        ),
                        data: (
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {fmtDate(d.data_emissione)}
                      </TableCell>
                        ),
                        destinatario: (
                      <TableCell className="text-sm">{d.cliente_snapshot?.ragione_sociale ?? "—"}</TableCell>
                        ),
                        commessa: (
                      <TableCell className="text-sm">
                        {!d.ordine_id ? <span className="text-muted-foreground">—</span> : (
                          <Link to={`/azienda/ordini/${d.ordine_id}`} className="underline-offset-2 hover:underline">
                            {commessaDi(d.ordine_id) ?? (commesse.isLoading ? "…" : t("Commessa collegata"))}
                          </Link>
                        )}
                      </TableCell>
                        ),
                        totale: (
                      <TableCell className="text-right tabular-nums">{valoreUscita(d.righe) > 0 ? formatCurrency(valoreUscita(d.righe)) : "—"}</TableCell>
                        ),
                        azioni: (
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {/* Niente export su telefono. */}
                          {!isMobile && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              onClick={() => generateDDT(d.id)}
                              disabled={isGenerating}
                              aria-label={t("Scarica PDF della bolla {numero}", { numero: String(d.numero ?? "") })}
                            >
                              {isGenerating ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Download className="h-3.5 w-3.5" />
                              )}
                              <span className="hidden sm:inline">{t("Scarica bolla")}</span>
                            </Button>
                          )}
                          {isNative && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => navigate(`/azienda/documenti/${d.id}`)}
                              aria-label={t("Apri bolla {numero} nell'editor", { numero: String(d.numero ?? "") })}
                            >
                              {t("Apri")}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                        ),
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}
      </TabsContent>
    </Tabs>
  );
}

export default WarehouseDDTTab;
