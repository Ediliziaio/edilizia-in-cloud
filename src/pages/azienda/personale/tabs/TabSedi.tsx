import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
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
  type HrSedePersona,
} from "@/hooks/useHrSedi";
import { usePermissions } from "@/hooks/usePermissions";
import type { HrSede } from "@/types/hr";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  
  MapPin,
  Navigation,
  Search,
  MoreHorizontal,
  Download,
} from "lucide-react";
import { toast } from "sonner";
import {
  hasValidGps,
  validateSedeGps,
  parseGpsCoordinate,
} from "@/lib/personale/organizzazione";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const COLONNE = "md:grid md:grid-cols-[minmax(0,1.8fr)_11rem_13rem_2.25rem]";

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
        {t("Area timbratura da configurare: servono entrambe le coordinate e un raggio valido.")}
      </p>
    );
  return (
    <div className="space-y-2">
      <p className="text-sm">
        {t("Raggio {valore} m dal punto GPS", { valore: Math.round(Number(radius)) })}{" "}
        <span className="text-xs text-muted-foreground">
          {parseGpsCoordinate(lat).toFixed(6)}, {parseGpsCoordinate(lng).toFixed(6)}
        </span>
      </p>
      {showMap ? (
        <Suspense
          fallback={
            <p className="py-6 text-center text-sm">{t("Caricamento mappa…")}</p>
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
        {t("La mappa usa OpenStreetMap e carica l’area geografica da servizi esterni solo quando la apri.")}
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
  const sites = useHrSedi();
  const people = useHrSedePeople();
  const sedi = sites.data || [];
  const permissions = usePermissions();
  const canEdit =
    !permissions.isLoading &&
    !permissions.solaLettura &&
    (permissions.isAdmin || permissions.canEditPersone);
  const importaMut = useImportaSediAziendali();
  const deleteMut = useDeleteHrSede();
  const [params, setParams] = useSearchParams();
  const [editSede, setEditSede] = useState<HrSede | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [importaAperto, setImportaAperto] = useState(false);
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
  const senzaArea = sedi.filter((s) => !hasValidGps(s)).length;
  const quantePersone = (id: string) => {
    if (people.isLoading) return "…";
    if (people.isError) return t("Non disponibili");
    const tutte = assigned(id), attive = tutte.filter((p) => p.attivo).length, altre = tutte.length - attive;
    if (!tutte.length) return t("Nessuna");
    return [String(attive), altre > 0 && (altre === 1 ? t("1 non attiva") : t("{n} non attive", { n: altre }))].filter(Boolean).join(" · ");
  };

  return (
    <div className="space-y-3">
      <ComandiPagina
        altre={canEdit ? [{ etichetta: t("Importa sedi mancanti"), icona: Download, onSelect: () => setImportaAperto(true), disabled: pending || sites.isLoading || sites.isError }] : undefined}
        nuovo={canEdit ? { etichetta: t("Nuova sede"), breve: t("Nuova"), onClick: () => setShowNew(true), disabled: sites.isError } : undefined}
      />
      {!sites.isError && (
        <OperationalSummary compatto fascia label={t("Sedi")} title={t("Riepilogo")} icon={MapPin}>
          <OperationalSummaryMetric tone="blue" label={t("Tutte le sedi")} value={sedi.length} isLoading={sites.isLoading} active={filter === "all"} onClick={() => setFilter("all")} />
          <OperationalSummaryMetric tone="blue" label={t("Attive")} value={sedi.filter((s) => s.attiva).length} isLoading={sites.isLoading} active={filter === "active"} onClick={() => setFilter("active")} />
          <OperationalSummaryMetric tone="orange" label={t("Area da impostare")} value={senzaArea} isLoading={sites.isLoading} active={filter === "missing"} onClick={() => setFilter("missing")} />
        </OperationalSummary>
      )}
      {sedi.length > 0 && (
        <BarraElenco label={t("Filtri")}>
          <div className={RICERCA_ELENCO}>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              aria-label={t("Cerca sede")}
              placeholder={t("Cerca sede, città o indirizzo…")}
              className="h-8 pl-8 text-xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <UniformSelect
            aria-label={t("Filtra sedi")}
            className="h-8 w-auto max-w-[180px] text-xs"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">{t("Tutte le sedi")}</option>
            <option value="active">{t("Attive")}</option>
            <option value="inactive">{t("Disattivate")}</option>
            <option value="missing">{t("Area da impostare")} ({senzaArea})</option>
            <option value="gps">{t("Area impostata")}</option>
          </UniformSelect>
        </BarraElenco>
      )}
      {!canEdit && <p className="text-sm text-muted-foreground">{t("Consultazione in sola lettura.")}</p>}
      {sites.isError ? (
        <div
          role="alert"
          className="rounded-xl border border-orange-200 bg-orange-50 p-5"
        >
          <h3 className="font-semibold">{t("Sedi non disponibili")}</h3>
          <p className="my-2 text-sm">
            {t("Non è stato possibile caricare le sedi. I dati non sono stati eliminati.")}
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
          {people.isError && (
            <p role="alert" className="text-sm text-orange-700 dark:text-orange-300">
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
                <h3 className="font-semibold">{t("Nessuna sede configurata")}</h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  {t("Importa le sedi mancanti dalle Impostazioni oppure crea una nuova sede.")}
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
            <div className="overflow-hidden rounded-xl border bg-card">
              <div className={cn(COLONNE, "hidden items-center gap-3 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground")}>
                <span>{t("Sede")}</span><span>{t("Area di timbratura")}</span><span>{t("Persone")}</span><span />
              </div>
              <ul className="divide-y">
                {shown.map((sede) => {
                  const persone = assigned(sede.id).length;
                  const eliminabile = !pending && people.isSuccess && persone === 0;
                  return (
                    <li key={sede.id} className={cn(COLONNE, "flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm")}>
                      <button
                        type="button"
                        className="min-w-0 flex-1 basis-3/4 text-left"
                        aria-label={t("Dettagli sede {nome}", { nome: String(sede.nome ?? "") })}
                        onClick={() => setDetailsId(sede.id)}
                      >
                        <span className="flex items-center gap-2">
                          <span className="truncate font-medium hover:underline">{sede.nome}</span>
                          {!sede.attiva && <span className="shrink-0 text-xs text-muted-foreground">{t("Disattivata")}</span>}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {[sede.indirizzo, [sede.cap, sede.citta, sede.provincia].filter(Boolean).join(" ")].filter(Boolean).join(" · ") || t("Indirizzo da completare")}
                        </span>
                      </button>
                      {hasValidGps(sede)
                        ? <span className="max-md:order-2 max-md:text-xs">{t("Entro {n} m", { n: sede.raggio_mt })}</span>
                        : <span className="text-orange-700 dark:text-orange-300 max-md:order-2 max-md:text-xs">{t("Da impostare")}</span>}
                      <span className="max-md:order-3 max-md:text-xs"><span className="md:hidden">{t("Persone")}: </span>{quantePersone(sede.id)}</span>
                      {canEdit ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8 max-md:order-1" aria-label={t("Azioni sede {nome}", { nome: String(sede.nome ?? "") })}>
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setEditSede(sede)}>{t("Modifica")}</DropdownMenuItem>
                            <DropdownMenuItem className="text-destructive focus:text-destructive" disabled={!eliminabile} onSelect={() => setDeleteId(sede.id)}>
                              {persone > 0 ? t("Elimina (prima sposta le persone)") : t("Elimina")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : <span />}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setDetailsId(null);
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{selected?.nome}</DialogTitle>
            <DialogDescription>
              {t("Persone assegnate e area di timbratura")}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-6">
              <div>
                <p className="text-sm">
                  {[selected.indirizzo, selected.citta, selected.provincia]
                    .filter(Boolean)
                    .join(", ") || t("Indirizzo da completare")}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {selected.attiva
                    ? t("Sede attiva")
                    : t("Sede disattivata: controlla le assegnazioni prima di riattivarla.")}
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
                {people.isLoading ? (
                  <p className="text-sm">{t("Caricamento persone…")}</p>
                ) : people.isError ? (
                  <p role="alert" className="text-sm">
                    {t("Elenco non disponibile.")}
                  </p>
                ) : (
                  <>
                    <PeopleList people={assigned(selected.id)} />
                    <Button
                      className="mt-3"
                      variant="outline"
                      size="sm"
                      onClick={() => gotoPeople(selected.id)}
                    >
                      {t("Vedi persone attive nell’organigramma")}
                    </Button>
                  </>
                )}
              </div>
              {canEdit && (
                <DialogFooter>
                  <Button
                    onClick={() => {
                      setEditSede(selected);
                      setDetailsId(null);
                    }}
                  >
                    {t("Modifica")}
                  </Button>
                </DialogFooter>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      {(showNew || editSede) && (
        <SedeDialog
          sede={editSede}
          onClose={() => {
            setShowNew(false);
            setEditSede(null);
          }}
          canEdit={canEdit}
        />
      )}
      <AlertDialog open={importaAperto} onOpenChange={(open) => { if (!importaMut.isPending) setImportaAperto(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Importare le sedi mancanti?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Copia qui le sedi delle Impostazioni che non ci sono ancora, con il loro indirizzo. Quelle già presenti non cambiano, e le modifiche future vanno fatte in tutti e due i posti.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={importaMut.isPending}>{t("Annulla")}</AlertDialogCancel>
            <Button disabled={!canEdit || importaMut.isPending} onClick={() => importaMut.mutate(undefined, { onSettled: () => setImportaAperto(false) })}>
              {importaMut.isPending ? t("Importazione…") : t("Importa")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
              {t("L’eliminazione è definitiva. Se devi soltanto sospenderne l’uso, scegli Modifica e disattiva la sede. Non si possono eliminare sedi assegnate a profili HR.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteMut.isError && (
            <p role="alert" className="text-sm text-destructive">
              {t("Eliminazione non riuscita. La sede è ancora presente; verifica le assegnazioni e riprova.")}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMut.isPending}>
              {t("Annulla")}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={!canEdit || deleteMut.isPending}
              onClick={() => {
                if (deleteId && canEdit)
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
}: {
  sede: HrSede | null;
  onClose: () => void;
  canEdit: boolean;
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
      ? t("Il nome è obbligatorio")
      : validateSedeGps(lat, lng, radius);
    if (validation) {
      setError(t(validation));
      return;
    }
    setError("");
    const payload = {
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
    const options = {
      onSuccess: onClose,
      onError: () =>
        setError(t("Salvataggio non riuscito. I dati inseriti sono ancora qui; riprova.")),
    };
    if (sede) updateMut.mutate({ id: sede.id, ...payload }, options);
    else createMut.mutate(payload, options);
  }
  function getLocation() {
    if (!canEdit || locating) return;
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
          t("Posizione non disponibile. Puoi inserire le coordinate manualmente."),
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
          <DialogTitle>{sede ? t("Configura sede") : t("Nuova sede HR")}</DialogTitle>
          <DialogDescription>
            {t("La sede può esistere senza GPS. Per configurare l’area di timbratura servono entrambe le coordinate.")}
          </DialogDescription>
        </DialogHeader>
        <fieldset disabled={!canEdit || pending} className="min-w-0 space-y-4">
          {field("hr-sede-nome", t("Nome sede *"), nome, setNome, {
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
                  ({ via: setIndirizzo, citta: setCitta, provincia: setProvincia, cap: setCap })[campo](valore));
                // Le coordinate della timbratura si propongono solo se mancano: quelle prese sul posto restano.
                if (a.lat != null && a.lng != null && !lat.trim() && !lng.trim()) {
                  setLat(a.lat.toFixed(6));
                  setLng(a.lng.toFixed(6));
                }
              }}
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {field("hr-sede-citta", t("Città"), citta, setCitta)}
            {field("hr-sede-provincia", t("Provincia"), provincia, setProvincia, {
              maxLength: 2,
            })}
            {field("hr-sede-cap", t("CAP"), cap, setCap, { maxLength: 5 })}
          </div>
          <div className="space-y-3 rounded-xl border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{t("Area di timbratura")}</h3>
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
              {t("Usa la tua posizione solo se ti trovi fisicamente nella sede.")}
            </p>
            <div className="grid grid-cols-2 gap-3">
              {field("hr-sede-lat", t("Latitudine"), lat, setLat, {
                inputMode: "decimal",
                placeholder: "45.464200",
              })}
              {field("hr-sede-lng", t("Longitudine"), lng, setLng, {
                inputMode: "decimal",
                placeholder: "9.190000",
              })}
            </div>
            {field(
              "hr-sede-raggio",
              t("Raggio consentito (metri)"),
              radius,
              setRadius,
              { type: "number", min: 10, max: 5000 },
            )}
            <GpsPreview lat={lat} lng={lng} radius={radius} />
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
            <div>
              <Label htmlFor="hr-sede-attiva">{t("Sede attiva")}</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("Disattivare non elimina la sede né le assegnazioni esistenti.")}
              </p>
            </div>
            <Switch
              id="hr-sede-attiva"
              checked={attiva}
              onCheckedChange={setAttiva}
            />
          </div>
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
