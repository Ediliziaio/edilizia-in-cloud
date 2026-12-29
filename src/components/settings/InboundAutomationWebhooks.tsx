/**
 * Webhook in ingresso: un altro programma (sito, landing, centralino…) manda dati qui e fa partire un'automazione.
 *
 * La mappa dei campi resta il JSON che valida il server (`_shared/inboundAutomationWebhook.ts`), ma si compila coi
 * campi: il testo JSON è un'alternativa per chi lo preferisce, e i due scrivono sullo stesso valore.
 */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Copy, Loader2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { supabase } from "@/integrations/supabase/client";
import { motivoEdge } from "@/lib/edgeFunctionError";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { mapInboundPayload, validateInboundMapping } from "../../../supabase/functions/_shared/inboundAutomationWebhook";

interface Endpoint { id: string; name: string; flow_id: string; is_active: boolean; mapping_json: unknown }
interface Ricevuta { id: string; endpoint_id: string; event_id: string; is_test: boolean; received_at: string }
interface Mappa {
  entity_type: "contact" | "opportunity";
  entity_mode?: "contact_upsert" | "existing_id";
  entity_id_path?: string;
  contact_fields?: Record<string, string>;
  payload_paths: Record<string, string>;
}

const MAPPA_CONTATTO: Mappa = {
  entity_type: "contact", entity_mode: "contact_upsert",
  contact_fields: { first_name: "first_name", last_name: "last_name", email: "email", phone: "phone" },
  payload_paths: { message: "message" },
};
const MAPPA_ESISTENTE: Mappa = { entity_type: "contact", entity_id_path: "contact_id", payload_paths: { message: "message" } };
const ESEMPIO_CONTATTO = { first_name: "Mario", last_name: "Rossi", email: "mario@example.com", phone: "+393331234567", message: "Richiesta informazioni" };
const ESEMPIO_ESISTENTE = { contact_id: "00000000-0000-4000-a000-000000000001", message: "Richiesta informazioni" };
const CAMPI_CONTATTO = [["first_name", "Nome"], ["last_name", "Cognome"], ["email", "Email"], ["phone", "Telefono"]] as const;
const testo = (valore: unknown) => JSON.stringify(valore, null, 2);

function leggiMappa(json: string): Mappa | null {
  try {
    const m = JSON.parse(json) as Mappa;
    return m && typeof m === "object" && m.payload_paths && typeof m.payload_paths === "object" ? m : null;
  } catch { return null; }
}

/** Comando pronto da incollare in un terminale: la prova registra solo la ricevuta, non fa partire niente. */
const comandoProva = (url: string, corpo: string) => `curl -X POST '${url}' \\
  -H 'Authorization: Bearer SEGRETO' \\
  -H 'Content-Type: application/json' \\
  -H "X-Event-ID: prova-$(date +%s)" \\
  -H "X-Webhook-Timestamp: $(date +%s)" \\
  -H 'X-Webhook-Test: 1' \\
  -d '${corpo.replace(/'/g, "'\\''")}'`;

export function InboundAutomationWebhooks({ companyId, canManage }: { companyId: string; canManage: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const conferma = useConfirm();
  const [modulo, setModulo] = useState<Endpoint | "nuovo" | null>(null);
  const [busy, setBusy] = useState(false);
  const [segreto, setSegreto] = useState<{ id: string; name: string; value: string } | null>(null);
  const [visibile, setVisibile] = useState(false);
  useSettingsDraftGuard(!!segreto);

  const indirizzo = (id: string) => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/automation-webhook-in?endpoint=${id}`;
  const copia = async (valore: string) => {
    try { await navigator.clipboard.writeText(valore); toast.success(t("Copiato")); }
    catch { toast.error(t("Non sono riuscito a copiare. Seleziona il testo e copialo a mano.")); }
  };

  const ingressi = useQuery({
    queryKey: ["inbound-webhooks", companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from("automation_webhook_endpoints" as never)
        .select("id,name,flow_id,is_active,mapping_json").eq("company_id", companyId).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as Endpoint[];
    },
  });
  const flussi = useQuery({
    queryKey: ["inbound-webhook-flows", companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from("automation_flows").select("id,name,status")
        .eq("company_id", companyId).is("deleted_at", null).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const ricevute = useQuery({
    queryKey: ["inbound-webhook-receipts", companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from("automation_webhook_receipts" as never)
        .select("id,endpoint_id,event_id,is_test,received_at").eq("company_id", companyId).order("received_at", { ascending: false }).limit(20);
      if (error) throw error;
      return (data ?? []) as unknown as Ricevuta[];
    },
  });

  const esegui = async (body: Record<string, unknown>, nomeIngresso?: string): Promise<boolean> => {
    if (!canManage || busy) return false;
    // Creazione e rotazione restituiscono una chiave visibile una sola volta.
    if (segreto && (body.action === "create" || body.action === "rotate")) return false;
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("automation-webhook-config", { body: { ...body, company_id: companyId } });
      if (error) throw new Error(await motivoEdge(error, t("Configurazione non salvata")));
      if (data?.error) throw new Error(data.error);
      if (data?.secret) { setSegreto({ id: data.id, name: nomeIngresso ?? String(body.name ?? ""), value: data.secret }); setVisibile(false); }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["inbound-webhooks", companyId] }),
        qc.invalidateQueries({ queryKey: ["inbound-webhook-receipts", companyId] }),
      ]);
      toast.success(body.action === "delete" ? t("Ingresso eliminato") : t("Ingresso aggiornato"));
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Operazione non riuscita"));
      return false;
    } finally { setBusy(false); }
  };

  const nuovaChiave = async (e: Endpoint) => {
    if (await conferma({
      title: t("Creare una chiave nuova per «{nome}»?", { nome: e.name }),
      description: t("La chiave di adesso smette subito di funzionare: va sostituita nell'altro programma."),
      confirmLabel: t("Crea la chiave nuova"),
    })) await esegui({ action: "rotate", id: e.id }, e.name);
  };
  const elimina = async (e: Endpoint) => {
    if (await conferma({
      title: t("Eliminare l'ingresso «{nome}»?", { nome: e.name }),
      description: t("L'indirizzo smette di funzionare e spariscono le sue ricevute. L'automazione e i contatti già creati restano. Non si può annullare."),
      confirmLabel: t("Elimina"), variant: "destructive",
    })) await esegui({ action: "delete", id: e.id });
  };

  return (
    <section className="space-y-4" aria-labelledby="inbound-webhook-heading">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 id="inbound-webhook-heading" className="text-lg font-semibold">{t("Ricevi da un altro programma")}</h2>
          <p className="text-sm text-muted-foreground">{t("Un sito, una landing o un altro servizio manda qui i suoi dati e fa partire una tua automazione.")}</p>
        </div>
        <Button size="sm" variant="outline" className="h-9 shrink-0 self-start" disabled={!canManage || busy || !!segreto || ingressi.isLoading || ingressi.isError} onClick={() => setModulo("nuovo")}>
          <Plus className="mr-2 h-4 w-4" />{t("Crea un ingresso")}
        </Button>
      </div>

      {segreto && (
        <div className="space-y-2 rounded-xl border border-primary/40 bg-primary/5 p-4">
          <p className="font-medium">{t("Copia adesso la chiave: non si vedrà più")}</p>
          <p className="break-words">{ingressi.data?.find((e) => e.id === segreto.id)?.name ?? segreto.name}</p>
          <p className="text-sm text-muted-foreground">{t("Va nell'altro programma, nell'intestazione «Authorization: Bearer». Mai nell'indirizzo.")}</p>
          <Input aria-label={t("Chiave dell'ingresso")} type={visibile ? "text" : "password"} readOnly value={segreto.value} className="font-mono text-sm" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void copia(segreto.value)}><Copy className="mr-1 h-4 w-4" />{t("Copia la chiave")}</Button>
            <Button size="sm" variant="outline" onClick={() => setVisibile((v) => !v)}>{visibile ? t("Nascondi") : t("Mostra")}</Button>
            <Button size="sm" variant="ghost" onClick={() => setSegreto(null)}>{t("L'ho salvata")}</Button>
          </div>
        </div>
      )}

      {ingressi.isError ? (
        <p role="alert" className="text-sm">{t("Non riesco a leggere gli ingressi.")} <Button size="sm" variant="outline" onClick={() => void ingressi.refetch()}>{t("Riprova")}</Button></p>
      ) : ingressi.isLoading ? (
        <p className="text-sm text-muted-foreground">{t("Caricamento ingressi…")}</p>
      ) : !ingressi.data?.length ? (
        <Card className="border-dashed"><CardContent className="py-6 text-center text-sm text-muted-foreground">{t("Nessun ingresso configurato.")}</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {ingressi.data.map((e) => {
            const flusso = flussi.data?.find((f) => f.id === e.flow_id);
            const ultima = ricevute.isError ? undefined : ricevute.data?.find((r) => r.endpoint_id === e.id);
            return (
              <Card key={e.id}>
                <CardContent className="space-y-3 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold">{e.name}</h3>
                        {!e.is_active && <Badge variant="outline" className="text-muted-foreground">{t("In pausa")}</Badge>}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {t("Fa partire:")} {flusso?.name ?? (flussi.isLoading ? "…" : t("Non disponibile"))}
                        {ultima && <> · {t("Ultimo arrivo: {quando}", { quando: new Date(ultima.received_at).toLocaleString(intlCampo()) })}</>}
                      </p>
                    </div>
                    <Switch checked={e.is_active} disabled={!canManage || busy} aria-label={t("Attiva l'ingresso {nome}", { nome: e.name })}
                      onCheckedChange={() => void esegui({ action: "toggle", id: e.id, is_active: !e.is_active })} />
                  </div>
                  {!flussi.isLoading && !flussi.isError && flusso?.status !== "published" && (
                    <p className="flex items-start gap-2 text-xs text-orange-700 dark:text-orange-400">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {flusso ? t("L'automazione è in bozza: i dati arrivano, ma finché non la pubblichi non parte.") : t("L'automazione non c'è più: i dati vengono rifiutati.")}
                    </p>
                  )}
                  <div className="flex gap-2">
                    <Input aria-label={t("Indirizzo di {nome}", { nome: e.name })} readOnly value={indirizzo(e.id)} className="min-w-0 flex-1 font-mono text-xs" onFocus={(ev) => ev.currentTarget.select()} />
                    <Button size="sm" variant="outline" className="h-10" onClick={() => void copia(indirizzo(e.id))}><Copy className="mr-1 h-4 w-4" />{t("Copia")}</Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => void copia(comandoProva(indirizzo(e.id), JSON.stringify(esempioPer(e.mapping_json))))}>{t("Copia il comando di prova")}</Button>
                    <Button size="sm" variant="ghost" disabled={!canManage || busy} onClick={() => setModulo(e)}><Pencil className="mr-1 h-4 w-4" />{t("Modifica")}</Button>
                    <Button size="sm" variant="ghost" disabled={!canManage || busy || !!segreto} onClick={() => void nuovaChiave(e)}><RefreshCw className="mr-1 h-4 w-4" />{t("Chiave nuova")}</Button>
                    <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={!canManage || busy} onClick={() => void elimina(e)}><Trash2 className="mr-1 h-4 w-4" />{t("Elimina")}</Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">{t("Ultimi arrivi")}</h3>
          <Button size="sm" variant="ghost" disabled={ricevute.isFetching} onClick={() => void ricevute.refetch()}>
            {ricevute.isError ? t("Riprova") : t("Aggiorna")}
          </Button>
        </div>
        {ricevute.isError ? (
          <p role="alert" className="text-sm">{t("Registro non disponibile.")}</p>
        ) : ricevute.isLoading ? (
          <p role="status" className="text-sm">{t("Caricamento…")}</p>
        ) : !ricevute.data?.length ? (
          <p className="text-sm text-muted-foreground">{t("Nessuna ricevuta.")}</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {ricevute.data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <span className="tabular-nums text-muted-foreground">{new Date(r.received_at).toLocaleString(intlCampo())}</span>
                <span className="font-medium">{ingressi.data?.find((e) => e.id === r.endpoint_id)?.name ?? t("Non disponibile")}</span>
                <Badge variant="outline">{r.is_test ? t("Prova: non parte niente") : t("Passato all'automazione")}</Badge>
                <code className="min-w-0 truncate text-xs text-muted-foreground">{r.event_id}</code>
              </li>
            ))}
          </ul>
        )}
      </div>

      <details className="rounded-xl border bg-card px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">{t("Come si collega l'altro programma")}</summary>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>{t("Nell'automazione scegli la partenza «Webhook in ingresso» e questo ingresso, poi pubblicala.")}</li>
          <li>{t("Dall'altro programma manda una richiesta POST all'indirizzo, con la chiave in «Authorization: Bearer».")}</li>
          <li>{t("Aggiungi X-Event-ID (diverso per ogni invio) e X-Webhook-Timestamp (l'ora in secondi Unix, entro 5 minuti).")}</li>
          <li>{t("Per provare aggiungi X-Webhook-Test: 1. Registriamo l'arrivo e non parte niente.")}</li>
        </ol>
        <p className="mt-2 text-muted-foreground">{t("Lo stesso invio ripetuto conta una volta sola. Al massimo 60 invii al minuto per ingresso.")}</p>
      </details>

      {modulo && (
        <ModuloIngresso
          ingresso={modulo === "nuovo" ? null : modulo} flussi={flussi.data ?? []} busy={busy} canManage={canManage}
          onClose={() => setModulo(null)}
          onSave={async (dati) => {
            const nuovo = modulo === "nuovo";
            if (await esegui({ action: nuovo ? "create" : "update", id: nuovo ? null : modulo.id, ...dati })) setModulo(null);
          }}
        />
      )}
    </section>
  );
}

/** Dati finti che combaciano con la mappa dell'ingresso, percorsi annidati compresi. */
function esempioPer(mappa: unknown): Record<string, unknown> {
  const m = leggiMappa(JSON.stringify(mappa ?? null));
  if (!m) return ESEMPIO_CONTATTO;
  const esito: Record<string, unknown> = {};
  const scrivi = (percorso: string, valore: string) => {
    const parti = percorso.split(".");
    let qui = esito;
    for (const parte of parti.slice(0, -1)) {
      if (typeof qui[parte] !== "object" || qui[parte] === null) qui[parte] = {};
      qui = qui[parte] as Record<string, unknown>;
    }
    qui[parti[parti.length - 1]] = valore;
  };
  for (const [nome, percorso] of Object.entries(m.payload_paths)) scrivi(percorso, nome === "message" ? ESEMPIO_CONTATTO.message : nome);
  if (m.entity_mode === "contact_upsert") {
    for (const [campo, percorso] of Object.entries(m.contact_fields ?? {})) scrivi(percorso, ESEMPIO_CONTATTO[campo as keyof typeof ESEMPIO_CONTATTO] ?? "");
  } else if (m.entity_id_path) scrivi(m.entity_id_path, ESEMPIO_ESISTENTE.contact_id);
  return esito;
}

function ModuloIngresso({ ingresso, flussi, busy, canManage, onClose, onSave }: {
  ingresso: Endpoint | null;
  flussi: { id: string; name: string; status: string | null }[];
  busy: boolean;
  canManage: boolean;
  onClose: () => void;
  onSave: (dati: { name: string; flow_id: string; mapping_json: unknown }) => Promise<void>;
}) {
  const t = useT();
  const iniziale = testo(ingresso?.mapping_json ?? MAPPA_CONTATTO);
  const [nome, setNome] = useState(ingresso?.name ?? "");
  const [flusso, setFlusso] = useState(ingresso?.flow_id ?? "");
  const [json, setJson] = useState(iniziale);
  const [esempio, setEsempio] = useState(testo(esempioPer(ingresso?.mapping_json ?? MAPPA_CONTATTO)));
  const [errore, setErrore] = useState<string | null>(null);
  const sporco = nome !== (ingresso?.name ?? "") || flusso !== (ingresso?.flow_id ?? "") || json !== iniziale;
  const confermaUscita = useSettingsDraftGuard(canManage && (sporco || busy));
  const mappa = useMemo(() => leggiMappa(json), [json]);
  const creaContatto = mappa?.entity_mode === "contact_upsert";

  const cambia = (nuova: Mappa) => { setJson(testo(nuova)); setErrore(null); };
  const scegli = (nuova: Mappa) => { cambia(nuova); setEsempio(testo(esempioPer(nuova))); };
  const cambiaCampo = (campo: string, percorso: string) => {
    if (!mappa) return;
    const campi = { ...mappa.contact_fields };
    if (percorso.trim()) campi[campo] = percorso.trim(); else delete campi[campo];
    cambia({ ...mappa, contact_fields: campi });
  };

  const anteprima = useMemo(() => {
    try { return { ok: true, testo: testo(mapInboundPayload(JSON.parse(json), JSON.parse(esempio))) }; }
    catch (e) { return { ok: false, testo: e instanceof SyntaxError || !(e instanceof Error) ? t("Il testo non è un JSON valido.") : e.message }; }
  }, [json, esempio, t]);

  const salva = () => {
    try {
      const pulita = validateInboundMapping(JSON.parse(json));
      setErrore(null);
      void onSave({ name: nome.trim(), flow_id: flusso, mapping_json: pulita });
    } catch (e) {
      setErrore(e instanceof SyntaxError || !(e instanceof Error) ? t("Il testo non è un JSON valido.") : e.message);
    }
  };
  const chiudi = () => { if (!busy && confermaUscita()) onClose(); };

  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto) chiudi(); }}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{ingresso ? t("Modifica ingresso") : t("Nuovo ingresso")}</DialogTitle>
          <DialogDescription>{t("Scegli cosa fare coi dati che arrivano e come si chiamano i campi nell'altro programma.")}</DialogDescription>
        </DialogHeader>
        <fieldset disabled={!canManage || busy} className="min-w-0 space-y-5 py-2">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="inbound-name">{t("Nome")}</Label>
              <Input id="inbound-name" value={nome} maxLength={100} onChange={(e) => setNome(e.target.value)} placeholder={t("Es. Lead dal sito")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="inbound-flow">{t("Automazione da far partire")}</Label>
              <UniformSelect id="inbound-flow" className="h-10 w-full rounded border bg-background px-3" value={flusso} disabled={!canManage || busy || !!ingresso} onChange={(e) => setFlusso(e.target.value)}>
                <option value="">{t("Scegli un'automazione")}</option>
                {flussi.map((f) => <option key={f.id} value={f.id}>{f.name}{f.status === "published" ? "" : ` · ${t("non pubblicato")}`}</option>)}
              </UniformSelect>
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t("Cosa fare coi dati")}</Label>
            <div role="radiogroup" aria-label={t("Cosa fare coi dati")} className="grid gap-2 sm:grid-cols-2">
              {([
                [true, t("Crea o completa un contatto"), t("Lo riconosciamo da email o telefono. Se c'è già, aggiungiamo solo quello che manca."), MAPPA_CONTATTO],
                [false, t("Usa una scheda che esiste già"), t("L'altro programma conosce il codice del contatto o dell'opportunità."), MAPPA_ESISTENTE],
              ] as const).map(([crea, titolo, spiega, modello]) => (
                <button key={titolo} type="button" role="radio" aria-checked={creaContatto === crea} onClick={() => { if (creaContatto !== crea) scegli(modello); }}
                  className={`rounded-lg border p-3 text-left ${creaContatto === crea ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}>
                  <span className="block text-sm font-medium">{titolo}</span>
                  <span className="block text-xs text-muted-foreground">{spiega}</span>
                </button>
              ))}
            </div>
          </div>

          {mappa ? (
            <div className="space-y-3">
              <div>
                <p className="text-sm font-medium">{t("Come si chiamano i campi nell'altro programma")}</p>
                <p className="text-xs text-muted-foreground">{t("Se un campo sta dentro un altro, usa il punto: cliente.email")}</p>
              </div>
              {creaContatto ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {CAMPI_CONTATTO.map(([campo, etichetta]) => (
                    <div key={campo} className="space-y-1">
                      <Label htmlFor={`inbound-${campo}`} className="text-xs">{t(etichetta)}</Label>
                      <Input id={`inbound-${campo}`} className="font-mono text-sm" value={mappa.contact_fields?.[campo] ?? ""} onChange={(e) => cambiaCampo(campo, e.target.value)} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="inbound-tipo" className="text-xs">{t("Tipo di scheda")}</Label>
                    <UniformSelect id="inbound-tipo" className="h-10 w-full rounded border bg-background px-3" value={mappa.entity_type} onChange={(e) => cambia({ ...mappa, entity_type: e.target.value as Mappa["entity_type"] })}>
                      <option value="contact">{t("Contatto")}</option>
                      <option value="opportunity">{t("Opportunità")}</option>
                    </UniformSelect>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="inbound-codice" className="text-xs">{t("Campo col codice della scheda")}</Label>
                    <Input id="inbound-codice" className="font-mono text-sm" value={mappa.entity_id_path ?? ""} onChange={(e) => cambia({ ...mappa, entity_id_path: e.target.value.trim() })} />
                  </div>
                </div>
              )}
              <CampiAutomazione mappa={mappa} onChange={cambia} />
            </div>
          ) : <p role="alert" className="text-sm text-destructive">{t("Il testo non è un JSON valido.")}</p>}

          <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">{t("Controlla con un esempio")}</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="inbound-example" className="text-xs">{t("Dati mandati dall'altro programma")}</Label>
                <Textarea id="inbound-example" rows={9} className="font-mono text-xs" value={esempio} onChange={(e) => setEsempio(e.target.value)} />
              </div>
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-medium">{t("Cosa leggiamo noi")}</p>
                <pre role="status" aria-label={t("Cosa leggiamo noi")} className={`max-h-56 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs ${anteprima.ok ? "" : "text-destructive"}`}>{anteprima.testo}</pre>
              </div>
            </div>
          </details>

          <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">{t("Modifica come testo JSON")}</summary>
            <Textarea aria-label={t("Modifica come testo JSON")} rows={9} className="mt-3 font-mono text-xs" value={json} onChange={(e) => { setJson(e.target.value); setErrore(null); }} />
          </details>
          {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
        </fieldset>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={chiudi}>{t("Annulla")}</Button>
          <Button onClick={salva} disabled={!canManage || busy || nome.trim().length < 3 || !flusso}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{ingresso ? t("Salva modifiche") : t("Crea ingresso")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Gli altri dati da passare all'automazione: nome usato nel flusso → campo ricevuto. */
function CampiAutomazione({ mappa, onChange }: { mappa: Mappa; onChange: (m: Mappa) => void }) {
  const t = useT();
  const righe = Object.entries(mappa.payload_paths);
  const scrivi = (nuove: [string, string][]) => onChange({ ...mappa, payload_paths: Object.fromEntries(nuove) });
  const aggiungi = () => {
    let n = righe.length + 1;
    while (mappa.payload_paths[`campo${n}`] !== undefined) n++;
    scrivi([...righe, [`campo${n}`, `campo${n}`]]);
  };
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium">{t("Altri dati da passare all'automazione")}</p>
      {righe.map(([nome, percorso], i) => (
        // La chiave è la posizione: col nome come chiave il campo perderebbe il cursore a ogni lettera.
        <div key={i} className="flex items-center gap-2">
          <Input aria-label={t("Nome nell'automazione, riga {n}", { n: i + 1 })} className="min-w-0 flex-1 font-mono text-sm" value={nome}
            onChange={(e) => { const nuovo = e.target.value.trim(); if (nuovo !== nome && mappa.payload_paths[nuovo] !== undefined) return; scrivi(righe.map((r, j) => j === i ? [nuovo, r[1]] : r)); }} />
          <span aria-hidden className="text-muted-foreground">←</span>
          <Input aria-label={t("Campo ricevuto, riga {n}", { n: i + 1 })} className="min-w-0 flex-1 font-mono text-sm" value={percorso}
            onChange={(e) => scrivi(righe.map((r, j) => j === i ? [r[0], e.target.value.trim()] : r))} />
          <Button type="button" size="icon" variant="ghost" aria-label={t("Togli la riga {n}", { n: i + 1 })} onClick={() => scrivi(righe.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" disabled={righe.length >= 32} onClick={aggiungi}><Plus className="mr-1 h-4 w-4" />{t("Aggiungi un dato")}</Button>
    </div>
  );
}
