import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ListChecks, Tag, Sparkles } from "lucide-react";
import { etichettaTag } from "./leadListe";
import { OutreachEnrollListDialog } from "./OutreachEnrollListDialog";
import { OutreachListContactsDialog } from "./OutreachListContactsDialog";

/**
 * Le tue liste — contatti raggruppati per tag (= lista) + breakdown per
 * sorgente. Conteggi ESATTI via RPC outreach_tag_counts (server-side su tutto
 * il dataset): prima si raggruppava un campione da 1000 righe (PostgREST
 * max-rows) e badge/righe erano il campione, non il totale reale. Per ogni
 * lista mostriamo anche quanti sono realmente CONTATTABILI (email + no opt-out).
 *
 * Accanto, le LISTE AUTOMATICHE (marketing_contact_lists, si popolano con la
 * loro regola): prima si arruolavano solo partendo da una sequenza.
 */

interface ListItem { tag: string; total: number; email: number; contactable: number; }
/** Una riga dell'elenco: un tag, oppure una lista automatica (di cui si sa solo quanti sono). */
interface Riga { chiave: string; nome: string; tag?: string; listId?: string; total: number; contactable?: number }
type Vista = "tag" | "liste";
type Ordine = "grandezza" | "contattabili" | "nome";
interface TagCounts {
  total: number;
  total_email: number;
  total_contactable: number;
  untagged: number;
  untagged_email: number;
  lists: ListItem[];
  sources: { source: string; total: number }[];
}

export function OutreachLists({ companyId }: { companyId: string }) {
  const [vista, setVista] = useState<Vista>("tag");
  const [cerca, setCerca] = useState("");
  const [ordine, setOrdine] = useState<Ordine>("grandezza");
  const automatiche = useQuery({
    queryKey: ["outreach-liste-automatiche", companyId],
    enabled: vista === "liste",
    staleTime: 60_000,
    queryFn: async (): Promise<Riga[]> => {
      const { data, error } = await supabase.from("marketing_contact_lists")
        .select("id,name,marketing_contact_list_members(count)").eq("company_id", companyId);
      if (error) throw error;
      return (data ?? []).map((l) => ({
        chiave: l.id, listId: l.id, nome: l.name,
        total: (l.marketing_contact_list_members as unknown as { count: number }[])[0]?.count ?? 0,
      }));
    },
  });
  const q = useQuery({
    queryKey: ["outreach-lists", companyId],
    staleTime: 60_000,
    retry: 2,
    retryDelay: (a) => Math.min(1000 * 2 ** a, 8000),
    queryFn: async (): Promise<TagCounts> => {
      // RPC non nei tipi generati → cast
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("outreach_tag_counts", { p_company_id: companyId });
      if (error) throw error;
      const d = (data ?? {}) as Partial<TagCounts>;
      return {
        total: d.total ?? 0,
        total_email: d.total_email ?? 0,
        total_contactable: d.total_contactable ?? 0,
        untagged: d.untagged ?? 0,
        untagged_email: d.untagged_email ?? 0,
        lists: (d.lists ?? []).map((l) => ({
          tag: l.tag, total: Number(l.total) || 0,
          email: Number(l.email) || 0, contactable: Number(l.contactable) || 0,
        })),
        sources: (d.sources ?? []).map((s) => ({ source: s.source, total: Number(s.total) || 0 })),
      };
    },
  });

  const d = q.data;
  const attiva = vista === "tag" ? q : automatiche;
  const tutte: Riga[] = vista === "tag"
    ? (d?.lists ?? []).map((l) => ({ chiave: l.tag, tag: l.tag, nome: etichettaTag(l.tag), total: l.total, contactable: l.contactable }))
    : automatiche.data ?? [];
  const ago = cerca.trim().toLowerCase();
  const righe = tutte
    .filter((l) => !ago || l.nome.toLowerCase().includes(ago) || (l.tag ?? "").toLowerCase().includes(ago))
    .sort((a, b) => (ordine === "nome" ? 0 : ordine === "contattabili" && vista === "tag"
      ? (b.contactable ?? 0) - (a.contactable ?? 0) : b.total - a.total) || a.nome.localeCompare(b.nome, "it"));

  return (
    <div className="min-w-0 space-y-3">
      <BarraElenco label="Le tue liste" destra={
        <VisteElenco<Vista> label="Tipo di lista" valore={vista} onCambia={setVista} viste={[{ id: "tag", nome: "Per tag", icona: Tag }, { id: "liste", nome: "Automatiche", icona: Sparkles }]} />
      }>
        <CampoRicerca etichetta="Cerca una lista" placeholder="Cerca una lista…" valore={cerca} onCambia={setCerca} />
        <Select value={vista === "liste" && ordine === "contattabili" ? "grandezza" : ordine} onValueChange={(v) => setOrdine(v as Ordine)}>
          <SelectTrigger className="h-8 w-32 text-xs" aria-label="Ordina le liste"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="grandezza">Più grandi</SelectItem>
            {vista === "tag" && <SelectItem value="contattabili">Più email</SelectItem>}
            <SelectItem value="nome">Nome A-Z</SelectItem>
          </SelectContent>
        </Select>
      </BarraElenco>

      <Riquadro titolo="Le tue liste" icona={ListChecks} tabella inAttesa={attiva.isLoading}
        nota={d && <><strong className="tabular-nums text-foreground">{fmt(d.total)}</strong> contatti · <span title="Con email e non disiscritti"><strong className="tabular-nums text-foreground">{fmt(d.total_contactable)}</strong> con email</span></>}
        errore={attiva.isError && <>Impossibile caricare le liste. <Button size="sm" variant="outline" className="ml-2" onClick={() => void attiva.refetch()}>Riprova</Button></>}
        vuoto={tutte.length === 0 && !(vista === "tag" && d?.untagged) && <>
          <strong className="block font-medium text-foreground">Nessuna lista ancora</strong>
          {vista === "tag" ? "Importa un file con un nome di lista per crearne una." : "Le liste automatiche si creano da Contatti → Liste."}
        </>}
        piede={vista === "tag" && d && d.sources.length > 0 && <Sorgenti sources={d.sources} />}>
        <TabellaListe key={vista} lists={righe} companyId={companyId} conEmail={vista === "tag"} senzaLista={vista === "tag" && !ago ? d?.untagged : 0} />
        {righe.length === 0 && ago && <p className="px-3 py-8 text-center text-sm text-muted-foreground">Nessuna lista con «{cerca.trim()}».</p>}
      </Riquadro>
    </div>
  );
}

const fmt = (n: number) => n.toLocaleString("it-IT");

const SOURCE_MIN = 10;   // sotto questa soglia la sorgente finisce in "altre"
const SOURCE_TOP = 8;    // quante si leggono subito

function Sorgenti({ sources }: { sources: { source: string; total: number }[] }) {
  const [showAll, setShowAll] = useState(false);
  const sorted = [...sources].sort((a, b) => b.total - a.total);
  const significant = sorted.filter((s) => s.total >= SOURCE_MIN).slice(0, SOURCE_TOP);
  const rest = sorted.slice(significant.length);
  return (
    <>
      <span className="font-medium text-foreground">Per sorgente: </span>
      {(showAll ? sorted : significant).map((s, i) => <span key={s.source}>{i > 0 && " · "}{s.source} <strong className="font-medium tabular-nums text-foreground">{fmt(s.total)}</strong></span>)}
      {rest.length > 0 && (
        <button type="button" onClick={() => setShowAll(!showAll)} className="ml-1.5 font-medium text-primary hover:underline">
          {showAll ? "mostra meno" : `+${rest.length} altre (${fmt(rest.reduce((a, s) => a + s.total, 0))})`}
        </button>
      )}
    </>
  );
}

/** I tag sono anche duecento: oltre questa soglia si montano solo le righe in vista, dentro un'area che scorre. */
const VIRTUALIZE_AT = 40;
const LIST_ROW_H = 45;

function TabellaListe({ lists, companyId, conEmail, senzaLista }: { lists: Riga[]; companyId: string; conEmail: boolean; senzaLista?: number }) {
  const riquadro = useRef<HTMLDivElement>(null);
  const [aperta, setAperta] = useState<Riga | null>(null);
  const tante = lists.length > VIRTUALIZE_AT;
  const virtualizer = useVirtualizer({
    count: tante ? lists.length : 0,
    getScrollElement: () => riquadro.current,
    estimateSize: () => LIST_ROW_H,
    overscan: 8,
    getItemKey: (i) => lists[i]?.chiave ?? i,
  });
  const viste = virtualizer.getVirtualItems();
  const sopra = viste[0]?.start ?? 0;
  const sotto = tante ? virtualizer.getTotalSize() - (viste.at(-1)?.end ?? 0) : 0;
  const colonne = conEmail ? 5 : 3;

  return (
    <>
      <Table wrapperRef={riquadro} wrapperClassName={tante ? "max-h-[28rem] overflow-y-auto" : undefined}>
        <TableHeader>
          <TableRow>
            <TableHead>Lista</TableHead>
            <TableHead className="text-right">Contatti</TableHead>
            {conEmail && <TableHead className="text-right" title="Con email e non disiscritti">Con email</TableHead>}
            {conEmail && <TableHead className="text-right max-md:hidden">Contattabili</TableHead>}
            <TableHead><span className="sr-only">Arruola</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sopra > 0 && <tr aria-hidden="true"><td colSpan={colonne} className="!p-0" style={{ height: sopra }} /></tr>}
          {(tante ? viste.map((v) => lists[v.index]) : lists).map((l) => (
            <TableRow key={l.chiave}>
              <TableCell className="w-full max-w-0">
                <button type="button" onClick={() => setAperta(l)} className="block max-w-full truncate text-left font-medium hover:text-primary hover:underline"
                  title={`Vedi i contatti di «${l.nome}»${l.tag && l.tag !== l.nome ? ` (tag ${l.tag})` : ""}`}>{l.nome}</button>
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums">{fmt(l.total)}</TableCell>
              {conEmail && <TableCell className="text-right tabular-nums">{fmt(l.contactable ?? 0)}</TableCell>}
              {conEmail && <TableCell className="text-right tabular-nums text-muted-foreground max-md:hidden">{l.total > 0 ? Math.round(((l.contactable ?? 0) / l.total) * 100) : 0}%</TableCell>}
              <TableCell className="!py-1 text-right">
                <OutreachEnrollListDialog companyId={companyId} lista={l.listId ? { nome: l.nome, listId: l.listId } : { nome: l.nome, tag: l.tag ?? l.nome }} count={l.total} contactable={l.contactable} />
              </TableCell>
            </TableRow>
          ))}
          {sotto > 0 && <tr aria-hidden="true"><td colSpan={colonne} className="!p-0" style={{ height: sotto }} /></tr>}
          {!!senzaLista && (
            <TableRow className="text-muted-foreground">
              <TableCell>Senza lista</TableCell>
              <TableCell className="text-right tabular-nums">{fmt(senzaLista)}</TableCell>
              <TableCell colSpan={colonne - 2} />
            </TableRow>
          )}
        </TableBody>
      </Table>
      {aperta && (
        <OutreachListContactsDialog open onOpenChange={(o) => { if (!o) setAperta(null); }} companyId={companyId}
          nome={aperta.nome} tag={aperta.tag} listId={aperta.listId} total={aperta.total} contactable={aperta.contactable} />
      )}
    </>
  );
}
