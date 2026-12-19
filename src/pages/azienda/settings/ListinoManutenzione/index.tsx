/**
 * ListinoManutenzione — orchestratore
 * Refactor MP-IMP-001 Fase 5: file mostro 1776 righe → split in
 *   - types.ts / constants.ts / presets.ts
 *   - hooks/useListinoData.ts
 *   - dialogs/{Impianto,Intervento,Listino,StandardListino}Dialog.tsx
 *   - sections/{Impianti,Interventi,Tariffe}Tab.tsx
 *   - index.tsx (questo file)
 *
 * Montaggio: le tre parti (tipi di impianto, tipi di intervento, prezzi) sono schede della pagina «Manodopera e servizi»,
 * nella stessa fila della manodopera: /azienda/impostazioni/tariffe?tab=impianti | interventi | prezzi. Prima erano una
 * seconda fila di schede dentro la scheda «Manutenzione». `?tab=manutenzione` (l'indirizzo di prima) apre gli impianti;
 * la vecchia route /azienda/impostazioni/listino-manutenzione reindirizza lì. La fila di schede è della pagina
 * (SettingsTariffe): questo componente mostra la parte scelta (`scheda`) e non ha titoli suoi (il layout mette l'h1).
 * Permission: canViewSettingsPricing. Chi scrive: i prezzi li cambia l'amministratore o chi ha «Listino & Prezzi» in
 * modifica; i tipi di impianto e di intervento solo l'amministratore (policy del database).
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Download, Layers3, Plus, ShieldAlert, Sparkles } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { csvManutenzione, nomeFileManutenzione } from "./esportaCsv";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useVertical } from "@/hooks/useVertical";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import type { SchedaManutenzione } from "../SettingsTariffe/schede";
import type { TipoImpianto, TipoIntervento, ListinoPrezzo } from "./types";
import { useListinoData } from "./hooks/useListinoData";
import { ImpiantoDialog } from "./dialogs/ImpiantoDialog";
import { InterventoDialog } from "./dialogs/InterventoDialog";
import { ListinoDialog } from "./dialogs/ListinoDialog";
import { StandardListinoDialog } from "./dialogs/StandardListinoDialog";
import { ImpiantiTab } from "./sections/ImpiantiTab";
import { InterventiTab } from "./sections/InterventiTab";
import { TariffeTab } from "./sections/TariffeTab";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Il titolo della parte aperta, per chi usa il lettore di schermo (la fila di schede non è un titolo). */
const TITOLO_SCHEDA: Record<SchedaManutenzione, string> = {
  impianti: "Manutenzione: tipi di impianto",
  interventi: "Manutenzione: tipi di intervento",
  prezzi: "Manutenzione: prezzi",
};

/** Le parole che cambiano da una parte all'altra: il pulsante «Nuovo …» e cosa si scarica. */
const NUOVO: Record<SchedaManutenzione, string> = { impianti: "Nuovo impianto", interventi: "Nuovo intervento", prezzi: "Nuovo prezzo" };
const SCARICA: Record<SchedaManutenzione, string> = {
  impianti: "Tutti i tipi di impianto", interventi: "Tutti i tipi di intervento", prezzi: "Tutti i prezzi di manutenzione",
};

export default function ListinoManutenzione({ scheda, slotAzioni }: {
  scheda: SchedaManutenzione;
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
  const puoModificarePrezzi = scritturaAbilitata && (eAmministratore || permissions.canEditSettingsPricing);
  const puoModificareTipi = scritturaAbilitata && eAmministratore;
  const canView = eAmministratore || permissions.canEditSettingsPricing || permissions.canViewSettingsPricing;
  const puoModificare = scheda === "prezzi" ? puoModificarePrezzi : puoModificareTipi;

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

  // Catalogo pronto (seed) state
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);

  const {
    tipiImpianto, tipiIntervento, listino, toggleAttivoMutation,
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
          <ShieldAlert className="h-12 w-12 text-amber-500" aria-hidden="true" />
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
    const vuota = scheda === "impianti" ? tipiImpianto.length === 0 : scheda === "interventi" ? tipiIntervento.length === 0 : listino.length === 0;
    if (vuota) { toast.info(tr("Niente da esportare")); return; }
    const csv = csvManutenzione(scheda, { tipiImpianto, tipiIntervento, listino });
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = nomeFileManutenzione(scheda);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(tr("CSV scaricato"));
  };
  const apriNuovo = () => {
    if (scheda === "impianti") { setEditingImpianto(null); setImpiantoDialogOpen(true); }
    else if (scheda === "interventi") { setEditingIntervento(null); setInterventoDialogOpen(true); }
    else { setEditingListino(null); setListinoDialogOpen(true); }
  };
  // Un prezzo lega un impianto a un intervento: senza tutti e due non si può crearne uno.
  const nuovoBloccato = scheda === "prezzi" && (tipiImpianto.length === 0 || tipiIntervento.length === 0);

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
            {puoModificareTipi ? tr("Importa / Esporta") : tr("Esporta")}
            <ChevronDown className="h-4 w-4 ml-1 opacity-60" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {puoModificareTipi && (
            <>
              <DropdownMenuLabel>{tr("Aggiungi in blocco")}</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setTemplateDialogOpen(true)} disabled={creatingDemo} className="gap-2 cursor-pointer">
                <Sparkles className="h-4 w-4 text-orange-500 shrink-0" aria-hidden />
                <div className="flex flex-col">
                  <span>{creatingDemo ? tr("Importazione...") : tr("Importa un catalogo pronto")}</span>
                  <span className="text-xs text-muted-foreground">{tr("Impianti, interventi e prezzi tipici del tuo settore")}</span>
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
              <span className="text-xs text-muted-foreground">{tr(SCARICA[scheda])}</span>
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
          <Plus className="h-4 w-4 mr-1.5" aria-hidden />{tr(NUOVO[scheda])}
        </Button>
      )}
    </>
  );

  // ─── Render ─────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      <h2 className="sr-only">{tr(TITOLO_SCHEDA[scheda])}</h2>

      {slotAzioni ? createPortal(azioni, slotAzioni) : <div className="flex justify-end gap-2">{azioni}</div>}

      {!puoModificare && (
        <Alert>
          <AlertDescription>
            {permissions.solaLettura
              ? tr("Modalità sola lettura: puoi consultare il listino di manutenzione senza modificarlo o importare cataloghi.")
              : scheda === "prezzi"
              ? tr("Stai consultando i prezzi di manutenzione: li cambia chi ha il permesso «Listino & Prezzi» in modifica.")
              : scheda === "impianti"
              ? tr("Stai consultando i tipi di impianto: li cambia l'amministratore dell'azienda.")
              : tr("Stai consultando i tipi di intervento: li cambia l'amministratore dell'azienda.")}
          </AlertDescription>
        </Alert>
      )}

      {scheda === "impianti" && (
        <ImpiantiTab
          tipiImpianto={tipiImpianto}
          listino={listino}
          loadingImpianti={loadingImpianti}
          puoModificare={puoModificareTipi}
          puoImportare={puoModificareTipi}
          onToggleAttivo={(id, attivo) => toggleAttivoMutation.mutate({ tabella: "tipi_impianto", id, attivo })}
          onEdit={(t) => { setEditingImpianto(t); setImpiantoDialogOpen(true); }}
          onDelete={setDeleteImpiantoId}
        />
      )}

      {scheda === "interventi" && (
        <InterventiTab
          tipiIntervento={tipiIntervento}
          listino={listino}
          loadingInterventi={loadingInterventi}
          puoModificare={puoModificareTipi}
          puoImportare={puoModificareTipi}
          onToggleAttivo={(id, attivo) => toggleAttivoMutation.mutate({ tabella: "tipi_intervento", id, attivo })}
          onEdit={(t) => { setEditingIntervento(t); setInterventoDialogOpen(true); }}
          onDelete={setDeleteInterventoId}
        />
      )}

      {scheda === "prezzi" && (
        <TariffeTab
          listino={listino}
          loadingListino={loadingListino}
          tipiImpianto={tipiImpianto}
          tipiIntervento={tipiIntervento}
          puoModificare={puoModificarePrezzi}
          puoImportare={puoModificareTipi}
          onToggleAttivo={(id, attivo) => toggleAttivoMutation.mutate({ tabella: "listino_prezzi", id, attivo })}
          onEdit={(l) => { setEditingListino(l); setListinoDialogOpen(true); }}
          onDelete={setDeleteListinoId}
        />
      )}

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
          key={editingListino?.id ?? "new-listino"}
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
