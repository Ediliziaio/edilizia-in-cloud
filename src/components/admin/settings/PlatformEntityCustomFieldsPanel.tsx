import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle, Building2, CheckCircle2, Layers, Lock, Variable,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TabsContent } from "@/components/ui/tabs";
import { formatDateShort } from "@/lib/formatters";
import { formatError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import {
  BUILTIN_FIELDS,
  FOLDER_LABELS,
  GROUP_OPTIONS,
  OBJECT_NAME_MAP,
  isObjectRendered,
} from "@/components/settings/CustomFieldsConfig";
import { PlatformCustomFieldsPanel } from "@/components/admin/settings/PlatformCustomFieldsPanel";
import { fieldObjectType, customFieldKey } from "@/lib/custom-fields/objects";
import { readDefinitionPages } from "@/lib/custom-fields/federatedCatalogue";

// Oggetti selezionabili (esclude "Tutto").
const OBJECTS = GROUP_OPTIONS.filter((g) => g.value !== "all");

const SCHEDE = ["manage", "coverage", "company", "system"];

interface CompanyFieldRow {
  id: string;
  company_id: string;
  name: string;
  field_type: string;
  object_type: string;
  section: string | null;
  is_required: boolean;
  created_at: string;
  deleted_at: string | null;
  companies: { name: string | null } | null;
}

function objectLabel(value: string): string {
  return OBJECT_NAME_MAP[value] ?? value;
}

export function PlatformEntityCustomFieldsPanel() {
  const [parametri, setParametri] = useSearchParams();
  const tab = SCHEDE.find((id) => id === parametri.get("tab")) ?? "manage";
  const setTab = (id: string) => setParametri((prima) => {
    const p = new URLSearchParams(prima);
    if (id === "manage") p.delete("tab"); else p.set("tab", id);
    return p;
  }, { replace: true });
  const [search, setSearch] = useState("");
  const [objectFilter, setObjectFilter] = useState("all");
  const [systemSearch, setSystemSearch] = useState("");
  const [systemObject, setSystemObject] = useState("all");

  // Super-admin RLS ("Super admins can manage all custom fields") consente la
  // lettura cross-azienda di marketing_custom_fields.
  const fieldsQuery = useQuery({
    queryKey: ["platform-entity-custom-fields"],
    queryFn: async ({ signal }): Promise<CompanyFieldRow[]> => {
      return await readDefinitionPages(async (from, to) => {
      const { data, error } = await supabase
        .from("marketing_custom_fields")
        .select("id, company_id, name, field_type, object_type, section, is_required, created_at, deleted_at, companies(name)")
        .is("deleted_at", null).order("created_at", { ascending: false }).order("id").range(from, to).abortSignal(signal);
      if (error) throw new Error(error.message || "Errore caricamento campi");
      return (data ?? []) as unknown as Record<string, unknown>[];
      }, signal) as unknown as CompanyFieldRow[];
    },
    staleTime: 30_000,
  });

  const companyFields = useMemo(() => fieldsQuery.data ?? [], [fieldsQuery.data]);

  // Conteggio campi creati dalle aziende, per object_type.
  const countByObject = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of companyFields) map.set(f.object_type, (map.get(f.object_type) ?? 0) + 1);
    return map;
  }, [companyFields]);

  // Conteggio campi di sistema (BUILTIN) per object_type, via label.
  const systemCountByObject = useMemo(() => {
    const byType = new Map<string, number>();
    for (const bf of BUILTIN_FIELDS) {
      const type = fieldObjectType(bf);
      byType.set(type, (byType.get(type) ?? 0) + 1);
    }
    const map = new Map<string, number>();
    for (const g of OBJECTS) map.set(g.value, byType.get(g.value) ?? 0);
    return map;
  }, []);

  // KPI di copertura.
  const renderedCount = OBJECTS.filter((g) => isObjectRendered(g.value)).length;
  const apiOnlyCount = OBJECTS.length - renderedCount;
  const companiesUsing = useMemo(
    () => new Set(companyFields.map((f) => f.company_id)).size,
    [companyFields],
  );

  // Oggetti senza alcun campo di sistema seeded (gap "da inserire").
  const objectsWithoutSystemFields = useMemo(
    () => OBJECTS.filter((g) => (systemCountByObject.get(g.value) ?? 0) === 0),
    [systemCountByObject],
  );

  const coverageRows = useMemo(() => {
    return OBJECTS.map((g) => ({
      value: g.value,
      label: g.label,
      rendered: isObjectRendered(g.value),
      systemCount: systemCountByObject.get(g.value) ?? 0,
      companyCount: countByObject.get(g.value) ?? 0,
    })).sort((a, b) => {
      // Prima i "solo API" con campi creati (gap operativi reali), poi gli altri.
      const aGap = !a.rendered && a.companyCount > 0 ? 1 : 0;
      const bGap = !b.rendered && b.companyCount > 0 ? 1 : 0;
      if (aGap !== bGap) return bGap - aGap;
      if (a.rendered !== b.rendered) return a.rendered ? 1 : -1;
      return b.companyCount - a.companyCount;
    });
  }, [systemCountByObject, countByObject]);

  const filteredCompanyFields = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companyFields.filter((f) => {
      if (objectFilter !== "all" && f.object_type !== objectFilter) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        (f.companies?.name ?? "").toLowerCase().includes(q) ||
        objectLabel(f.object_type).toLowerCase().includes(q)
      );
    });
  }, [companyFields, search, objectFilter]);

  const filteredSystemFields = useMemo(() => {
    const q = systemSearch.trim().toLowerCase();
    return BUILTIN_FIELDS.filter((bf) => {
      if (systemObject !== "all" && fieldObjectType(bf) !== systemObject) return false;
      if (!q) return true;
      return (
        bf.name.toLowerCase().includes(q) ||
        bf.object.toLowerCase().includes(q) ||
        bf.uniqueKey.toLowerCase().includes(q)
      );
    });
  }, [systemSearch, systemObject]);

  const oggetti = (
    <SelectContent>
      <SelectItem value="all">Tutti gli oggetti</SelectItem>
      {OBJECTS.map((g) => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}
    </SelectContent>
  );

  return (
    <PaginaAzienda titolo="Campi personalizzati" icona={Variable}
      schede={{
        label: "Sezioni campi personalizzati",
        voci: [
          { id: "manage", label: "Gestione campi", icon: Variable },
          { id: "coverage", label: "Copertura oggetti", icon: Layers },
          { id: "company", label: `Campi aziende (${companyFields.length})`, icon: Building2 },
          { id: "system", label: `Dizionario sistema (${BUILTIN_FIELDS.length})`, icon: Lock },
        ],
        scelta: tab,
        onCambia: setTab,
      }}>
        {/* La gestione ha i suoi numeri, che filtrano l'elenco. */}
        {tab !== "manage" && (
          <NumeriPagina titolo="Copertura" numeri={[
            { nome: "Campi delle aziende", valore: companyFields.length, dettaglio: `${companiesUsing} aziende con campi custom` },
            { nome: "Oggetti", valore: OBJECTS.length, dettaglio: `${BUILTIN_FIELDS.length} campi di sistema` },
            { nome: "Con compilatore centrale", valore: renderedCount, spiega: "Campi visibili nei form" },
            { nome: "Senza compilatore centrale", valore: apiOnlyCount, spiega: "Definizioni da collegare alle schede", tono: "attenzione" },
          ]} />
        )}

        {/* ── Gestione campi (CRUD esclusivo superadmin) ────────────── */}
        <TabsContent value="manage" className="mt-0 space-y-3">
          <p className="text-xs text-muted-foreground max-sm:hidden">
            Crea e gestisci i campi personalizzati <strong>esclusivi dell'area superadmin</strong>:
            variabili email per piattaforma, azienda cliente, piano/abbonamento, billing,
            partner/referral, vendite e supporto. I campi a livello contatto sono già risolti nelle
            campagne CRM cross-azienda; le variabili di piattaforma, azienda e referral sono catalogate
            qui e vengono collegate alla risoluzione a invio progressivamente per namespace.
          </p>
          <PlatformCustomFieldsPanel />
        </TabsContent>

        {/* ── Copertura ─────────────────────────────────────────────── */}
        <TabsContent value="coverage" className="mt-0 space-y-3">
          <p className="text-xs text-muted-foreground">
            La presenza di una definizione non garantisce che sia compilabile nelle schede o risolvibile in tutti i testi.
            Gli oggetti senza compilatore centrale possono avere percorsi dedicati, come le schede tecniche del listino.
            Qui si misura soltanto il collegamento con i campi personalizzati centrali.
          </p>
          {objectsWithoutSystemFields.length > 0 && (
            <p className="text-xs text-orange-800 dark:text-orange-300">
              <strong>Oggetti senza campi di sistema seeded:</strong>{" "}
              {objectsWithoutSystemFields.map((g) => g.label).join(", ")}.
            </p>
          )}
          <Card className="overflow-hidden"><CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="whitespace-nowrap">
                  <TableHead>Oggetto</TableHead>
                  <TableHead>Stato render</TableHead>
                  <TableHead className="text-right">Campi sistema</TableHead>
                  <TableHead className="text-right">Campi aziende</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {coverageRows.map((row) => (
                  <TableRow key={row.value} className="whitespace-nowrap">
                    <TableCell className="font-medium">{row.label}</TableCell>
                    <TableCell>
                      {row.rendered
                        ? <span className="inline-flex items-center gap-1.5"><CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />Nelle schede</span>
                        : <span className="inline-flex items-center gap-1.5 text-orange-800 dark:text-orange-300"><AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 text-orange-600" />Da collegare</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{row.systemCount}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.companyCount > 0 ? (
                        <span className={cn(
                          "font-semibold",
                          !row.rendered && "text-orange-700 dark:text-orange-300",
                        )}>
                          {row.companyCount}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">0</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>

        {/* ── Campi aziende ─────────────────────────────────────────── */}
        <TabsContent value="company" className="mt-0 space-y-3">
          <BarraElenco label="Cerca e filtra i campi delle aziende">
            <CampoRicerca etichetta="Cerca campo, azienda o oggetto" placeholder="Cerca campo, azienda o oggetto" valore={search} onCambia={setSearch} />
            <Select value={objectFilter} onValueChange={setObjectFilter}>
              <SelectTrigger aria-label="Oggetto" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
              {oggetti}
            </Select>
          </BarraElenco>
          <Card className="overflow-hidden"><CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="whitespace-nowrap">
                  <TableHead>Azienda</TableHead>
                  <TableHead>Campo</TableHead>
                  <TableHead>Oggetto</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Variabile</TableHead>
                  <TableHead className="text-right">Creato</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fieldsQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                      Caricamento campi…
                    </TableCell>
                  </TableRow>
                ) : fieldsQuery.isError ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-sm">
                      <div className="flex flex-col items-center gap-2 text-destructive">
                        <span>Errore caricamento: {formatError(fieldsQuery.error)}</span>
                        <Button variant="outline" size="sm" onClick={() => fieldsQuery.refetch()}>Riprova</Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : filteredCompanyFields.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                      {companyFields.length === 0
                        ? "Nessuna azienda ha ancora creato campi personalizzati."
                        : "Nessun campo corrisponde ai filtri."}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredCompanyFields.map((f) => {
                    const rendered = isObjectRendered(f.object_type);
                    return (
                      <TableRow key={f.id} className="whitespace-nowrap">
                        <TableCell className="font-medium">
                          <span className="inline-flex items-center gap-1.5">
                            <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                            {f.companies?.name ?? "—"}
                          </span>
                        </TableCell>
                        <TableCell>
                          {f.name}
                          {f.is_required && <span className="ml-1 text-xs text-destructive">*</span>}
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5">
                            {objectLabel(f.object_type)}
                            {!rendered && <span className="text-[10px] text-orange-700">(API)</span>}
                          </span>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{f.field_type}</TableCell>
                        <TableCell>
                          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                            {customFieldKey(f) || "—"}
                          </code>
                        </TableCell>
                        <TableCell className="text-right text-sm text-muted-foreground">
                          {formatDateShort(f.created_at)}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>

        {/* ── Dizionario sistema ────────────────────────────────────── */}
        <TabsContent value="system" className="mt-0 space-y-3">
          <p className="text-xs text-muted-foreground">
            Catalogo completo dei campi di sistema disponibili per ogni oggetto. Sono le variabili
            sempre presenti (non eliminabili) che le aziende ritrovano nei template e nelle automazioni.
          </p>
          <BarraElenco label="Cerca e filtra i campi di sistema">
            <CampoRicerca etichetta="Cerca campo o variabile" placeholder="Cerca campo o variabile (es. contact.email)" valore={systemSearch} onCambia={setSystemSearch} />
            <Select value={systemObject} onValueChange={setSystemObject}>
              <SelectTrigger aria-label="Oggetto" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
              {oggetti}
            </Select>
          </BarraElenco>
          <Card className="overflow-hidden"><CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="whitespace-nowrap">
                  <TableHead>Campo</TableHead>
                  <TableHead>Oggetto</TableHead>
                  <TableHead>Cartella</TableHead>
                  <TableHead>Variabile</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredSystemFields.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-10 text-center text-sm text-muted-foreground">
                      Nessun campo corrisponde ai filtri.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredSystemFields.map((bf) => (
                    <TableRow key={bf.id} className="whitespace-nowrap">
                      <TableCell>
                        <span className="inline-flex items-center gap-2 font-medium">
                          <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                          {bf.name}
                        </span>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{bf.object}</TableCell>
                      <TableCell className="text-muted-foreground">{FOLDER_LABELS[bf.folder] ?? bf.folder}</TableCell>
                      <TableCell>
                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{bf.uniqueKey}</code>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>
    </PaginaAzienda>
  );
}
