import { UniformSelect } from "@/components/ui/uniform-select";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useOrganigramma, useSyncFromEmployees } from "@/hooks/useOrganigramma";
import { useHrSiteReferences } from "@/hooks/useHrSiteReferences";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Search,
  RefreshCw,
  Users,
  UserPlus,
  List,
  Network,
  MapPin,
} from "lucide-react";
import type { HrProfilo } from "@/types/hr";
import { HrProfiloSheet } from "@/components/hr/HrProfiloSheet";
import { OrgTreeView } from "@/components/hr/OrgTreeView";
import { OrgNode } from "@/components/hr/OrgNode";
import {
  filterOrgTree,
  orgLinksToReview,
} from "@/lib/personale/organizzazione";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";

export function TabOrganigramma() {
  const companyId = useEffectiveCompanyId();
  return <OrganigrammaContent key={companyId || "no-company"} />;
}

function OrganigrammaContent() {
  const t = useT();
  const { data, isLoading, isError, refetch } = useOrganigramma();
  const permissions = usePermissions();
  const sites = useHrSiteReferences("hr", { revision: permissions.actionPermissionsRevision,
    enabled: !permissions.isLoading && (permissions.isAdmin || permissions.canViewPersone) });
  const canEdit =
    !permissions.isLoading &&
    !permissions.solaLettura &&
    (permissions.isAdmin || (permissions.canEditPersone && !azioneNegata(permissions, "can_view_persone.7")));
  const syncMutation = useSyncFromEmployees();
  const [params, setParams] = useSearchParams();
  const siteFilter = params.get("sede_hr") || "__all__";
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("__all__");
  const [editing, setEditing] = useState<HrProfilo | null>(null);
  const [open, setOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"tree" | "list">("tree");
  const profili = useMemo(() => data?.profili || [], [data?.profili]);
  const siteNames = useMemo(
    () => new Map((sites.data || []).map((s) => [s.id, s.nome])),
    [sites.data],
  );
  const matches = useMemo(
    () => (p: HrProfilo) =>
      (!search.trim() ||
        `${p.nome} ${p.cognome} ${p.mansione || ""} ${p.email || ""}`
          .toLocaleLowerCase("it")
          .includes(search.trim().toLocaleLowerCase("it"))) &&
      (department === "__all__" || p.reparto === department) &&
      (siteFilter === "__all__" ||
        (siteFilter === "__none__" ? !p.sede_id : p.sede_id === siteFilter)),
    [search, department, siteFilter],
  );
  const filtered = useMemo(() => profili.filter(matches), [profili, matches]);
  const forest = useMemo(
    () => filterOrgTree(data?.tree || [], matches),
    [data?.tree, matches],
  );
  // Classify by the ORIGINAL tree: filters must not turn managers into unlinked people.
  const structuredIds = useMemo(
    () =>
      new Set(
        (data?.tree || []).filter((n) => n.children.length).map((n) => n.id),
      ),
    [data?.tree],
  );
  const connected = useMemo(
    () => forest.filter((n) => structuredIds.has(n.id)),
    [forest, structuredIds],
  );
  const independent = forest.filter((n) => !structuredIds.has(n.id));
  const roots = (data?.tree || []).filter((n) => n.children.length);
  const selectSite = (value: string) => {
    const next = new URLSearchParams(params);
    if (value === "__all__") next.delete("sede_hr");
    else next.set("sede_hr", value);
    setParams(next, { replace: true });
  };
  const openProfile = (p: HrProfilo) => {
    setEditing(p);
    setOpen(true);
  };
  const newProfile = () => {
    if (!canEdit) return;
    setEditing(null);
    setOpen(true);
  };
  const reset = () => {
    setSearch("");
    setDepartment("__all__");
    selectSite("__all__");
  };
  const gotoSites = () => {
    const next = new URLSearchParams(params);
    next.set("tab", "sedi");
    setParams(next);
  };
  const profilesById = new Map(profili.map((p) => [p.id, p]));
  const linksToReview = orgLinksToReview(profili, data?.tree || []);

  if (isLoading)
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-[440px] w-full rounded-2xl" />
      </div>
    );
  if (isError)
    return (
      <div
        role="alert"
        className="rounded-xl border border-orange-200 bg-orange-50 p-5"
      >
        <h2 className="font-semibold">{t("Organigramma non disponibile")}</h2>
        <p className="my-2 text-sm">
          {t("Non è stato possibile caricare i profili. Non significa che l’azienda sia vuota.")}
        </p>
        <Button variant="outline" onClick={() => refetch()}>
          {t("Riprova")}
        </Button>
      </div>
    );

  return (
    <div className="space-y-4">
      {linksToReview.length > 0 && (
        <details className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          <summary className="cursor-pointer font-medium">{t("{n} collegamenti da verificare", { n: linksToReview.length })}</summary>
          <p className="my-2 text-xs">
            {t("Responsabile non presente tra gli attivi, riferimento a sé stessi o catena circolare. Per non nascondere persone l’albero interrompe questi collegamenti solo nella vista; i dati salvati non sono modificati.")}
          </p>
          <ul className="list-inside list-disc text-xs">
            {linksToReview.map((p) => (
              <li key={p.id}>
                {p.nome} {p.cognome}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            {t("Persone e responsabilità")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {roots.length === 1
              ? t("{persone} persone attive · {reparti} reparti · {n} struttura con collaboratori", { persone: profili.length, reparti: data?.reparti.length || 0, n: roots.length })
              : t("{persone} persone attive · {reparti} reparti · {n} strutture con collaboratori", { persone: profili.length, reparti: data?.reparti.length || 0, n: roots.length })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" onClick={gotoSites}>
            <MapPin className="mr-1.5 h-4 w-4" />
            {t("Gestisci sedi")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!canEdit || syncMutation.isPending}
            onClick={() => {
              if (canEdit) syncMutation.mutate();
            }}
            title={t("Aggiunge soltanto i dipendenti che non hanno ancora un profilo HR")}
          >
            <RefreshCw
              className={`mr-1.5 h-4 w-4 ${syncMutation.isPending ? "animate-spin" : ""}`}
            />
            {syncMutation.isPending
              ? t("Sincronizzazione…")
              : t("Importa dipendenti mancanti")}
          </Button>
          <Button size="sm" onClick={newProfile} disabled={!canEdit}>
            <UserPlus className="mr-1.5 h-4 w-4" />
            {t("Nuovo profilo")}
          </Button>
        </div>
      </div>
      {!canEdit && (
        <p className="text-sm text-muted-foreground">
          {t("Consultazione in sola lettura.")}
        </p>
      )}
      {profili.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center">
            <Users className="mx-auto mb-3 h-10 w-10 text-blue-500" />
            <h3 className="font-semibold">{t("Nessun profilo nell’organigramma")}</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              {t("Importa i dipendenti mancanti oppure crea il primo profilo con il pulsante in alto.")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-white p-3">
            <div className="relative min-w-48 flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                aria-label={t("Cerca persona nell’organigramma")}
                placeholder={t("Cerca nome, ruolo o email…")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <UniformSelect
              aria-label={t("Filtra reparto")}
              className="h-10 max-w-full rounded-md border bg-white px-3 text-sm"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
            >
              <option value="__all__">{t("Tutti i reparti")}</option>
              {data?.reparti.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </UniformSelect>
            <UniformSelect
              aria-label={t("Filtra sede")}
              className="h-10 max-w-full rounded-md border bg-white px-3 text-sm"
              value={siteFilter}
              onChange={(e) => selectSite(e.target.value)}
            >
              <option value="__all__">{t("Tutte le sedi")}</option>
              <option value="__none__">{t("Sede da assegnare")}</option>
              {sites.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                  {!s.attiva ? ` ${t("(inattiva)")}` : ""}
                </option>
              ))}
              {siteFilter !== "__all__" &&
                siteFilter !== "__none__" &&
                !siteNames.has(siteFilter) && (
                  <option value={siteFilter}>
                    {t("Sede selezionata non disponibile")}
                  </option>
                )}
            </UniformSelect>
            <div
              className="flex gap-1 rounded-lg bg-slate-100 p-1"
              role="group"
              aria-label={t("Vista organigramma")}
            >
              <Button
                aria-pressed={viewMode === "tree"}
                size="sm"
                variant={viewMode === "tree" ? "default" : "ghost"}
                onClick={() => setViewMode("tree")}
              >
                <Network className="mr-1.5 h-4 w-4" />
                {t("Albero")}
              </Button>
              <Button
                aria-pressed={viewMode === "list"}
                size="sm"
                variant={viewMode === "list" ? "default" : "ghost"}
                onClick={() => setViewMode("list")}
              >
                <List className="mr-1.5 h-4 w-4" />
                {t("Lista")}
              </Button>
            </div>
          </div>
          {sites.isError && (
            <p role="alert" className="text-sm text-orange-700">
              {t("Nomi delle sedi non disponibili.")}{" "}
              <button className="underline" onClick={() => sites.refetch()}>
                {t("Riprova")}
              </button>
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <p>
              {t("{n} persone corrispondenti", { n: filtered.length })}
              {viewMode === "tree"
                ? ` ${t("· i responsabili restano visibili come contesto")}`
                : ""}
            </p>
            {(search ||
              department !== "__all__" ||
              siteFilter !== "__all__") && (
              <Button variant="ghost" size="sm" onClick={reset}>
                {t("Azzera filtri")}
              </Button>
            )}
          </div>
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed p-12 text-center">
              <p>{t("Nessuna persona corrisponde ai filtri.")}</p>
              <Button className="mt-3" variant="outline" onClick={reset}>
                {t("Mostra tutte le persone")}
              </Button>
            </div>
          ) : viewMode === "tree" ? (
            <>
              <OrgTreeView
                tree={connected}
                onNodeClick={openProfile}
                siteNames={siteNames}
              />
              {independent.length > 0 && (
                <section
                  aria-label={t("Profili senza collegamenti")}
                  className="rounded-2xl border bg-white p-4"
                >
                  <h3 className="text-sm font-semibold">{t("Profili senza collegamenti · {n}", { n: independent.length })}</h3>
                  <p className="mb-4 mt-1 text-xs text-muted-foreground">
                    {t("Non hanno collegamenti visibili nell’albero. Possono essere ruoli autonomi o profili da completare: non sono automaticamente errori.")}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-5">
                    {independent.map((n) => (
                      <div key={n.id} className="h-[116px] min-w-0">
                        <OrgNode
                          node={n}
                          onClick={openProfile}
                          siteName={
                            n.sede_id ? siteNames.get(n.sede_id) : undefined
                          }
                        />
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          ) : (
            <Card>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("Persona")}</TableHead>
                      <TableHead>{t("Ruolo e reparto")}</TableHead>
                      <TableHead>{t("Responsabile")}</TableHead>
                      <TableHead>{t("Sede")}</TableHead>
                      <TableHead className="text-right">{t("Profilo")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((p) => {
                      const manager = p.responsabile_id
                        ? profilesById.get(p.responsabile_id)
                        : null;
                      return (
                        <TableRow key={p.id}>
                          <TableCell className="font-medium">
                            {p.nome} {p.cognome}
                          </TableCell>
                          <TableCell>
                            {p.mansione || t("Da definire")}
                            <p className="text-xs text-muted-foreground">
                              {p.reparto || t("Reparto da definire")}
                            </p>
                          </TableCell>
                          <TableCell>
                            {manager
                              ? `${manager.nome} ${manager.cognome}`
                              : p.responsabile_id
                                ? t("Collegamento da verificare")
                                : t("Nessuno assegnato")}
                          </TableCell>
                          <TableCell>
                            {p.sede_id
                              ? siteNames.get(p.sede_id) || t("Sede assegnata")
                              : t("Da assegnare")}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={t("Apri profilo di {nome} {cognome}", { nome: String(p.nome ?? ""), cognome: String(p.cognome ?? "") })}
                              onClick={() => openProfile(p)}
                            >
                              {t("Apri profilo")}
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}
      {canEdit ? (
        <HrProfiloSheet
          open={open}
          onOpenChange={setOpen}
          profilo={editing}
          allProfili={profili}
          onApriProfilo={setEditing}
        />
      ) : (
        <Sheet open={open && !!editing} onOpenChange={setOpen}>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>
                {editing?.nome} {editing?.cognome}
              </SheetTitle>
              <SheetDescription>
                {t("Profilo organizzativo · sola lettura")}
              </SheetDescription>
            </SheetHeader>
            <dl className="mt-6 space-y-4">
              <div>
                <dt className="text-xs text-muted-foreground">{t("Ruolo")}</dt>
                <dd>{editing?.mansione || t("Da definire")}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t("Reparto")}</dt>
                <dd>{editing?.reparto || t("Da definire")}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t("Sede")}</dt>
                <dd>
                  {editing?.sede_id
                    ? siteNames.get(editing.sede_id) || t("Sede assegnata")
                    : t("Da assegnare")}
                </dd>
              </div>
            </dl>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
