/**
 * Tabella contatti SMS con ricerca, filtro tag, filtro opt-out ed export CSV.
 */
import { useDebounce } from "@/hooks/useDebounce";
import { useState } from "react";
import { Search, Plus, Download, UserX, UserCheck, Loader2, Trash2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { escapeCsvCell } from "@/lib/csvExport";
import { messaggioEsportazioneNonRiuscita, registraEsportazioneCrm } from "@/lib/export/esportazioniCrm";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useEsportaClientiAuthorization } from "@/hooks/useEsportaClientiAuthorization";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useSmsContatti } from "@/hooks/useSmsContatti";
import { SmsContattoForm } from "./SmsContattoForm";
import type { SmsContatto } from "@/types/sms-marketing";

import { useIsMobile } from "@/hooks/use-mobile";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
type OptOutFiltro = "tutti" | "attivi" | "opt_out";

export function SmsContattiList() {
  const t = useT();
  const isMobile = useIsMobile();
  const { effectiveCompany } = useAuth();
  // Numeri e nomi dei contatti: si esportano solo con «Esporta Clienti».
  const { canExportClients: nativoEsporta } = usePermissions();
  const esporta = useEsportaClientiAuthorization();
  const canExportClients = nativoEsporta && esporta.contatti;
  const [esportando, setEsportando] = useState(false);
  const [search, setSearch] = useState("");
  const [optOutFiltro, setOptOutFiltro] = useState<OptOutFiltro>("tutti");
  const [editContatto, setEditContatto] = useState<SmsContatto | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const cercato = useDebounce(search.trim());
  const filtri = {
    search: cercato || undefined,
    soloPropri: optOutFiltro === "attivi",
    soloOptOut: optOutFiltro === "opt_out",
  };

  const { contatti, isLoading, remove, isRemoving, canPrepare } = useSmsContatti(filtri);

  const handleExportCsv = async () => {
    const companyId = effectiveCompany?.id;
    if (!canExportClients || !companyId || esportando) return;
    setEsportando(true);
    try {
      // Prima il registro, poi il file: senza registrazione non parte.
      await registraEsportazioneCrm({
        companyId,
        oggetto: "contatti_sms",
        formato: "csv",
        righe: contatti.length,
        filtri: { ricerca: search, stato: optOutFiltro === "tutti" ? null : optOutFiltro },
      });
    } catch (err) {
      toast.error(messaggioEsportazioneNonRiuscita(err));
      return;
    } finally {
      setEsportando(false);
    }
    const header = "telefono,nome,cognome,consenso,opt_out,tags";
    const rows = contatti.map((c) =>
      [
        c.telefono,
        c.nome ?? "",
        c.cognome ?? "",
        String(c.consenso_marketing),
        String(c.opt_out),
        c.tags.join(";"),
      ].map((v) => escapeCsvCell(v, ",")).join(",")
    );
    const blob = new Blob([header + "\n" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `contatti-sms-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Cerca per nome, cognome o telefono...")}
            className="pl-8"
          />
        </div>
        <Select value={optOutFiltro} onValueChange={(v) => setOptOutFiltro(v as OptOutFiltro)}>
          <SelectTrigger className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="tutti">{t("Tutti")}</SelectItem>
            <SelectItem value="attivi">{t("Attivi")}</SelectItem>
            <SelectItem value="opt_out">{t("Opt-out")}</SelectItem>
          </SelectContent>
        </Select>
        {/* Niente export su telefono, né senza «Esporta Clienti». */}
        {!isMobile && canExportClients && (
          <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={contatti.length === 0 || esportando}>
            {esportando ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Download className="h-4 w-4 mr-1" />}
            {t("Esporta CSV")}
          </Button>
        )}
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetTrigger asChild>
            <Button size="sm" disabled={!canPrepare} onClick={() => setEditContatto(null)}>
              <Plus className="h-4 w-4 mr-1" />
              {t("Aggiungi")}
            </Button>
          </SheetTrigger>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>{editContatto ? t("Modifica contatto") : t("Nuovo contatto")}</SheetTitle>
            </SheetHeader>
            <div className="mt-4">
              <SmsContattoForm
                initialData={editContatto ?? undefined}
                onSuccess={() => setSheetOpen(false)}
                onCancel={() => setSheetOpen(false)}
              />
            </div>
          </SheetContent>
        </Sheet>
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
        </div>
      )}

      {/* Empty state */}
      {!isLoading && contatti.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 gap-3 text-center">
            <UserCheck aria-hidden="true" className="eic-icona-vuoto" />
            <p className="text-sm text-muted-foreground">{t("Nessun contatto trovato.")}</p>
            <Button size="sm" variant="outline" disabled={!canPrepare} onClick={() => setSheetOpen(true)}>
              <Plus className="h-4 w-4 mr-1" /> {t("Aggiungi il primo contatto")}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Tabella */}
      {!isLoading && contatti.length > 0 && (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/30">
                  <th className="px-4 py-2 text-left font-medium text-muted-foreground">{t("Contatto")}</th>
                  <th className="px-4 py-2 text-left font-medium text-muted-foreground">{t("Telefono")}</th>
                  <th className="px-4 py-2 text-left font-medium text-muted-foreground">{t("Consenso")}</th>
                  <th className="px-4 py-2 text-left font-medium text-muted-foreground">{t("Stato")}</th>
                  <th className="px-4 py-2 text-left font-medium text-muted-foreground">{t("Tag")}</th>
                  <th className="px-4 py-2 w-20" />
                </tr>
              </thead>
              <tbody>
                {contatti.map((c) => (
                  <tr key={c.id} className="border-b last:border-0 hover:bg-muted/20 transition-colors">
                    <td className="px-4 py-2.5">
                      <span className="font-medium">
                        {[c.nome, c.cognome].filter(Boolean).join(" ") || <span className="text-muted-foreground italic">{t("Senza nome")}</span>}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs">{c.telefono}</td>
                    <td className="px-4 py-2.5">
                      {c.consenso_marketing ? (
                        <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs">
                          <UserCheck className="h-3 w-3 mr-1" /> {t("Consenso")}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200 text-xs">
                          {t("No consenso")}
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {c.opt_out ? (
                        <Badge variant="outline" className="text-xs text-muted-foreground">
                          <UserX className="h-3 w-3 mr-1" /> {t("Opt-out")}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-xs bg-emerald-50 text-emerald-700 border-emerald-200">{t("Attivo")}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {c.tags.slice(0, 2).map((tag) => (
                          <Badge key={tag} variant="secondary" className="text-xs">{tag}</Badge>
                        ))}
                        {c.tags.length > 2 && (
                          <Badge variant="secondary" className="text-xs">+{c.tags.length - 2}</Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1">
                        <Sheet>
                          <SheetTrigger asChild>
                            <Button aria-label={t("Modifica")}
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0"
                              disabled={!canPrepare}
                              onClick={() => { setEditContatto(c); setSheetOpen(true); }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          </SheetTrigger>
                        </Sheet>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button aria-label={t("Elimina")} disabled={!canPrepare} variant="ghost" size="sm" className="h-7 w-7 p-0 text-destructive hover:text-destructive">
                              {isRemoving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>{t("Eliminare il contatto?")}</AlertDialogTitle>
                              <AlertDialogDescription>
                                {t("Questa azione è irreversibile. Il contatto verrà eliminato definitivamente.")}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                              <AlertDialogAction
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                onClick={() => remove(c.id)}
                              >
                                {t("Elimina")}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2 border-t text-xs text-muted-foreground">{t("{n} contatti", { n: contatti.length.toLocaleString(intlCampo()) })}</div>
        </Card>
      )}
    </div>
  );
}
