/** Una finestra sola: si tocca una persona e si scrive, oppure se ne scelgono più d'una per un gruppo. Serve anche ad aggiungere persone. */
import { useState } from "react";
import { ChevronRight, Loader2, Megaphone, Search, UsersRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { filterChatProfiles } from "@/lib/internalChat";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AvatarPersona } from "./AvatarChat";
import { profileName, type Profile } from "./tipi";

export type ModoNuova =
  | { tipo: "persona" }
  | { tipo: "gruppo"; nome?: string; descrizione?: string; scelti?: string[] }
  | { tipo: "aggiungi"; canale: string; titolo: string; gia: string[] };

interface Props {
  modo: ModoNuova;
  onModo: (m: ModoNuova | null) => void;
  /** Solo persone dell'azienda: i clienti non arrivano mai qui. */
  persone: Profile[];
  io?: string;
  onPersona: (id: string) => Promise<void>;
  onGruppo: (dati: { nome: string; descrizione: string; scelti: string[] }) => Promise<void>;
  onAggiungi: (canale: string, scelti: string[]) => Promise<void>;
  onComunicazioni?: () => void;
}

export function NuovaConversazione({ modo, ...resto }: Omit<Props, "modo"> & { modo: ModoNuova | null }) {
  // Il contenuto si rimonta a ogni passo: campi e scelte partono da ciò che serve a quel passo.
  return (
    <Dialog open={!!modo} onOpenChange={(o) => { if (!o) resto.onModo(null); }}>
      <DialogContent className="flex max-h-[88dvh] max-w-md flex-col gap-3">
        {modo && <Contenuto key={modo.tipo} modo={modo} {...resto} />}
      </DialogContent>
    </Dialog>
  );
}

function Contenuto({ modo, onModo, persone, io, onPersona, onGruppo, onAggiungi, onComunicazioni }: Props) {
  const t = useT();
  const [cerca, setCerca] = useState("");
  const [nome, setNome] = useState(modo.tipo === "gruppo" ? modo.nome ?? "" : "");
  const [descrizione, setDescrizione] = useState(modo.tipo === "gruppo" ? modo.descrizione ?? "" : "");
  const [scelti, setScelti] = useState<string[]>(modo.tipo === "gruppo" ? modo.scelti ?? [] : []);
  /** Cosa si sta creando: un secondo tocco non ne crea due. */
  const [attesa, setAttesa] = useState<string | null>(null);

  const piu = modo.tipo !== "persona";
  const gia = new Set(modo.tipo === "aggiungi" ? modo.gia : []);
  const elenco = filterChatProfiles(persone, io, cerca).filter((p) => !gia.has(p.id));
  const cambia = (id: string) => setScelti((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const fai = async (chi: string, lavoro: () => Promise<void>) => {
    if (attesa) return;
    setAttesa(chi);
    try { await lavoro(); } finally { setAttesa(null); }
  };
  const titolo = modo.tipo === "gruppo" ? t("Nuovo gruppo") : modo.tipo === "aggiungi" ? t("Aggiungi persone") : t("Nuova conversazione");
  const pronto = modo.tipo === "gruppo" ? !!nome.trim() : scelti.length > 0;

  return (
    <>
        <DialogHeader>
          <DialogTitle>{titolo}</DialogTitle>
          <DialogDescription className={modo.tipo === "aggiungi" ? undefined : "sr-only"}>{modo.tipo === "aggiungi" ? modo.titolo : t("Scegli le persone dell'azienda")}</DialogDescription>
        </DialogHeader>

        {modo.tipo === "gruppo" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label htmlFor="chat-gruppo-nome">{t("Nome gruppo")}</Label><Input id="chat-gruppo-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder={t("es. Team Cantiere, Ufficio Tecnico")} className="mt-1" /></div>
            <div><Label htmlFor="chat-gruppo-descrizione">{t("Descrizione")}</Label><Input id="chat-gruppo-descrizione" value={descrizione} onChange={(e) => setDescrizione(e.target.value)} placeholder={t("Opzionale")} className="mt-1" /></div>
          </div>
        )}

        {piu && scelti.length > 0 && (
          <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto" aria-label={t("{n} selezionati", { n: scelti.length })}>
            {scelti.map((id) => {
              const nomeScelto = profileName(persone.find((p) => p.id === id));
              return <button key={id} type="button" onClick={() => cambia(id)} aria-label={t("Togli {nome}", { nome: nomeScelto })} className="tap-compact inline-flex h-8 items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-2 text-xs font-medium text-orange-700">{nomeScelto}<X className="h-3 w-3" /></button>;
            })}
          </div>
        )}

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t("Cerca nome o email")} aria-label={t("Cerca nome o email")} className="pl-9" />
        </div>

        <div className="-mx-2 min-h-40 flex-1 overflow-y-auto">
          {modo.tipo === "persona" && !cerca && (
            <>
              <button type="button" onClick={() => onModo({ tipo: "gruppo" })} className="flex min-h-12 w-full items-center gap-3 rounded-lg px-2 text-left text-sm font-medium hover:bg-muted">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 text-blue-800 dark:bg-blue-400/20 dark:text-blue-200"><UsersRound className="h-4 w-4" /></span>
                <span className="flex-1">{t("Nuovo gruppo")}</span><ChevronRight className="h-4 w-4 text-muted-foreground rtl:rotate-180" />
              </button>
              {onComunicazioni && (
                <button type="button" onClick={onComunicazioni} className="flex min-h-12 w-full items-center gap-3 rounded-lg px-2 text-left text-sm font-medium hover:bg-muted">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 text-blue-800 dark:bg-blue-400/20 dark:text-blue-200"><Megaphone className="h-4 w-4" /></span>
                  <span className="flex-1">{t("Comunicazioni team (azienda)")}</span><ChevronRight className="h-4 w-4 text-muted-foreground rtl:rotate-180" />
                </button>
              )}
              <div className="mx-2 my-1 border-t" />
            </>
          )}
          {elenco.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              {cerca ? t("Nessuna persona trovata.") : modo.tipo === "aggiungi" ? t("Ci sono già tutti.") : t("Nessuna persona interna disponibile. I clienti non vengono mostrati nella chat aziendale.")}
            </p>
          ) : elenco.map((p) => {
            const nomeP = profileName(p);
            const righe = <><AvatarPersona profilo={p} /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{nomeP}</span><span className="block truncate text-xs text-muted-foreground">{p.roles?.includes("subcontractor") ? t("Ditta esterna") : p.email}</span></span></>;
            const classe = "flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-muted";
            return piu
              ? <label key={p.id} className={classe}><Checkbox aria-label={t("Seleziona {nome}", { nome: nomeP })} checked={scelti.includes(p.id)} onCheckedChange={() => cambia(p.id)} />{righe}</label>
              : <button key={p.id} type="button" disabled={!!attesa} onClick={() => fai(p.id, () => onPersona(p.id))} aria-label={t("Apri chat con {nome}", { nome: nomeP })} className={classe}>{righe}{attesa === p.id && <Loader2 className="h-4 w-4 animate-spin" />}</button>;
          })}
        </div>

        {piu && (
          <DialogFooter>
            <Button disabled={!pronto || !!attesa} onClick={() => fai("crea", () => (modo.tipo === "aggiungi" ? onAggiungi(modo.canale, scelti) : onGruppo({ nome, descrizione, scelti })))}>
              {attesa && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {modo.tipo === "aggiungi" ? t("Aggiungi") : t("Crea Gruppo")}
            </Button>
          </DialogFooter>
        )}
    </>
  );
}
