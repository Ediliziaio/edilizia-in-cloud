import { useRef, useState } from "react";
import { Users } from "lucide-react";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AccountsSummary } from "@/components/admin/users/AccountsSummary";
import { MenuColonne } from "@/components/admin/MenuColonne";
import { VisteSalvate } from "@/components/admin/company/VisteSalvate";
import { COLONNE_UTENTI, useColonneUtenti } from "@/components/admin/users/colonneUtenti";
import { useVisteUtenti } from "@/components/admin/users/useVisteUtenti";
import { UserFilters } from "@/components/admin/users/UserFilters";
import { UserResults } from "@/components/admin/users/UserResults";
import { UserDialog } from "@/components/admin/users/UserDialog";
import { UserBulkDialog, type RichiestaInsieme } from "@/components/admin/users/UserBulkDialog";
import { UserConfirmDialog } from "@/components/admin/users/UserConfirmDialog";
import { UserViews, useConteggiUtenti } from "@/components/admin/users/UserViews";
import { useAzioniUtente } from "@/components/admin/users/useAzioniUtente";
import { useDirectoryUrl } from "@/components/admin/users/useDirectoryUrl";
import { useAccountsOverview, useCompanyGroups } from "@/hooks/superadmin/useCompanyGroups";
import { useAdminUsers } from "@/hooks/superadmin/useAdminUsers";
import { indirizzoVista } from "@/lib/admin/savedCompanyViews";
import { PAGE_SIZE, type VistaUtenti } from "@/lib/admin/userDirectory";

function Vuoto({ titolo, testo, azione, onAzione }: { titolo: string; testo?: string; azione?: string; onAzione?: () => void }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
        <h2 className="text-lg font-medium">{titolo}</h2>
        {testo && <p className="text-sm text-muted-foreground">{testo}</p>}
        {azione && <Button type="button" variant="outline" onClick={onAzione}>{azione}</Button>}
      </CardContent>
    </Card>
  );
}

/**
 * Elenco utenti di tutta la piattaforma (F2-01).
 *
 * Risponde alla domanda che prima non aveva risposta: dove sta questa persona,
 * quando è entrata l'ultima volta, da quale dispositivo, ed è bloccata?
 */
export default function UsersList() {
  const url = useDirectoryUrl();
  const { filtri } = url;
  const azioni = useAzioniUtente(filtri.utente);
  const colonne = useColonneUtenti();
  const salvate = useVisteUtenti();
  const riepilogo = useRef<HTMLSpanElement>(null);
  // Cambiata pagina o riprovato, si riparte dalla cima dell'elenco e non dal fondo.
  const inCima = () => {
    riepilogo.current?.focus({ preventScroll: true });
    riepilogo.current?.scrollIntoView?.({ block: "center" });
  };
  const vaiAPagina = (pagina: number) => { url.vaiAPagina(pagina); inCima(); };
  // La selezione vale per le righe che si vedono: con altra pagina, ordine o filtri riparte da zero.
  const insiemeVisibile = JSON.stringify({ ...filtri, utente: null, inAttesa: url.inAttesa });
  const [scelti, setScelti] = useState<Set<string>>(new Set());
  const [richiestaInsieme, setRichiestaInsieme] = useState<RichiestaInsieme | null>(null);
  const [perInsieme, setPerInsieme] = useState(insiemeVisibile);
  if (perInsieme !== insiemeVisibile) {
    setPerInsieme(insiemeVisibile);
    setScelti(new Set());
  }
  const overview = useAccountsOverview();
  const groups = useCompanyGroups();
  const elenco = useAdminUsers({
    search: filtri.q, stato: filtri.vista === "tutti" ? null : filtri.vista,
    companyId: filtri.azienda, role: filtri.ruolo, group: filtri.gruppo,
    ordine: filtri.ordine, verso: filtri.verso,
    page: filtri.pagina - 1, pageSize: PAGE_SIZE,
  });

  // Mentre si scrive o si carica, le righe del filtro precedente non sono azionabili.
  const caricamento = elenco.isLoading || url.inAttesa;
  const righe = caricamento || elenco.error ? [] : elenco.data?.rows ?? [];
  const totale = elenco.data?.total ?? 0;
  const filtrato = !!(filtri.q || filtri.azienda || filtri.ruolo || filtri.gruppo);
  const oltre = filtri.pagina > 1 && righe.length === 0;
  const [visteAperte, setVisteAperte] = useState(false);
  const conteggi = useConteggiUtenti(filtri.vista, !filtrato && !url.inAttesa, visteAperte);

  const conteggio = elenco.error ? "Account non disponibili"
    : caricamento ? "Caricamento utenti…"
    : oltre ? `Pagina ${filtri.pagina}`
    : totale === 0 ? "Mostro 0 utenti"
    : `Mostro ${(filtri.pagina - 1) * PAGE_SIZE + 1}–${Math.min(filtri.pagina * PAGE_SIZE, totale)} di ${totale.toLocaleString("it-IT")} ${totale === 1 ? "utente" : "utenti"}`;

  // Un clic mostra quelle persone, un secondo torna a tutte.
  const apre = (id: VistaUtenti) => ({ attivo: filtri.vista === id, onClick: () => url.cambiaFiltri({ vista: filtri.vista === id ? "tutti" : id }) });
  const riga = (nome: string, id: VistaUtenti, tono?: "attenzione") => (conteggi[id] == null ? [] : [{ nome, valore: conteggi[id].toLocaleString("it-IT"), tono, ...apre(id) }]);

  return (
    <PaginaAzienda titolo="Utenti" icona={Users}
      azioni={overview.data && <AccountsSummary overview={overview.data} onAzienda={(azienda) => url.cambiaFiltri({ azienda, gruppo: "" })} />}>
      <NumeriPagina titolo="Utenti" icona={Users} errore={!!overview.error} numeri={overview.data ? [
        { nome: "Account", valore: overview.data.accounts.toLocaleString("it-IT") },
        ...riga("Attivi", "attivi"),
        ...riga("Da controllare", "da_controllare", "attenzione"),
        ...riga("Bloccati", "bloccati", "attenzione"),
        ...riga("Mai entrati", "mai_entrati", "attenzione"),
        { nome: "Aziende con account", valore: overview.data.companies.filter((c) => c.id && c.accounts > 0).length.toLocaleString("it-IT") },
        { nome: "Clienti del portale", valore: overview.data.portal.toLocaleString("it-IT") },
        { nome: "Senza profilo", valore: overview.data.without_profile.toLocaleString("it-IT"), spiega: "Account creati ma senza una scheda persona: non compaiono nell’elenco" },
      ] : []} />

      <UserFilters filtri={filtri} ricerca={url.bozza} onRicerca={url.setBozza} overview={overview.data}
        groups={groups.data ?? []} onChange={url.cambiaFiltri} onAzzera={url.azzera}
        conteggio={caricamento || elenco.error ? "Risultati in aggiornamento" : `${totale.toLocaleString("it-IT")} ${totale === 1 ? "trovato" : "trovati"}`}
        viste={<>
          <UserViews vista={filtri.vista} conteggi={conteggi} onApri={() => setVisteAperte(true)} onChange={(vista) => url.cambiaFiltri({ vista })} />
          {/* Dal telefono si guarda e basta: colonne e viste si preparano dal computer. */}
          <span className="hidden shrink-0 md:inline-flex">
            <VisteSalvate viste={salvate.viste} params={url.scelte} etichetta="Nome della vista utenti" onApri={(v) => url.apriVista(indirizzoVista(v))}
              onSalva={(nome) => salvate.salva(nome, url.scelte)} onElimina={salvate.elimina} />
          </span>
        </>}
        destra={<MenuColonne className="max-md:hidden" colonne={COLONNE_UTENTI} scelta={colonne} />} />

      {(overview.error || groups.error) && (
        <p role="alert" className="text-sm text-destructive">Impossibile caricare il riepilogo o i gruppi. Riprova aggiornando la pagina.</p>
      )}

      {/* Con i filtri il numero si legge sotto la barra, altrimenti nella tendina delle viste: qui è per chi ascolta la pagina. */}
      <span ref={riepilogo} tabIndex={-1} aria-live="polite" className="sr-only">{conteggio}</span>

      {elenco.error ? (
        <div role="alert" className="space-y-2 rounded-lg border p-4 text-sm text-destructive">
          <p>Impossibile caricare gli utenti.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => { inCima(); void elenco.refetch(); }}>Riprova caricamento utenti</Button>
        </div>
      ) : caricamento ? (
        <div aria-busy="true" aria-label="Caricamento elenco" className="space-y-2">
          {[...Array(8)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
        </div>
      ) : oltre ? (
        <Vuoto titolo="Pagina non più disponibile" testo="L’elenco è cambiato. I filtri restano applicati."
          azione="Torna alla prima pagina" onAzione={() => vaiAPagina(1)} />
      ) : righe.length === 0 && !filtrato && filtri.vista === "da_controllare" ? (
        <Vuoto titolo="Nessuno da controllare" testo="Nessun accesso in difficoltà, account incompleto o invito dimenticato." />
      ) : righe.length === 0 ? (
        filtrato || filtri.vista !== "tutti"
          ? <Vuoto titolo="Nessun utente corrisponde alla ricerca" azione="Rimuovi filtri" onAzione={url.azzera} />
          : <Vuoto titolo="Nessun utente" testo="Non ci sono ancora account con un profilo." />
      ) : (
        <UserResults colonne={colonne.visibili} righe={righe} totale={totale} pagina={filtri.pagina} onPagina={vaiAPagina} onApri={url.apriScheda}
          ordine={filtri.ordine} verso={filtri.verso} onOrdina={url.ordina}
          azioni={azioni} vista={filtri.vista} ripiego={inCima} scelti={scelti} onScelti={setScelti} onChiediInsieme={setRichiestaInsieme} />
      )}

      <UserDialog userId={filtri.utente} righe={righe} azioni={azioni} onClose={url.chiudiScheda} />
      <UserConfirmDialog {...azioni.finestra} />
      {richiestaInsieme && <UserBulkDialog richiesta={richiestaInsieme} azioni={azioni} onScelti={setScelti} onChiudi={() => setRichiestaInsieme(null)} ripiego={inCima} />}
    </PaginaAzienda>
  );
}
