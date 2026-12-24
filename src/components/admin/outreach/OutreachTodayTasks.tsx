import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRight, ClipboardList, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { outreachRpc } from "./outreachRpc";
import { risposteCalde, type RispostaCalda } from "./risposteCalde";

const FILTRI = [
  ["calde", "Interessati da sentire"], ["tutte", "Tutte"], ["risposte", "Tutte le risposte"], ["chiamate", "Chiamate"],
  ["followup", "Follow-up"], ["assegnare", "Da assegnare o pianificare"],
] as const;
type Filtro = (typeof FILTRI)[number][0];
type FiltroServer = Exclude<Filtro, "calde">;
type Tipo = "email" | "whatsapp" | "chiamata" | "followup" | "trattativa";
interface AttivitaOggi {
  tipo: Tipo;
  id: string;
  titolo: string;
  descrizione: string;
  data: string | null;
  responsabile: string | null;
  nome_responsabile: string | null;
  telefono?: string | null;
}
interface QuadroOggi { conteggi: Record<FiltroServer, number>; totale: number; righe: AttivitaOggi[] }
// La funzione outreach_oggi restituisce 10 righe per volta.
const PER_PAGINA = 10;
const dataOra = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" });
const dataGiorno = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", dateStyle: "short" });
const AZIONI: Record<Tipo, { etichetta: string; link: string; pulsante: string }> = {
  email: { etichetta: "Email", link: "/admin/marketing?tab=posta&risposta=", pulsante: "Apri risposta" },
  whatsapp: { etichetta: "WhatsApp", link: "/admin/marketing/whatsapp-locale?chat=", pulsante: "Apri chat" },
  chiamata: { etichetta: "Chiamata", link: "/admin/marketing?tab=lead&chiamata=", pulsante: "Apri chiamata" },
  followup: { etichetta: "Follow-up", link: "/admin/marketing/opportunita?apri=", pulsante: "Apri trattativa" },
  trattativa: { etichetta: "Trattativa", link: "/admin/marketing/opportunita?apri=", pulsante: "Apri trattativa" },
};

export function OutreachTodayTasks({ companyId }: { companyId: string }) {
  // Finché non si sceglie: gli interessati se ce ne sono, altrimenti tutto.
  const [scelto, setFiltro] = useState<Filtro | null>(null);
  const [pagina, setPagina] = useState(0);
  // Chi ha scritto «mi interessa» o ha fatto una domanda, dal più recente. Nella
  // lista generale stanno dietro centinaia di voci vecchie e di «no grazie».
  const calde = useQuery({
    queryKey: ["outreach-risposte-calde", companyId],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("outreach_replies")
        .select("id, brand_id, contact_id, from_email, subject, snippet, received_at, contatto:marketing_contacts(first_name, last_name, company_name, phone, assigned_to, deleted_at)")
        .eq("company_id", companyId).eq("channel", "email").eq("status", "unread")
        .in("intent", ["interested", "question"])
        .order("received_at", { ascending: false }).limit(500);
      if (error) throw error;
      return risposteCalde((data ?? []) as unknown as RispostaCalda[]);
    },
  });
  const filtro: Filtro = scelto ?? (calde.isPending || (calde.data?.length ?? 0) > 0 ? "calde" : "tutte");
  const daServer: FiltroServer = filtro === "calde" ? "tutte" : filtro;
  const paginaServer = filtro === "calde" ? 0 : pagina;
  const elenco = useQuery({
    queryKey: ["outreach-oggi", companyId, daServer, paginaServer],
    queryFn: () => outreachRpc<QuadroOggi>("outreach_oggi", {
      p_company: companyId, p_filtro: daServer, p_offset: paginaServer * PER_PAGINA,
    }),
    refetchInterval: 30_000,
  });
  const q = filtro === "calde" ? calde : elenco;
  const righe: AttivitaOggi[] = filtro === "calde"
    ? (calde.data ?? []).slice(pagina * PER_PAGINA, (pagina + 1) * PER_PAGINA)
    : elenco.data?.righe ?? [];
  const totale = filtro === "calde" ? calde.data?.length ?? 0 : elenco.data?.totale ?? 0;
  // Negli interessati sono tutte email: la colonna Tipo toglierebbe spazio al messaggio.
  const conTipo = filtro !== "calde";
  const conta = (id: Filtro) => (id === "calde" ? calde.data?.length : elenco.data?.conteggi[id]);

  return (
    <Riquadro titolo="Da fare" icona={ClipboardList} tabella inAttesa={q.isPending}
      errore={q.isError && <>Le attività sono momentaneamente indisponibili. <Button size="sm" variant="outline" className="ml-2" onClick={() => void q.refetch()}>Riprova</Button></>}
      vuoto={righe.length === 0 && "Nessuna attività per questa vista."}
      destra={
        <Select value={filtro} onValueChange={(v) => { setFiltro(v as Filtro); setPagina(0); }}>
          <SelectTrigger aria-label="Filtra le attività" className={cn(TENDINA_STATO_BARRA, "w-56")}><SelectValue /></SelectTrigger>
          <SelectContent>
            {FILTRI.map(([id, label]) => <SelectItem key={id} value={id}>{label}{conta(id) != null && ` (${conta(id)!.toLocaleString("it-IT")})`}</SelectItem>)}
          </SelectContent>
        </Select>
      }>
      <Table>
        <TableHeader className="max-md:sr-only">
          <TableRow>
            {conTipo && <TableHead>Tipo</TableHead>}
            <TableHead>Chi</TableHead>
            <TableHead>Messaggio</TableHead>
            <TableHead>Responsabile</TableHead>
            <TableHead>Quando</TableHead>
            <TableHead>Telefono</TableHead>
            <TableHead><span className="sr-only">Apri</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {righe.map((riga) => {
            const azione = AZIONI[riga.tipo];
            const quando = riga.data
              ? (riga.tipo === "trattativa" || riga.tipo === "followup" ? dataGiorno : dataOra).format(new Date(riga.data))
              : "Senza scadenza";
            const chi = riga.nome_responsabile || (riga.responsabile ? "Assegnata" : "Da assegnare");
            const link = azione.link + encodeURIComponent(riga.id);
            const tel = riga.telefono?.replace(/[^\d+]/g, "");
            return (
              // Sotto md la stessa riga si impagina da scheda: nome e data, messaggio, telefono.
              <TableRow key={`${riga.tipo}:${riga.id}`} className="max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-2 max-md:px-3 max-md:py-2 max-md:[&>td]:p-0">
                {conTipo && <TableCell className="max-md:hidden">{azione.etichetta}</TableCell>}
                <TableCell className="max-w-64 truncate font-medium max-md:order-1 max-md:min-w-0 max-md:flex-1" title={riga.titolo}>
                  <Link to={link} className="hover:underline">{riga.titolo}</Link>
                </TableCell>
                <TableCell className="w-full max-w-0 truncate text-muted-foreground max-md:order-4 max-md:max-w-none max-md:text-xs" title={riga.descrizione}>{riga.descrizione}</TableCell>
                <TableCell className={`max-w-40 truncate max-md:hidden ${riga.responsabile ? "" : "text-orange-700 dark:text-orange-300"}`} title={chi}>{chi}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums max-md:order-2 max-md:text-xs max-md:text-muted-foreground">{quando}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums max-md:order-5">
                  {riga.telefono && tel
                    ? <a href={`tel:${tel}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><Phone className="h-3 w-3" aria-hidden="true" />{riga.telefono}</a>
                    : <span className="text-muted-foreground max-md:hidden">—</span>}
                </TableCell>
                <TableCell className="!py-1 text-right max-md:order-3">
                  <Button size="icon" variant="ghost" className="h-7 w-7" asChild>
                    <Link to={link} aria-label={`${azione.pulsante}: ${riga.titolo}`} title={azione.pulsante}><ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {(pagina > 0 || totale > PER_PAGINA) && (
        <div className="flex items-center justify-end gap-1.5 border-t px-3 py-1.5">
          <span className="mr-auto text-xs tabular-nums text-muted-foreground">
            {(pagina * PER_PAGINA + 1).toLocaleString("it-IT")}–{Math.min((pagina + 1) * PER_PAGINA, totale).toLocaleString("it-IT")} di {totale.toLocaleString("it-IT")}
          </span>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>Indietro</Button>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={(pagina + 1) * PER_PAGINA >= totale} onClick={() => setPagina(pagina + 1)}>Avanti</Button>
        </div>
      )}
    </Riquadro>
  );
}
