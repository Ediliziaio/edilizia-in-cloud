import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Truck, Check, User, Loader2 } from "lucide-react";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useCreateDocumento } from "@/hooks/useDocumentiFiscali";
import { useLinkFatturaOrdine } from "@/hooks/billing/useFatturaOrdineLink";
import { useSchedaFiscaleCliente } from "@/hooks/useSchedaFiscaleCliente";
import { SceltaSchedaFiscale } from "@/components/fatturazione/SceltaSchedaFiscale";
import type { ClienteSnapshot } from "@/types/fatturazione";
import { useRigheComposer, type RigaComposerItem } from "@/components/orders/RigheComposer";
import { CAUSALI_TRASPORTO } from "@/lib/ddt/causaliTrasporto";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useMagazzinoAuthorization } from "@/hooks/useMagazzinoAuthorization";
import { useMagazzinoBollaCommessa, useMagazzinoDellaBolla, type MagazzinoDellaBolla } from "@/hooks/warehouse/useMagazzinoBollaCommessa";
import { MagazzinoBollaCommessa } from "@/components/orders/MagazzinoBollaCommessa";
import { componiMagazzino, type SceltaMagazzino } from "@/lib/magazzino/bollaCommessa";

// ── Types ────────────────────────────────────────────────────────

type OrderItemRow = RigaComposerItem;

interface CreaDDTDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderId: string;
  orderCode: string | null;
  orderDescription: string;
  totalAmount: number;
  vatRate: number;
  customerId: string | null;
  customerName: string;
}

// ── Helpers ──────────────────────────────────────────────────────

// ── Component ────────────────────────────────────────────────────

export function CreaDDTDialog({
  open,
  onOpenChange,
  orderId,
  orderCode,
  orderDescription,
  totalAmount,
  vatRate,
  customerId,
  customerName,
}: CreaDDTDialogProps) {
  const t = useT();
  const navigate = useNavigate();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const defaultVat = vatRate > 0 ? vatRate : 22;

  // DDT-specific fields
  const [causaleTrasporto, setCausaleTrasporto] = useState("vendita");
  const [porto, setPorto] = useState("Franco");
  const [aspettoBeni, setAspettoBeni] = useState("");
  const [numeroColli, setNumeroColli] = useState("");
  const [pesoKg, setPesoKg] = useState("");
  const peso = numeroScritto(pesoKg);
  const pesoIlleggibile = Number.isNaN(peso);

  // Magazzino: la scelta di chi crea la bolla; finché non tocca niente vale quella proposta.
  const [sceltaFatta, setSceltaFatta] = useState<SceltaMagazzino | null>(null);
  const [quantita, setQuantita] = useState<Record<string, string>>({});
  const [uscitaScelta, setUscitaScelta] = useState("");
  /** La bolla è creata ma il magazzino non è stato scaricato: si riprova da qui, senza farne un'altra. */
  const [bollaFatta, setBollaFatta] = useState<string | null>(null);

  // Reset fields on open
  const [eraAperta, setEraAperta] = useState(false);
  if (open !== eraAperta) {
    setEraAperta(open);
    if (open) {
      setCausaleTrasporto("vendita");
      setPorto("Franco");
      setAspettoBeni("");
      setNumeroColli("");
      setPesoKg("");
      setSceltaFatta(null);
      setQuantita({});
      setUscitaScelta("");
      setBollaFatta(null);
    }
  }

  // ── Fetch order items ────────────────────────────────────────
  const { data: orderItems = [], isLoading: itemsLoading } = useQuery({
    queryKey: ["order-items-for-ddt", orderId],
    enabled: open && !!orderId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_items")
        .select("id, name, description, quantity, unita_misura, unit_price, vat_rate, discount_percent, position")
        .eq("order_id", orderId)
        .order("position");
      if (error) throw error;
      return (data || []) as OrderItemRow[];
    },
  });

  // ── Fetch matching anagrafica ────────────────────────────────
  // Mai per nome: un omonimo intesterebbe il documento alla persona sbagliata.
  const schedaFiscale = useSchedaFiscaleCliente(companyId, customerId, open);
  const matchedAnagrafica = schedaFiscale.scheda;

  // ── Composizione righe flessibile (articoli selezionabili + righe libere) ──
  const { righe: previewRighe, totals, node: composerNode } = useRigheComposer({
    orderItems, defaultVat, itemsLoading, open, label: t("Righe della bolla"), contratto: totalAmount,
  });
  const totaleLordo = totals.lordo;

  // ── Magazzino ────────────────────────────────────────────────
  const { scarico: puoScaricare } = useMagazzinoAuthorization();
  const magazzino = useMagazzinoBollaCommessa(orderId, companyId, open && puoScaricare);
  const eseguiMagazzino = useMagazzinoDellaBolla(companyId);
  const nellaBolla = new Set(previewRighe.map((r) => r.id));
  const articoli = (magazzino.data?.articoli ?? []).filter((a) => nellaBolla.has(a.id));
  const uscite = magazzino.data?.uscite ?? [];
  // Un'uscita senza bolla è quasi sempre proprio questa merce: collegarla evita di scaricarla due volte.
  const proposta: SceltaMagazzino = uscite.length ? "collega" : articoli.some((a) => a.proposta) ? "scarica" : "niente";
  const scelta: SceltaMagazzino = magazzino.isError ? "niente" : sceltaFatta === "scarica" && !articoli.some((a) => !a.aMatricola) ? "niente" : sceltaFatta ?? proposta;
  const { errori, invio } = componiMagazzino(scelta, articoli, quantita, uscitaScelta || uscite[0]?.id || "");
  const magazzinoFermo = puoScaricare && (magazzino.isLoading || (scelta !== "niente" && !invio));
  const vaiAllaBolla = (id: string) => {
    onOpenChange(false);
    navigate(`/azienda/documenti/${id}?ordine_link=${orderId}`);
  };
  const completaMagazzino = async (documentoId: string, cosa: MagazzinoDellaBolla) => {
    setBollaFatta(documentoId);
    try {
      const fatte = await eseguiMagazzino.mutateAsync({ documentoId, scelta: cosa });
      toast.success(cosa.tipo === "collega" ? t("Uscita {numero} collegata alla bolla", { numero: fatte[0].numero })
        : t("Magazzino scaricato: uscita {numero}", { numero: fatte.map((u) => u.numero).join(", ") }));
      vaiAllaBolla(documentoId);
    } catch { /* l'errore resta nella finestra, con «Riprova» */ }
  };

  // ── Create mutation ──────────────────────────────────────────
  const createMutation = useCreateDocumento();
  const linkMutation = useLinkFatturaOrdine();

  const handleCreaDDT = () => {
    if (schedaFiscale.ferma) return;
    // P2 FIX: blocca creazione DDT vuoto (non conforme normativo).
    if (previewRighe.length === 0) {
      toast.error(t("Impossibile creare una bolla senza righe"), {
        description: t("Aggiungi almeno un articolo alla commessa prima di generare la bolla."),
      });
      return;
    }

    if (pesoIlleggibile) {
      toast.error(t("Peso non leggibile"), { description: t("Scrivi solo il numero dei chili, per esempio 12,5.") });
      return;
    }

    const clienteSnapshot: ClienteSnapshot | undefined = matchedAnagrafica
      ? {
          ragione_sociale: matchedAnagrafica.ragione_sociale || customerName,
          nome: matchedAnagrafica.nome || undefined,
          cognome: matchedAnagrafica.cognome || undefined,
          partita_iva: matchedAnagrafica.partita_iva || undefined,
          codice_fiscale: matchedAnagrafica.codice_fiscale || undefined,
          codice_sdi: matchedAnagrafica.codice_sdi || undefined,
          pec: matchedAnagrafica.pec || undefined,
          indirizzo_via: matchedAnagrafica.indirizzo_via || undefined,
          indirizzo_cap: matchedAnagrafica.indirizzo_cap || undefined,
          indirizzo_comune: matchedAnagrafica.indirizzo_comune || undefined,
          indirizzo_provincia: matchedAnagrafica.indirizzo_provincia || undefined,
          indirizzo_nazione: matchedAnagrafica.indirizzo_nazione || "IT",
          tipo_cliente: (matchedAnagrafica.tipo_cliente as ClienteSnapshot["tipo_cliente"]) || "B2B",
        }
      : undefined;

    const noteDoc = `Bolla per commessa ${orderCode || ""} — ${orderDescription}`.trim();

    createMutation.mutate(
      {
        tipo: "ddt" as const,
        ...(clienteSnapshot && { cliente_snapshot: clienteSnapshot }),
        ...(matchedAnagrafica?.id && { anagrafica_id: matchedAnagrafica.id }),
        righe: previewRighe,
        ordine_id: orderId,
        note_documento: noteDoc,
        // DDT-specific fields
        ddt_causale_trasporto: causaleTrasporto,
        ddt_porto: porto,
        // Lo stesso valore di partenza dell'editor: senza, nel PDF «Trasporto a cura di» restava «—».
        ddt_vettore: { tipo: "mittente" },
        ...(aspettoBeni && { ddt_aspetto_beni: aspettoBeni }),
        ...(numeroColli && { ddt_numero_colli: parseInt(numeroColli, 10) || undefined }),
        ...(peso && { ddt_peso: peso }),
      },
      {
        onSuccess: async (doc) => {
          // P1 FIX: await linkMutation così DDT e link sono creati
          // atomicamente prima di navigare. Se il link fallisce, non
          // chiudiamo il dialog (il DDT esiste, ma è orfano — l'utente
          // deve sapere che deve ripetere l'operazione manualmente dal documento).
          if (companyId) {
            try {
              await linkMutation.mutateAsync({
                fatturaId: doc.id,
                ordineId: orderId,
                importoAssociato: totaleLordo,
                companyId,
              });
            } catch (err) {
              toast.error(t("Bolla creata ma collegamento commessa fallito"), {
                description:
                  err instanceof Error ? err.message : t("Apri il documento e riprova dal dettaglio."),
              });
              // Navighiamo comunque al DDT così l'utente può verificare
              vaiAllaBolla(doc.id);
              return;
            }
          }
          if (invio) await completaMagazzino(doc.id, invio);
          else vaiAllaBolla(doc.id);
        },
      }
    );
  };

  // ── Render ───────────────────────────────────────────────────
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent struttura="scorrevole" className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Truck className="h-5 w-5 text-primary" />
            {t("Crea bolla da commessa {codice}", { codice: orderCode ?? "" })}
          </DialogTitle>
          <DialogDescription>
            {t("Documento di Trasporto. Scegli quali articoli inserire (o nessuno) e aggiungi righe descrittive libere. Potrai modificarlo nell'editor prima di emetterlo.")}
          </DialogDescription>
        </DialogHeader>

        {/* ── Client banner ───────────────────────────────── */}
        <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50 border">
          <User className="h-4 w-4 text-muted-foreground shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate">{customerName}</p>
            <SceltaSchedaFiscale stato={schedaFiscale} />
            {matchedAnagrafica ? (
              <div className="flex items-center gap-1.5 mt-0.5">
                <Check className="h-3 w-3 text-green-600" />
                <span className="text-xs text-green-700">
                  {t("Anagrafica trovata")}
                  {matchedAnagrafica.partita_iva && ` · P.IVA ${matchedAnagrafica.partita_iva}`}
                </span>
              </div>
            ) : !schedaFiscale.ferma && (
              <span className="text-xs text-orange-800">
                {t("Anagrafica non trovata — potrai selezionarla nell'editor")}
              </span>
            )}
          </div>
        </div>

        <Separator />

        {/* ── DDT Transport fields ───────────────────────── */}
        <div className="space-y-3">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            {t("Dati trasporto")}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Causale trasporto</Label>
              <Select value={causaleTrasporto} onValueChange={setCausaleTrasporto}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CAUSALI_TRASPORTO.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Porto</Label>
              <Select value={porto} onValueChange={setPorto}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Franco">Franco (mittente)</SelectItem>
                  <SelectItem value="Assegnato">Assegnato (destinatario)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Aspetto beni</Label>
              <Input
                className="h-8 text-xs"
                placeholder="es. Cartoni, Bancali..."
                value={aspettoBeni}
                onChange={(e) => setAspettoBeni(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label className="text-xs">N. colli</Label>
                <Input
                  className="h-8 text-xs"
                  type="number"
                  placeholder="0"
                  value={numeroColli}
                  onChange={(e) => setNumeroColli(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Peso (kg)</Label>
                <Input
                  className="h-8 text-xs"
                  type="text"
                  inputMode="decimal"
                  placeholder="0"
                  value={pesoKg}
                  onChange={(e) => setPesoKg(e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>

        <Separator />

        {/* ── Composizione righe (articoli selezionabili + righe libere) ── */}
        <fieldset disabled={!!bollaFatta} className="min-w-0 disabled:opacity-60">{composerNode}</fieldset>

        <Separator />

        {magazzino.isError ? (
          <p role="alert" className="text-sm">{t("Non riesco a leggere il magazzino: la bolla nasce senza scaricarlo.")} <Button type="button" size="sm" variant="outline" onClick={() => void magazzino.refetch()}>{t("Riprova")}</Button></p>
        ) : magazzino.isLoading ? <p className="text-sm text-muted-foreground">{t("Caricamento…")}</p> : (
          <MagazzinoBollaCommessa scelta={scelta} onScelta={setSceltaFatta} articoli={articoli} uscite={uscite}
            uscitaId={uscitaScelta || uscite[0]?.id || ""} onUscita={setUscitaScelta} quantita={quantita}
            onQuantita={(id, testo) => setQuantita((q) => ({ ...q, [id]: testo }))} errori={errori}
            bloccato={createMutation.isPending || eseguiMagazzino.isPending} puoScaricare={puoScaricare} />
        )}
        {bollaFatta && eseguiMagazzino.isError && (
          <p role="alert" className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive">
            {t("La bolla è creata, ma il magazzino non è stato aggiornato.")} {messaggioErrore(eseguiMagazzino.error)}
          </p>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          {bollaFatta ? (
            <>
              <Button variant="outline" disabled={eseguiMagazzino.isPending} onClick={() => vaiAllaBolla(bollaFatta)}>{t("Apri bolla")}</Button>
              <Button disabled={!invio || eseguiMagazzino.isPending} onClick={() => invio && void completaMagazzino(bollaFatta, invio)}>
                {eseguiMagazzino.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{t("Riprova")}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {t("Annulla")}
              </Button>
              <Button
                onClick={handleCreaDDT}
                disabled={createMutation.isPending || eseguiMagazzino.isPending || schedaFiscale.ferma || previewRighe.length === 0 || magazzinoFermo}
              >
                {createMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Truck className="h-4 w-4" />
                )}
                {createMutation.isPending
                  ? t("Creazione in corso...")
                  : invio?.tipo === "scarica" ? t("Crea bolla e scarica") : t("Crea bolla")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
