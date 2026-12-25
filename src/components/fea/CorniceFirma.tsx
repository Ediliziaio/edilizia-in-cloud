/**
 * Cornice delle pagine in cui firma il cliente: in alto l'azienda che ha mandato il documento, poi i passi, poi il contenuto.
 *
 * Prima in alto c'era scritto solo «Firma Elettronica · Edilizia in Cloud»: chi riceveva il link sul telefono non capiva
 * chi gli stesse scrivendo. Sta FUORI dalle pagine: definita dentro, a ogni secondo del timer React rimontava i campi del
 * codice e il fuoco si perdeva.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Check, Mail, Phone, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { coloreValido, inchiostroSu } from "@/lib/fea/paginaFirma";
import { cn } from "@/lib/utils";

export interface AziendaFirma {
  nome?: string | null;
  logo?: string | null;
  colore?: string | null;
  telefono?: string | null;
  email?: string | null;
}

/**
 * Logo, colore e contatti di chi ha mandato il documento, anche quando il link è scaduto o rifiutato (la funzione del
 * documento in quel caso risponde solo con l'errore). È un di più: se la lettura non riesce la pagina resta com'è.
 */
export function useAziendaFirma(token: string | undefined): AziendaFirma | null {
  const [azienda, setAzienda] = useState<AziendaFirma | null>(null);
  useEffect(() => {
    if (!token || typeof supabase.rpc !== "function") return;
    let annullato = false;
    void (async () => {
      try {
        const { data, error } = await supabase.rpc("firma_azienda_da_token" as never, { p_token: token } as never);
        if (!annullato && !error && data && typeof data === "object") setAzienda(data as AziendaFirma);
      } catch {
        // Solo grafica: si va avanti con l'iniziale.
      }
    })();
    return () => { annullato = true; };
  }, [token]);
  return azienda;
}

export function CorniceFirma({ azienda, passi, passo = 0, largo = false, children }: {
  azienda?: AziendaFirma | null;
  /** I nomi dei passaggi, in ordine; `passo` è quello in corso. */
  passi?: string[];
  passo?: number;
  largo?: boolean;
  children: ReactNode;
}) {
  const colore = coloreValido(azienda?.colore) ?? "#14294d";
  const nome = azienda?.nome?.trim();
  const stile = { backgroundColor: colore, color: inchiostroSu(colore) } as CSSProperties;
  const larghezza = largo ? "max-w-3xl" : "max-w-lg";
  return (
    <div className="flex min-h-screen flex-col bg-slate-100 text-slate-900 [color-scheme:light]">
      <header style={stile}>
        <div className={cn("mx-auto flex items-center gap-3 px-4 py-4", larghezza)}>
          {azienda?.logo ? (
            <span className="flex h-12 max-w-32 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1.5">
              <img src={azienda.logo} alt="" className="max-h-full max-w-full object-contain" referrerPolicy="no-referrer" />
            </span>
          ) : (
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/20 text-xl font-bold" aria-hidden="true">
              {nome ? nome.charAt(0).toUpperCase() : <ShieldCheck className="size-6" />}
            </span>
          )}
          <div className="min-w-0">
            <p className="line-clamp-2 text-lg font-bold leading-tight">{nome || "Firma elettronica"}</p>
            {nome && <p className="text-sm opacity-90">Firma elettronica</p>}
          </div>
        </div>
      </header>
      {passi && (
        <div role="group" aria-label="Passaggi della firma" className="border-b border-slate-200 bg-white">
          <ol className={cn("mx-auto flex items-center gap-2 px-4 py-3", larghezza)}>
            {passi.map((nomePasso, i) => (
              <li key={nomePasso} aria-current={i === passo ? "step" : undefined} className={cn("flex min-w-0 items-center gap-2", i < passi.length - 1 && "flex-1")}>
                <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                  i < passo ? "bg-emerald-700 text-white" : i === passo ? "bg-orange-700 text-white" : "bg-slate-200 text-slate-600")}>
                  {i < passo ? <Check className="size-3.5" aria-hidden="true" /> : i + 1}
                </span>
                <span className={cn("truncate text-sm", i === passo ? "font-bold text-slate-900" : "text-slate-600")}>{nomePasso}</span>
                {i < passi.length - 1 && <span className="h-px min-w-2 flex-1 bg-slate-300" aria-hidden="true" />}
              </li>
            ))}
          </ol>
        </div>
      )}
      <main className={cn("mx-auto w-full flex-1 px-4 py-5 sm:py-8", larghezza)}>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-7">{children}</div>
      </main>
      <p className="px-4 pb-6 text-center text-xs text-slate-600">Servizio di firma fornito da Edilizia in Cloud</p>
    </div>
  );
}

/** Esito a tutta pagina: icona, titolo, spiegazione, e sotto cosa si può fare. */
export function EsitoFirma({ tono, icona: Icona, titolo, children }: {
  tono: "ok" | "attenzione" | "errore" | "neutro";
  icona: React.ElementType;
  titolo: string;
  children: ReactNode;
}) {
  const colori = { ok: "bg-emerald-100 text-emerald-700", attenzione: "bg-orange-100 text-orange-800", errore: "bg-red-100 text-red-700", neutro: "bg-slate-100 text-slate-700" }[tono];
  return (
    <div className="flex flex-col items-center gap-4 py-3 text-center text-base text-slate-700">
      <span className={cn("flex size-16 items-center justify-center rounded-full", colori)} aria-hidden="true"><Icona className="size-8" /></span>
      <h1 className="text-2xl font-bold text-slate-900">{titolo}</h1>
      {children}
    </div>
  );
}

/** A chi rivolgersi: telefono ed email dell'azienda, da toccare. Senza contatti dice dove trovarli. */
export function ContattiAzienda({ azienda, titolo }: { azienda?: AziendaFirma | null; titolo?: string }) {
  const telefono = azienda?.telefono?.trim(), email = azienda?.email?.trim();
  if (!telefono && !email) {
    return <p className="max-w-sm text-base text-slate-700">Per parlare con l&apos;azienda rispondi all&apos;email o al messaggio con cui hai ricevuto il link.</p>;
  }
  return (
    <div className="w-full space-y-2 border-t border-slate-200 pt-4 text-left">
      <p className="text-center text-sm text-slate-700">{titolo ?? <>Hai domande? Contatta {azienda?.nome?.trim() || "l'azienda"}</>}</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
        {telefono && <a href={`tel:${telefono.replace(/[^\d+]/g, "")}`} className="flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 font-semibold text-blue-800 hover:bg-blue-50"><Phone className="size-4 shrink-0" aria-hidden="true" />{telefono}</a>}
        {email && <a href={`mailto:${email}`} className="flex min-h-12 min-w-0 items-center justify-center gap-2 break-all rounded-lg border border-slate-300 px-4 font-semibold text-blue-800 hover:bg-blue-50"><Mail className="size-4 shrink-0" aria-hidden="true" />{email}</a>}
      </div>
    </div>
  );
}
