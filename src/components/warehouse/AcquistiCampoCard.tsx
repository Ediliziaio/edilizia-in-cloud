import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * Merce presa in negozio dagli operai (ufficio).
 *
 * L'operaio fotografa bolla o scontrino e dice come ha preso la merce; qui l'ufficio verifica:
 *   · «Registra» crea UN costo diretto sulla commessa (e, se l'ha pagata l'operaio, il rimborso
 *     nello scadenzario) — oppure, per un ritiro d'ordine, collega l'ordine d'acquisto e NON crea
 *     costi: il costo è già nell'ordine, farne un altro lo conterebbe due volte;
 *   · «Rifiuta» avvisa l'operaio col motivo;
 *   · «Segna rimborsato» chiude il rimborso a chi ha pagato di tasca.
 * Senza niente da verificare la scheda non compare.
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Banknote, Building2, Calendar, Check, FileImage, Loader2, ShoppingBag, User, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MODALITA, euro, numeroDocumento, type ModalitaAcquisto, type RigaAcquisto, type StatoAcquisto, type StatoRimborso } from "@/lib/campo/acquisti";
import { messaggioErrore } from "@/lib/campo/messaggioErrore";
import { ODA_STATUS_LABELS } from "@/lib/odaStatus";
import { refreshCampoAcquistoQueries } from "@/lib/orders/refreshCommessaCampoQueries";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface AcquistoUfficio {
  id: string;
  created_at: string;
  order_id: string | null;
  modalita: ModalitaAcquisto;
  fornitore: string | null;
  numero_documento: string | null;
  totale: number | null;
  righe: RigaAcquisto[] | null;
  foto_path: string | null;
  purchase_order_id: string | null;
  stato: StatoAcquisto;
  rimborso_stato: StatoRimborso;
  note: string | null;
  operaio: { first_name: string | null; last_name: string | null } | null;
  /** Chi l'ha mandata su WhatsApp senza account nell'app: è in anagrafica dipendenti. */
  dipendente?: { first_name: string | null; last_name: string | null } | null;
  fonte?: "app" | "whatsapp" | null;
  order: { order_code: string | null } | null;
}
interface OdaAperto { id: string; oda_number: string | null; status: string; suppliers: { name: string | null } | null }

type RpcFn = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
type AzioneAcquisto = { id: string; azione: "registra" | "rifiuta" | "rimborsato"; totale?: number | null; ordineAcquisto?: string | null; motivo?: string };
const NESSUN_ORDINE = "__nessuno__";

/** Senza `orderId`: tutta la merce da verificare (Magazzino). Con `orderId`: solo quella della commessa. */
export function AcquistiCampoCard({ orderId }: { orderId?: string } = {}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const qc = useQueryClient();
  const companyId = effectiveCompany?.id ?? null;
  const [aperto, setAperto] = useState<string | null>(null);
  // Le bolle le registra chi può modificare le commesse (lo stesso controllo del database).
  const puoDecidere = !!usePermissions().canEditOrders;

  const { data: elenco, isLoading, isError, refetch } = useQuery({
    queryKey: ["acquisti-campo-ufficio", companyId, orderId ?? null, "dettaglio"],
    enabled: !!companyId && puoDecidere,
    staleTime: 15_000,
    queryFn: async () => {
      const leggi = (soloConteggio: boolean) => {
        const campi = soloConteggio ? "id" : "id, created_at, order_id, modalita, fornitore, numero_documento, totale, righe, foto_path, purchase_order_id, stato, rimborso_stato, note, fonte, operaio:profiles!campo_acquisti_user_id_fkey(first_name, last_name), dipendente:employees!campo_acquisti_employee_id_fkey(first_name, last_name), order:orders(order_code)";
        let query = supabase.from("campo_acquisti" as never)
          .select(campi as never, soloConteggio ? { head: true, count: "exact" } : {})
          .eq("company_id" as never, companyId as never)
          .or("stato.eq.da_verificare,and(stato.eq.registrato,rimborso_stato.eq.da_rimborsare)" as never);
        if (orderId) query = query.eq("order_id" as never, orderId as never);
        return query.order("created_at" as never, { ascending: true });
      };
      const { data, error } = await leggi(false);
      if (error?.code === "PGRST200") {
        // Relazione mancante. Stesso perimetro e stessi permessi, nessuna riga su cui agire.
        const totale = await leggi(true);
        if (totale.error || totale.count == null) throw totale.error ?? error;
        return { righe: [] as AcquistoUfficio[], sospesi: totale.count };
      }
      if (error) throw error;
      return { righe: (data ?? []) as unknown as AcquistoUfficio[], sospesi: null };
    },
  });
  const acquisti = isError ? [] : elenco?.righe ?? [];
  const sospesi = isError ? null : elenco?.sospesi;
  const daVerificare = acquisti.filter(a => a.stato === "da_verificare");
  const daRimborsare = acquisti.filter(a => a.stato === "registrato" && a.rimborso_stato === "da_rimborsare");

  const azione = useMutation({
    onMutate: (v: AzioneAcquisto) => ({ companyId, orderId: acquisti.find(a => a.id === v.id)?.order_id }),
    mutationFn: async (v: AzioneAcquisto) => {
      const rpc = supabase.rpc.bind(supabase) as unknown as RpcFn;
      const { data, error } = await rpc("campo_acquisto_verifica", {
        p_id: v.id,
        p_azione: v.azione,
        p_totale: v.totale ?? null,
        p_purchase_order_id: v.ordineAcquisto ?? null,
        p_motivo: v.motivo ?? null,
      });
      if (error) throw error;
      if (!data || typeof data !== "object" || !("ok" in data) || data.ok !== true) throw new Error("La registrazione non è stata confermata. Aggiorna l’elenco prima di riprovare.");
      return data as { messaggio?: string } | null;
    },
    onSuccess: (data, v, context) => {
      void refreshCampoAcquistoQueries(qc, context?.orderId, context?.companyId);
      setAperto(null);
      toast.success(v.azione === "registra" ? t("Registrata") : v.azione === "rifiuta" ? t("Rifiutata: l’operaio è avvisato") : t("Rimborso segnato"), {
        description: v.azione === "registra" ? data?.messaggio : undefined,
      });
    },
    onError: (e: unknown) => toast.error(t("Operazione non riuscita"), { description: messaggioErrore(e, "Riprova.") }),
  });

  if (!puoDecidere || (!isLoading && !isError && !sospesi && acquisti.length === 0)) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ShoppingBag className="h-5 w-5 text-orange-600" aria-hidden="true" />
          {orderId ? t("Bolle e merce presa") : t("Merce presa in negozio")}
          {!isError && !isLoading && <Badge className="bg-orange-100 text-orange-700">{sospesi ?? acquisti.length}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {sospesi != null && <p role="alert">
          {t("Acquisti in attesa di verifica o rimborso")} ({sospesi}). {t("Ricarica i dettagli prima di procedere.")}{" "}
          <button type="button" className="underline" onClick={() => void refetch()}>{t("Riprova")}</button>
        </p>}
        {isError && <p role="alert" className="text-sm text-destructive">{t("Non riesco a caricare la merce da verificare.")} <button type="button" className="underline" onClick={() => void refetch()}>{t("Riprova")}</button></p>}
        {isLoading ? (
          <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <>
            {daVerificare.length > 0 && (
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Da verificare")}</p>
                {daVerificare.map(a => (
                  <Verifica key={a.id} a={a} aperto={aperto === a.id} onApri={() => setAperto(aperto === a.id ? null : a.id)}
                    occupato={azione.isPending && azione.variables?.id === a.id}
                    onRegistra={(totale, ordine) => azione.mutate({ id: a.id, azione: "registra", totale, ordineAcquisto: ordine })}
                    onRifiuta={motivo => azione.mutate({ id: a.id, azione: "rifiuta", motivo })} />
                ))}
              </div>
            )}
            {daRimborsare.length > 0 && (
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Da rimborsare agli operai")}</p>
                {daRimborsare.map(a => (
                  <div key={a.id} className="rounded-xl border p-3">
                    <Testa a={a} />
                    <Button size="sm" className="mt-3 w-full gap-1.5" disabled={azione.isPending && azione.variables?.id === a.id}
                      onClick={() => azione.mutate({ id: a.id, azione: "rimborsato" })}>
                      <Banknote className="h-4 w-4" aria-hidden="true" />{t("Segna rimborsato · {totale}", { totale: euro(a.totale) })}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function nomeOperaio(a: AcquistoUfficio) {
  const nome = (p: AcquistoUfficio["operaio"] | undefined) => [p?.first_name, p?.last_name].filter(Boolean).join(" ");
  return nome(a.operaio) || nome(a.dipendente) || "Operaio";
}

function Testa({ a }: { a: AcquistoUfficio }) {
  const t = useT();
  const modalita = MODALITA.find(m => m.key === a.modalita)?.titolo ?? a.modalita;
  const [apertura, setApertura] = useState(false);
  const [documento, setDocumento] = useState<string | null>(null);
  const vediFoto = async () => {
    if (!a.foto_path || apertura) return;
    setApertura(true);
    try {
      const { data, error } = await supabase.storage.from("campo-rapportini").createSignedUrl(a.foto_path, 600);
      if (error || !data?.signedUrl) throw error ?? new Error("Documento non disponibile");
      // Anteprima dentro l'app: i browser mobili bloccano window.open dopo una richiesta asincrona.
      setDocumento(data.signedUrl);
    } catch {
      toast.error(t("Non riesco ad aprire la foto."));
    } finally { setApertura(false); }
  };
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-sm font-semibold">{a.fornitore || t("Negozio")}{a.numero_documento ? ` · n. ${a.numero_documento}` : ""}</p>
        <span className="shrink-0 text-sm font-bold tabular-nums">{euro(a.totale)}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><User className="h-3 w-3" aria-hidden="true" />{nomeOperaio(a)}{a.fonte === "whatsapp" ? ` ${t("· da WhatsApp")}` : ""}</span>
        <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" aria-hidden="true" />{format(new Date(a.created_at), "d MMM HH:mm", { locale: dateFnsCampo() })}</span>
        {a.order?.order_code && <span className="inline-flex items-center gap-1"><Building2 className="h-3 w-3" aria-hidden="true" />{a.order.order_code}</span>}
        <Badge variant="outline" className="text-[11px]">{modalita}</Badge>
      </div>
      {(a.righe ?? []).length > 0 && (
        <ul className="mt-2 space-y-0.5 text-sm">
          {(a.righe ?? []).slice(0, 6).map((r, i) => (
            <li key={i} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate">{r.descrizione}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">× {r.quantita}{r.unita ? ` ${r.unita}` : ""}</span>
            </li>
          ))}
          {(a.righe ?? []).length > 6 && <li className="text-xs text-muted-foreground">{t("+ {n} altri prodotti", { n: (a.righe ?? []).length - 6 })}</li>}
        </ul>
      )}
      {a.note && <p className="mt-1 text-xs text-muted-foreground">{t("Nota: {note}", { note: String(a.note ?? "") })}</p>}
      {a.foto_path && (
        <button type="button" onClick={() => void vediFoto()} disabled={apertura} className="mt-2 inline-flex min-h-9 items-center gap-1.5 text-xs text-primary underline">
          {apertura ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <FileImage className="h-3 w-3" aria-hidden="true" />}{t("Vedi il documento")}
        </button>
      )}
      <Dialog open={!!documento} onOpenChange={open => { if (!open) setDocumento(null); }}>
        <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto">
          <DialogHeader><DialogTitle>{t("Documento · {fornitore}", { fornitore: a.fornitore || t("Negozio") })}{a.numero_documento ? ` · ${a.numero_documento}` : ""}</DialogTitle></DialogHeader>
          {documento && <>
            <img src={documento} alt={t("Bolla o ricevuta allegata")} className="h-auto w-full rounded-lg" />
            <a href={documento} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm text-primary underline">{t("Apri documento a dimensione intera")}</a>
          </>}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Verifica({ a, aperto, onApri, occupato, onRegistra, onRifiuta }: {
  a: AcquistoUfficio; aperto: boolean; onApri: () => void; occupato: boolean;
  onRegistra: (totale: number | null, ordineAcquisto: string | null) => void;
  onRifiuta: (motivo: string) => void;
}) {
  const t = useT();
  const [totale, setTotale] = useState(a.totale != null ? String(a.totale).replace(".", ",") : "");
  const [ordine, setOrdine] = useState(a.purchase_order_id ?? NESSUN_ORDINE);
  const [rifiuto, setRifiuto] = useState(false);
  const [motivo, setMotivo] = useState("");

  const { data: ordini = [], isLoading: caricoOrdini, isError: erroreOrdini, refetch: ricaricaOrdini } = useQuery({
    queryKey: ["acquisti-campo-oda-aperti", a.order_id],
    enabled: aperto && a.modalita === "ritiro_ordine" && !!a.order_id,
    queryFn: async (): Promise<OdaAperto[]> => {
      const { data, error } = await supabase
        .from("purchase_orders")
        .select("id, oda_number, status, suppliers(name)")
        .eq("order_id", a.order_id as string)
        .in("status", ["inviato", "confermato", "parziale"]);
      if (error) throw error;
      return (data ?? []) as unknown as OdaAperto[];
    },
  });
  const importo = useMemo(() => numeroDocumento(totale), [totale]);
  const collegaOrdine = a.modalita === "ritiro_ordine" && ordine !== NESSUN_ORDINE;
  const ordiniPronti = a.modalita !== "ritiro_ordine" || (!caricoOrdini && !erroreOrdini);
  const ordineValido = !collegaOrdine || ordini.some(o => o.id === ordine) || ordine === a.purchase_order_id;
  const totaleValido = collegaOrdine || (importo != null && importo > 0 && importo <= 1000000);

  return (
    <div className="rounded-xl border p-3">
      <Testa a={a} />
      {!aperto ? (
        <Button size="sm" variant="outline" className="mt-3 w-full" onClick={onApri}>{t("Verifica")}</Button>
      ) : (
        <div className="mt-3 space-y-3 border-t pt-3">
          {a.modalita === "ritiro_ordine" && (
            <div className="space-y-1">
              <label htmlFor={`oda-${a.id}`} className="text-xs font-semibold">{t("A quale ordine d’acquisto corrisponde?")}</label>
              <UniformSelect id={`oda-${a.id}`} value={ordine} onChange={e => setOrdine(e.target.value)} className="h-10 w-full rounded-lg border bg-background px-2 text-sm">
                {!a.purchase_order_id && <option value={NESSUN_ORDINE}>{t("Nessuno: registra come costo diretto")}</option>}
                {ordini.map(o => <option key={o.id} value={o.id}>{o.oda_number ?? t("Ordine")} · {o.suppliers?.name ?? t("Fornitore")} · {ODA_STATUS_LABELS[o.status] ?? o.status}</option>)}
                {a.purchase_order_id && !ordini.some(o => o.id === a.purchase_order_id) && <option value={a.purchase_order_id}>{t("Ordine proposto")}</option>}
              </UniformSelect>
              {caricoOrdini && <p role="status" className="text-xs">{t("Carico gli ordini del cantiere…")}</p>}
              {erroreOrdini && <p role="alert" className="text-xs text-destructive">{t("Non riesco a leggere gli ordini: non registro un costo diretto per errore.")} <button type="button" className="underline" onClick={() => void ricaricaOrdini()}>{t("Riprova")}</button></p>}
              {collegaOrdine && <p className="text-xs text-muted-foreground">{t("Il costo è già nell’ordine: non si crea un costo nuovo. La merce si carica dall’arrivo merce dell’ordine.")}</p>}
            </div>
          )}
          {!collegaOrdine && (
            <div className="space-y-1">
              <label htmlFor={`tot-${a.id}`} className="text-xs font-semibold">{t("Totale da registrare (€, IVA inclusa)")}</label>
              <input id={`tot-${a.id}`} inputMode="decimal" value={totale} onChange={e => setTotale(e.target.value)} className="h-10 w-full rounded-lg border bg-background px-3 text-sm" />
              {!totaleValido && <p className="text-xs text-destructive">{t("Indica un totale maggiore di zero e non superiore a 1.000.000 €.")}</p>}
              <p className="text-xs text-muted-foreground">
                {a.modalita === "pagato_da_me" ? t("Diventa un costo del cantiere e il rimborso all’operaio nello scadenzario.") : t("Diventa un costo del cantiere, da pagare entro 30 giorni.")}
              </p>
            </div>
          )}
          {rifiuto ? (
            <div className="space-y-2">
              <input aria-label={t("Motivo del rifiuto")} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder={t("Motivo (l’operaio lo legge)")} className="h-10 w-full rounded-lg border bg-background px-3 text-sm" />
              <div className="flex gap-2">
                <Button size="sm" variant="outline" className="flex-1" onClick={() => setRifiuto(false)}>{t("Annulla")}</Button>
                <Button size="sm" variant="destructive" className="flex-1" disabled={occupato} onClick={() => onRifiuta(motivo.trim())}>{t("Rifiuta")}</Button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="flex-1 gap-1.5 text-destructive" disabled={occupato} onClick={() => setRifiuto(true)}>
                <X className="h-4 w-4" aria-hidden="true" />{t("Rifiuta")}
              </Button>
              <Button size="sm" className="flex-1 gap-1.5" disabled={occupato || !ordiniPronti || !ordineValido || !totaleValido}
                onClick={() => onRegistra(collegaOrdine ? null : importo, collegaOrdine ? ordine : null)}>
                {occupato ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}{t("Registra")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
