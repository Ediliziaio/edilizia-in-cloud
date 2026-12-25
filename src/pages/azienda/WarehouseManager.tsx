import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Warehouse as WarehouseIcon,
  Plus,
  Pencil,
  PowerOff,
  Star,
  ArrowLeft,
  Trash2,
  Truck,
  Building2,
  MapPin,
  Car,
  HardHat,
  Users,
  ShieldAlert,
} from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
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
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { riempiCampi } from "@/lib/indirizzi/ricercaIndirizzi";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useWarehouses, type Warehouse, type WarehouseInsert } from "@/hooks/useWarehouses";
import { WarehouseAssignmentsDialog } from "@/components/warehouse/WarehouseAssignmentsDialog";
import {
  useAllWarehouseReferentiMap,
  useReferenteCandidates,
  useWarehouseReferenti,
  referenteToPerson,
} from "@/hooks/useWarehouseReferenti";
import {
  WarehouseReferentiPicker,
  type PickerReferente,
} from "@/components/warehouse/WarehouseReferentiPicker";
import { WarehouseSectionsManager } from "@/components/warehouse/WarehouseSectionsManager";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const TYPE_ICONS: Record<string, React.ReactNode> = {
  main: <Building2 className="h-4 w-4" />,
  secondary: <WarehouseIcon className="h-4 w-4" />,
  site: <MapPin className="h-4 w-4" />,
  vehicle: <Car className="h-4 w-4" />,
};

const TYPE_LABELS: Record<string, string> = {
  main: "Principale",
  secondary: "Secondario",
  site: "Cantiere",
  vehicle: "Veicolo",
};

const TYPE_COLORS: Record<string, string> = {
  main: "bg-blue-100 text-blue-800",
  secondary: "bg-purple-100 text-purple-800",
  site: "bg-amber-100 text-amber-800",
  vehicle: "bg-green-100 text-green-800",
};

const emptyForm = (): WarehouseInsert => ({
  name: "",
  type: "secondary",
  is_active: true,
  is_default: false,
  position: 0,
  address: null,
  city: null,
  province: null,
  postal_code: null,
  contact_name: null,
  contact_phone: null,
  linked_order_id: null,
  notes: null,
});

export default function WarehouseManager() {
  const t = useT();
  const telefono = useIsMobile();
  const navigate = useNavigate();
  // Amministratore dell'azienda su cui si lavora (anche via accesso
  // multi-azienda) o super admin, come decide usePermissions: il ruolo grezzo
  // escludeva chi è amministratore solo nell'azienda scelta.
  const permessi = usePermissions();
  const isAdmin = permessi.isAdmin;
  const isRoleLoading = permessi.isLoading;
  const {
    warehouses,
    isLoading,
    error: warehousesError,
    createWarehouse,
    updateWarehouse,
    setDefaultWarehouse,
    deactivateWarehouse,
    deleteWarehouse,
    isCreating,
    isUpdating,
    isDeleting,
  } = useWarehouses(false); // mostra anche disattivati

  // Mappa referenti per tutti i magazzini (popola le card)
  const { data: referentiMap = {} } = useAllWarehouseReferentiMap();

  // Candidati assegnabili (operai, staff interno, subappaltatori; MAI clienti)
  const { employees, subcontractors, isLoading: isLoadingCandidates } =
    useReferenteCandidates();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<WarehouseInsert>(emptyForm());
  const [deactivateTarget, setDeactivateTarget] = useState<Warehouse | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Warehouse | null>(null);
  const [assignTarget, setAssignTarget] = useState<Warehouse | null>(null);
  const [zoneTarget, setZoneTarget] = useState<Warehouse | null>(null);

  // Referenti del magazzino in edit
  const {
    referenti: existingReferenti,
    isLoading: isLoadingReferenti,
    saveReferenti,
    isSaving: isSavingReferenti,
  } = useWarehouseReferenti(editingId);

  const [pickerValue, setPickerValue] = useState<PickerReferente[]>([]);

  // Seed / reset pickerValue quando cambia il magazzino in edit o si riapre il dialog
  useEffect(() => {
    if (!dialogOpen) return;
    if (!editingId) return; // create mode: già resettato in openCreate
    const items: PickerReferente[] = existingReferenti
      .map((r): PickerReferente | null => {
        const person = referenteToPerson(r);
        if (!person) return null;
        return {
          id: r.id,
          kind: person.kind,
          targetId: person.id,
          displayName: person.displayName,
          subtitle: person.subtitle,
          phone: person.phone,
          email: person.email,
          role_label: r.role_label,
          is_primary: r.is_primary,
        };
      })
      .filter((x): x is PickerReferente => x !== null);
    setPickerValue(items);
  }, [dialogOpen, editingId, existingReferenti]);

  if (isRoleLoading) {
    return (
      <div className="space-y-6">
        {telefono && <TestataScheda titolo={t("Gestione Magazzini")} icona={WarehouseIcon} />}
        <div className="flex items-center gap-4 max-md:hidden">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label={t("Torna indietro")}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <WarehouseIcon className="h-6 w-6" aria-hidden="true" />
              {t("Gestione Magazzini")}
            </h1>
            <p className="text-muted-foreground">{t("Verifica permessi in corso…")}</p>
          </div>
        </div>
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground" role="status" aria-live="polite">
            {t("Caricamento permessi…")}
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="space-y-6">
        {telefono && <TestataScheda titolo={t("Gestione Magazzini")} icona={WarehouseIcon} />}
        <div className="flex items-center gap-4 max-md:hidden">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label={t("Torna indietro")}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <WarehouseIcon className="h-6 w-6" aria-hidden="true" />
            {t("Gestione Magazzini")}
          </h1>
        </div>
        <Card className="max-w-xl mx-auto">
          <CardContent
            className="py-10 flex flex-col items-center gap-4 text-center"
            role="alert"
            aria-live="polite"
          >
            <ShieldAlert
              className="h-12 w-12 text-amber-500"
              aria-hidden="true"
            />
            <div>
              <p className="font-medium">{t("Accesso riservato")}</p>
              <p className="text-sm text-muted-foreground mt-1">
                {t("Solo l'amministratore dell'azienda può creare o gestire i magazzini e le assegnazioni magazzinieri. Contatta l'amministratore per richiedere l'accesso.")}
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => navigate("/azienda/magazzino")}
            >
              <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
              {t("Torna al magazzino")}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setPickerValue([]);
    setDialogOpen(true);
  };

  const openEdit = (w: Warehouse) => {
    setEditingId(w.id);
    setForm({
      name: w.name,
      type: w.type,
      is_active: w.is_active,
      is_default: w.is_default,
      position: w.position,
      address: w.address ?? null,
      city: w.city ?? null,
      province: w.province ?? null,
      postal_code: w.postal_code ?? null,
      contact_name: w.contact_name ?? null,
      contact_phone: w.contact_phone ?? null,
      linked_order_id: w.linked_order_id ?? null,
      notes: w.notes ?? null,
    });
    // pickerValue viene popolato dall'useEffect quando la query referenti risolve
    setDialogOpen(true);
  };

  const handleSave = async () => {
    // P2 FIX: client-side duplicate name check + uppercase province
    // (la colonna DB può accettare duplicati ma UI li rende indistinguibili).
    const normalizedName = form.name.trim();
    const duplicate = warehouses.some(
      (w) => w.name.toLowerCase() === normalizedName.toLowerCase() && w.id !== editingId,
    );
    if (duplicate) {
      toast.error(t("Nome magazzino già in uso"), {
        description: t("Scegli un nome diverso per distinguerli nei selettori."),
      });
      return;
    }
    const normalizedForm: typeof form = {
      ...form,
      name: normalizedName,
      province: form.province ? form.province.toString().toUpperCase().slice(0, 2) : form.province,
    };
    // 1) Salva il magazzino (create o update)
    let warehouseId: string;
    if (editingId) {
      await updateWarehouse({ id: editingId, ...normalizedForm });
      warehouseId = editingId;
    } else {
      const created = await createWarehouse(normalizedForm);
      warehouseId = created.id;
    }

    // 2) Sincronizza referenti (solo se la picker ha qualcosa o se stiamo
    //    modificando — in modo da poter rimuovere tutti i referenti esistenti)
    if (pickerValue.length > 0 || editingId) {
      await saveReferenti({
        warehouse_id: warehouseId,
        referenti: pickerValue.map((v) => ({
          id: v.id,
          employee_id: v.kind === "employee" ? v.targetId : null,
          subcontractor_id: v.kind === "subcontractor" ? v.targetId : null,
          role_label: v.role_label,
          is_primary: v.is_primary,
        })),
      });
    }

    setDialogOpen(false);
  };

  const f = <K extends keyof WarehouseInsert>(field: K, value: WarehouseInsert[K] | string | null) =>
    setForm((prev) => ({ ...prev, [field]: value || null }));

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      {telefono && <TestataScheda titolo={t("Gestione Magazzini")} icona={WarehouseIcon} nuovo={{ etichetta: t("Nuovo magazzino"), onClick: openCreate }} />}
      <div className="flex items-center gap-2 sm:gap-4 max-md:hidden">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label={t("Indietro")}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1 min-w-0">
          <h1 className="text-lg sm:text-2xl font-bold flex items-center gap-2">
            <WarehouseIcon className="h-5 w-5 sm:h-6 sm:w-6" />
            <span className="truncate">{t("Gestione Magazzini")}</span>
          </h1>
          <p className="hidden sm:block text-muted-foreground">
            {t("Crea e gestisci i magazzini fisici della tua azienda")}
          </p>
        </div>
        <Button onClick={openCreate} className="shrink-0" aria-label={t("Nuovo magazzino")}>
          <Plus className="h-4 w-4 sm:mr-2" />
          <span className="hidden sm:inline">{t("Nuovo Magazzino")}</span>
        </Button>
      </div>

      {/* Grid */}
      {warehousesError ? (
        <Card className="border-destructive/40">
          <CardContent className="py-10 text-center space-y-3" role="alert" aria-live="assertive">
            <ShieldAlert className="h-10 w-10 text-destructive mx-auto" aria-hidden="true" />
            <div>
              <p className="font-medium text-destructive">{t("Impossibile caricare i magazzini")}</p>
              <p className="text-sm text-muted-foreground mt-1">
                {(warehousesError as Error).message || t("Controlla permessi e connessione, poi riprova.")}
              </p>
            </div>
            <Button variant="outline" onClick={() => window.location.reload()}>
              {t("Riprova")}
            </Button>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <p className="text-muted-foreground">{t("Caricamento…")}</p>
      ) : warehouses.length === 0 ? (
        <Card>
          <CardContent className="py-8 sm:py-12 text-center px-4">
            <WarehouseIcon className="h-10 w-10 sm:h-12 sm:w-12 mx-auto mb-3 sm:mb-4 text-muted-foreground/40" />
            <p className="text-muted-foreground">{t("Nessun magazzino configurato.")}</p>
            <Button className="mt-4 w-full sm:w-auto" onClick={openCreate}>
              <Plus className="h-4 w-4 mr-2" />
              {t("Crea il primo magazzino")}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {warehouses.map((w) => (
            <Card key={w.id} className={!w.is_active ? "opacity-50" : ""}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-muted-foreground shrink-0">
                      {TYPE_ICONS[w.type]}
                    </span>
                    <CardTitle className="text-base truncate">{w.name}</CardTitle>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {w.is_default && (
                      <Star className="h-4 w-4 text-amber-500 fill-amber-500" />
                    )}
                    <Badge className={TYPE_COLORS[w.type] + " text-xs"}>
                      {t(TYPE_LABELS[w.type])}
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                {w.city && (
                  <p className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    {[w.address, w.city, w.province].filter(Boolean).join(", ")}
                  </p>
                )}

                {/* Referenti (nuovo sistema) o fallback legacy contact_name */}
                {(() => {
                  const refs = referentiMap[w.id] ?? [];
                  if (refs.length > 0) {
                    const primary =
                      refs.find((r) => r.is_primary) ?? refs[0];
                    const person = referenteToPerson(primary);
                    const extraCount = refs.length - 1;
                    return (
                      <div className="space-y-1">
                        <p className="flex items-center gap-1.5">
                          {primary.employee_id ? (
                            <HardHat className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                          ) : (
                            <Building2 className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                          )}
                          <span className="truncate">
                            <span className="font-medium text-foreground">
                              {person?.displayName ?? "—"}
                            </span>
                            <span className="text-xs">
                              {" "}· {primary.role_label}
                            </span>
                          </span>
                        </p>
                        {extraCount > 0 && (
                          <p className="flex items-center gap-1.5 text-xs">
                            <Users className="h-3 w-3 shrink-0" />
                            {extraCount === 1 ? t("+{n} altro referente", { n: 1 }) : t("+{n} altri referenti", { n: extraCount })}
                          </p>
                        )}
                      </div>
                    );
                  }
                  if (w.contact_name) {
                    return (
                      <p className="flex items-center gap-1.5">
                        <Truck className="h-3.5 w-3.5 shrink-0" />
                        {w.contact_name}
                        {w.contact_phone && ` · ${w.contact_phone}`}
                      </p>
                    );
                  }
                  return null;
                })()}

                {!w.is_active && (
                  <Badge variant="outline" className="text-xs text-destructive border-destructive/50">
                    {t("Disattivato")}
                  </Badge>
                )}

                {/* Actions */}
                <div className="flex items-center gap-2 pt-2 border-t flex-wrap max-sm:gap-1.5">
                  <Button variant="outline" size="sm" className="max-sm:px-2.5 max-sm:[&_svg]:hidden" onClick={() => openEdit(w)}>
                    <Pencil className="h-3.5 w-3.5 mr-1" />
                    {t("Modifica")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="max-sm:px-2.5 max-sm:[&_svg]:hidden"
                    onClick={() => setZoneTarget(w)}
                    title={t("Carica planimetria e gestisci zone operative")}
                  >
                    <MapPin className="h-3.5 w-3.5 mr-1" />
                    {t("Planimetria")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="max-sm:px-2.5 max-sm:[&_svg]:hidden"
                    onClick={() => setAssignTarget(w)}
                    title={t("Gestisci magazzinieri assegnati a questo magazzino")}
                  >
                    <Users className="h-3.5 w-3.5 mr-1" />
                    {t("Magazzinieri")}
                  </Button>
                  {!w.is_default && w.is_active && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDefaultWarehouse(w.id)}
                      title={t("Imposta come predefinito")}
                    >
                      <Star className="h-3.5 w-3.5 mr-1" />
                      {t("Default")}
                    </Button>
                  )}
                  {w.is_active && !w.is_default && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setDeactivateTarget(w)}
                      title={t("Disattiva senza eliminare lo storico")}
                    >
                      <PowerOff className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  {!w.is_default && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive ml-auto"
                      onClick={() => setDeleteTarget(w)}
                      title={t("Elimina definitivamente il magazzino")}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingId ? t("Modifica Magazzino") : t("Nuovo Magazzino")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2 space-y-2">
                <Label>{t("Nome *")}</Label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder={t("es. Magazzino Nord")}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("Tipo")}</Label>
                <Select
                  value={form.type}
                  onValueChange={(v) => setForm((p) => ({ ...p, type: v as Warehouse["type"] }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="main">{t("Principale")}</SelectItem>
                    <SelectItem value="secondary">{t("Secondario")}</SelectItem>
                    <SelectItem value="site">{t("Cantiere")}</SelectItem>
                    <SelectItem value="vehicle">{t("Veicolo")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("Posizione (ordine)")}</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.position}
                  onChange={(e) => setForm((p) => ({ ...p, position: parseInt(e.target.value) || 0 }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2 space-y-2">
                <Label htmlFor="magazzino-indirizzo">{t("Indirizzo")}</Label>
                <CampoIndirizzo
                  id="magazzino-indirizzo"
                  value={form.address ?? ""}
                  onChange={(v) => f("address", v)}
                  onScegli={(a) => riempiCampi(a, (campo, valore) => f(({ via: "address", citta: "city", cap: "postal_code", provincia: "province" } as const)[campo], valore))}
                  placeholder={t("Via Roma 1")}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("Città")}</Label>
                <Input
                  value={form.city ?? ""}
                  onChange={(e) => f("city", e.target.value)}
                  placeholder={t("Milano")}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("Prov.")}</Label>
                <Input
                  value={form.province ?? ""}
                  onChange={(e) => f("province", e.target.value)}
                  maxLength={2}
                  placeholder="MI"
                />
              </div>
            </div>

            {/* Referenti: operai, staff interno o subappaltatori — MAI clienti */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5" />
                  {t("Referenti del magazzino")}
                </Label>
                {pickerValue.length > 0 && (
                  <Badge variant="secondary" className="text-[10px] h-5">
                    {pickerValue.length === 1 ? t("{n} assegnato", { n: 1 }) : t("{n} assegnati", { n: pickerValue.length })}
                  </Badge>
                )}
              </div>
              <WarehouseReferentiPicker
                value={pickerValue}
                onChange={setPickerValue}
                employees={employees}
                subcontractors={subcontractors}
                isLoading={isLoadingCandidates || isLoadingReferenti}
                disabled={isLoadingReferenti}
              />
              {isLoadingReferenti && (
                <p className="text-[11px] text-muted-foreground">
                  {t("Caricamento referenti esistenti…")}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label>{t("Note")}</Label>
              <Textarea
                value={form.notes ?? ""}
                onChange={(e) => f("notes", e.target.value)}
                rows={2}
                placeholder={t("Note interne…")}
              />
            </div>

            {editingId && (
              <div className="rounded-lg border bg-muted/20 p-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium">{t("Planimetria e zone operative")}</p>
                    <p className="text-xs text-muted-foreground">
                      {t("Carica la piantina del magazzino e disegna aree come mobili, attrezzature, scorte o baie di carico.")}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-2"
                    onClick={() => {
                      const warehouse = warehouses.find((item) => item.id === editingId);
                      if (warehouse) {
                        setDialogOpen(false);
                        setZoneTarget(warehouse);
                      }
                    }}
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    {t("Apri planimetria")}
                  </Button>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              {t("Annulla")}
            </Button>
            <Button
              onClick={handleSave}
              disabled={
                !form.name.trim() ||
                isCreating ||
                isUpdating ||
                isSavingReferenti ||
                isLoadingReferenti
              }
            >
              {isCreating || isUpdating || isSavingReferenti
                ? t("Salvataggio…")
                : t("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Assign users dialog */}
      {assignTarget && (
        <WarehouseAssignmentsDialog
          warehouseId={assignTarget.id}
          warehouseName={assignTarget.name}
          open={!!assignTarget}
          onOpenChange={(v) => !v && setAssignTarget(null)}
        />
      )}

      <WarehouseSectionsManager
        context="manager"
        variant="dialog"
        open={!!zoneTarget}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setZoneTarget(null);
        }}
        warehouseId={zoneTarget?.id ?? null}
        warehouseName={zoneTarget?.name ?? null}
      />

      {/* Deactivate confirm */}
      <AlertDialog
        open={!!deactivateTarget}
        onOpenChange={(open) => !open && setDeactivateTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Disattivare {name}?", { name: String(deactivateTarget?.name ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Il magazzino verrà nascosto da tutti i selettori. Lo stock e i movimenti esistenti non vengono eliminati. Potrai riattivarlo in futuro.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (deactivateTarget) {
                  await deactivateWarehouse(deactivateTarget.id);
                  setDeactivateTarget(null);
                }
              }}
            >
              {t("Disattiva")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirm */}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare definitivamente {name}?", { name: String(deleteTarget?.name ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Si può eliminare solo un magazzino vuoto: se ha ancora articoli, movimenti o ordini collegati l'eliminazione si ferma e ti dice cosa spostare prima.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (deleteTarget) {
                  await deleteWarehouse(deleteTarget.id);
                  setDeleteTarget(null);
                }
              }}
            >
              {isDeleting ? t("Eliminazione...") : t("Elimina definitivamente")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
