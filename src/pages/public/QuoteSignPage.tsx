import { useCallback, useState, useEffect, useRef } from "react";
import { ConsensiFirmaBlock } from "@/components/firma/ConsensiFirmaBlock";
import type { ConsensoRaccolto, TipoFirmatario } from "../../../supabase/functions/_shared/quoteLegal";
import { useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import {
  eLinkNonValido,
  messaggioDaErroreFirma,
  messaggioOffertaNonDisponibile,
  righeOffertaPubblica,
} from "@/lib/preventivi/offertaPubblica";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  CheckCircle, XCircle, FileDown, Loader2, Building2, Calendar,
  AlertTriangle, ShieldCheck, Clock, Mail, Phone,
} from "lucide-react";

type QuoteData = {
  quote_number: string;
  title: string;
  description: string;
  notes: string;
  client_name: string;
  client_company: string;
  company_id?: string;
  expires_at: string | null;
  subtotal: number;
  discount_percent: number;
  discount_amount: number;
  vat_amount: number;
  total: number;
  /** Prezzo scritto a mano (21/09/2026): le righe sono a 0€, non si mostra il prezzo unitario/totale di riga. */
  prezzo_manuale_attivo?: boolean;
  created_at: string;
  signed_at: string | null;
  signed_by_name: string | null;
  refused_at: string | null;
  refused_reason: string | null;
};

type ItemData = {
  name: string;
  description: string | null;
  quantity: number;
  unit_of_measure: string | null;
  unit_price: number;
  discount_percent: number;
  vat_rate: number;
  line_total: number;
  item_type?: string;
  item_category?: string | null;
  is_optional?: boolean | null;
  mostra_nel_pdf?: boolean | null;
};

type ViewResult = {
  valid: boolean;
  reason?: string;
  status?: string;
  quote?: QuoteData;
  items?: ItemData[];
  company?: { name?: string; email?: string; phone?: string; address?: string; logo_url?: string; vat_number?: string };
  pdf_url?: string | null;
};

export default function QuoteSignPage() {
  // La rotta è /offerta/:slug (la condivide col checkout dei piani, vedi OffertaPubblica).
  const { token: tokenParam, slug } = useParams<{ token: string; slug: string }>();
  const token = tokenParam ?? slug;
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<ViewResult | null>(null);
  const [signName, setSignName] = useState("");
  const [refuseReason, setRefuseReason] = useState("");
  const [showRefuseDialog, setShowRefuseDialog] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionDone, setActionDone] = useState<"signed" | "refused" | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [poweredByText, setPoweredByText] = useState("Powered by Edilizia in Cloud");
  // Consensi di legge: quali servano e con che testo lo decide il backend in
  // base all'azienda e al tipo di firmatario (un privato ha il ripensamento).
  const [tipoFirmatario, setTipoFirmatario] = useState<TipoFirmatario>("consumatore");
  const [consensi, setConsensi] = useState<ConsensoRaccolto[]>([]);
  const [consensiCompleti, setConsensiCompleti] = useState(false);
  const onConsensiChange = useCallback(
    ({ consensi: c, completo }: { consensi: ConsensoRaccolto[]; completo: boolean }) => {
      setConsensi(c);
      setConsensiCompleti(completo);
    },
    [],
  );

  // Telefono: la barra «Vai alla firma» sparisce quando la firma è già a schermo.
  const sezioneFirma = useRef<HTMLElement>(null);
  const [firmaInVista, setFirmaInVista] = useState(false);
  useEffect(() => {
    const sezione = sezioneFirma.current;
    if (!sezione || typeof IntersectionObserver === "undefined") return;
    const occhio = new IntersectionObserver(([e]) => setFirmaInVista(e.isIntersecting), { rootMargin: "0px 0px -80px 0px" });
    occhio.observe(sezione);
    return () => occhio.disconnect();
  }, [data, actionDone]);

  useEffect(() => {
    if (!token) return;
    loadQuote();
  }, [token]);

  const loadQuote = async () => {
    setLoading(true);
    try {
      const { data: result, error } = await supabase.functions.invoke("quote-sign", {
        body: { token, action: "view" },
      });
      if (error) throw error;
      setData(result);

      // Load branding for "Powered by" footer
      if (result?.quote?.company_id) {
        const { data: brandRow } = await supabase
          .from("company_branding")
          .select("platform_name, hide_platform_branding, powered_by_text")
          .eq("company_id", result.quote.company_id)
          .maybeSingle();
        if (brandRow) {
          if ((brandRow as any).hide_platform_branding) {
            setPoweredByText("");
          } else {
            setPoweredByText(
              (brandRow as any).powered_by_text ||
              `Powered by ${(brandRow as any).platform_name || "Edilizia in Cloud"}`
            );
          }
        }
      }
    } catch (err) {
      // 404 = link sconosciuto o preventivo nel cestino: «Link non valido», non un guasto.
      setData({ valid: false, reason: eLinkNonValido(err) ? "token_invalid" : "error" });
    } finally {
      setLoading(false);
    }
  };

  const handleSign = async () => {
    if (!signName.trim()) return;
    setSubmitting(true);
    try {
      const { data: result, error } = await supabase.functions.invoke("quote-sign", {
        body: {
          token,
          action: "sign",
          signed_by_name: signName.trim(),
          tipo_firmatario: tipoFirmatario,
          consensi,
        },
      });
      if (error) {
        // Il link non c'è più (preventivo ritirato mentre la pagina era aperta): si dice e si rilegge.
        if (eLinkNonValido(error)) {
          toast.error(messaggioOffertaNonDisponibile("token_invalid"));
          await loadQuote();
          return;
        }
        throw new Error(await messaggioDaErroreFirma(error, "Errore durante l'accettazione. Riprova."));
      }
      if (result?.success) {
        setActionDone("signed");
      } else if (result?.valid === false) {
        // Un'altra scheda ha già firmato, l'offerta è scaduta o ritirata: prima non
        // succedeva niente (il tasto sembrava morto). Si dice, e si rilegge lo stato.
        toast.error(messaggioOffertaNonDisponibile(result.reason));
        await loadQuote();
      } else {
        toast.error("Errore durante l'accettazione. Riprova.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Errore durante l'accettazione. Riprova.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefuse = async () => {
    setSubmitting(true);
    try {
      const { data: result, error } = await supabase.functions.invoke("quote-sign", {
        body: { token, action: "refuse", refuse_reason: refuseReason.trim() || undefined },
      });
      if (error) {
        if (eLinkNonValido(error)) {
          setShowRefuseDialog(false);
          toast.error(messaggioOffertaNonDisponibile("token_invalid"));
          await loadQuote();
          return;
        }
        throw new Error(await messaggioDaErroreFirma(error, "Errore durante il rifiuto. Riprova."));
      }
      if (result?.success) {
        setShowRefuseDialog(false);
        setActionDone("refused");
      } else if (result?.valid === false) {
        setShowRefuseDialog(false);
        toast.error(messaggioOffertaNonDisponibile(result.reason));
        await loadQuote();
      } else {
        toast.error("Errore durante il rifiuto. Riprova.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Errore durante il rifiuto. Riprova.");
    } finally {
      setSubmitting(false);
    }
  };

  // ── Loading ──
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#f4f4f5" }}>
        <Loader2 className="h-8 w-8 animate-spin" style={{ color: "#71717a" }} />
      </div>
    );
  }

  // ── Invalid / expired ──
  if (!data?.valid) {
    const reason = data?.reason;
    return (
      <div className="min-h-screen flex items-center justify-center p-4" style={{ background: "#f4f4f5" }}>
        <div className="max-w-md w-full text-center space-y-4 rounded-xl p-8 shadow-lg border" style={{ background: "#ffffff" }}>
          {reason === "expired" ? (
            <Clock className="h-12 w-12 mx-auto" style={{ color: "#ea580c" }} />
          ) : (
            <AlertTriangle className="h-12 w-12 mx-auto" style={{ color: "#ef4444" }} />
          )}
          <h2 className="text-xl font-bold" style={{ color: "#18181b" }}>
            {reason === "expired" ? "Offerta Scaduta" :
             reason === "token_invalid" ? "Link Non Valido" : "Errore"}
          </h2>
          <p className="text-sm" style={{ color: "#71717a" }}>
            {reason === "expired"
              ? "Questa offerta ha superato la data di validità. Contatta l'azienda per maggiori informazioni."
              : reason === "token_invalid"
              ? "Il link che hai utilizzato non è valido o è stato rimosso."
              : "Si è verificato un errore. Riprova più tardi."}
          </p>
        </div>
      </div>
    );
  }

  const quote = data.quote!;
  // Le righe che il cliente vede, con le stesse regole del PDF: niente righe
  // nascoste né «subtotale», le note solo testo, le opzioni dette tali.
  const items = righeOffertaPubblica(data.items || []);
  const company = data.company || {};
  const status = data.status;
  const hasDiscounts = items.some((r) => r.genere === "riga" && r.riga.discount_percent > 0);
  const colonneTabella = quote.prezzo_manuale_attivo ? 2 : hasDiscounts ? 6 : 5;
  const haOpzionali = items.some((r) => r.opzionale);

  // ── Already signed (o già diventata commessa: la firma c'è stata) ──
  if (status === "accettata" || status === "convertita" || actionDone === "signed") {
    return (
      <div className="min-h-screen" style={{ background: "#f4f4f5" }}>
        <BlueHeader company={company} quoteNumber={quote.quote_number} statusLabel="Accettata" statusColor="#22c55e" />
        <div className="max-w-2xl mx-auto px-4 py-12">
          <div className="rounded-xl p-8 shadow-lg border text-center space-y-4" style={{ background: "#ffffff" }}>
            <CheckCircle className="h-16 w-16 mx-auto" style={{ color: "#22c55e" }} />
            <h2 className="text-2xl font-bold" style={{ color: "#18181b" }}>Offerta Accettata</h2>
            <p style={{ color: "#71717a" }}>
              {actionDone === "signed"
                ? "Grazie! L'offerta è stata accettata con successo. Riceverai una conferma a breve."
                : `Questa offerta è stata accettata da ${quote.signed_by_name || "—"} il ${quote.signed_at ? new Date(quote.signed_at).toLocaleDateString("it-IT") : "—"}.`}
            </p>
            {data?.pdf_url && (
              <a
                href={data.pdf_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border"
                style={{ color: "#1e3a5f", borderColor: "#cbd5e1", background: "#ffffff" }}
              >
                <FileDown className="h-4 w-4" />
                Scarica PDF dell'offerta
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── Already refused ──
  if (status === "rifiutata" || actionDone === "refused") {
    return (
      <div className="min-h-screen" style={{ background: "#f4f4f5" }}>
        <BlueHeader company={company} quoteNumber={quote.quote_number} statusLabel="Rifiutata" statusColor="#ef4444" />
        <div className="max-w-2xl mx-auto px-4 py-12">
          <div className="rounded-xl p-8 shadow-lg border text-center space-y-4" style={{ background: "#ffffff" }}>
            <XCircle className="h-16 w-16 mx-auto" style={{ color: "#ef4444" }} />
            <h2 className="text-2xl font-bold" style={{ color: "#18181b" }}>Offerta Rifiutata</h2>
            <p style={{ color: "#71717a" }}>
              {actionDone === "refused"
                ? "L'offerta è stata rifiutata. L'azienda ne verrà informata."
                : "Questa offerta è stata rifiutata."}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ── Active quote ──
  const daFirmare = status === "inviata" && !actionDone;
  // Il bottone spento da solo non dice cosa manca: si scrive sopra, una cosa alla volta.
  const manca = !signName.trim() ? "Scrivi il tuo nome e cognome per accettare."
    : !accepted ? "Spunta la casella con cui accetti l'offerta."
    : !consensiCompleti ? "Spunta le dichiarazioni obbligatorie qui sopra." : null;
  const recapiti = [
    company.phone && { testo: company.phone, href: `tel:${company.phone.replace(/[^\d+]/g, "")}`, Icona: Phone },
    company.email && { testo: company.email, href: `mailto:${company.email}`, Icona: Mail },
  ].filter((r): r is { testo: string; href: string; Icona: typeof Phone } => !!r);

  return (
    <div className="min-h-screen" style={{ background: "#f4f4f5", color: "#18181b", colorScheme: "light" }}>
      <BlueHeader
        company={company}
        quoteNumber={quote.quote_number}
        statusLabel={status === "inviata" ? "In attesa di firma" : status === "annullata" ? "Annullata" : "Non firmabile"}
        statusColor={status === "inviata" ? "#c2410c" : "#71717a"}
      />

      <div className={`mx-auto max-w-3xl space-y-4 px-3 py-4 sm:space-y-6 sm:px-4 sm:py-8 ${daFirmare ? "max-md:pb-24" : ""}`}>
        {/* Cosa mi propongono, quanto costa, fino a quando vale: tutto prima di scorrere. */}
        <section aria-label="Riepilogo dell'offerta" className="rounded-xl border p-4 shadow-sm sm:p-6" style={{ background: "#ffffff" }}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h2 className="break-words text-lg font-bold sm:text-xl">{quote.title || `Offerta ${quote.quote_number}`}</h2>
              <p className="mt-1 text-sm" style={{ color: "#52525b" }}>
                {[quote.client_company || quote.client_name, `del ${new Date(quote.created_at).toLocaleDateString("it-IT")}`].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="shrink-0 sm:text-right">
              <p className="text-xs" style={{ color: "#52525b" }}>{quote.vat_amount > 0 ? "Totale IVA inclusa" : "Totale"}</p>
              <p className="text-2xl font-bold tabular-nums" style={{ color: "#1e3a5f" }}>{formatCurrency(quote.total)}</p>
              {quote.expires_at && (
                <p className="mt-0.5 flex items-center gap-1.5 text-sm sm:justify-end" style={{ color: "#9a3412" }}>
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  Valida fino al {new Date(quote.expires_at).toLocaleDateString("it-IT")}
                </p>
              )}
            </div>
          </div>
          {quote.description && <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed" style={{ color: "#3f3f46" }}>{quote.description}</p>}
          {(data.pdf_url || recapiti.length > 0) && (
            <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
              {data.pdf_url && (
                <a href={data.pdf_url} target="_blank" rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-medium max-sm:w-full max-sm:justify-center"
                  style={{ color: "#1e3a5f", borderColor: "#cbd5e1", background: "#ffffff" }}>
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  Scarica PDF completo
                </a>
              )}
              {recapiti.map(({ testo, href, Icona }) => (
                <a key={href} href={href} className="inline-flex min-h-11 min-w-0 max-w-full items-center gap-2 rounded-lg px-2 text-sm underline-offset-2 hover:underline" style={{ color: "#1e3a5f" }}>
                  <Icona className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{testo}</span>
                </a>
              ))}
            </div>
          )}
        </section>

        {/* Le voci. Da telefono la stessa tabella diventa un elenco: nome e descrizione interi, sotto quantità, prezzo e importo. */}
        {items.length > 0 && (
          <section aria-label="Dettaglio dell'offerta" className="overflow-hidden rounded-xl border shadow-sm" style={{ background: "#ffffff" }}>
            <h3 className="border-b px-4 py-3 font-semibold sm:px-6 sm:py-4">Cosa comprende</h3>
            <div className="overflow-x-auto">
              <Table className="max-md:block">
                <TableHeader className="max-md:hidden">
                  <TableRow style={{ background: "#f8fafc" }}>
                    <TableHead>Prodotto</TableHead>
                    <TableHead className="text-right">Q.tà</TableHead>
                    {!quote.prezzo_manuale_attivo && (
                      <>
                        <TableHead className="whitespace-nowrap text-right">Prezzo unit.</TableHead>
                        {hasDiscounts && <TableHead className="text-right">Sconto</TableHead>}
                        <TableHead className="text-right">IVA</TableHead>
                        <TableHead className="text-right">Totale</TableHead>
                      </>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody className="max-md:block">
                  {items.map(({ riga: item, genere, figlia: isChild, opzionale }, idx) => {
                    // Una nota è solo testo: niente quantità, prezzo e IVA a zero.
                    if (genere === "nota") {
                      return (
                        <TableRow key={idx} className="max-md:block max-md:px-4 max-md:py-3">
                          <TableCell colSpan={colonneTabella} className="text-sm max-md:block max-md:p-0" style={{ color: "#52525b" }}>
                            <p className="whitespace-pre-wrap font-medium">{item.name}</p>{item.description && <p className="mt-1 whitespace-pre-wrap">{item.description}</p>}
                          </TableCell>
                        </TableRow>
                      );
                    }
                    // Un'opzione si vede ma non è nel totale: importi in grigio e la scritta.
                    const coloreImporto = opzionale ? "#71717a" : undefined;
                    const cella = "text-right text-sm tabular-nums max-md:p-0 max-md:text-[13px]";
                    return (
                    <TableRow key={idx} className={`max-md:flex max-md:flex-wrap max-md:items-baseline max-md:gap-x-1.5 max-md:gap-y-1 max-md:py-3 max-md:pr-4 ${isChild ? "max-md:pl-8" : "max-md:pl-4"}`}>
                      <TableCell className="max-md:basis-full max-md:p-0">
                        <div className={isChild ? "md:pl-3" : undefined}>
                          <p className="break-words text-sm font-medium" style={{ color: isChild || opzionale ? "#52525b" : "#18181b" }}>
                            {isChild ? "└ " : ""}{item.name}
                            {opzionale && (
                              <span className="ml-2 inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold" style={{ color: "#9a3412", background: "#fff7ed", borderColor: "#fed7aa" }}>
                                Opzionale
                              </span>
                            )}
                          </p>
                          {item.description && (
                            <p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed" style={{ color: "#52525b" }}>{item.description}</p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className={cella} style={{ color: coloreImporto }}>
                        {item.quantity.toLocaleString("it-IT")} {item.unit_of_measure || ""}
                      </TableCell>
                      {!quote.prezzo_manuale_attivo && (
                        <>
                          <TableCell className={`${cella} whitespace-nowrap`} style={{ color: coloreImporto }}><span aria-hidden="true" className="md:hidden">× </span>{formatCurrency(item.unit_price)}</TableCell>
                          {hasDiscounts && (
                            <TableCell className={`${cella} ${item.discount_percent > 0 ? "" : "max-md:hidden"}`} style={{ color: opzionale ? coloreImporto : item.discount_percent > 0 ? "#b91c1c" : "#71717a" }}>
                              {item.discount_percent > 0 ? `-${item.discount_percent}%` : "—"}
                            </TableCell>
                          )}
                          <TableCell className={cella} style={{ color: coloreImporto ?? "#52525b" }}><span className="md:hidden">· IVA </span>{item.vat_rate}%</TableCell>
                          <TableCell className="whitespace-nowrap text-right text-sm font-semibold tabular-nums max-md:ml-auto max-md:p-0" style={{ color: coloreImporto }}>
                            {formatCurrency(item.line_total)}
                            {opzionale && <span className="block text-[11px] font-normal">non incluso</span>}
                          </TableCell>
                        </>
                      )}
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Totals */}
            <div className="border-t px-4 py-4 sm:px-6" style={{ background: "#f8fafc" }}>
              {haOpzionali && (
                <p className="mb-3 text-[13px]" style={{ color: "#52525b" }}>
                  Le voci «Opzionale» sono proposte a parte: non sono incluse nel subtotale e nel totale qui sotto.
                </p>
              )}
              <div className="space-y-1.5 text-sm tabular-nums sm:ml-auto sm:max-w-xs">
                <div className="flex justify-between gap-4">
                  <span style={{ color: "#52525b" }}>
                    {quote.prezzo_manuale_attivo ? "Prezzo del preventivo" : "Subtotale"}
                  </span>
                  <span>{formatCurrency(quote.subtotal)}</span>
                </div>
                {(quote.discount_percent || 0) > 0 && (
                  <div className="flex justify-between gap-4" style={{ color: "#b91c1c" }}>
                    <span>Sconto {quote.discount_percent}%</span>
                    <span>-{formatCurrency(quote.discount_amount)}</span>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <span style={{ color: "#52525b" }}>IVA</span>
                  <span>{formatCurrency(quote.vat_amount)}</span>
                </div>
                <div className="flex justify-between gap-4 border-t pt-2 text-lg font-bold">
                  <span>Totale</span>
                  <span style={{ color: "#1e3a5f" }}>{formatCurrency(quote.total)}</span>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Notes */}
        {quote.notes && (
          <section className="rounded-xl border p-4 shadow-sm sm:p-6" style={{ background: "#ffffff" }}>
            <h3 className="mb-2 font-semibold">Note e condizioni</h3>
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed" style={{ color: "#3f3f46" }}>{quote.notes}</p>
          </section>
        )}

        {/* Firma: nome, chi firma, spunte, un bottone solo. Il rifiuto c'è, ma non gareggia con l'accettazione. */}
        {daFirmare && (
          <section id="firma-offerta" ref={sezioneFirma} aria-labelledby="titolo-firma" className="scroll-mt-4 space-y-5 rounded-xl border-2 p-4 shadow-sm sm:p-6" style={{ background: "#ffffff", borderColor: "#1e3a5f" }}>
            <h3 id="titolo-firma" className="flex items-center gap-2 text-lg font-semibold">
              <ShieldCheck className="h-5 w-5 shrink-0" style={{ color: "#1e3a5f" }} aria-hidden="true" />
              Accetta l'offerta
            </h3>

            <div className="space-y-1.5">
              <label htmlFor="nome-firma" className="text-sm font-medium">Il tuo nome e cognome</label>
              <Input
                id="nome-firma"
                autoComplete="name"
                value={signName}
                onChange={(e) => setSignName(e.target.value)}
                placeholder="Mario Rossi"
                className="h-12 text-base sm:max-w-sm"
                style={{ background: "#ffffff", color: "#18181b", borderColor: "#a1a1aa" }}
              />
            </div>

            {/* Chi firma cambia le tutele: un privato ha 14 giorni di
                ripensamento, un'impresa che compra per lavoro no. */}
            <div role="group" aria-label="Firmi come" className="space-y-1.5">
              <span className="text-sm font-medium">Firmi come</span>
              <div className="grid gap-2 sm:flex">
                {([
                  { valore: "consumatore", etichetta: "Privato" },
                  { valore: "professionista", etichetta: "Azienda o professionista" },
                ] as const).map((opzione) => (
                  <button
                    key={opzione.valore}
                    type="button"
                    onClick={() => setTipoFirmatario(opzione.valore)}
                    aria-pressed={tipoFirmatario === opzione.valore}
                    className="min-h-11 rounded-lg border px-4 text-sm font-medium transition-colors"
                    style={
                      tipoFirmatario === opzione.valore
                        ? { background: "#eff6ff", color: "#1e3a5f", borderColor: "#1e3a5f", boxShadow: "inset 0 0 0 1px #1e3a5f" }
                        : { background: "#ffffff", color: "#3f3f46", borderColor: "#d4d4d8" }
                    }
                  >
                    {opzione.etichetta}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 border-t pt-4">
              <div className="flex items-start gap-3">
                <Checkbox
                  id="accept-terms"
                  checked={accepted}
                  onCheckedChange={(v) => setAccepted(!!v)}
                  className="mt-0.5 h-5 w-5"
                />
                <label htmlFor="accept-terms" className="cursor-pointer text-sm leading-relaxed">
                  Ho letto e accetto integralmente l'offerta commerciale sopra descritta, compresi i prezzi, le condizioni e i termini di pagamento.
                </label>
              </div>

              {/* Consensi di legge e clausole dell'azienda: testi e spunte
                  arrivano dal backend, non sono cablati qui. */}
              {token && (
                <ConsensiFirmaBlock
                  token={token}
                  tipoFirmatario={tipoFirmatario}
                  onChange={onConsensiChange}
                />
              )}
            </div>

            <div className="space-y-2">
              {manca && <p id="manca-firma" className="text-[13px]" style={{ color: "#9a3412" }}>{manca}</p>}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Button
                  onClick={handleSign}
                  disabled={!accepted || !consensiCompleti || submitting || !signName.trim()}
                  aria-describedby={manca ? "manca-firma" : undefined}
                  className="h-12 px-8 text-base font-semibold"
                  style={{ background: "#15803d", color: "#ffffff" }}
                >
                  {submitting ? (
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  ) : (
                    <CheckCircle className="mr-2 h-5 w-5" />
                  )}
                  Accetta Offerta
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => setShowRefuseDialog(true)}
                  className="h-11 text-sm"
                  style={{ color: "#52525b", background: "transparent" }}
                >
                  Rifiuta
                </Button>
              </div>
            </div>

            <p className="text-xs leading-relaxed" style={{ color: "#52525b" }}>
              Accettando questa offerta confermi i termini e le condizioni indicate.
              La firma digitale ha valore legale ai sensi del Regolamento eIDAS (UE) n. 910/2014 e dell'art. 20 del CAD (D.Lgs. 82/2005).
              Il tuo nome, indirizzo IP e data/ora saranno registrati come prova della firma.
            </p>
          </section>
        )}

        {/* Chi manda l'offerta */}
        <footer className="space-y-1 pb-6 pt-2 text-center text-xs" style={{ color: "#52525b" }}>
          <p>{[company.name, company.address, company.vat_number && `P.IVA ${company.vat_number}`].filter(Boolean).join(" · ")}</p>
          {poweredByText && <p style={{ color: "#71717a" }}>{poweredByText}</p>}
        </footer>
      </div>

      {/* Telefono: il totale e la strada per la firma restano sotto il dito finché la firma non è a schermo. */}
      {daFirmare && !firmaInVista && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-3 border-t px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] shadow-lg md:hidden" style={{ background: "#ffffff" }}>
          <span className="min-w-0"><span className="block text-xs" style={{ color: "#52525b" }}>Totale</span><span className="block truncate text-lg font-bold leading-tight tabular-nums">{formatCurrency(quote.total)}</span></span>
          <button type="button" onClick={() => sezioneFirma.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
            className="h-12 shrink-0 rounded-lg px-6 text-base font-semibold" style={{ background: "#1e3a5f", color: "#ffffff" }}>Vai alla firma</button>
        </div>
      )}

      {/* Refuse Dialog */}
      <Dialog open={showRefuseDialog} onOpenChange={setShowRefuseDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rifiuta Offerta</DialogTitle>
            <DialogDescription>
              Sei sicuro di voler rifiutare l'offerta {quote.quote_number}? L'azienda verrà informata.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label className="text-sm font-medium">Motivo del rifiuto (opzionale)</label>
            <Textarea
              value={refuseReason}
              onChange={(e) => setRefuseReason(e.target.value)}
              placeholder="Specifica il motivo..."
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRefuseDialog(false)}>
              Annulla
            </Button>
            <Button variant="destructive" onClick={handleRefuse} disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <XCircle className="h-4 w-4 mr-2" />}
              Conferma Rifiuto
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Blue Header component ──
function BlueHeader({
  company,
  quoteNumber,
  statusLabel,
  statusColor,
}: {
  company: { name?: string; logo_url?: string };
  quoteNumber: string;
  statusLabel: string;
  statusColor: string;
}) {
  return (
    <div style={{ background: "#1e3a5f" }}>
      <div className="mx-auto max-w-3xl px-4 py-4 sm:py-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {company.logo_url ? (
              <img width={48} height={48} loading="lazy"
                src={company.logo_url}
                alt={company.name}
                className="h-12 w-12 object-contain rounded-lg p-1"
                style={{ background: "rgba(255,255,255,0.15)" }}
              />
            ) : (
              <div className="h-12 w-12 rounded-lg flex items-center justify-center" style={{ background: "rgba(255,255,255,0.15)" }}>
                <Building2 className="h-6 w-6" style={{ color: "#ffffff" }} />
              </div>
            )}
            <div className="min-w-0">
              <h1 className="break-words text-lg font-bold leading-tight sm:text-xl" style={{ color: "#ffffff" }}>{company.name || "Offerta"}</h1>
              <p className="text-sm" style={{ color: "rgba(255,255,255,0.8)" }}>Offerta n. {quoteNumber}</p>
            </div>
          </div>
          <span
            className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold"
            style={{ background: statusColor, color: "#ffffff" }}
          >
            {statusLabel}
          </span>
        </div>
      </div>
    </div>
  );
}
