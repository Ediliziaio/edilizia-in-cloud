/**
 * API & MCP — pannello superadmin.
 *
 * Gestisce le chiavi API della piattaforma (tabella api_keys, mai in chiaro:
 * solo hash SHA-256 + prefisso) e spiega come collegare Claude Code / Claude
 * Desktop / qualsiasi client MCP al server nativo `platform-mcp`.
 * La chiave viene generata nel browser e mostrata UNA SOLA VOLTA.
 */

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import {
  generateApiKey, hashApiKey, apiKeyPrefix,
  API_SCOPES, ALL_SCOPES_VALUE, MCP_ENDPOINT,
  claudeCodeCommand, claudeDesktopConfig, curlExample,
} from "@/lib/platformApi";
import {
  Bot, Copy, ShieldCheck, Trash2, Ban, RotateCcw, Terminal, Activity,
} from "lucide-react";
import { formatDate } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  company_id: string | null;
  scopes: string[] | null;
  is_active: boolean;
  expires_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

interface UsageRow {
  id: string;
  api_key_id: string | null;
  endpoint: string;
  status_code: number | null;
  response_time_ms: number | null;
  created_at: string;
}

function CopyButton({ text, label = "Copia" }: { text: string; label?: string }) {
  return (
    <Button
      variant="outline"
      size="sm"
      className="gap-1.5"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        toast.success("Copiato negli appunti");
      }}
    >
      <Copy className="h-3.5 w-3.5" /> {label}
    </Button>
  );
}

function CodeBlock({ text }: { text: string }) {
  return (
    <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-3 text-xs leading-relaxed">
      <code>{text}</code>
    </pre>
  );
}

export default function AdminApiMcpPanel() {
  const qc = useQueryClient();

  // ── Dati ──────────────────────────────────────────────────────────────────
  const keysQ = useQuery({
    queryKey: ["admin-api-keys"],
    queryFn: async (): Promise<ApiKeyRow[]> => {
      const { data, error } = await supabase
        .from("api_keys")
        .select("id, name, key_prefix, company_id, scopes, is_active, expires_at, last_used_at, created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as ApiKeyRow[];
    },
  });

  const companiesQ = useQuery({
    queryKey: ["admin-api-companies"],
    queryFn: async () => {
      const { data, error } = await supabase.from("companies").select("id, name").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const usageQ = useQuery({
    queryKey: ["admin-api-usage"],
    queryFn: async (): Promise<UsageRow[]> => {
      const { data, error } = await supabase
        .from("api_usage_log")
        .select("id, api_key_id, endpoint, status_code, response_time_ms, created_at")
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []) as UsageRow[];
    },
  });

  const companyName = useMemo(() => {
    const map = new Map<string, string>();
    (companiesQ.data ?? []).forEach((c) => map.set(c.id, c.name));
    return map;
  }, [companiesQ.data]);

  const keyNameById = useMemo(() => {
    const map = new Map<string, string>();
    (keysQ.data ?? []).forEach((k) => map.set(k.id, k.name));
    return map;
  }, [keysQ.data]);

  // ── Creazione chiave ──────────────────────────────────────────────────────
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [scopeMode, setScopeMode] = useState<"all" | "custom">("all");
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [ambito, setAmbito] = useState<string>("platform"); // "platform" | company uuid
  const [expiry, setExpiry] = useState<string>("never"); // never | 30 | 90 | 365
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  // Conferma dell'eliminazione con la finestra dell'app (prima era window.confirm del browser).
  const [daEliminare, setDaEliminare] = useState<ApiKeyRow | null>(null);

  const resetForm = () => {
    setName("");
    setScopeMode("all");
    setSelectedScopes([]);
    setAmbito("platform");
    setExpiry("never");
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      const trimmed = name.trim();
      if (!trimmed) throw new Error("Dai un nome alla chiave (es. 'Claude di Florin')");
      const scopes = scopeMode === "all" ? [ALL_SCOPES_VALUE] : selectedScopes;
      if (scopes.length === 0) throw new Error("Seleziona almeno uno scope");
      const plainKey = generateApiKey();
      const keyHash = await hashApiKey(plainKey);
      const expiresAt = expiry === "never"
        ? null
        : new Date(Date.now() + Number(expiry) * 86_400_000).toISOString();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Sessione scaduta: accedi di nuovo");
      const { error } = await supabase.from("api_keys").insert({
        name: trimmed,
        key_hash: keyHash,
        key_prefix: apiKeyPrefix(plainKey),
        company_id: ambito === "platform" ? null : ambito,
        scopes,
        is_active: true,
        expires_at: expiresAt,
        created_by: user.id,
      });
      if (error) throw error;
      return plainKey;
    },
    onSuccess: (plainKey) => {
      qc.invalidateQueries({ queryKey: ["admin-api-keys"] });
      setCreateOpen(false);
      resetForm();
      setCreatedKey(plainKey);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const revokeMutation = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { error } = await supabase.from("api_keys")
        .update({ is_active: active, revoked_at: active ? null : new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["admin-api-keys"] });
      toast.success(v.active ? "Chiave riattivata" : "Chiave revocata: smette di funzionare subito");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("api_keys").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-api-keys"] });
      setDaEliminare(null);
      toast.success("Chiave eliminata definitivamente");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const activeCount = (keysQ.data ?? []).filter((k) => k.is_active).length;

  return (
    <div className="space-y-3">
      <ComandiPagina nuovo={{ etichetta: "Nuova chiave", onClick: () => setCreateOpen(true) }} />
      <NumeriPagina titolo="Server MCP della piattaforma" icona={Bot} inAttesa={keysQ.isLoading}
        numeri={[{ nome: "Chiavi attive", valore: activeCount, spiega: "La chiave in chiaro non è mai salvata: solo hash SHA-256." }]}
        destra={<div className="flex min-w-0 flex-wrap items-center gap-2">
          <code className="min-w-0 break-all rounded-md border bg-muted/40 px-2 py-1 text-xs">{MCP_ENDPOINT}</code>
          <CopyButton text={MCP_ENDPOINT} label="Copia endpoint" />
        </div>} />
      <p className="text-xs text-muted-foreground">
        Collega Claude (o qualsiasi client MCP) direttamente a Edilizia in Cloud: crea contatti, opportunità, attività, invia
        email e leggi commesse e statistiche, con chiavi emesse e revocate da qui, senza token esterni. Le chiavi «Piattaforma»
        valgono per tutte le aziende, le altre solo per la loro.
      </p>

      {/* ── Chiavi ───────────────────────────────────────────────────────── */}
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {keysQ.isLoading ? (
            <div className="p-3"><Skeleton className="h-32 w-full rounded-xl" /></div>
          ) : (keysQ.data ?? []).length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              Nessuna chiave ancora. Creane una per collegare Claude alla piattaforma.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Stato</TableHead>
                  <TableHead>Prefisso</TableHead>
                  <TableHead>Ambito</TableHead>
                  <TableHead>Permessi</TableHead>
                  <TableHead>Ultimo uso</TableHead>
                  <TableHead>Scade</TableHead>
                  <TableHead className="text-right">Azioni</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(keysQ.data ?? []).map((k) => {
                  const permessi = (k.scopes ?? []).includes(ALL_SCOPES_VALUE) ? "Tutti" : (k.scopes ?? []).join(", ") || "—";
                  return (
                    <TableRow key={k.id} className="whitespace-nowrap">
                      <TableCell className="font-medium">{k.name}</TableCell>
                      <TableCell className={k.is_active ? undefined : "text-muted-foreground"}>{k.is_active ? "Attiva" : "Revocata"}</TableCell>
                      <TableCell><code className="text-xs">{k.key_prefix}…</code></TableCell>
                      <TableCell>{k.company_id ? companyName.get(k.company_id) ?? "Azienda" : "Piattaforma"}</TableCell>
                      <TableCell className="max-w-60 truncate" title={permessi}>{permessi}</TableCell>
                      <TableCell>{k.last_used_at ? formatDate(k.last_used_at) : "mai"}</TableCell>
                      <TableCell>{k.expires_at ? formatDate(k.expires_at) : "—"}</TableCell>
                      <TableCell className="py-1 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost" size="sm" className="h-7 gap-1 text-xs"
                            disabled={revokeMutation.isPending}
                            onClick={() => revokeMutation.mutate({ id: k.id, active: !k.is_active })}
                          >
                            {k.is_active
                              ? <><Ban className="h-3.5 w-3.5" /> Revoca</>
                              : <><RotateCcw className="h-3.5 w-3.5" /> Riattiva</>}
                          </Button>
                          <Button
                            variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive"
                            disabled={deleteMutation.isPending}
                            aria-label={`Elimina la chiave ${k.name}`}
                            onClick={() => setDaEliminare(k)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* ── Guida collegamento ───────────────────────────────────────────── */}
      <Card>
        <CardHeader className="space-y-1 p-3 pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Terminal className="h-4 w-4" /> Come collegare Claude
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Crea una chiave qui sopra, poi usa uno di questi metodi sostituendo <code>eic_live_…</code> con la tua chiave.
          </p>
        </CardHeader>
        <CardContent className="p-3 pt-0">
          <Tabs defaultValue="code">
            <TabsList>
              <TabsTrigger value="code">Claude Code</TabsTrigger>
              <TabsTrigger value="desktop">Claude Desktop</TabsTrigger>
              <TabsTrigger value="curl">curl / altri</TabsTrigger>
            </TabsList>
            <TabsContent value="code" className="mt-3 space-y-2">
              <CodeBlock text={claudeCodeCommand("eic_live_LA_TUA_CHIAVE")} />
              <p className="text-xs text-muted-foreground">
                Da quel momento Claude Code vede i tool della piattaforma (crea contatti, opportunità, email…).
                Verifica con <code>/mcp</code> dentro Claude Code.
              </p>
            </TabsContent>
            <TabsContent value="desktop" className="mt-3 space-y-2">
              <p className="text-xs text-muted-foreground">
                In Claude Desktop → Impostazioni → Sviluppatore → <em>Modifica configurazione</em>, aggiungi:
              </p>
              <CodeBlock text={claudeDesktopConfig("eic_live_LA_TUA_CHIAVE")} />
            </TabsContent>
            <TabsContent value="curl" className="mt-3 space-y-2">
              <CodeBlock text={curlExample("eic_live_LA_TUA_CHIAVE")} />
              <p className="text-xs text-muted-foreground">
                Protocollo: MCP Streamable HTTP (JSON-RPC 2.0) — <code>initialize</code>, <code>tools/list</code>, <code>tools/call</code>.
                Funziona con qualsiasi client/agente MCP, non solo Claude.
              </p>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {/* ── Log utilizzo ─────────────────────────────────────────────────── */}
      <Card className="overflow-hidden">
        <CardHeader className="p-3 pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Activity className="h-4 w-4" /> Ultime chiamate
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {usageQ.isLoading ? (
            <div className="p-3 pt-0"><Skeleton className="h-20 w-full rounded-xl" /></div>
          ) : (usageQ.data ?? []).length === 0 ? (
            <p className="px-3 pb-3 text-sm text-muted-foreground">Ancora nessuna chiamata registrata.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Quando</TableHead>
                  <TableHead>Chiave</TableHead>
                  <TableHead>Azione</TableHead>
                  <TableHead className="text-right">Esito</TableHead>
                  <TableHead className="text-right">ms</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(usageQ.data ?? []).map((u) => (
                  <TableRow key={u.id} className="whitespace-nowrap">
                    <TableCell className="text-muted-foreground">{new Date(u.created_at).toLocaleString("it-IT")}</TableCell>
                    <TableCell>{u.api_key_id ? keyNameById.get(u.api_key_id) ?? "—" : "—"}</TableCell>
                    <TableCell><code className="text-xs">{u.endpoint}</code></TableCell>
                    <TableCell className={cn("text-right tabular-nums", (u.status_code ?? 0) >= 300 && ((u.status_code ?? 0) === 429 ? "font-medium text-orange-700" : "font-medium text-destructive"))}>
                      {u.status_code ?? "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{u.response_time_ms ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* ── Dialog: crea chiave ──────────────────────────────────────────── */}
      <Dialog open={createOpen} onOpenChange={(o) => { setCreateOpen(o); if (!o) resetForm(); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Nuova chiave API</DialogTitle>
            <DialogDescription>
              La chiave verrà mostrata una sola volta dopo la creazione.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Nome</Label>
              <Input
                placeholder="es. Claude di Florin"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Ambito</Label>
              <Select value={ambito} onValueChange={setAmbito}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="platform">Piattaforma — tutte le aziende</SelectItem>
                  {(companiesQ.data ?? []).map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Permessi</Label>
              <Select value={scopeMode} onValueChange={(v) => setScopeMode(v as "all" | "custom")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tutti i permessi</SelectItem>
                  <SelectItem value="custom">Personalizzati…</SelectItem>
                </SelectContent>
              </Select>
              {scopeMode === "custom" && (
                <div className="mt-2 grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
                  {API_SCOPES.map((s) => (
                    <label key={s.value} className="flex items-start gap-2 text-sm">
                      <Checkbox
                        checked={selectedScopes.includes(s.value)}
                        onCheckedChange={(checked) =>
                          setSelectedScopes((cur) =>
                            checked ? [...cur, s.value] : cur.filter((x) => x !== s.value),
                          )
                        }
                        className="mt-0.5"
                      />
                      <span>
                        {s.label}
                        <span className="block text-[11px] text-muted-foreground">{s.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Scadenza</Label>
              <Select value={expiry} onValueChange={setExpiry}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="never">Mai</SelectItem>
                  <SelectItem value="30">30 giorni</SelectItem>
                  <SelectItem value="90">90 giorni</SelectItem>
                  <SelectItem value="365">1 anno</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Annulla</Button>
            <Button
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending}
              className="gap-1.5"
            >
              <ShieldCheck className="h-4 w-4" />
              {createMutation.isPending ? "Creazione…" : "Crea chiave"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog: chiave creata (mostrata una sola volta) ──────────────── */}
      <Dialog open={!!createdKey} onOpenChange={(o) => { if (!o) setCreatedKey(null); }}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Chiave creata — copiala ORA</DialogTitle>
            <DialogDescription>
              Per sicurezza non è salvata da nessuna parte in chiaro: chiusa questa finestra, non potrà più essere mostrata.
            </DialogDescription>
          </DialogHeader>
          {createdKey && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <code className="flex-1 overflow-x-auto rounded-lg border bg-muted/40 p-3 text-xs">{createdKey}</code>
                <CopyButton text={createdKey} label="Copia" />
              </div>
              <Tabs defaultValue="code">
                <TabsList>
                  <TabsTrigger value="code">Claude Code</TabsTrigger>
                  <TabsTrigger value="desktop">Claude Desktop</TabsTrigger>
                  <TabsTrigger value="curl">curl</TabsTrigger>
                </TabsList>
                <TabsContent value="code" className="mt-3 space-y-2">
                  <CodeBlock text={claudeCodeCommand(createdKey)} />
                  <CopyButton text={claudeCodeCommand(createdKey)} label="Copia comando" />
                </TabsContent>
                <TabsContent value="desktop" className="mt-3 space-y-2">
                  <CodeBlock text={claudeDesktopConfig(createdKey)} />
                  <CopyButton text={claudeDesktopConfig(createdKey)} label="Copia config" />
                </TabsContent>
                <TabsContent value="curl" className="mt-3 space-y-2">
                  <CodeBlock text={curlExample(createdKey)} />
                  <CopyButton text={curlExample(createdKey)} label="Copia comando" />
                </TabsContent>
              </Tabs>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setCreatedKey(null)}>Ho copiato la chiave</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!daEliminare} onOpenChange={(o) => !o && setDaEliminare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminare la chiave?</AlertDialogTitle>
            <AlertDialogDescription>
              {daEliminare && <>La chiave «{daEliminare.name}» viene eliminata definitivamente: chi la usa perde l'accesso. Non si può annullare.</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground"
              onClick={() => daEliminare && deleteMutation.mutate(daEliminare.id)}
            >
              Elimina
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
