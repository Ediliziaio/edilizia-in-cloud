import type { ReactNode } from "react";
import {
  ChevronRight, Facebook, Globe, Instagram, Linkedin, MessageCircle, MoreVertical, Send, Target, Trash2, UserPlus, Wand2,
} from "lucide-react";
import { Dato, RigaScheda } from "@/components/admin/crm-dashboard/Riquadro";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { fmtFatturato, normalizeItPhone, SEGNALI, STATI_EMAIL, tonoPunteggio, type LeadResult } from "./lead";

/** Dove il lead è arrivato nell'Outreach. */
export interface StatoOutreachLead { testo: string; cls: string; spiega?: string }

interface Colonna {
  nome: string;
  spiega?: string;
  destra?: boolean;
  className?: string;
  /** Il valore, o null: una colonna vuota per tutti i lead non si disegna. */
  cella: (r: LeadResult) => ReactNode;
  titolo?: (r: LeadResult) => string | undefined;
}

const link = (r: LeadResult) => [
  { url: r.website, nome: "Sito", Icona: Globe },
  { url: r.linkedin_url, nome: "LinkedIn", Icona: Linkedin },
  { url: r.facebook_url, nome: "Facebook", Icona: Facebook },
  { url: r.instagram_url, nome: "Instagram", Icona: Instagram },
].filter((l) => l.url);
const segnali = (r: LeadResult) => Object.keys(r.intent_signals ?? {}).filter((k) => r.intent_signals?.[k] && SEGNALI[k]).map((k) => SEGNALI[k]).join(", ");
const punteggio = (n: number | null) => (n == null ? null : <span className={tonoPunteggio(n)}>{n}</span>);

const COLONNE: Colonna[] = [
  { nome: "AI", spiega: "Aderenza al cliente ideale, 0-100", destra: true, titolo: (r) => r.ai_reason ?? undefined, cella: (r) => punteggio(r.ai_score) },
  { nome: "Fit", spiega: "Buon prospect per EiC, 0-100", destra: true, cella: (r) => punteggio(r.intent_score) },
  { nome: "Acquisto", spiega: "Intento d'acquisto, 0-100", destra: true, titolo: (r) => (r.buying_signals?.hiring ? "Sta assumendo" : undefined), cella: (r) => punteggio(r.buying_score) },
  { nome: "Città", cella: (r) => r.city },
  {
    nome: "Telefono",
    cella: (r) => {
      if (!r.phone) return null;
      const n = normalizeItPhone(r.phone);
      return (
        <span className="inline-flex items-center gap-1">
          <a href={`tel:${n.e164 ?? r.phone}`} className="hover:underline">{r.phone}</a>
          {n.isMobile && n.e164 && <a href={`https://wa.me/${n.e164.replace("+", "")}`} target="_blank" rel="noopener noreferrer" title="WhatsApp" aria-label={`Scrivi su WhatsApp a ${r.business_name}`} className="text-muted-foreground hover:text-foreground"><MessageCircle className="h-3.5 w-3.5" /></a>}
        </span>
      );
    },
  },
  { nome: "Email", className: "max-w-52 truncate max-md:col-span-2", titolo: (r) => r.email ?? undefined, cella: (r) => r.email },
  { nome: "Stato email", cella: (r) => { const s = r.email && r.email_status ? STATI_EMAIL[r.email_status] : null; return s ? <span className={s.cls}>{s.label}</span> : null; } },
  { nome: "Referente", className: "max-w-44 truncate", titolo: (r) => [r.contact_name, r.role].filter(Boolean).join(" · "), cella: (r) => [r.contact_name, r.role].filter(Boolean).join(" · ") || null },
  { nome: "P.IVA", cella: (r) => r.partita_iva },
  { nome: "ATECO", titolo: (r) => r.ateco_desc ?? undefined, cella: (r) => r.ateco },
  { nome: "Fatturato", spiega: "Registro Imprese", destra: true, cella: (r) => (r.fatturato == null ? null : fmtFatturato(r.fatturato)) },
  { nome: "Dipendenti", destra: true, cella: (r) => r.dipendenti ?? r.company_size },
  { nome: "Dal", spiega: "Anno di fondazione", destra: true, cella: (r) => r.anno_fondazione },
  { nome: "Rating", spiega: "Voto e recensioni", destra: true, cella: (r) => (r.rating == null ? null : <>{r.rating.toLocaleString("it-IT")} <span className="text-muted-foreground">({r.reviews_count || 0})</span></>) },
  { nome: "Segnali", className: "max-w-40 truncate text-muted-foreground max-md:col-span-2", titolo: segnali, cella: (r) => segnali(r) || null },
  { nome: "Apertura", spiega: "Frase d'apertura scritta dall'AI", className: "max-w-52 truncate text-muted-foreground max-md:col-span-2", titolo: (r) => r.ai_icebreaker ?? undefined, cella: (r) => r.ai_icebreaker },
  {
    nome: "Link",
    cella: (r) => (link(r).length ? (
      <span className="inline-flex items-center gap-2 align-middle">
        {link(r).map(({ url, nome, Icona }) => <a key={nome} href={url!} target="_blank" rel="noopener noreferrer" title={nome} aria-label={`${nome} di ${r.business_name}`} className="text-muted-foreground hover:text-foreground"><Icona className="h-3.5 w-3.5" /></a>)}
      </span>
    ) : null),
  },
];

export function TabellaLead({ lead, visibili, scelti, onScegli, tuttiScelti, onScegliTutti, onApri, onContatto, statoOutreach, azioni }: {
  /** Tutti quelli che passano i filtri: decidono quali colonne servono. */
  lead: readonly LeadResult[];
  /** Quelli da disegnare. */
  visibili: readonly LeadResult[];
  scelti: ReadonlySet<string>;
  onScegli: (id: string) => void;
  tuttiScelti: boolean;
  onScegliTutti: () => void;
  onApri: (id: string) => void;
  onContatto: (contatto: string) => void;
  statoOutreach: (r: LeadResult) => StatoOutreachLead[];
  azioni: { converti: (r: LeadResult, opportunita: boolean) => void; arricchisci: (r: LeadResult) => void; elimina: (r: LeadResult) => void; convertendo: boolean; arricchendo: boolean };
}) {
  const colonne = COLONNE.filter((c) => lead.some((r) => { const v = c.cella(r); return v != null && v !== ""; }));
  const conOutreach = lead.some((r) => statoOutreach(r).length > 0);
  return (
    <Table>
      <TableHeader className="max-md:sr-only">
        <TableRow>
          <TableHead className="w-10"><Checkbox checked={tuttiScelti} onCheckedChange={onScegliTutti} aria-label="Seleziona tutti" /></TableHead>
          <TableHead>Azienda</TableHead>
          <TableHead>CRM</TableHead>
          {conOutreach && <TableHead>Outreach</TableHead>}
          {colonne.map((c) => <TableHead key={c.nome} title={c.spiega} className={c.destra ? "text-right" : undefined}>{c.nome}</TableHead>)}
          <TableHead className="w-10"><span className="sr-only">Azioni</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {visibili.map((r) => {
          const stati = statoOutreach(r);
          return (
            <RigaScheda key={r.id} className={scelti.has(r.id) ? "bg-primary/5" : undefined}>
              <TableCell className="max-md:-order-2 max-md:self-center"><Checkbox checked={scelti.has(r.id)} onCheckedChange={() => onScegli(r.id)} aria-label={`Seleziona ${r.business_name}`} /></TableCell>
              <TableCell className="max-w-72 max-md:-order-1 max-md:col-span-2">
                <span className="flex min-w-0 items-center gap-2">
                  <button type="button" onClick={() => onApri(r.id)} className="min-w-0 truncate text-left font-medium hover:text-primary hover:underline" title={r.business_name}>{r.business_name}</button>
                  {r.seen_before && <span className="shrink-0 text-xs text-muted-foreground">già visto</span>}
                  {r.is_existing_customer && <span className="shrink-0 text-xs text-orange-700 dark:text-orange-400">già cliente</span>}
                </span>
              </TableCell>
              <Dato nome="CRM">
                {!r.pushed_to_crm ? <span className="text-muted-foreground">—</span>
                  : r.crm_contact_id ? (
                    <button type="button" onClick={() => onContatto(r.crm_contact_id!)} title="Apri il contatto nel CRM" className="text-primary hover:underline">
                      nel CRM{r.crm_opportunity_id ? " · opp." : ""}
                    </button>
                  ) : "nel CRM"}
              </Dato>
              {conOutreach && <Dato nome="Outreach">
                {stati.length === 0 ? <span className="text-muted-foreground">—</span> : (
                  <span className="inline-flex gap-2">{stati.map((s) => <span key={s.testo} className={s.cls} title={s.spiega}><Send aria-hidden="true" className="mr-1 inline h-3 w-3" />{s.testo}</span>)}</span>
                )}
              </Dato>}
              {colonne.map((c) => {
                const valore = c.cella(r);
                const vuota = valore == null || valore === "";
                return (
                  <Dato key={c.nome} nome={c.nome} title={c.titolo?.(r) || undefined} className={cn(c.destra && "text-right tabular-nums", c.className, vuota && "max-md:hidden")}>
                    {vuota ? <span className="text-muted-foreground">—</span> : valore}
                  </Dato>
                );
              })}
              <TableCell className="!py-1 text-right max-md:-order-2 max-md:!text-right">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Azioni su ${r.business_name}`}><MoreVertical className="h-4 w-4" /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuLabel className="truncate text-xs">{r.business_name}</DropdownMenuLabel>
                    <DropdownMenuItem disabled={r.pushed_to_crm || azioni.convertendo} onClick={() => azioni.converti(r, false)}><UserPlus className="mr-2 h-3.5 w-3.5" /> Converti in contatto</DropdownMenuItem>
                    <DropdownMenuItem disabled={r.pushed_to_crm || azioni.convertendo} onClick={() => azioni.converti(r, true)}><Target className="mr-2 h-3.5 w-3.5" /> Converti in opportunità</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem disabled={azioni.arricchendo} onClick={() => azioni.arricchisci(r)}><Wand2 className="mr-2 h-3.5 w-3.5" /> Trova tutte le info</DropdownMenuItem>
                    {r.website && <DropdownMenuItem onClick={() => window.open(r.website!.startsWith("http") ? r.website! : `https://${r.website}`, "_blank", "noopener")}><Globe className="mr-2 h-3.5 w-3.5" /> Apri sito</DropdownMenuItem>}
                    {r.pushed_to_crm && r.crm_contact_id && <DropdownMenuItem onClick={() => onContatto(r.crm_contact_id!)}><ChevronRight className="mr-2 h-3.5 w-3.5" /> Apri nel CRM</DropdownMenuItem>}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => azioni.elimina(r)}><Trash2 className="mr-2 h-3.5 w-3.5" /> Elimina lead</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </RigaScheda>
          );
        })}
      </TableBody>
    </Table>
  );
}
