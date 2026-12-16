import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * Il pannello «Manda su WhatsApp» del riepilogo: scegli da quale numero dell'azienda (Business o Locale),
 * poi «Invia a tutti» o «Invia» sulla singola persona. Ogni riga dice com'è andata: inviato, da mandare a mano
 * (fuori dalle 24 ore di Meta senza modello), senza numero, errore. Niente parte senza un clic.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Copy, Loader2, MessageCircle, Phone, Send, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useWhatsAppNumbers } from "@/hooks/whatsapp/useWhatsAppNumbers";
import { inviaProgramma, linkManuale, numeroWhatsApp, type Destinatario, type EsitoInvio, type ModelloMeta, type NumeroMittente } from "@/lib/programmazione/invioWhatsApp";

function Esito({ esito }: { esito: EsitoInvio | "in_corso" | undefined }) {
  if (!esito) return null;
  if (esito === "in_corso") return <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />Invio…</span>;
  if (esito.stato === "inviato") return <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />Inviato{esito.conModello ? " (modello)" : ""}</span>;
  if (esito.stato === "senza_numero") return <span className="text-xs text-amber-700">Senza numero nella scheda</span>;
  if (esito.stato === "da_mandare_a_mano") return <span className="text-xs text-amber-700" title={esito.motivo}>Da mandare a mano</span>;
  return <span className="inline-flex items-center gap-1 text-xs text-rose-700" title={esito.motivo}><TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />Non inviato</span>;
}

export function InvioWhatsApp({ companyId, giorno, destinatari, puoInviare, onCopia }: {
  companyId: string | null;
  giorno: string;
  destinatari: Destinatario[];
  /** Solo chi può modificare la programmazione manda i messaggi. */
  puoInviare: boolean;
  onCopia: (testo: string) => void;
}) {
  const meta = useWhatsAppNumbers("meta");
  const locale = useWhatsAppNumbers("openwa");
  const numeri: NumeroMittente[] = useMemo(() => [
    ...(meta.data ?? []).filter((n) => n.stato === "active").map((n) => ({ id: n.id, canale: "meta" as const, etichetta: `WhatsApp Business · ${n.display_name || n.nome_account || n.numero || "numero"}` })),
    // Il gemello del WhatsApp Locale non ha uno stato Meta: se il telefono non è collegato lo dice l'invio.
    ...(locale.data ?? []).map((n) => ({ id: n.id, canale: "openwa" as const, etichetta: `WhatsApp Locale · ${n.display_name || n.nome_account || n.numero || "telefono"}` })),
  ], [meta.data, locale.data]);
  const [scelto, setScelto] = useState<string | null>(null);
  const numero = numeri.find((n) => n.id === scelto) ?? numeri[0] ?? null;

  const modelli = useQuery({
    queryKey: ["programmazione-modelli-wa", companyId, numero?.id],
    enabled: !!companyId && numero?.canale === "meta",
    queryFn: async () => {
      const { data, error } = await supabase.from("wa_meta_templates").select("template_name, template_language, status, variables_count")
        .eq("company_id", companyId!).eq("wa_number_id", numero!.id);
      if (error) throw error;
      return (data ?? []).filter((t) => String(t.status ?? "").toUpperCase() === "APPROVED" && t.variables_count === 1)
        .map((t): ModelloMeta => ({ nome: t.template_name, lingua: t.template_language || "it" }));
    },
  });
  const [modelloScelto, setModelloScelto] = useState<string>("");
  const modello = numero?.canale === "meta" ? modelli.data?.find((m) => m.nome === modelloScelto) ?? null : null;

  const [esiti, setEsiti] = useState<Record<string, EsitoInvio | "in_corso">>({});
  const [inviando, setInviando] = useState(false);
  const invia = async (lista: Destinatario[]) => {
    if (!companyId || !numero || !puoInviare) return;
    setInviando(true);
    let ok = 0, aMano = 0, ko = 0;
    for (const d of lista) {
      setEsiti((e) => ({ ...e, [d.personaId]: "in_corso" }));
      const esito = await inviaProgramma({ companyId, giorno, numero, modello, destinatario: d }).catch((err: unknown): EsitoInvio => ({ stato: "errore", motivo: err instanceof Error ? err.message : "Invio non riuscito" }));
      setEsiti((e) => ({ ...e, [d.personaId]: esito }));
      if (esito.stato === "inviato") ok++; else if (esito.stato === "errore") ko++; else aMano++;
    }
    setInviando(false);
    const pezzi = [ok ? `${ok} ${ok === 1 ? "inviato" : "inviati"}` : null, aMano ? `${aMano} da mandare a mano` : null, ko ? `${ko} non riusciti` : null].filter(Boolean).join(" · ");
    (ko ? toast.error : aMano ? toast.warning : toast.success)("Messaggi WhatsApp", { description: pezzi || "Nessun messaggio" });
  };
  const conNumero = destinatari.filter((d) => numeroWhatsApp(d.telefono));
  const caricamento = meta.isPending || locale.isPending;

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-emerald-50/70 p-3 ring-1 ring-emerald-100">
        {caricamento ? <p className="text-sm text-slate-500">Cerco i numeri WhatsApp dell'azienda…</p>
          : numeri.length === 0 ? (
            <p className="text-sm text-slate-700">Nessun numero WhatsApp collegato all'azienda: copia i messaggi o aprili in WhatsApp dal tuo telefono. Collegando un numero (Business o Locale) partono da qui con un clic.</p>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid gap-1 text-xs font-medium text-slate-600">Manda dal numero
                <UniformSelect value={numero?.id ?? ""} onChange={(e) => setScelto(e.target.value)} className="h-9 min-w-56 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800">
                  {numeri.map((n) => <option key={n.id} value={n.id}>{n.etichetta}</option>)}
                </UniformSelect>
              </label>
              {numero?.canale === "meta" && (
                <label className="grid gap-1 text-xs font-medium text-slate-600">Per chi non scrive da 24 ore
                  <UniformSelect value={modelloScelto} onChange={(e) => setModelloScelto(e.target.value)} className="h-9 min-w-48 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800">
                    <option value="">Nessun modello: li mando a mano</option>
                    {(modelli.data ?? []).map((m) => <option key={m.nome} value={m.nome}>Modello «{m.nome}»</option>)}
                  </UniformSelect>
                </label>
              )}
              <Button disabled={!puoInviare || inviando || conNumero.length === 0} onClick={() => void invia(conNumero)} className="ml-auto gap-1.5 bg-emerald-600 hover:bg-emerald-700">
                {inviando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                Invia a tutti · {conNumero.length}
              </Button>
              {numero?.canale === "meta" && !modello && <p className="w-full text-xs text-slate-500">Con WhatsApp Business il testo arriva a chi ha scritto all'azienda nelle ultime 24 ore; agli altri serve un modello approvato da Meta con un campo di testo.</p>}
              {!puoInviare && <p className="w-full text-xs text-slate-500">Per mandare i messaggi serve il permesso di modificare la programmazione.</p>}
            </div>
          )}
      </div>
      <ul className="space-y-2" aria-label="Destinatari">
        {destinatari.map((d) => {
          const esito = esiti[d.personaId];
          const n = numeroWhatsApp(d.telefono);
          return (
            <li key={d.personaId} className={cn("rounded-xl border p-3", esito && esito !== "in_corso" && esito.stato === "inviato" ? "border-emerald-200 bg-emerald-50/30" : "border-slate-200")}>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-slate-900">{d.nome}</span>
                {n ? <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Phone className="h-3 w-3" aria-hidden="true" />+{n}</span> : <span className="text-xs text-amber-700">nessun telefono</span>}
                <Esito esito={esito} />
                <span className="ml-auto flex gap-1.5">
                  <Button variant="ghost" size="sm" className="h-8 gap-1" onClick={() => onCopia(d.testo)}><Copy className="h-3.5 w-3.5" aria-hidden="true" />Copia</Button>
                  {n && <Button variant="outline" size="sm" className="h-8 gap-1" asChild><a href={linkManuale(d.telefono, d.testo)} target="_blank" rel="noreferrer"><MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />Apri</a></Button>}
                  {n && numero && <Button size="sm" disabled={!puoInviare || inviando} className="h-8 gap-1 bg-emerald-600 hover:bg-emerald-700" onClick={() => void invia([d])}><Send className="h-3.5 w-3.5" aria-hidden="true" />Invia</Button>}
                </span>
              </div>
              <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 p-2 font-sans text-xs text-slate-700">{d.testo}</pre>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
