import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRight, ClipboardList, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
/** Etichette brevi per stare su una riga sola. */
const CORTI: Partial<Record<Filtro, string>> = { calde: "Interessati", risposte: "Risposte", assegnare: "Da assegnare" };
const COLORI: Record<Tipo, string> = {
  email: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  whatsapp: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  chiamata: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  followup: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  trattativa: "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
};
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
    <Card className="overflow-hidden">
      <CardHeader className="flex-row flex-wrap items-center gap-x-3 gap-y-2 space-y-0 px-3 py-2.5 sm:px-4">
        <CardTitle className="flex items-center gap-1.5 text-sm">
          <ClipboardList className="h-4 w-4 text-primary" aria-hidden="true" /> Da fare
        </CardTitle>
        <div role="group" aria-label="Filtra le attività" className="-mx-1 flex min-w-0 flex-1 gap-0.5 overflow-x-auto px-1">
          {FILTRI.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filtro === id} onClick={() => { setFiltro(id); setPagina(0); }}
              className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium transition-colors ${filtro === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
              {CORTI[id] ?? label}
              {conta(id) != null && <span className="ml-1 tabular-nums opacity-75">{conta(id)!.toLocaleString("it-IT")}</span>}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {q.isPending ? <p role="status" className="border-t px-4 py-3 text-sm text-muted-foreground">Caricamento delle attività…</p>
          : q.isError ? (
            <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-4 py-3 text-sm">
              <span>Le attività sono momentaneamente indisponibili.</span>
              <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Riprova</Button>
            </div>
          ) : righe.length === 0 ? <p className="border-t px-4 py-3 text-sm text-muted-foreground">Nessuna attività per questa vista.</p>
            : (
              <table className="w-full table-fixed border-t text-sm">
                <thead className="bg-muted/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground max-md:sr-only">
                  <tr>
                    {conTipo && <th scope="col" className="w-[4.75rem] py-1.5 pl-3 font-medium">Tipo</th>}
                    <th scope="col" className={`w-[24%] py-1.5 pr-2 font-medium ${conTipo ? "" : "pl-3"}`}>Chi</th>
                    <th scope="col" className="px-2 py-1.5 font-medium">Messaggio</th>
                    <th scope="col" className="w-24 px-2 py-1.5 font-medium">Responsabile</th>
                    <th scope="col" className="w-[6.75rem] px-2 py-1.5 font-medium">Quando</th>
                    <th scope="col" className="w-[8.5rem] px-2 py-1.5 font-medium">Telefono</th>
                    <th scope="col" className="w-9 py-1.5"><span className="sr-only">Apri</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {righe.map((riga) => {
                    const azione = AZIONI[riga.tipo];
                    const quando = riga.data
                      ? (riga.tipo === "trattativa" || riga.tipo === "followup" ? dataGiorno : dataOra).format(new Date(riga.data))
                      : "Senza scadenza";
                    const chi = riga.nome_responsabile || (riga.responsabile ? "Assegnata" : "Da assegnare");
                    const link = azione.link + encodeURIComponent(riga.id);
                    const tel = riga.telefono?.replace(/[^\d+]/g, "");
                    return (
                      <tr key={`${riga.tipo}:${riga.id}`} className="group hover:bg-muted/40 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-2 max-md:px-3 max-md:py-2">
                        {conTipo && <td className="py-1.5 pl-3 align-middle max-md:hidden">
                          <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${COLORI[riga.tipo]}`}>{azione.etichetta}</span>
                        </td>}
                        <td className={`truncate py-1.5 pr-2 font-medium ${conTipo ? "" : "pl-3"} max-md:order-1 max-md:min-w-0 max-md:flex-1 max-md:p-0`} title={riga.titolo}>
                          <Link to={link} className="hover:underline">{riga.titolo}</Link>
                        </td>
                        <td className="truncate px-2 py-1.5 text-muted-foreground max-md:order-4 max-md:w-full max-md:p-0 max-md:text-xs" title={riga.descrizione}>{riga.descrizione}</td>
                        <td className={`truncate px-2 py-1.5 text-xs max-md:hidden ${riga.responsabile ? "" : "text-amber-700 dark:text-amber-400"}`} title={chi}>{chi}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-xs tabular-nums text-muted-foreground max-md:order-2 max-md:p-0">{quando}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 max-md:order-5 max-md:p-0">
                          {riga.telefono && tel ? (
                            <a href={`tel:${tel}`} className="inline-flex items-center gap-1 text-xs font-medium tabular-nums text-primary hover:underline">
                              <Phone className="h-3 w-3" aria-hidden="true" />{riga.telefono}
                            </a>
                          ) : <span className="text-xs text-muted-foreground max-md:hidden">—</span>}
                        </td>
                        <td className="py-1 pr-1.5 text-right max-md:order-3 max-md:p-0">
                          <Button size="icon" variant="ghost" className="h-7 w-7" asChild>
                            <Link to={link} aria-label={`${azione.pulsante}: ${riga.titolo}`} title={azione.pulsante}>
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Link>
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
        {(pagina > 0 || totale > PER_PAGINA) && (
          <div className="flex items-center justify-end gap-1.5 border-t px-3 py-1.5">
            <span className="mr-auto text-xs tabular-nums text-muted-foreground">
              {(pagina * PER_PAGINA + 1).toLocaleString("it-IT")}–{Math.min((pagina + 1) * PER_PAGINA, totale).toLocaleString("it-IT")} di {totale.toLocaleString("it-IT")}
            </span>
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>Indietro</Button>
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={(pagina + 1) * PER_PAGINA >= totale} onClick={() => setPagina(pagina + 1)}>Avanti</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
