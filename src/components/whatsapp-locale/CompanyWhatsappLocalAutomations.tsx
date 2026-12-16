import { UniformSelect } from "@/components/ui/uniform-select";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import {
  companyWaInvoke,
  useCompanyWhatsappLocale,
} from "@/hooks/useCompanyWhatsappLocale";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CompanyWhatsappQueueAttachment } from "@/components/flow-builder/config-panels/CompanyWhatsappQueueAttachment";
import { Link } from "react-router-dom";
import { toast } from "sonner";
type Node = {
  id: string;
  node_type: string;
  config_json: Record<string, unknown>;
  label?: string;
};
type Flow = {
  id: string;
  name: string;
  status: string;
  created_by: string;
  nodes: Node[];
  connections: unknown[];
};
type Contact = {
  id: string;
  first_name?: string;
  last_name?: string;
  phone?: string;
  marketing_consent?: boolean;
};
const triggerValues = [{
  id: "manuale_whatsapp_locale",
  label: "Avvio manuale al contatto scelto",
}, {
  id: "whatsapp_locale_azienda_ricevuto",
  label: "Messaggio ricevuto su WhatsApp Locale",
}];
const localEnabled = import.meta.env.DEV &&
  import.meta.env.VITE_COMPANY_OPENWA_LOCAL === "1";
export default function CompanyWhatsappLocalAutomations() {
  const { effectiveCompany } = useAuth();
  return effectiveCompany?.id
    ? <Workspace key={effectiveCompany.id} companyId={effectiveCompany.id} />
    : <p>Seleziona un’azienda.</p>;
}
function Workspace({ companyId }: { companyId: string }) {
  const p = usePermissions(), { user } = useAuth(), client = useQueryClient();
  const status = useCompanyWhatsappLocale(companyId, !p.isLoading);
  const canManage = !p.isLoading && !p.solaLettura &&
    p.canManageCompanyWhatsappQueue;
  const flows = useQuery({
    queryKey: ["local-wa-automations", companyId],
    enabled: localEnabled && !p.isLoading,
    queryFn: () =>
      companyWaInvoke<{ flows: Flow[] }>("automation_list", companyId),
    refetchInterval: 10000,
    retry: false,
  });
  const cloud = useQuery({
    queryKey: ["local-wa-hosted-flows-readonly", companyId],
    enabled: localEnabled && !p.isLoading,
    queryFn: async () => {
      const { data, error } = await supabase.from("automation_flows").select(
        "id,name,status",
      ).eq("company_id", companyId).is("deleted_at", null).order("updated_at", {
        ascending: false,
      }).limit(50);
      if (error) throw error;
      return data;
    },
    retry: false,
  });
  const [id, setId] = useState<string | null>(null),
    [name, setName] = useState(""),
    [trigger, setTrigger] = useState("manuale_whatsapp_locale"),
    [session, setSession] = useState(""),
    [message, setMessage] = useState(""),
    [purpose, setPurpose] = useState("marketing"),
    [start, setStart] = useState("08:00"),
    [end, setEnd] = useState("20:00"),
    [waitReply, setWaitReply] = useState(false),
    [attachment, setAttachment] = useState<Record<string, unknown> | null>(
      null,
    );
  const [search, setSearch] = useState(""),
    [contactId, setContactId] = useState("");
  const request = useRef<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const revision = useRef(0);
  const markDirty = () => {
    revision.current++;
    setDirty(true);
  };
  const contacts = useQuery({
    queryKey: ["local-wa-automation-contacts", companyId, search],
    enabled: canManage && search.trim().length >= 2,
    queryFn: () =>
      companyWaInvoke<{ contacts: Contact[] }>(
        "automation_contacts",
        companyId,
        { search },
      ),
    retry: false,
  });
  const history = useQuery({
    queryKey: ["local-wa-automation-history", companyId, id],
    enabled: !!id && !p.isLoading,
    queryFn: () =>
      companyWaInvoke<
        {
          runs: Record<string, unknown>[];
          steps: Record<string, unknown>[];
          jobs: Record<string, unknown>[];
        }
      >("automation_history", companyId, { flow_id: id }),
    refetchInterval: 5000,
    retry: false,
  });
  useEffect(() => {
    request.current = null;
  }, [id, contactId]);
  const connected = status.data?.sessions.some((s) =>
    s.id === session && s.state === "connected"
  );
  function edit(flow?: Flow) {
    if(save.isPending||run.isPending||pause.isPending)return;
    revision.current++;
    setDirty(false);
    setId(flow?.id ?? null);
    setName(flow?.name ?? "");
    const t = flow?.nodes.find((n) => n.node_type === "trigger");
    const a = flow?.nodes.find((n) =>
      n.node_type === "action" &&
      n.config_json.item_id === "invia_whatsapp_locale_azienda"
    );
    setTrigger(String(t?.config_json.item_id ?? "manuale_whatsapp_locale"));
    setSession(String(a?.config_json.sessione_locale ?? ""));
    setMessage(String(a?.config_json.messaggio ?? ""));
    setPurpose(String(a?.config_json.finalita ?? "marketing"));
    setStart(String(a?.config_json.finestra_inizio ?? "08:00"));
    setEnd(String(a?.config_json.finestra_fine ?? "20:00"));
    setAttachment(
      (a?.config_json.allegato_locale as Record<string, unknown>) ?? null,
    );
    setWaitReply(
      !!flow?.nodes.some((n) =>
        n.config_json.item_id === "attendi_risposta_whatsapp_locale"
      ),
    );
    setContactId("");
    setSearch("");
  }
  function graph() {
    const triggerId =
        selected?.nodes.find((n) => n.node_type === "trigger")?.id ??
          crypto.randomUUID(),
      sendId =
        selected?.nodes.find((n) =>
          n.config_json.item_id === "invia_whatsapp_locale_azienda"
        )?.id ?? crypto.randomUUID(),
      waitId =
        selected?.nodes.find((n) =>
          n.config_json.item_id === "attendi_risposta_whatsapp_locale"
        )?.id ?? crypto.randomUUID();
    const nodes: Node[] = [{
      id: triggerId,
      node_type: "trigger",
      config_json: {
        item_id: trigger,
        provider: "openwa",
        sessione_locale: session,
      },
      label: triggerValues.find((t) => t.id === trigger)?.label,
    }, {
      id: sendId,
      node_type: "action",
      config_json: {
        item_id: "invia_whatsapp_locale_azienda",
        provider: "openwa",
        sessione_locale: session,
        messaggio: message,
        finalita: purpose,
        finestra_inizio: start,
        finestra_fine: end,
        allegato_locale: attachment,
      },
      label: "Invia WhatsApp Locale aziendale",
    }];
    const connections = [{
      id: crypto.randomUUID(),
      from_node_id: triggerId,
      to_node_id: sendId,
      label: null as null,
    }];
    if (waitReply) {
      nodes.push({
        id: waitId,
        node_type: "action",
        config_json: {
          item_id: "attendi_risposta_whatsapp_locale",
          sessione_locale: session,
          timeout_minuti: 1440,
        },
        label: "Attendi risposta WhatsApp Locale",
      });
      connections.push({
        id: crypto.randomUUID(),
        from_node_id: sendId,
        to_node_id: waitId,
        label: null as null,
      });
    }
    return { nodes, connections };
  }
  const save = useMutation({
    mutationFn: async (publish: boolean) => {
      if (!canManage) throw new Error("Non autorizzato");
      if (!name.trim() || (publish && (!session || (!message.trim() && !attachment)))) {
        throw new Error("Completa nome, numero e messaggio o allegato.");
      }
      return companyWaInvoke<{ flow: Flow }>("automation_save", companyId, {
        id,
        name: name.trim(),
        status: publish ? "published" : "draft",
        ...graph(),
      });
    },
    onMutate: () => ({ revision: revision.current }),
    onSuccess: async (data, _variables, context) => {
      if (context?.revision === revision.current) setDirty(false);
      setId(data.flow.id);
      await client.invalidateQueries({
        queryKey: ["local-wa-automations", companyId],
      });
      toast.success("Automazione salvata sul Mac");
    },
    onError: (e) => toast.error(e.message),
  });
  const run = useMutation({
    mutationFn: async () => {
      if (!id || !contactId || !canManage || !connected) {
        throw new Error("Scegli un contatto e collega il numero aziendale.");
      }
      request.current ??= crypto.randomUUID();
      return companyWaInvoke("automation_run", companyId, {
        flow_id: id,
        contact_id: contactId,
        event_id: request.current,
      });
    },
    onSuccess: async () => {
      request.current=null;
      await client.invalidateQueries({
        queryKey: ["local-wa-automation-history", companyId, id],
      });
      toast.success("Avvio registrato: controlla lo stato dell’esecuzione.");
    },
    onError: (e) => toast.error(e.message),
  });
  const selected = flows.data?.flows.find((f) => f.id === id);
  const canEdit = canManage && (!selected || selected.created_by === user?.id);
  const pause = useMutation({
    mutationFn: async () => {
      if (!selected || !canEdit) throw new Error("Non autorizzato");
      return companyWaInvoke("automation_save", companyId, {
        id: selected.id,
        name: selected.name,
        status: "draft",
        nodes: selected.nodes,
        connections: selected.connections,
      });
    },
    onSuccess: async () => {
      await client.invalidateQueries({
        queryKey: ["local-wa-automations", companyId],
      });
      toast.success("Automazione Locale disattivata");
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-semibold">Automazioni WhatsApp</h1>
        <p className="text-sm text-muted-foreground">
          Meta e WhatsApp Locale usano azioni, numeri ed eventi distinti. I
          flussi Locale di questa prova vengono salvati ed eseguiti sul Mac.
        </p>
      </header>
      <Tabs defaultValue="locale">
        <TabsList>
          <TabsTrigger value="locale">WhatsApp Locale</TabsTrigger>
          <TabsTrigger value="meta">Automazioni esistenti · cloud</TabsTrigger>
        </TabsList>
        <TabsContent value="meta">
          <div className="rounded-lg border p-4 space-y-3">
            <h2 className="font-semibold">Automazioni cloud · sola lettura</h2>
            <p className="text-sm text-muted-foreground">
              I flussi esistenti mantengono le proprie azioni Meta e gli altri
              canali. Non vengono convertiti né avviati da questa prova locale.
            </p>
            {cloud.isError
              ? <p role="alert">Impossibile leggere i flussi cloud.</p>
              : cloud.isPending
              ? <p role="status">Caricamento…</p>
              : cloud.data?.length
              ? cloud.data.map((f) => (
                <div
                  key={f.id}
                  className="flex justify-between gap-2 border-b py-2"
                >
                  <span>{f.name}</span>
                  <Badge variant="secondary">{f.status}</Badge>
                </div>
              ))
              : <p>Nessun flusso cloud visibile.</p>}
          </div>
        </TabsContent>
        <TabsContent value="locale">
          <div className="grid gap-5 lg:grid-cols-[minmax(220px,1fr)_minmax(0,2fr)]">
            <aside className="space-y-3">
              <Button disabled={!canManage||save.isPending||run.isPending||pause.isPending} onClick={() => edit()}>
                Nuova automazione Locale
              </Button>
              {flows.isError
                ? (
                  <p role="alert">
                    Impossibile caricare le automazioni locali.
                  </p>
                )
                : flows.isPending
                ? <p role="status">Caricamento…</p>
                : flows.data?.flows.length
                ? flows.data.flows.map((f) => (
                  <button
                    key={f.id}
                    disabled={save.isPending||run.isPending||pause.isPending}
                  onClick={() => edit(f)}
                    className="block w-full rounded-lg border p-3 text-left"
                  >
                    <span className="block font-medium">{f.name}</span>
                    <Badge variant="secondary">
                      WhatsApp Locale · {f.status}
                    </Badge>
                  </button>
                ))
                : (
                  <p className="text-sm text-muted-foreground">
                    Nessuna automazione Locale creata.
                  </p>
                )}
            </aside>
            <div className="space-y-4 rounded-lg border p-4">
              <h2 className="font-semibold">
                {id
                  ? "Modifica automazione Locale"
                  : "Nuova automazione Locale"}
              </h2>
              <fieldset
                disabled={!canEdit || save.isPending || pause.isPending}
                className="space-y-4"
              >
                <div>
                  <Label htmlFor="local-flow-name">Nome</Label>
                  <Input
                    id="local-flow-name"
                    value={name}
                    onChange={(e) => {
                      markDirty();
                      setName(e.target.value);
                    }}
                  />
                </div>
                <div>
                  <Label htmlFor="local-flow-trigger">Quando parte</Label>
                  <UniformSelect
                    id="local-flow-trigger"
                    className="block w-full rounded border bg-background p-2"
                    value={trigger}
                    onChange={(e) => {
                      markDirty();
                      setTrigger(e.target.value);
                    }}
                  >
                    {triggerValues.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </UniformSelect>
                </div>
                <div>
                  <Label htmlFor="local-flow-session">
                    Numero WhatsApp Locale aziendale
                  </Label>
                  <UniformSelect
                    id="local-flow-session"
                    className="block w-full rounded border bg-background p-2"
                    value={session}
                    onChange={(e) => {
                      markDirty();
                      setSession(e.target.value);
                      setAttachment(null);
                    }}
                  >
                    <option value="">Scegli il numero dell’azienda</option>
                    {status.data?.sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.phone ?? "Numero da abbinare"} · {s.state}
                      </option>
                    ))}
                  </UniformSelect>
                </div>
                <p className="text-sm">
                  Azione: <strong>Invia WhatsApp Locale aziendale</strong>
                </p>
                <div>
                  <Label htmlFor="local-flow-message">
                    Messaggio o didascalia
                  </Label>
                  <Textarea
                    id="local-flow-message"
                    value={message}
                    onChange={(e) => {
                      markDirty();
                      setMessage(e.target.value);
                    }}
                    placeholder="Ciao {{contatto.first_name}}, …"
                  />
                </div>
                <CompanyWhatsappQueueAttachment
                  companyId={companyId}
                  sessionId={session}
                  value={attachment}
                  onChange={(value) => {
                    markDirty();
                    setAttachment(value);
                  }}
                />
                <div>
                  <Label htmlFor="local-flow-purpose">Finalità</Label>
                  <UniformSelect
                    id="local-flow-purpose"
                    className="block w-full rounded border bg-background p-2"
                    value={purpose}
                    onChange={(e) => {
                      markDirty();
                      setPurpose(e.target.value);
                    }}
                  >
                    <option value="marketing">
                      Marketing · consenso registrato obbligatorio
                    </option>
                    <option value="transactional">
                      Comunicazione operativa richiesta
                    </option>
                  </UniformSelect>
                </div>
                <div className="flex flex-wrap gap-3">
                  <div>
                    <Label htmlFor="local-flow-start">
                      Invia dalle (Italia)
                    </Label>
                    <Input
                      id="local-flow-start"
                      type="time"
                      value={start}
                      onChange={(e) => {
                        markDirty();
                        setStart(e.target.value);
                      }}
                    />
                  </div>
                  <div>
                    <Label htmlFor="local-flow-end">
                      Invia fino alle (Italia)
                    </Label>
                    <Input
                      id="local-flow-end"
                      type="time"
                      value={end}
                      onChange={(e) => {
                        markDirty();
                        setEnd(e.target.value);
                      }}
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={waitReply}
                    onChange={(e) => {
                      markDirty();
                      setWaitReply(e.target.checked);
                    }}
                  />Attendi la risposta sullo stesso numero (massimo 24 ore)
                </label>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => save.mutate(false)}>
                    Salva bozza
                  </Button>
                  <Button onClick={() => save.mutate(true)}>
                    Attiva automazione Locale
                  </Button>
                </div>
              </fieldset>
              {selected?.status === "published" && (
                <Button
                  variant="outline"
                  disabled={!canEdit || pause.isPending || save.isPending}
                  onClick={() => pause.mutate()}
                >
                  Disattiva automazione Locale
                </Button>
              )}
              {dirty && selected && (
                <p role="status" className="text-sm">
                  Salva le modifiche prima di avviare l’invio.
                </p>
              )}
              {selected?.status === "published" &&
                trigger === "manuale_whatsapp_locale" && (
                <div className="space-y-3 border-t pt-4">
                  <Label htmlFor="local-flow-contact-search">
                    Contatto destinatario
                  </Label>
                  <Input
                    id="local-flow-contact-search"
                    disabled={!canManage}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setContactId("");
                    }}
                    placeholder="Cerca nome o telefono…"
                  />
                  {contacts.isError && (
                    <p role="alert">Impossibile verificare i contatti.</p>
                  )}
                  <UniformSelect
                    aria-label="Scegli contatto destinatario"
                    disabled={!canManage}
                    value={contactId}
                    onChange={(e) => setContactId(e.target.value)}
                    className="block w-full rounded border bg-background p-2"
                  >
                    <option value="">Scegli il contatto</option>
                    {contacts.data?.contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {[c.first_name, c.last_name].filter(Boolean).join(" ")}
                        {" "}
                        · {c.phone}
                      </option>
                    ))}
                  </UniformSelect>
                  <p className="text-sm text-muted-foreground">
                    L’avvio invierà messaggi reali dal numero Locale scelto. La
                    coda verifica consenso, opposizioni, fasce e disponibilità
                    prima di inviare.
                  </p>
                  <Button
                    disabled={!canManage || selected.created_by !== user?.id ||
                      !contactId || dirty || pause.isPending || !connected || run.isPending ||
                      save.isPending}
                    onClick={() => run.mutate()}
                  >
                    Avvia invio al contatto
                  </Button>
                </div>
              )}
              <Link
                className="inline-block text-sm underline"
                to="/azienda/chat?tab=conversazioni&provider=openwa"
              >
                Apri Conversazioni per leggere e rispondere
              </Link>
              {id && (
                <section className="space-y-2 border-t pt-4">
                  <h3 className="font-medium">Esecuzioni e risposte</h3>
                  {history.isError
                    ? <p role="alert">Impossibile leggere la cronologia.</p>
                    : history.data?.runs.length
                    ? history.data.runs.map((r) => (
                      <div
                        key={String(r.id)}
                        className="rounded border p-2 text-sm"
                      >
                        <span>Esecuzione {String(r.id).slice(0, 8)}</span> ·
                        {" "}
                        <strong>{String(r.status ?? "Da verificare")}</strong>
                        {!!r.error && <p>{String(r.error)}</p>}
                      </div>
                    ))
                    : (
                      <p className="text-sm text-muted-foreground">
                        Nessuna esecuzione registrata.
                      </p>
                    )}
                  <p className="text-sm text-muted-foreground">
                    Un invio in coda non è ancora consegnato. Il flusso prosegue
                    solo dopo l’esito confermato; una risposta Locale non
                    completa attese Meta.
                  </p>
                </section>
              )}
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
