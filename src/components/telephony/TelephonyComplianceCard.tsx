import { cloneElement, useId, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { campiDaTrovato, separaCivico } from "@/lib/indirizzi/ricercaIndirizzi";
import { Badge } from "@/components/ui/badge";
import { Upload, Loader2, FileCheck2, AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { ScelteNonLette } from "@/components/impostazioni/ScelteNonLette";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { MessaggioPerUtente, motivoDelRifiuto, righeToccate } from "@/lib/impostazioni/erroriPerUtente";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Compliance {
  id?: string;
  ragione_sociale: string | null;
  partita_iva: string | null;
  codice_fiscale: string | null;
  tipo_soggetto: string;
  indirizzo: string | null;
  civico: string | null;
  citta: string | null;
  cap: string | null;
  provincia: string | null;
  paese: string;
  email_contatto: string | null;
  telefono_contatto: string | null;
  doc_identita_path: string | null;
  doc_indirizzo_path: string | null;
  doc_visura_path: string | null;
  stato: string;
  note_revisione: string | null;
}

const EMPTY: Compliance = {
  ragione_sociale: "", partita_iva: "", codice_fiscale: "", tipo_soggetto: "azienda",
  indirizzo: "", civico: "", citta: "", cap: "", provincia: "", paese: "IT",
  email_contatto: "", telefono_contatto: "",
  doc_identita_path: null, doc_indirizzo_path: null, doc_visura_path: null,
  stato: "da_compilare", note_revisione: null,
};

const STATO_META: Record<string, { label: string; cls: string; icon: typeof CheckCircle2 }> = {
  da_compilare: { label: "Da compilare", cls: "border-muted-foreground/30 text-muted-foreground", icon: AlertTriangle },
  in_revisione: { label: "In revisione", cls: "border-orange-300 text-orange-700 bg-orange-50", icon: Clock },
  approvato:    { label: "Approvato", cls: "border-emerald-300 text-emerald-700 bg-emerald-50", icon: CheckCircle2 },
  rifiutato:    { label: "Rifiutato", cls: "border-destructive/40 text-destructive bg-destructive/5", icon: AlertTriangle },
};

type Profilo = {
  name: string; business_name: string | null; vat_number: string | null; fiscal_code: string | null; email: string;
  legal_address: string | null; legal_city: string | null; legal_postal_code: string | null; legal_province: string | null;
};
function daProfilo(p: Profilo | null | undefined): Partial<Compliance> {
  if (!p) return {};
  const { strada, civico } = separaCivico(p.legal_address ?? "");
  return {
    ragione_sociale: p.business_name || p.name, partita_iva: p.vat_number, codice_fiscale: p.fiscal_code, email_contatto: p.email,
    indirizzo: strada, civico, citta: p.legal_city, cap: p.legal_postal_code, provincia: p.legal_province,
  };
}

/**
 * Quello che l'azienda può scrivere. Stato e nota della revisione NON ci sono: chi salvava una pagina aperta da prima
 * riscriveva anche quelli, e un'approvazione appena arrivata tornava «da compilare».
 */
const CAMPI = [
  "ragione_sociale", "partita_iva", "codice_fiscale", "tipo_soggetto", "indirizzo", "civico", "citta", "cap", "provincia",
  "paese", "email_contatto", "telefono_contatto", "doc_identita_path", "doc_indirizzo_path", "doc_visura_path",
] as const satisfies ReadonlyArray<keyof Compliance>;

/**
 * Dati normativi telefonia, compilati DALL'AZIENDA stessa (white-label): ogni azienda
 * inserisce i propri dati e carica i propri documenti → la responsabilità del numero
 * è sua, non della piattaforma. All'invio si crea il requirement group su Telnyx.
 */
export function TelephonyComplianceCard({ evidenziata = false }: { evidenziata?: boolean }) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const { role } = useAuth();
  const isAdmin = role === "super_admin";
  const queryClient = useQueryClient();
  // Solo quello che si è scritto qui: il resto si legge dal database (o, la prima volta, dal Profilo aziendale).
  const [modifiche, setModifiche] = useState<Partial<Compliance>>({});
  const [uploading, setUploading] = useState<string | null>(null);
  const [apertaAMano, setApertaAMano] = useState<boolean | null>(null);
  // Arrivando dalla ricerca o da un rimando la sezione è già aperta.
  const [arrivata, setArrivata] = useState(evidenziata);
  if (evidenziata && !arrivata) setArrivata(true);
  const aperta = apertaAMano ?? arrivata;

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["telephony-compliance", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_telephony_compliance" as never)
        .select("*")
        .eq("company_id", companyId!)
        .maybeSingle();
      if (error && error.code !== "PGRST116") throw error;
      return (data as unknown as Compliance) ?? null;
    },
  });
  // Quello che sta già nel Profilo aziendale non si riscrive: la prima volta il modulo parte da lì.
  const { data: profilo, isPending: caricaProfilo } = useQuery({
    queryKey: ["telephony-compliance-profilo", companyId],
    enabled: !!companyId && data === null,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("name, business_name, vat_number, fiscal_code, email, legal_address, legal_city, legal_postal_code, legal_province")
        .eq("id", companyId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const letti: Compliance = { ...EMPTY, ...(data ?? daProfilo(profilo)) };
  const form: Compliance = { ...letti, ...modifiche };
  useSettingsDraftGuard(CAMPI.some((c) => c in modifiche && (modifiche[c] ?? "") !== (letti[c] ?? "")));

  const set = (k: keyof Compliance, v: string) => setModifiche((f) => ({ ...f, [k]: v }));
  const locked = form.stato === "in_revisione" || form.stato === "approvato";

  const save = useMutation({
    mutationFn: async (patch?: Partial<Compliance>) => {
      if (!companyId) throw new MessaggioPerUtente(t("Azienda non disponibile"));
      const scritti = { ...form, ...patch };
      const row = {
        company_id: companyId,
        ...Object.fromEntries(CAMPI.map((c) => [c, scritti[c]])),
        updated_at: new Date().toISOString(),
      };
      const { data: salvate, error } = await supabase.from("company_telephony_compliance" as never)
        .upsert(row as never, { onConflict: "company_id" } as never)
        .select("id");
      if (error) throw error;
      if (righeToccate(salvate) === 0) throw new MessaggioPerUtente(t("Non salvato: il tuo utente non può modificare questi dati."));
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["telephony-compliance"] }); },
  });

  const uploadDoc = async (field: "doc_identita_path" | "doc_indirizzo_path" | "doc_visura_path", file: File) => {
    if (!companyId) return;
    setUploading(field);
    let caricato = false;
    try {
      const ext = file.name.split(".").pop() || "pdf";
      const path = `${companyId}/${field}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("telephony-compliance").upload(path, file, { upsert: true });
      if (error) throw error;
      caricato = true;
      setModifiche((f) => ({ ...f, [field]: path }));
      await save.mutateAsync({ [field]: path } as Partial<Compliance>);
      toast.success(t("Documento caricato"));
    } catch (e) {
      toast.error(t(motivoDelRifiuto(e, caricato ? t("Il documento è caricato ma non salvato: premi «Salva bozza».") : t("Documento non caricato. Riprova."))));
    } finally {
      setUploading(null);
    }
  };

  const submit = useMutation({
    mutationFn: async () => {
      // Validazione minima lato client.
      const missing: string[] = [];
      if (!form.ragione_sociale) missing.push(t("Ragione sociale"));
      if (!form.partita_iva) missing.push(t("Partita IVA"));
      if (!form.indirizzo || !form.citta || !form.cap) missing.push(t("Indirizzo completo"));
      if (!form.doc_identita_path) missing.push(t("Documento d'identità"));
      if (!form.doc_indirizzo_path) missing.push(t("Prova di indirizzo"));
      if (missing.length) throw new MessaggioPerUtente(t("Mancano: {elenco}", { elenco: missing.join(", ") }));
      await save.mutateAsync(undefined);
      // Lo stato «In revisione» lo scrive il server, dopo i suoi controlli: se si scriveva prima e l'invio falliva, il
      // modulo restava bloccato senza che nessuno avesse ricevuto niente.
      const { data, error } = await supabase.functions.invoke("telnyx-requirement-group", {
        body: { company_id: companyId, action: "submit" },
      });
      if (error) throw error;
      if ((data as { error?: string } | null)?.error) throw new Error((data as { error?: string }).error);
    },
    onSuccess: () => toast.success(t("Dati inviati: ora sono in revisione.")),
    onError: (e: unknown) => toast.error(t(motivoDelRifiuto(e, t("Dati salvati ma non inviati. Riprova tra poco.")))),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["telephony-compliance"] });
      queryClient.invalidateQueries({ queryKey: ["telephony-compliance-stato"] });
    },
  });

  // Revisione super_admin: approva/rifiuta la riga dell'azienda.
  const review = useMutation({
    mutationFn: async ({ stato, nota }: { stato: "approvato" | "rifiutato"; nota?: string }) => {
      const { data: toccate, error } = await supabase.from("company_telephony_compliance" as never)
        .update({ stato, note_revisione: nota ?? null, updated_at: new Date().toISOString() } as never)
        .eq("company_id", companyId!)
        .select("id");
      if (error) throw error;
      if (righeToccate(toccate) === 0) throw new Error("nessuna riga toccata");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["telephony-compliance"] });
      queryClient.invalidateQueries({ queryKey: ["telephony-compliance-stato"] });
      toast.success(t("Stato aggiornato"));
    },
    onError: (e: unknown) => toast.error(t(motivoDelRifiuto(e, t("Operazione non riuscita. Riprova.")))),
  });

  const viewDoc = async (path: string | null) => {
    if (!path) return;
    const { data } = await supabase.storage.from("telephony-compliance").createSignedUrl(path, 120);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener");
  };

  const meta = STATO_META[form.stato] ?? STATO_META.da_compilare;
  const StatoIcon = meta.icon;

  const occupato = save.isPending || submit.isPending || uploading !== null;
  const nonCaricato = isPending || (data === null && caricaProfilo);

  return (
    <SezioneImpostazione
      id="dati-normativi"
      titolo={t("Dati per comprare un numero")}
      descrizione={t("La legge chiede chi è il titolare del numero: i dati dell'azienda e due documenti.")}
      evidenziata={evidenziata}
      azione={data !== undefined && (
        <>
          <Badge variant="outline" className={`gap-1 ${meta.cls}`}><StatoIcon className="h-3.5 w-3.5" /> {t(meta.label)}</Badge>
          <Button type="button" size="sm" variant="outline" data-guide-id={!aperta && !locked ? "integrazioni-tel-compila" : undefined} aria-expanded={aperta} className="max-md:h-11" onClick={() => setApertaAMano(!aperta)}>
            {aperta ? t("Chiudi") : locked ? t("Vedi") : t("Compila")}
          </Button>
        </>
      )}
    >
      {form.stato === "rifiutato" && form.note_revisione && (
        <p data-guide-id="integrazioni-tel-rifiuto" className="px-4 py-3 text-sm text-destructive"><strong>{t("Rifiutato:")}</strong> {form.note_revisione}</p>
      )}
      {isError && <ScelteNonLette bozzaTenuta={data !== undefined} onRiprova={() => void refetch()} />}
      {(!isError || data !== undefined) && aperta && (
      <div className="space-y-4 px-4 py-3">
        {nonCaricato ? (
          <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <fieldset data-guide-id="integrazioni-tel-dati" disabled={locked || occupato} className="space-y-4 disabled:opacity-80">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("Ragione sociale *")}><Input className="max-md:h-11" value={form.ragione_sociale ?? ""} onChange={(e) => set("ragione_sociale", e.target.value)} /></Field>
              <Field label={t("Partita IVA *")}><Input className="max-md:h-11" value={form.partita_iva ?? ""} onChange={(e) => set("partita_iva", e.target.value)} placeholder="IT01234567890" /></Field>
              <Field label={t("Codice fiscale")}><Input className="max-md:h-11" value={form.codice_fiscale ?? ""} onChange={(e) => set("codice_fiscale", e.target.value)} /></Field>
              <Field label={t("Email di contatto")}><Input className="max-md:h-11" value={form.email_contatto ?? ""} onChange={(e) => set("email_contatto", e.target.value)} type="email" /></Field>
            </div>
            <div data-guide-id="integrazioni-tel-indirizzo" className="grid gap-3 sm:grid-cols-6">
              <div className="sm:col-span-4"><Field label={t("Indirizzo *")}><CampoIndirizzo
                aria-label={t("Indirizzo")}
                value={form.indirizzo ?? ""}
                onChange={(v) => set("indirizzo", v)}
                onScegli={(a) => {
                  const { strada, civico } = separaCivico(a.via);
                  setModifiche((f) => ({ ...f, ...campiDaTrovato(a, { via: "indirizzo", citta: "citta", cap: "cap", provincia: "provincia" }), indirizzo: strada, civico }));
                }}
              /></Field></div>
              <div className="sm:col-span-2"><Field label={t("Civico")}><Input className="max-md:h-11" value={form.civico ?? ""} onChange={(e) => set("civico", e.target.value)} /></Field></div>
              <div className="sm:col-span-2"><Field label={t("Città *")}><Input className="max-md:h-11" value={form.citta ?? ""} onChange={(e) => set("citta", e.target.value)} /></Field></div>
              <div className="sm:col-span-1"><Field label={t("CAP *")}><Input className="max-md:h-11" value={form.cap ?? ""} onChange={(e) => set("cap", e.target.value)} /></Field></div>
              <div className="sm:col-span-1"><Field label={t("Prov.")}><Input className="max-md:h-11" value={form.provincia ?? ""} onChange={(e) => set("provincia", e.target.value)} maxLength={2} /></Field></div>
              <div className="sm:col-span-2"><Field label={t("Paese")}><Input className="max-md:h-11" value={form.paese ?? "IT"} onChange={(e) => set("paese", e.target.value)} maxLength={2} /></Field></div>
            </div>

            <div data-guide-id="integrazioni-tel-documenti" className="grid gap-3 sm:grid-cols-3">
              <DocUpload label={t("Documento titolare *")} path={form.doc_identita_path} busy={uploading === "doc_identita_path"} onPick={(f) => uploadDoc("doc_identita_path", f)} />
              <DocUpload label={t("Prova indirizzo *")} path={form.doc_indirizzo_path} busy={uploading === "doc_indirizzo_path"} onPick={(f) => uploadDoc("doc_indirizzo_path", f)} />
              <DocUpload label={t("Visura/CCIAA")} path={form.doc_visura_path} busy={uploading === "doc_visura_path"} onPick={(f) => uploadDoc("doc_visura_path", f)} />
            </div>
          </fieldset>
        )}

        {/* Revisione piattaforma (solo super_admin) */}
        {isAdmin && data && (
          <div className="space-y-2 border-t pt-3">
            <p className="text-xs font-semibold text-muted-foreground">{t("Revisione piattaforma (super_admin)")}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" className="max-md:h-11" onClick={() => viewDoc(form.doc_identita_path)} disabled={!form.doc_identita_path}>{t("Documento identità")}</Button>
              <Button variant="outline" size="sm" className="max-md:h-11" onClick={() => viewDoc(form.doc_indirizzo_path)} disabled={!form.doc_indirizzo_path}>{t("Prova indirizzo")}</Button>
              <Button variant="outline" size="sm" className="max-md:h-11" onClick={() => viewDoc(form.doc_visura_path)} disabled={!form.doc_visura_path}>{t("Visura")}</Button>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <Button size="sm" className="max-md:h-11" onClick={() => review.mutate({ stato: "approvato" })} disabled={review.isPending}>{t("Approva")}</Button>
              <Button size="sm" variant="outline" className="text-destructive max-md:h-11" onClick={() => { const n = window.prompt(t("Motivo del rifiuto:")); if (n !== null) review.mutate({ stato: "rifiutato", nota: n.trim() || "Documenti non validi" }); }} disabled={review.isPending}>{t("Rifiuta")}</Button>
            </div>
          </div>
        )}

        {!locked && !nonCaricato && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" size="sm" className="max-md:h-11" disabled={occupato} onClick={() => save.mutate(undefined, {
              onSuccess: () => toast.success(t("Salvato")),
              onError: (e) => toast.error(t(motivoDelRifiuto(e, t("Operazione non riuscita. Riprova.")))),
            })}>
              {t("Salva bozza")}
            </Button>
            <Button size="sm" className="max-md:h-11" data-guide-id="integrazioni-tel-invia" onClick={() => submit.mutate()} disabled={occupato}>
              {submit.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{t("Invia i dati")}
            </Button>
          </div>
        )}
      </div>
      )}
    </SezioneImpostazione>
  );
}

function Field({ label, children }: { label: string; children: React.ReactElement<{ id?: string }> }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      {cloneElement(children, { id })}
    </div>
  );
}

function DocUpload({ label, path, busy, onPick }: { label: string; path: string | null; busy: boolean; onPick: (f: File) => void }) {
  const t = useT();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <input ref={ref} type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ""; }} />
      <Button type="button" variant="outline" size="sm" aria-label={`${label}: ${path ? t("Caricato — sostituisci") : t("Carica file")}`} className="w-full justify-start font-normal max-md:h-11" onClick={() => ref.current?.click()} disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : path ? <FileCheck2 className="h-4 w-4 mr-2 text-emerald-600" /> : <Upload className="h-4 w-4 mr-2" />}
        {path ? t("Caricato — sostituisci") : t("Carica file")}
      </Button>
    </div>
  );
}
