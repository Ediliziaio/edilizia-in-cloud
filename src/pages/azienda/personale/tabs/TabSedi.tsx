import { UniformSelect } from "@/components/ui/uniform-select";
import { lazy, Suspense, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  useHrSedi,
  useHrSedePeople,
  useCreateHrSede,
  useUpdateHrSede,
  useDeleteHrSede,
  useImportaSediAziendali,
  useHrSiteAuthorization,
  useAssignHrSitePeople,
  type HrSedePersona,
} from "@/hooks/useHrSedi";
import { usePermissions } from "@/hooks/usePermissions";
import type { HrSede } from "@/types/hr";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { riempiCampi } from "@/lib/indirizzi/ricercaIndirizzi";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Plus,
  MapPin,
  Navigation,
  CircleDot,
  Users,
  Search,
  MoreHorizontal,
  Pencil,
} from "lucide-react";
import { toast } from "sonner";
import {
  hasValidGps,
  validateSedeGps,
  parseGpsCoordinate,
} from "@/lib/personale/organizzazione";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useHrSiteReferences } from "@/hooks/useHrSiteReferences";
import { fetchHrSiteEditContext, type HrSiteEditRecord } from "@/lib/authorization/api";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
const HrSedeMap = lazy(() => import("@/components/hr/HrSedeMap"));

function GpsPreview({
  lat,
  lng,
  radius,
}: {
  lat: string;
  lng: string;
  radius: string;
}) {
  const t = useT();
  const [showMap, setShowMap] = useState(false);
  if (!lat.trim() || !lng.trim() || validateSedeGps(lat, lng, radius))
    return (
      <p className="text-xs text-orange-700">
        {t(
          "Area timbratura da configurare: servono entrambe le coordinate e un raggio valido.",
        )}
      </p>
    );
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 rounded-xl border border-blue-100 bg-blue-50 p-3">
        <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-dashed border-blue-400 bg-blue-100/60">
          <span className="h-2 w-2 rounded-full bg-orange-500" />
        </div>
        <div>
          <p className="text-sm font-medium text-blue-900">
            {t("Raggio {valore} m dal punto GPS", {
              valore: Math.round(Number(radius)),
            })}
          </p>
          <p className="text-xs text-blue-700">
            {parseGpsCoordinate(lat).toFixed(6)},{" "}
            {parseGpsCoordinate(lng).toFixed(6)}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {t("Schema indicativo, non cartografico")}
          </p>
        </div>
      </div>
      {showMap ? (
        <Suspense
          fallback={
            <p className="py-6 text-center text-sm">
              {t("Caricamento mappa…")}
            </p>
          }
        >
          <HrSedeMap
            lat={parseGpsCoordinate(lat)}
            lng={parseGpsCoordinate(lng)}
            radius={Number(radius)}
          />
        </Suspense>
      ) : (
        <Button variant="outline" size="sm" onClick={() => setShowMap(true)}>
          <MapPin className="mr-1.5 h-4 w-4" />
          {t("Mostra mappa e raggio")}
        </Button>
      )}
      <p className="text-[11px] text-muted-foreground">
        {t(
          "La mappa usa OpenStreetMap e carica l’area geografica da servizi esterni solo quando la apri.",
        )}
      </p>
    </div>
  );
}

export function TabSedi() {
  const companyId = useEffectiveCompanyId();
  return <SediContent key={companyId || "no-company"} />;
}

function SediContent() {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const sites = useHrSedi();
  const people = useHrSedePeople();
  const permissions = usePermissions();
  const access = useHrSiteAuthorization();
  const canEdit = access.edit || access.gps;
  const needsTargets = canEdit || access.assign || access.delete;
  const operationalSites = useHrSiteReferences("hr", {
    companyId, enabled: !access.view && needsTargets, revision: access.revision,
  });
  const sedi = access.view ? sites.data || [] : [];
  const importaMut = useImportaSediAziendali();
  const deleteMut = useDeleteHrSede();
  const assignMut = useAssignHrSitePeople();
  const [assignmentSite, setAssignmentSite] = useState<Pick<HrSede, "id" | "nome"> | null>(null);
  const [assignmentPeople, setAssignmentPeople] = useState<
    Record<string, HrSedePersona>
  >({});
  const [params, setParams] = useSearchParams();
  const [editSede, setEditSede] = useState<HrSiteEditRecord | null>(null);
  const [editLoadId, setEditLoadId] = useState<string | null>(null);
  const [editLoadError, setEditLoadError] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const shown = sedi.filter(
    (s) =>
      (!search.trim() ||
        [s.nome, s.indirizzo, s.citta, s.provincia]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase("it")
          .includes(search.trim().toLocaleLowerCase("it"))) &&
      (filter === "all" ||
        (filter === "active" && s.attiva) ||
        (filter === "inactive" && !s.attiva) ||
        (filter === "gps" && hasValidGps(s)) ||
        (filter === "missing" && !hasValidGps(s))),
  );
  const selected = sedi.find((s) => s.id === detailsId);
  const assigned = (id: string) =>
    (people.data || []).filter((p) => p.sede_id === id);
  const gotoPeople = (id: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", "organigramma");
    next.set("sede_hr", id);
    setParams(next);
  };
  const reset = () => {
    setSearch("");
    setFilter("all");
  };
  const pending = deleteMut.isPending || importaMut.isPending;
  async function editOperationalSite(id: string) {
    if (!companyId || !canEdit || editLoadId) return;
    setEditLoadId(id);setEditLoadError(false);
    try { setEditSede(await fetchHrSiteEditContext(companyId, id)); }
    catch { setEditLoadError(true); }
    finally { setEditLoadId(null); }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            {t("Sedi e aree di timbratura")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(
              "Indirizzi, persone assegnate e controllo della distanza: tutto nella stessa scheda.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={
              !access.import || pending || sites.isLoading || sites.isError
            }
            onClick={() => {
              if (access.import) importaMut.mutate();
            }}
          >
            {importaMut.isPending
              ? t("Importazione…")
              : t("Importa sedi mancanti")}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              if (access.create) { setEditSede(null); setShowNew(true); }
            }}
            disabled={!access.create || sites.isError}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            {t("Nuova sede")}
          </Button>
        </div>
      </div>
      {![
        access.edit,
        access.gps,
        access.create,
        access.assign,
        access.import,
        access.delete,
      ].some(Boolean) && (
        <p className="text-sm text-muted-foreground">
          {t("Consultazione in sola lettura.")}
        </p>
      )}
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">
          {t("Come si collega alle Sedi aziendali?")}
        </summary>
        <p className="mt-2 max-w-3xl leading-relaxed">
          {t(
            "Le sedi HR e le Sedi aziendali nelle Impostazioni sono ancora due anagrafiche distinte. L’importazione aggiunge soltanto i nomi mancanti: non aggiorna indirizzi o GPS già presenti e non è una sincronizzazione automatica.",
          )}
        </p>
      </details>
      {!access.view ? (
        <div className="space-y-3">
          <p role="status" className="rounded-xl border p-5">
            {t(access.loading ? "Caricamento sedi…" : "Non sei autorizzato a consultare le sedi HR.")}
          </p>
          {needsTargets && <section aria-label={t(access.assign ? "Assegna personale" : "Gestisci sedi")} className="space-y-3 rounded-xl border p-4">
            <h3 className="font-semibold">{t(access.assign ? "Assegna personale" : "Gestisci sedi")}</h3>
            {canEdit && <p className="text-sm text-muted-foreground">{t("Le modifiche autorizzate includono la lettura dei soli campi interessati.")}</p>}
            {people.isError && <p role="alert">{t("Persone assegnate non disponibili.")}{" "}<button className="underline" onClick={() => people.refetch()}>{t("Riprova caricamento persone")}</button></p>}
            {operationalSites.isLoading ? <p>{t("Caricamento sedi…")}</p> : operationalSites.isError ?
              <p role="alert">{t("Sedi non disponibili")}{" "}<button className="underline" onClick={() => operationalSites.refetch()}>{t("Riprova")}</button></p> :
              (operationalSites.data ?? []).map(site => <div key={site.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <span>{site.nome}</span><div className="flex flex-wrap gap-2">{access.assign && <Button variant="outline" disabled={!people.isSuccess || assignMut.isPending}
                  onClick={() => { setAssignmentPeople({}); setAssignmentSite(site); }}>{t("Assegna personale")}</Button>
                }{canEdit && <Button variant="outline" disabled={!!editLoadId} onClick={() => editOperationalSite(site.id)}>{t("Modifica o disattiva")}</Button>}
                {access.delete && <Button variant="outline" disabled={pending} onClick={() => setDeleteId(site.id)}>{t("Elimina sede non assegnata")}</Button>}</div>
              </div>)}
            {editLoadError && <p role="alert">{t("Sedi non disponibili")}</p>}
          </section>}
        </div>
      ) : sites.isError ? (
        <div
          role="alert"
          className="rounded-xl border border-orange-200 bg-orange-50 p-5"
        >
          <h3 className="font-semibold">{t("Sedi non disponibili")}</h3>
          <p className="my-2 text-sm">
            {t(
              "Non è stato possibile caricare le sedi. I dati non sono stati eliminati.",
            )}
          </p>
          <Button variant="outline" onClick={() => sites.refetch()}>
            {t("Riprova")}
          </Button>
        </div>
      ) : sites.isLoading ? (
        <p className="py-12 text-center text-muted-foreground">
          {t("Caricamento sedi…")}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-blue-100 bg-blue-50/50 px-4 py-3 text-sm">
            <span>
              <strong>{sedi.length}</strong> {t("sedi configurate")}
            </span>
            <span>
              <strong>{sedi.filter((s) => s.attiva).length}</strong>{" "}
              {t("attive")}
            </span>
            <span className="text-orange-800">
              <strong>
                {sedi.filter((s) => s.attiva && !hasValidGps(s)).length}
              </strong>{" "}
              {t("attive con GPS da completare")}
            </span>
          </div>
          <div className="flex flex-wrap gap-2 rounded-xl border bg-white p-3">
            <div className="relative min-w-48 flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                aria-label={t("Cerca sede")}
                placeholder={t("Cerca sede, città o indirizzo…")}
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <UniformSelect
              aria-label={t("Filtra sedi")}
              className="h-10 max-w-full rounded-md border bg-white px-3 text-sm"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">{t("Tutte le sedi")}</option>
              <option value="active">{t("Attive")}</option>
              <option value="inactive">{t("Disattivate")}</option>
              <option value="missing">{t("GPS da completare")}</option>
              <option value="gps">{t("GPS configurato")}</option>
            </UniformSelect>
            {(search || filter !== "all") && (
              <Button variant="ghost" onClick={reset}>
                {t("Azzera filtri")}
              </Button>
            )}
          </div>
          {people.isError && (
            <p role="alert" className="text-sm text-orange-700">
              {t("Persone assegnate non disponibili.")}{" "}
              <button onClick={() => people.refetch()} className="underline">
                {t("Riprova caricamento persone")}
              </button>
            </p>
          )}
          {!sedi.length ? (
            <Card>
              <CardContent className="py-12 text-center">
                <MapPin className="mx-auto mb-3 h-10 w-10 text-blue-500" />
                <h3 className="font-semibold">
                  {t("Nessuna sede configurata")}
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  {t(
                    "Importa le sedi mancanti dalle Impostazioni oppure crea una nuova sede.",
                  )}
                </p>
              </CardContent>
            </Card>
          ) : !shown.length ? (
            <div className="rounded-xl border border-dashed p-12 text-center">
              <p>{t("Nessuna sede corrisponde ai filtri.")}</p>
              <Button variant="outline" className="mt-3" onClick={reset}>
                {t("Mostra tutte le sedi")}
              </Button>
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {shown.map((sede) => {
                const persons = assigned(sede.id);
                const active = persons.filter((p) => p.attivo).length;
                return (
                  <Card
                    key={sede.id}
                    className="rounded-2xl border-slate-200 shadow-sm"
                  >
                    <CardContent className="p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                            <MapPin className="h-5 w-5" />
                          </span>
                          <div className="min-w-0">
                            <h3 className="break-words font-semibold">
                              {sede.nome}
                            </h3>
                            <p className="mt-1 text-sm text-muted-foreground">
                              {sede.indirizzo || t("Indirizzo da completare")}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {[sede.cap, sede.citta, sede.provincia]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          </div>
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={t("Azioni sede {nome}", {
                                nome: String(sede.nome ?? ""),
                              })}
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              disabled={!canEdit}
                              onSelect={() => setEditSede(sede)}
                            >
                              {t("Modifica o disattiva")}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-destructive"
                              disabled={
                                !access.delete ||
                                pending ||
                                people.isLoading ||
                                (!access.scoped && people.isError) ||
                                persons.length > 0
                              }
                              onSelect={() => setDeleteId(sede.id)}
                            >
                              {t("Elimina sede non assegnata")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      <div className="my-4 flex flex-wrap gap-2">
                        <Badge
                          variant="outline"
                          className={
                            sede.attiva
                              ? "border-blue-200 bg-blue-50 text-blue-800"
                              : "text-muted-foreground"
                          }
                        >
                          {sede.attiva ? t("Sede attiva") : t("Disattivata")}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={
                            hasValidGps(sede)
                              ? "text-blue-700"
                              : "border-orange-200 bg-orange-50 text-orange-800"
                          }
                        >
                          {hasValidGps(sede)
                            ? t("GPS configurato")
                            : t("Area timbratura da configurare")}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-xs text-muted-foreground">
                        <p className="flex items-center gap-1.5">
                          <Users className="h-4 w-4" />
                          {!access.people
                            ? t("Persone non disponibili")
                            : people.isLoading
                              ? t("Caricamento persone…")
                              : people.isError
                                ? t("Persone non disponibili")
                                : `${active} ${active === 1 ? "persona attiva" : "persone attive"}${persons.length > active ? ` · ${persons.length - active} ${persons.length - active === 1 ? "inattiva" : "inattive"}` : ""}`}
                        </p>
                        <p className="flex items-center gap-1">
                          <CircleDot className="h-3.5 w-3.5" />
                          {t("Raggio")} {sede.raggio_mt} m
                        </p>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2">
                        {access.assign && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={people.isLoading || people.isError}
                            onClick={() => {
                              setAssignmentSite(sede);
                              setAssignmentPeople({});
                            }}
                          >
                            {t("Assegna personale")}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDetailsId(sede.id)}
                          aria-label={t("Dettagli sede {nome}", {
                            nome: String(sede.nome ?? ""),
                          })}
                        >
                          {t("Persone e area GPS")}
                        </Button>
                        {canEdit && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditSede(sede)}
                            aria-label={t("Configura sede {nome}", {
                              nome: String(sede.nome ?? ""),
                            })}
                          >
                            <Pencil className="mr-1.5 h-3.5 w-3.5" />
                            {t("Configura")}
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
      <Sheet
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setDetailsId(null);
        }}
      >
        <SheetContent className="overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>{selected?.nome}</SheetTitle>
            <SheetDescription>
              {t("Persone assegnate e area di timbratura")}
            </SheetDescription>
          </SheetHeader>
          {selected && (
            <div className="mt-6 space-y-6">
              <div>
                <p className="text-sm">
                  {[selected.indirizzo, selected.citta, selected.provincia]
                    .filter(Boolean)
                    .join(", ") || t("Indirizzo da completare")}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {selected.attiva
                    ? t("Sede attiva")
                    : t(
                        "Sede disattivata: controlla le assegnazioni prima di riattivarla.",
                      )}
                </p>
              </div>
              <GpsPreview
                lat={selected.lat?.toString() || ""}
                lng={selected.lng?.toString() || ""}
                radius={String(selected.raggio_mt)}
              />
              <div>
                <h3 className="mb-3 text-sm font-semibold">
                  {t("Persone assegnate")}
                </h3>
                {!access.people ? (
                  <p className="text-sm">{t("Persone non disponibili")}</p>
                ) : people.isLoading ? (
                  <p className="text-sm">{t("Caricamento persone…")}</p>
                ) : people.isError ? (
                  <p role="alert" className="text-sm">
                    {t("Elenco non disponibile.")}
                  </p>
                ) : (
                  <>
                    <PeopleList people={assigned(selected.id)} />
                    {(permissions.isAdmin || permissions.canViewPersone) && (
                      <Button
                        className="mt-3"
                        variant="outline"
                        size="sm"
                        onClick={() => gotoPeople(selected.id)}
                      >
                        {t("Vedi persone attive nell’organigramma")}
                      </Button>
                    )}
                  </>
                )}
              </div>
              {canEdit && (
                <Button
                  onClick={() => {
                    setEditSede(selected);
                    setDetailsId(null);
                  }}
                >
                  {t("Modifica configurazione")}
                </Button>
              )}
            </div>
          )}
        </SheetContent>
      </Sheet>
      {(showNew || editSede && (access.view || canEdit)) && (
        <SedeDialog
          sede={editSede}
          onClose={() => {
            setShowNew(false);
            setEditSede(null);
          }}
          canEdit={editSede ? access.edit && Object.hasOwn(editSede, "indirizzo") || access.gps && Object.hasOwn(editSede, "lat") : access.create}
          canEditDetails={editSede ? access.edit && Object.hasOwn(editSede, "indirizzo") : access.create}
          canView={access.view}
          canEditGps={access.gps && (!editSede || Object.hasOwn(editSede, "lat"))}
        />
      )}
      <AlertDialog
        open={!!deleteId}
        onOpenChange={(open) => {
          if (!open && !deleteMut.isPending) setDeleteId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare questa sede?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "L’eliminazione è definitiva. Se devi soltanto sospenderne l’uso, scegli Modifica e disattiva la sede. Non si possono eliminare sedi assegnate a profili HR.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteMut.isError && (
            <p role="alert" className="text-sm text-destructive">
              {t(
                "Eliminazione non riuscita. La sede è ancora presente; verifica le assegnazioni e riprova.",
              )}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMut.isPending}>
              {t("Annulla")}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={!access.delete || deleteMut.isPending}
              onClick={() => {
                if (deleteId && access.delete)
                  deleteMut.mutate(deleteId, {
                    onSuccess: () => setDeleteId(null),
                  });
              }}
            >
              {deleteMut.isPending
                ? t("Eliminazione…")
                : t("Elimina definitivamente")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog
        open={!!assignmentSite && access.assign}
        onOpenChange={(open) => {
          if (!open && !assignMut.isPending) setAssignmentSite(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {t("Assegna personale")}: {assignmentSite?.nome}
            </DialogTitle>
            <DialogDescription>
              {t(
                "Seleziona le persone da assegnare alla sede. Gli altri dati del personale restano invariati.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-80 space-y-3 overflow-y-auto">
            {(people.data ?? []).map((person) => (
              <label
                key={person.id}
                className="flex items-center gap-3 rounded-lg border p-3"
              >
                <Checkbox
                  checked={!!assignmentPeople[person.id]}
                  disabled={!access.assign || assignMut.isPending}
                  onCheckedChange={(checked) =>
                    setAssignmentPeople((previous) => {
                      const next = { ...previous };
                      if (checked) next[person.id] = { ...person };
                      else delete next[person.id];
                      return next;
                    })
                  }
                />
                <span>
                  {person.nome} {person.cognome}
                </span>
              </label>
            ))}
          </div>
          {assignMut.isError && (
            <p role="alert" className="text-sm text-destructive">
              {t(
                "Assegnazione non salvata. La selezione è ancora qui: aggiorna l’elenco e riprova.",
              )}
              {" "}<button type="button" className="underline" disabled={people.isFetching || assignMut.isPending}
                onClick={async () => {
                  const updated = await people.refetch();
                  if (updated.isSuccess) setAssignmentPeople(previous => Object.fromEntries(
                    (updated.data ?? []).filter(person => previous[person.id]).map(person => [person.id, { ...person }]),
                  ));
                }}>{t("Aggiorna elenco")}</button>
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={!access.assign || assignMut.isPending ||
              !Object.values(assignmentPeople).some(p => p.sede_id === assignmentSite?.id)}
              onClick={() => {
                const selected = Object.values(assignmentPeople).filter(p => p.sede_id === assignmentSite?.id);
                if (access.assign && selected.length) assignMut.mutate({ siteId: null, people: selected },
                  { onSuccess: () => setAssignmentSite(null) });
              }}>{t("Rimuovi dalla sede")}</Button>
            <Button
              variant="outline"
              disabled={assignMut.isPending}
              onClick={() => setAssignmentSite(null)}
            >
              {t("Annulla")}
            </Button>
            <Button
              disabled={
                !access.assign ||
                assignMut.isPending ||
                !Object.keys(assignmentPeople).length ||
                Object.keys(assignmentPeople).length > 1000
              }
              onClick={() => {
                if (assignmentSite && access.assign)
                  assignMut.mutate(
                    {
                      siteId: assignmentSite.id,
                      people: Object.values(assignmentPeople),
                    },
                    { onSuccess: () => setAssignmentSite(null) },
                  );
              }}
            >
              {assignMut.isPending
                ? t("Salvataggio…")
                : t("Salva assegnazione")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PeopleList({ people }: { people: HrSedePersona[] }) {
  const t = useT();
  if (!people.length)
    return (
      <p className="text-sm text-muted-foreground">
        {t("Nessuna persona assegnata a questa sede.")}
      </p>
    );
  return (
    <ul className="max-h-64 divide-y overflow-y-auto rounded-xl border">
      {people.map((p) => (
        <li key={p.id} className="flex justify-between gap-3 px-3 py-2">
          <div className="min-w-0">
            <p className="text-sm font-medium">
              {p.nome} {p.cognome}
            </p>
            <p className="text-xs text-muted-foreground">
              {p.mansione || t("Ruolo da definire")}
            </p>
          </div>
          <span className="text-xs text-muted-foreground">
            {p.attivo ? t("Attivo") : t("Inattivo")}
          </span>
        </li>
      ))}
    </ul>
  );
}

function SedeDialog({
  sede,
  onClose,
  canEdit,
  canEditDetails,
  canEditGps,
  canView,
}: {
  sede: HrSiteEditRecord | null;
  onClose: () => void;
  canEdit: boolean;
  canEditDetails: boolean;
  canEditGps: boolean;
  canView: boolean;
}) {
  const t = useT();
  const createMut = useCreateHrSede();
  const updateMut = useUpdateHrSede();
  const [nome, setNome] = useState(sede?.nome || "");
  const [indirizzo, setIndirizzo] = useState(sede?.indirizzo || "");
  const [citta, setCitta] = useState(sede?.citta || "");
  const [provincia, setProvincia] = useState(sede?.provincia || "");
  const [cap, setCap] = useState(sede?.cap || "");
  const [lat, setLat] = useState(sede?.lat?.toString() || "");
  const [lng, setLng] = useState(sede?.lng?.toString() || "");
  const [radius, setRadius] = useState(String(sede?.raggio_mt ?? 200));
  const [attiva, setAttiva] = useState(sede?.attiva ?? true);
  const [error, setError] = useState("");
  const [locating, setLocating] = useState(false);
  const pending = createMut.isPending || updateMut.isPending;
  const field = (
    id: string,
    label: string,
    value: string,
    set: (v: string) => void,
    extra = {},
  ) => (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => set(e.target.value)}
        {...extra}
      />
    </div>
  );
  function submit() {
    if (!canEdit || pending) return;
    const validation = !nome.trim()
      ? "Il nome è obbligatorio"
      : canEditGps
        ? validateSedeGps(lat, lng, radius)
        : null;
    if (validation) {
      setError(validation);
      return;
    }
    setError("");
    const values = {
      nome: nome.trim(),
      indirizzo: indirizzo.trim() || null,
      citta: citta.trim() || null,
      provincia: provincia.trim().toUpperCase() || null,
      cap: cap.trim() || null,
      lat: lat.trim() ? parseGpsCoordinate(lat) : null,
      lng: lng.trim() ? parseGpsCoordinate(lng) : null,
      raggio_mt: Math.round(Number(radius)),
      attiva,
    };
    const payload = Object.fromEntries(
      Object.entries(values).filter(([key, value]) => {
        const gps = ["lat", "lng", "raggio_mt"].includes(key);
        if (gps ? !canEditGps : !canEditDetails) return false;
        return !sede || value !== sede[key as keyof HrSede];
      }),
    ) as Partial<HrSede>;
    const options = {
      onSuccess: onClose,
      onError: () =>
        setError(
          "Salvataggio non riuscito. I dati inseriti sono ancora qui; riprova.",
        ),
    };
    if (sede) updateMut.mutate({ id: sede.id, ...payload }, options);
    else createMut.mutate(payload, options);
  }
  function getLocation() {
    if (!canEditGps || locating) return;
    if (!navigator.geolocation) {
      toast.error(t("Geolocalizzazione non supportata"));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        setLocating(false);
      },
      () => {
        setLocating(false);
        toast.error(
          t(
            "Posizione non disponibile. Puoi inserire le coordinate manualmente.",
          ),
        );
      },
      { timeout: 10000, maximumAge: 0 },
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {sede ? t("Configura sede") : t("Nuova sede HR")}
          </DialogTitle>
          <DialogDescription>
            {t(
              "La sede può esistere senza GPS. Per configurare l’area di timbratura servono entrambe le coordinate.",
            )}
          </DialogDescription>
        </DialogHeader>
        <fieldset disabled={!canEdit || pending} className="min-w-0 space-y-4">
          {(!sede || canEditDetails || canView && Object.hasOwn(sede, "indirizzo")) && <fieldset
            disabled={!canEditDetails || pending}
            className="min-w-0 space-y-4"
          >
            {field("hr-sede-nome", "Nome sede *", nome, setNome, {
              maxLength: 180,
            })}
            <div>
              <Label htmlFor="hr-sede-indirizzo">{t("Indirizzo")}</Label>
              <CampoIndirizzo
                id="hr-sede-indirizzo"
                value={indirizzo}
                onChange={setIndirizzo}
                onScegli={(a) => {
                  riempiCampi(a, (campo, valore) =>
                    ({
                      via: setIndirizzo,
                      citta: setCitta,
                      provincia: setProvincia,
                      cap: setCap,
                    })[campo](valore),
                  );
                  // Le coordinate della timbratura si propongono solo se mancano: quelle prese sul posto restano.
                  if (
                    canEditGps &&
                    a.lat != null &&
                    a.lng != null &&
                    !lat.trim() &&
                    !lng.trim()
                  ) {
                    setLat(a.lat.toFixed(6));
                    setLng(a.lng.toFixed(6));
                  }
                }}
              />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {field("hr-sede-citta", "Città", citta, setCitta)}
              {field(
                "hr-sede-provincia",
                "Provincia",
                provincia,
                setProvincia,
                {
                  maxLength: 2,
                },
              )}
              {field("hr-sede-cap", "CAP", cap, setCap, { maxLength: 5 })}
            </div>
          </fieldset>}
          {(!sede || canEditGps || canView && Object.hasOwn(sede, "lat")) && <fieldset
            disabled={!canEditGps || pending}
            className="min-w-0 space-y-3 rounded-xl border p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {t("Area di timbratura")}
              </h3>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={getLocation}
                disabled={locating}
              >
                <Navigation className="mr-1.5 h-3.5 w-3.5" />
                {locating ? t("Acquisizione…") : t("Usa la mia posizione")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {t(
                "Usa la tua posizione solo se ti trovi fisicamente nella sede.",
              )}
            </p>
            <div className="grid grid-cols-2 gap-3">
              {field("hr-sede-lat", "Latitudine", lat, setLat, {
                inputMode: "decimal",
                placeholder: "45.464200",
              })}
              {field("hr-sede-lng", "Longitudine", lng, setLng, {
                inputMode: "decimal",
                placeholder: "9.190000",
              })}
            </div>
            {field(
              "hr-sede-raggio",
              "Raggio consentito (metri)",
              radius,
              setRadius,
              { type: "number", min: 10, max: 5000 },
            )}
            <GpsPreview lat={lat} lng={lng} radius={radius} />
          </fieldset>}
          {(!sede || canEditDetails || canView && Object.hasOwn(sede, "indirizzo")) && <fieldset
            disabled={!canEditDetails || pending}
            className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3"
          >
            <div>
              <Label htmlFor="hr-sede-attiva">{t("Sede attiva")}</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                {t(
                  "Disattivare non elimina la sede né le assegnazioni esistenti.",
                )}
              </p>
            </div>
            <Switch
              id="hr-sede-attiva"
              checked={attiva}
              onCheckedChange={setAttiva}
            />
          </fieldset>}
        </fieldset>
        {error && (
          <p
            role="alert"
            className="rounded-lg bg-orange-50 p-3 text-sm text-orange-800"
          >
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            {t("Annulla")}
          </Button>
          <Button onClick={submit} disabled={!canEdit || pending || locating}>
            {pending
              ? t("Salvataggio…")
              : sede
                ? t("Salva configurazione")
                : t("Crea sede")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
