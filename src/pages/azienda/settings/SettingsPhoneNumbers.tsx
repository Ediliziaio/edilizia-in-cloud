import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import {
  usePhoneNumbers,
  useSearchAvailableNumbers,
  usePurchaseNumber,
  useReleaseNumber,
} from "@/hooks/usePhoneNumbers";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Plus, Search, Trash2, Loader2, Download } from "lucide-react";
import { Link } from "react-router-dom";
import { TelephonyComplianceCard } from "@/components/telephony/TelephonyComplianceCard";
import { NumberConnectionGuide } from "@/components/telephony/NumberConnectionGuide";
import { ScelteNonLette } from "@/components/impostazioni/ScelteNonLette";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { useVaiASezione } from "@/hooks/useVaiASezione";
import { MessaggioPerUtente, motivoDelRifiuto } from "@/lib/impostazioni/erroriPerUtente";
import { senzaSpazi, type NumeroDisponibile } from "@/lib/telefonia/numeri";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type PurchaseStep = "search" | "results" | "confirm";

/** Importi in euro come si scrivono in Italia: «12,00 €». */
const euro = (valore: number) => valore.toLocaleString(intlCampo(), { style: "currency", currency: "EUR" });
/** L'importo di un fornitore nella sua valuta, scritto una volta sola: «12,00 USD al mese». */
const alMese = (importo: string | number, valuta?: string) =>
  `${Number(importo).toLocaleString(intlCampo(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${valuta || "USD"}`;
/** Le funzionalità di un numero in parole di tutti i giorni (prima comparivano «sms» e «voice» crudi). */
const FUNZIONALITA: Record<string, string> = { sms: "SMS", voice: "Voce", mms: "MMS", fax: "Fax" };
const funzionalita = (f: string) => FUNZIONALITA[f] ?? f;

/** «SMS · Voce» di un numero dell'azienda. */
function funzioniDelNumero(capabilities: unknown): string[] {
  const c = capabilities as { sms?: boolean; voice?: boolean } | null | undefined;
  return [c?.sms && "sms", c?.voice && "voice"].filter((f): f is string => !!f);
}

export default function SettingsPhoneNumbers() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id || null;
  // Comprare o rilasciare un numero apre/chiude un canone mensile vero: solo
  // l'amministratore (21/09/2026). Il database e le funzioni edge lo
  // impongono già (telnyx-proxy, telnyx-acquista-numero); qui si tolgono i
  // pulsanti a chi il salvataggio lo rifiuterebbe comunque.
  const { isAdmin } = usePermissions();

  const { data: numbers, isLoading, isError: isErrorNumbers, refetch: rileggiNumeri } = usePhoneNumbers(companyId);
  const { results, isSearching, search, setResults } = useSearchAvailableNumbers();
  const purchaseMutation = usePurchaseNumber(companyId);
  const releaseMutation = useReleaseNumber(companyId);
  const queryClient = useQueryClient();

  // Numeri per le chiamate AI (voce) — pool ai_phone_numbers_v2. Gestiti qui in
  // Telefonia; l'assegnazione a un agente avviene in Agenti AI → Telefonia.
  const { data: aiNumbers = [], isPending: caricaNumeriAi, isError: erroreNumeriAi, refetch: rileggiNumeriAi } = useQuery({
    queryKey: ["ai-phone-numbers-v2", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_phone_numbers_v2" as never)
        .select("id, numero, nome_etichetta, agent_id, elevenlabs_phone_id, attivo")
        .eq("company_id", companyId!)
        .order("creato_il", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as { id: string; numero: string; nome_etichetta: string | null; agent_id: string | null; elevenlabs_phone_id: string | null; attivo: boolean }[];
    },
  });

  const importTelnyx = useMutation({
    mutationFn: async () => {
      if (!companyId) throw new MessaggioPerUtente(t("Azienda non disponibile"));
      const existing = new Set(aiNumbers.map((n) => senzaSpazi(n.numero)));
      const [vpn, sms] = await Promise.all([
        supabase.from("virtual_phone_numbers").select("phone_number, friendly_name, capabilities").eq("company_id", companyId).eq("is_active", true),
        supabase.from("sms_telnyx_numbers").select("numero_e164, numero_display").eq("company_id", companyId).eq("stato", "attivo"),
      ]);
      // Una lettura fallita non è «nessun numero nuovo».
      if (vpn.error) throw vpn.error;
      if (sms.error) throw sms.error;
      const found: { numero: string; etichetta: string | null; capacita: string[] }[] = [
        ...(vpn.data ?? []).map((r) => ({
          numero: r.phone_number,
          etichetta: r.friendly_name,
          capacita: funzioniDelNumero(r.capabilities).map((f) => (f === "voice" ? "voce" : f)),
        })),
        ...(sms.data ?? []).map((r) => ({ numero: r.numero_e164, etichetta: r.numero_display, capacita: ["voce", "sms"] })),
      ].filter((r) => !!r.numero);
      const seen = new Set<string>();
      const toInsert = found
        .filter((s) => !existing.has(senzaSpazi(s.numero)))
        .filter((s) => { const k = senzaSpazi(s.numero); if (seen.has(k)) return false; seen.add(k); return true; })
        .map((s) => ({ company_id: companyId, numero: s.numero, nome_etichetta: s.etichetta, provider: "telnyx", capacita: s.capacita, attivo: true }));
      if (toInsert.length === 0) return { inserted: 0 };
      const { error } = await supabase.from("ai_phone_numbers_v2" as never).insert(toInsert as never);
      if (error) throw error;
      return { inserted: toInsert.length };
    },
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["ai-phone-numbers-v2"] });
      if (r.inserted > 0) toast.success(r.inserted === 1 ? t("1 numero portato nelle chiamate AI") : t("{inserted} numeri portati nelle chiamate AI", { inserted: String(r.inserted ?? "") }));
      else toast.info(t("Nessun numero nuovo da portare qui"));
    },
    onError: (e: unknown) => toast.error(t(motivoDelRifiuto(e, t("Non sono riuscito a portare qui i numeri. Riprova.")))),
  });

  // Stato normativo: l'acquisto di numeri IT è bloccato finché non è approvato.
  const { data: complianceStato, isLoading: caricaStatoNormativo, isError: erroreStatoNormativo, refetch: rileggiStatoNormativo } = useQuery({
    queryKey: ["telephony-compliance-stato", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_telephony_compliance" as never)
        .select("stato")
        .eq("company_id", companyId!)
        .maybeSingle();
      if (error) throw error;
      return ((data as { stato?: string } | null)?.stato) ?? "da_compilare";
    },
  });
  const canBuyNumbers = complianceStato === "approvato";

  // Consuntivo chiamate (costo per l'azienda; wholesale+margine solo super_admin).
  const { data: voiceConsuntivo, isError: erroreConsuntivo, refetch: rileggiConsuntivo } = useQuery({
    queryKey: ["voice-consuntivo", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_voice_consuntivo", { p_company_id: companyId! });
      if (error) throw error;
      const row = (Array.isArray(data) ? data[0] : data) as
        | { chiamate: number; minuti: number; costo_cliente: number; costo_wholesale: number | null; margine: number | null }
        | undefined;
      return row ?? null;
    },
  });

  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [step, setStep] = useState<PurchaseStep>("search");
  const [searchCountry, setSearchCountry] = useState("IT");
  const [searchPrefix, setSearchPrefix] = useState("");
  const [selectedNumber, setSelectedNumber] = useState<NumeroDisponibile | null>(null);
  const [purchaseLabel, setPurchaseLabel] = useState("");

  const resetPurchase = () => {
    setStep("search");
    setSearchCountry("IT");
    setSearchPrefix("");
    setSelectedNumber(null);
    setPurchaseLabel("");
    setResults([]);
  };

  const handleSearch = async () => {
    const trovati = await search({ country_code: searchCountry, prefix: searchPrefix });
    if (trovati) setStep("results");
  };

  const handleConfirmPurchase = () => {
    if (!selectedNumber) return;
    purchaseMutation.mutate(
      { scelto: selectedNumber, etichetta: purchaseLabel.trim(), paese: searchCountry },
      // Anche se va male si chiude: il numero potrebbe essere già comprato, e il motivo è nell'avviso.
      { onSettled: () => { setPurchaseOpen(false); resetPurchase(); } },
    );
  };

  const { evidenziata } = useVaiASezione(!caricaStatoNormativo);
  const chiamate = Number(voiceConsuntivo?.chiamate ?? 0);
  const prezzo = (n: NumeroDisponibile) => n.costo
    ? t("{importo} al mese", { importo: alMese(n.costo.importo, n.costo.valuta) })
    : t("Prezzo non disponibile");
  const funzioni = (elenco: string[]) => elenco.map((f) => t(funzionalita(f))).join(" · ");
  // Approvati, i dati scendono in fondo; finché non lo sono stanno in cima, perché sbloccano l'acquisto.
  // Se fallisce una rilettura il modulo resta: dentro può esserci quello che si sta scrivendo.
  const datiNormativi = isAdmin && !caricaStatoNormativo && (complianceStato !== undefined || !erroreStatoNormativo) && (
    <TelephonyComplianceCard evidenziata={evidenziata === "dati-normativi"} />
  );

  return (
    <div className="space-y-4">
      {!canBuyNumbers && datiNormativi}

      <SezioneImpostazione
        id="numeri"
        titolo={t("Numeri aziendali (SMS e voce)")}
        descrizione={isAdmin && !caricaStatoNormativo && !canBuyNumbers && !erroreStatoNormativo
          ? t("Per comprare un numero servono prima i dati dell'azienda, approvati.")
          : <>
            {t("Dove li usi:")}{" "}
            <Link data-guide-id="integrazioni-tel-centralino" to="/azienda/centralino" className="font-medium text-foreground underline">{t("Centralino")}</Link>{" · "}
            <Link data-guide-id="integrazioni-tel-crediti" to="/azienda/impostazioni/abbonamento?tab=portafoglio" className="font-medium text-foreground underline">{t("Crediti")}</Link>
          </>}
        azione={<>
        {isAdmin && (
        <Dialog open={purchaseOpen} onOpenChange={(open) => { if (purchaseMutation.isPending) return; setPurchaseOpen(open); if (!open) resetPurchase(); }}>
          <NuovoInTestata sempre dati={{ etichetta: t("Acquista un numero"), onClick: () => setPurchaseOpen(true), disabled: !canBuyNumbers }}>
            <DialogTrigger asChild>
              <Button data-guide-id="integrazioni-tel-acquista" size="sm" disabled={!canBuyNumbers} className="max-md:h-11">
                <Plus className="mr-1.5 h-4 w-4" />{t("Acquista un numero")}
              </Button>
            </DialogTrigger>
          </NuovoInTestata>
          <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {step === "search" && t("Cerca numeri disponibili")}
                {step === "results" && t("Numeri disponibili")}
                {step === "confirm" && t("Conferma l'acquisto")}
              </DialogTitle>
              <DialogDescription>
                {step === "search" && t("Scegli il paese e, se vuoi, il prefisso: ti mostriamo i numeri che puoi acquistare.")}
                {step === "results" && (results.length > 0 ? t("Tocca quello che vuoi.") : t("Prova con un altro prefisso."))}
                {step === "confirm" && t("Il canone parte subito e si rinnova ogni mese.")}
              </DialogDescription>
            </DialogHeader>

            {step === "search" && (
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="tel-paese">{t("Paese")}</Label>
                  <Select value={searchCountry} onValueChange={setSearchCountry}>
                    <SelectTrigger data-guide-id="integrazioni-tel-paese" id="tel-paese" className="max-md:h-11"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="IT">{t("Italia (+39)")}</SelectItem>
                      <SelectItem value="US">{t("Stati Uniti (+1)")}</SelectItem>
                      <SelectItem value="GB">{t("Regno Unito (+44)")}</SelectItem>
                      <SelectItem value="DE">{t("Germania (+49)")}</SelectItem>
                      <SelectItem value="FR">{t("Francia (+33)")}</SelectItem>
                      <SelectItem value="ES">{t("Spagna (+34)")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="tel-prefisso">{t("Prefisso (facoltativo)")}</Label>
                  <Input
                    id="tel-prefisso"
                    placeholder={t("es. 02, 06...")}
                    value={searchPrefix}
                    onChange={(e) => setSearchPrefix(e.target.value)}
                    className="max-md:h-11"
                  />
                </div>
                <DialogFooter>
                  <Button data-guide-id="integrazioni-tel-cerca" onClick={handleSearch} disabled={isSearching} className="max-md:h-11">
                    {isSearching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
                    {t("Cerca")}
                  </Button>
                </DialogFooter>
              </div>
            )}

            {step === "results" && (
              <div className="space-y-4 py-4">
                {results.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8">
                    {t("Nessun numero trovato.")}
                  </p>
                ) : (
                  <div data-guide-id="integrazioni-tel-risultati" className="max-h-80 overflow-y-auto space-y-2">
                    {results.map((num) => (
                      <button
                        key={num.numero}
                        type="button"
                        onClick={() => { setSelectedNumber(num); setStep("confirm"); }}
                        className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-lg border p-3 text-left transition-colors hover:bg-muted"
                      >
                        <span className="font-mono font-medium">{num.numero}</span>
                        <span className="text-xs text-muted-foreground">{[funzioni(num.funzioni), prezzo(num)].filter(Boolean).join(" · ")}</span>
                      </button>
                    ))}
                  </div>
                )}
                <DialogFooter>
                  <Button variant="outline" onClick={() => setStep("search")} className="max-md:h-11">{t("Indietro")}</Button>
                </DialogFooter>
              </div>
            )}

            {step === "confirm" && selectedNumber && (
              <div className="space-y-4 py-4">
                <dl data-guide-id="integrazioni-tel-riepilogo" className="divide-y rounded-lg border text-sm">
                  {[
                    [t("Numero"), <span key="n" className="font-mono font-medium">{selectedNumber.numero}</span>],
                    [t("Costo"), prezzo(selectedNumber)],
                    [t("Funzionalità"), funzioni(selectedNumber.funzioni) || "—"],
                  ].map(([nome, valore], i) => (
                    <div key={i} className="flex justify-between gap-3 px-3 py-2">
                      <dt className="text-muted-foreground">{nome}</dt>
                      <dd className="text-right">{valore}</dd>
                    </div>
                  ))}
                </dl>
                <div className="space-y-2">
                  <Label htmlFor="tel-etichetta">{t("Etichetta (facoltativa)")}</Label>
                  <Input
                    data-guide-id="integrazioni-tel-etichetta"
                    id="tel-etichetta"
                    placeholder={t("es. Reception, Supporto...")}
                    value={purchaseLabel}
                    onChange={(e) => setPurchaseLabel(e.target.value)}
                    className="max-md:h-11"
                  />
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setStep("results")} disabled={purchaseMutation.isPending} className="max-md:h-11">{t("Indietro")}</Button>
                  <Button data-guide-id="integrazioni-tel-conferma" onClick={handleConfirmPurchase} disabled={purchaseMutation.isPending} className="max-md:h-11">
                    {purchaseMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {t("Conferma l'acquisto")}
                  </Button>
                </DialogFooter>
              </div>
            )}
          </DialogContent>
        </Dialog>
        )}
        </>}
      >
        {isAdmin && erroreStatoNormativo && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            {t("Non riesco a controllare i dati normativi dell'azienda: riprova tra poco.")}
            <Button type="button" size="sm" variant="outline" className="max-md:h-11" onClick={() => void rileggiStatoNormativo()}>{t("Riprova")}</Button>
          </div>
        )}
        {isLoading ? (
          <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : isErrorNumbers ? (
          <ScelteNonLette onRiprova={() => void rileggiNumeri()} />
        ) : !numbers?.length ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">{t("Nessun numero.")}</p>
        ) : numbers.map((num) => {
          const gemelliAi = aiNumbers.filter((n) => n.attivo && senzaSpazi(n.numero) === senzaSpazi(num.phone_number));
          return (
            <div data-guide-id={numbers?.length === 1 ? "integrazioni-tel-linea" : undefined} key={num.id} data-numero={num.id} className="flex items-center gap-3 px-4 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  <span className="whitespace-nowrap font-mono">{num.phone_number}</span>
                  {num.friendly_name && <span className="ml-2 font-normal">{num.friendly_name}</span>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {[funzioni(funzioniDelNumero(num.capabilities)), num.monthly_cost_eur ? t("{importo} al mese", { importo: euro(Number(num.monthly_cost_eur)) }) : ""].filter(Boolean).join(" · ")}
                </p>
              </div>
              {isAdmin && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" size="icon" disabled={releaseMutation.isPending || caricaNumeriAi || erroreNumeriAi} data-guide-id={numbers?.length === 1 ? "integrazioni-tel-rilascia" : undefined} aria-label={t("Rilascia il numero {phone_number}", { phone_number: num.phone_number })} className="h-9 w-9 text-muted-foreground hover:text-destructive max-md:h-11 max-md:w-11">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader data-guide-id="integrazioni-tel-avviso">
                      <AlertDialogTitle>{t("Rilasciare il numero?")}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("{numero} non sarà più tuo e chi lo chiama non ti troverà. Non si può annullare.", { numero: num.phone_number })}
                        {gemelliAi.some((n) => n.agent_id) && <> {t("Lo usa anche un agente AI, che smetterà di rispondere.")}</>}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel className="max-md:h-11">{t("Annulla")}</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => releaseMutation.mutate({ id: num.id, telnyx_phone_id: num.telnyx_phone_id, idChiamateAi: gemelliAi.map((n) => n.id) })}
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90 max-md:h-11"
                      >
                        {t("Rilascia il numero")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </div>
          );
        })}
      </SezioneImpostazione>

      <SezioneImpostazione
        id="chiamate-ai"
        titolo={t("Numeri per chiamate AI (voce)")}
        descrizione={<>{t("L'agente che risponde si sceglie in")}{" "}<Link data-guide-id="integrazioni-tel-agenti" to="/azienda/agenti-ai?tab=telefonia" className="font-medium text-foreground underline">{t("Agenti AI → Telefonia")}</Link>.</>}
        azione={isAdmin && (
          <Button variant="outline" size="sm" onClick={() => importTelnyx.mutate()} data-guide-id="integrazioni-tel-importa" disabled={importTelnyx.isPending || caricaNumeriAi || erroreNumeriAi} className="max-md:h-auto max-md:min-h-11 max-md:whitespace-normal max-md:text-left">
            {importTelnyx.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4 shrink-0" />}
            {t("Aggiungi i numeri che hai già")}
          </Button>
        )}
      >
        {erroreNumeriAi ? (
          <ScelteNonLette onRiprova={() => void rileggiNumeriAi()} />
        ) : caricaNumeriAi ? (
          <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : aiNumbers.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">{t("Nessun numero per le chiamate AI.")}</p>
        ) : aiNumbers.map((n) => (
          <div key={n.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 text-sm">
            <p className="font-medium">
              <span className="whitespace-nowrap font-mono">{n.numero}</span>
              {n.nome_etichetta && senzaSpazi(n.nome_etichetta) !== senzaSpazi(n.numero) && <span className="ml-2 font-normal">{n.nome_etichetta}</span>}
            </p>
            <Badge variant={n.attivo && n.elevenlabs_phone_id ? "secondary" : "outline"} className="text-xs font-normal">
              {!n.attivo ? t("Disattivo")
                : n.elevenlabs_phone_id ? t("Collegato")
                : n.agent_id ? t("Da collegare in Agenti AI")
                : t("Nessun agente assegnato")}
            </Badge>
          </div>
        ))}
      </SezioneImpostazione>

      {/* Il consumo del Centralino: compare con la prima chiamata. */}
      {(erroreConsuntivo || chiamate > 0) && (
        <SezioneImpostazione id="consuntivo" titolo={t("Consuntivo chiamate")}>
          {erroreConsuntivo || !voiceConsuntivo ? (
            <ScelteNonLette onRiprova={() => void rileggiConsuntivo()} />
          ) : (
            <>
              <dl data-guide-id="integrazioni-tel-consuntivo" className="flex flex-wrap gap-x-8 gap-y-2 px-4 py-3 text-sm">
                <div><dt className="text-xs text-muted-foreground">{t("Chiamate")}</dt><dd className="font-semibold tabular-nums">{chiamate}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t("Minuti")}</dt><dd className="font-semibold tabular-nums">{Number(voiceConsuntivo.minuti)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t("Costo chiamate")}</dt><dd className="font-semibold tabular-nums">{euro(Number(voiceConsuntivo.costo_cliente))}</dd></div>
              </dl>
              {/* Solo super_admin: wholesale + margine piattaforma */}
              {voiceConsuntivo.costo_wholesale != null && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 text-xs text-muted-foreground">
                  <span className="font-semibold">{t("Vista piattaforma")}</span>
                  <span>{t("Costo Telnyx:")} <strong>{euro(Number(voiceConsuntivo.costo_wholesale))}</strong></span>
                  <span>{t("Margine:")} <strong>{euro(Number(voiceConsuntivo.margine ?? 0))}</strong></span>
                </div>
              )}
            </>
          )}
        </SezioneImpostazione>
      )}

      {canBuyNumbers && datiNormativi}

      <NumberConnectionGuide />
    </div>
  );
}
