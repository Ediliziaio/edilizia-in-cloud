/**
 * ListinoManutenzione — orchestratore
 * Refactor MP-IMP-001 Fase 5: file mostro 1776 righe → split in
 *   - types.ts / constants.ts / presets.ts
 *   - hooks/useListinoData.ts
 *   - dialogs/{Impianto,Intervento,Listino,StandardListino}Dialog.tsx
 *   - sections/ElencoManutenzione.tsx
 *   - index.tsx (questo file)
 *
 * Montaggio: una scheda «Manutenzione» della pagina «Manodopera e servizi» (/azienda/impostazioni/tariffe?tab=manutenzione),
 * con una tabella sola, come Manodopera: una riga per prezzo, raggruppata per impianto (ElencoManutenzione).
 * Prima erano tre schede (Impianti, Interventi, Prezzi di manutenzione) e non si capiva che fossero la stessa cosa; i loro
 * indirizzi (?tab=impianti|interventi|prezzi) aprono questa. I pulsanti stanno sulla riga delle schede (slotAzioni).
 * Permission: canViewSettingsPricing. Chi scrive: i prezzi li cambia l'amministratore o chi ha «Listino & Prezzi» in
 * modifica; i tipi di impianto e di intervento solo l'amministratore (policy del database).
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Download, FileSpreadsheet, Layers3, Plus, ShieldAlert, Sparkles } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { csvManutenzione, nomeFileManutenzione } from "./esportaCsv";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useListinoAuthorization } from "@/hooks/useListinoAuthorization";
import { useVertical } from "@/hooks/useVertical";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import type { TipoImpianto, TipoIntervento, ListinoPrezzo } from "./types";
import { useListinoData } from "./hooks/useListinoData";
import { ImpiantoDialog } from "./dialogs/ImpiantoDialog";
import { InterventoDialog } from "./dialogs/InterventoDialog";
import { ListinoDialog } from "./dialogs/ListinoDialog";
import { StandardListinoDialog } from "./dialogs/StandardListinoDialog";
import { ImportaCsvDialog } from "./dialogs/ImportaCsvDialog";
import { ElencoManutenzione } from "./sections/ElencoManutenzione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function ListinoManutenzione({ slotAzioni }: {
  /** Dove mettere «Importa / Esporta» e «Nuovo …»: la riga delle schede, a destra, come per la manodopera. Senza, stanno in cima. */
  slotAzioni?: HTMLElement | null;
}) {
  const tr = useT();
  const { effectiveCompany, role } = useAuth();
  const { vertical } = useVertical();
  const companyId = effectiveCompany?.id as string | undefined;
  // I prezzi (listino_prezzi) li scrive chi ha «Listino & Prezzi» in modifica o l'amministratore; i tipi di impianto e di
  // intervento solo l'amministratore (policy `tipi_*_admin_write`). Chi non può vede l'elenco e basta: con i pulsanti
  // accesi riceveva un rifiuto, o peggio un «aggiornato» a vuoto.
  const permissions = usePermissions();
  // 13/7/2026: la pagina rispetta il permesso Impostazioni dedicato (prima solo ruolo admin,
  // e il toggle dato dall'admin non apriva nulla). Modifica ⇒ tutte le azioni; Visualizza ⇒ accesso.
  const eAmministratore = role === "company_admin" || role === "super_admin" || permissions.isAdmin;
  const scritturaAbilitata = !permissions.isLoading && !permissions.solaLettura;
  const azioniListino = useListinoAuthorization();
  const puoModificarePrezzi = scritturaAbilitata && (eAmministratore || permissions.canEditSettingsPricing) && azioniListino.modifica;
  const puoModificareTipi = scritturaAbilitata && eAmministratore;
  const canView = (eAmministratore || permissions.canEditSettingsPricing || permissions.canViewSettingsPricing) && azioniListino.read;
  // Una tabella sola: chi può cambiare i prezzi lavora sulle righe, l'amministratore anche su impianti e interventi.
  const puoModificare = puoModificarePrezzi || puoModificareTipi;

  // Impianti state
  const [impiantoDialogOpen, setImpiantoDialogOpen] = useState(false);
  const [editingImpianto, setEditingImpianto] = useState<TipoImpianto | null>(null);
  const [deleteImpiantoId, setDeleteImpiantoId] = useState<string | null>(null);

  // Interventi state
  const [interventoDialogOpen, setInterventoDialogOpen] = useState(false);
  const [editingIntervento, setEditingIntervento] = useState<TipoIntervento | null>(null);
  const [deleteInterventoId, setDeleteInterventoId] = useState<string | null>(null);

  // Listino state
  const [listinoDialogOpen, setListinoDialogOpen] = useState(false);
  const [editingListino, setEditingListino] = useState<ListinoPrezzo | null>(null);
  const [deleteListinoId, setDeleteListinoId] = useState<string | null>(null);
  const [incrocio, setIncrocio] = useState<{ impiantoId: string; interventoId: string } | undefined>(undefined);

  // Catalogo pronto (seed) state
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [importaCsvOpen, setImportaCsvOpen] = useState(false);

  const {
    tipiImpianto, tipiIntervento, listino, toggleAttivoMutation, importaDaCsv,
    loadingImpianti, loadingInterventi, loadingListino,
    deleteImpiantoMutation, deleteInterventoMutation, deleteListinoMutation,
    seedFromTemplate, creatingDemo,
    invalidateImpianti, invalidateInterventi, invalidateListino,
  } = useListinoData(companyId);

  if (!companyId) return null;

  if (!canView) {
    return (
      <Card className="max-w-xl mx-auto mt-8">
        <CardContent
          className="py-10 flex flex-col items-center gap-4 text-center"
          role="alert"
          aria-live="polite"
        >
          <ShieldAlert className="h-12 w-12 text-orange-500" aria-hidden="true" />
          <div>
            <p className="font-medium">{tr("Accesso riservato")}</p>
            <p className="text-sm text-muted-foreground mt-1">
              {tr("Non hai il permesso di vedere il listino di manutenzione. Chiedilo all'amministratore dell'azienda.")}
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const esporta = () => {
    const vuota = listino.length === 0;
    if (vuota) { toast.info(tr("Niente da esportare")); return; }
    const csv = csvManutenzione("prezzi", { tipiImpianto, tipiIntervento, listino });
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = nomeFileManutenzione("prezzi");
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(tr("CSV scaricato"));
  };
  // L'amministratore parte da un impianto (poi aggiunge i prezzi nel suo gruppo); chi cambia solo i prezzi da un prezzo.
  const apriNuovo = () => {
    if (puoModificareTipi) { setEditingImpianto(null); setImpiantoDialogOpen(true); }
    else { setEditingListino(null); setIncrocio(undefined); setListinoDialogOpen(true); }
  };
  const nuovoBloccato = !puoModificareTipi && (tipiImpianto.length === 0 || tipiIntervento.length === 0);

  /** Gli stessi pulsanti di «Manodopera e servizi», nello stesso posto: «Importa / Esporta» e «Nuovo …». */
  const azioni = (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="border-orange-200 hover:bg-orange-50 hover:border-orange-300 hover:text-orange-700 dark:border-orange-900/50 dark:hover:bg-orange-950/40"
          >
            <Layers3 className="h-4 w-4 mr-1.5" aria-hidden />
            {puoModificare ? tr("Importa / Esporta") : tr("Esporta")}
            <ChevronDown className="h-4 w-4 ml-1 opacity-60" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {/* Importa chi può scrivere la parte aperta: i prezzi anche chi ha «Listino & Prezzi»; il catalogo pronto, che crea
              anche impianti e interventi, solo l'amministratore. */}
          {puoModificare && (
            <>
              <DropdownMenuLabel>{tr("Aggiungi in blocco")}</DropdownMenuLabel>
              {puoModificareTipi && (
                <DropdownMenuItem onClick={() => setTemplateDialogOpen(true)} disabled={creatingDemo} className="gap-2 cursor-pointer">
                  <Sparkles className="h-4 w-4 text-orange-500 shrink-0" aria-hidden />
                  <div className="flex flex-col">
                    <span>{creatingDemo ? tr("Importazione...") : tr("Importa un catalogo pronto")}</span>
                    <span className="text-xs text-muted-foreground">{tr("Impianti, interventi e prezzi tipici del tuo settore")}</span>
                  </div>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => setImportaCsvOpen(true)} className="gap-2 cursor-pointer">
                <FileSpreadsheet className="h-4 w-4 text-orange-500 shrink-0" aria-hidden />
                <div className="flex flex-col">
                  <span>{tr("Importa da CSV")}</span>
                  <span className="text-xs text-muted-foreground">{tr("Lo stesso file di «Esporta in CSV», anche modificato")}</span>
                </div>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuLabel>{tr("Esporta")}</DropdownMenuLabel>
          <DropdownMenuItem onClick={esporta} className="gap-2 cursor-pointer">
            <Download className="h-4 w-4 text-orange-500 shrink-0" aria-hidden />
            <div className="flex flex-col">
              <span>{tr("Esporta in CSV")}</span>
              <span className="text-xs text-muted-foreground">{tr("Tutti i prezzi, con impianto e intervento")}</span>
            </div>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {puoModificare && (
        <Button
          size="sm"
          onClick={apriNuovo}
          disabled={nuovoBloccato}
          title={nuovoBloccato ? tr("Serve almeno un tipo di impianto e un tipo di intervento") : undefined}
          className="bg-gradient-to-br from-orange-500 to-eic-amber hover:from-orange-600 hover:to-amber-500 text-white shadow-sm"
        >
          <Plus className="h-4 w-4 mr-1.5" aria-hidden />{puoModificareTipi ? tr("Nuovo impianto") : tr("Nuovo prezzo")}
        </Button>
      )}
    </>
  );

  // ─── Render ─────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      <h2 className="sr-only">{tr("Manutenzione")}</h2>

      {slotAzioni ? createPortal(azioni, slotAzioni) : <div className="flex justify-end gap-2">{azioni}</div>}

      {!puoModificare && (
        <Alert>
          <AlertDescription>
            {permissions.solaLettura
              ? tr("Modalità sola lettura: puoi consultare il listino di manutenzione senza modificarlo o importare cataloghi.")
              : tr("Stai consultando i prezzi di manutenzione: li cambia chi ha il permesso «Listino & Prezzi» in modifica.")}
          </AlertDescription>
        </Alert>
      )}

      <ElencoManutenzione
        tipiImpianto={tipiImpianto}
        tipiIntervento={tipiIntervento}
        listino={listino}
        loading={loadingImpianti || loadingInterventi || loadingListino}
        puoModificareTipi={puoModificareTipi}
        puoModificarePrezzi={puoModificarePrezzi}
        onImpianto={(t) => { setEditingImpianto(t); setImpiantoDialogOpen(true); }}
        onIntervento={(t) => { setEditingIntervento(t); setInterventoDialogOpen(true); }}
        onPrezzo={(l, inc) => { setEditingListino(l); setIncrocio(inc); setListinoDialogOpen(true); }}
        onToggle={(tabella, id, attivo) => toggleAttivoMutation.mutate({ tabella, id, attivo })}
        onEliminaImpianto={setDeleteImpiantoId}
        onEliminaIntervento={setDeleteInterventoId}
        onEliminaPrezzo={setDeleteListinoId}
        onCatalogo={() => setTemplateDialogOpen(true)}
      />

      {/* ── Dialogs ── */}
      {impiantoDialogOpen && puoModificareTipi && (
        <ImpiantoDialog
          key={editingImpianto?.id ?? "new-impianto"}
          open={impiantoDialogOpen}
          onClose={() => setImpiantoDialogOpen(false)}
          editing={editingImpianto}
          companyId={companyId}
          onSaved={invalidateImpianti}
        />
      )}

      {interventoDialogOpen && puoModificareTipi && (
        <InterventoDialog
          key={editingIntervento?.id ?? "new-intervento"}
          open={interventoDialogOpen}
          onClose={() => setInterventoDialogOpen(false)}
          editing={editingIntervento}
          companyId={companyId}
          onSaved={invalidateInterventi}
        />
      )}

      {listinoDialogOpen && puoModificarePrezzi && (
        <ListinoDialog
          key={editingListino?.id ?? `nuovo-${incrocio?.impiantoId ?? ""}-${incrocio?.interventoId ?? ""}`}
          incrocio={incrocio}
          onDelete={editingListino ? () => { setDeleteListinoId(editingListino.id); setListinoDialogOpen(false); } : undefined}
          open={listinoDialogOpen}
          onClose={() => setListinoDialogOpen(false)}
          editing={editingListino}
          companyId={companyId}
          tipiImpianto={tipiImpianto}
          tipiIntervento={tipiIntervento}
          onSaved={invalidateListino}
        />
      )}

      {/* ── Delete Confirmations con FK guard (cascade counter) ── */}
      <AlertDialog open={!!deleteImpiantoId && puoModificareTipi} onOpenChange={(v) => !v && setDeleteImpiantoId(null)}>
        <AlertDialogContent>
          {(() => {
            const impiantoInUso = listino.filter((l) => l.tipo_impianto_id === deleteImpiantoId).length;
            const blocked = impiantoInUso > 0;
            const impiantoNome = tipiImpianto.find((t) => t.id === deleteImpiantoId)?.nome ?? tr("questo tipo");
            return (
              <>
                <AlertDialogHeader>
                  <AlertDialogTitle>{tr("Elimina tipo di impianto")}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {blocked ? (
                      <>
                        <span className="text-rose-700 font-medium">{tr("Impossibile eliminare.")}</span>{" "}
                        {impiantoInUso === 1
                          ? tr("C'è 1 prezzo di manutenzione collegato a {nome}. Elimina prima quel prezzo, oppure disattiva il tipo (apri «Modifica» e spegni «Attivo»): non si potrà più scegliere nei nuovi interventi, ma resta nello storico.", { nome: impiantoNome })
                          : tr("Ci sono {n} prezzi di manutenzione collegati a {nome}. Elimina prima quei prezzi, oppure disattiva il tipo (apri «Modifica» e spegni «Attivo»): non si potrà più scegliere nei nuovi interventi, ma resta nello storico.", { n: impiantoInUso, nome: impiantoNome })}
                      </>
                    ) : (
                      <>{tr("Questa azione è irreversibile. Nessun prezzo è collegato a {nome}.", { nome: impiantoNome })}</>
                    )}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground"
                    disabled={blocked}
                    onClick={() => {
                      if (puoModificareTipi && !blocked && deleteImpiantoId) {
                        deleteImpiantoMutation.mutate(deleteImpiantoId);
                        setDeleteImpiantoId(null);
                      }
                    }}
                  >
                    {tr("Elimina")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </>
            );
          })()}
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteInterventoId && puoModificareTipi} onOpenChange={(v) => !v && setDeleteInterventoId(null)}>
        <AlertDialogContent>
          {(() => {
            const interventoInUso = listino.filter((l) => l.tipo_intervento_id === deleteInterventoId).length;
            const blocked = interventoInUso > 0;
            const interventoNome = tipiIntervento.find((t) => t.id === deleteInterventoId)?.nome ?? tr("questo tipo");
            return (
              <>
                <AlertDialogHeader>
                  <AlertDialogTitle>{tr("Elimina tipo di intervento")}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {blocked ? (
                      <>
                        <span className="text-rose-700 font-medium">{tr("Impossibile eliminare.")}</span>{" "}
                        {interventoInUso === 1
                          ? tr("C'è 1 prezzo di manutenzione collegato a {nome}. Elimina prima quel prezzo, oppure disattiva il tipo (apri «Modifica» e spegni «Attivo»): non si potrà più scegliere nei nuovi interventi, ma resta nello storico.", { nome: interventoNome })
                          : tr("Ci sono {n} prezzi di manutenzione collegati a {nome}. Elimina prima quei prezzi, oppure disattiva il tipo (apri «Modifica» e spegni «Attivo»): non si potrà più scegliere nei nuovi interventi, ma resta nello storico.", { n: interventoInUso, nome: interventoNome })}
                      </>
                    ) : (
                      <>{tr("Questa azione è irreversibile. Nessun prezzo è collegato a {nome}.", { nome: interventoNome })}</>
                    )}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground"
                    disabled={blocked}
                    onClick={() => {
                      if (puoModificareTipi && !blocked && deleteInterventoId) {
                        deleteInterventoMutation.mutate(deleteInterventoId);
                        setDeleteInterventoId(null);
                      }
                    }}
                  >
                    {tr("Elimina")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </>
            );
          })()}
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteListinoId && puoModificarePrezzi} onOpenChange={(v) => !v && setDeleteListinoId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Elimina prezzo di manutenzione")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Questa azione è irreversibile. Il prezzo verrà rimosso definitivamente.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground"
              onClick={() => {
                if (puoModificarePrezzi && deleteListinoId) {
                  deleteListinoMutation.mutate(deleteListinoId);
                  setDeleteListinoId(null);
                }
              }}
            >
              {tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {importaCsvOpen && puoModificare && (
        <ImportaCsvDialog
          open={importaCsvOpen}
          onClose={() => setImportaCsvOpen(false)}
          scheda="prezzi"
          dati={{ tipiImpianto, tipiIntervento, listino }}
          puoCreareTipi={puoModificareTipi}
          onImporta={importaDaCsv}
        />
      )}

      {/* ── Catalogo pronto ── */}
      {templateDialogOpen && puoModificareTipi && (
        <StandardListinoDialog
          open={templateDialogOpen}
          onClose={() => setTemplateDialogOpen(false)}
          existingCount={tipiImpianto.length + tipiIntervento.length + listino.length}
          onImport={async (params) => {
            if (!puoModificareTipi) return;
            const ok = await seedFromTemplate(params);
            if (ok) setTemplateDialogOpen(false);
          }}
          importing={creatingDemo}
          vertical={vertical}
        />
      )}
    </div>
  );
}
