/**
 * La creazione guidata di una campagna (25/12/2026): una domanda per volta, senza parole tecniche e senza AI. In fondo il
 * riepilogo dice quanto può uscire dal conto al massimo. Salva una bozza: non crea e non avvia niente su Facebook.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ImagePlus, Images, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SceltaFotoAzienda } from "@/components/marketing/SceltaFotoAzienda";
import { supabase } from "@/integrations/supabase/client";
import {
  ANNUNCI, BUDGET, COSTI_CONTATTO, BUDGET_MASSIMO, BUDGET_MINIMO, cosaManca, dimenticaRisposte, DOMANDE, LAVORI, leggiRisposte, OFFERTE, RAGGI, RISPOSTE_VUOTE, salvaRisposte, testiProposti,
  type Domanda, type RisposteGuidate,
} from "@/lib/ads/creazioneGuidata";
import { FOTO_AMMESSE, salvaFotoInserzione } from "@/lib/ads/fotoInserzione";
import { spesaMassimaCent } from "@/lib/ads/numeriInserzioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { euroCent } from "./euroCent";

function Scelte<T extends string | number>({ valori, scelta, onScegli, scrivi, colonne }: { valori: readonly T[]; scelta: T | null; onScegli: (v: T) => void; scrivi: (v: T) => ReactNode; colonne?: boolean }) {
  return <div className={cn("gap-2", colonne ? "grid" : "flex flex-wrap")}>{valori.map((v) => (
    <button key={v} type="button" aria-pressed={scelta === v} onClick={() => onScegli(v)}
      className={cn("rounded-lg border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        scelta === v ? "border-orange-500 bg-orange-50 font-semibold dark:bg-orange-950/40" : "bg-card hover:border-orange-300")}>{scrivi(v)}</button>
  ))}</div>;
}

export function CreazioneGuidata({ companyId, companyName, citta, privacyPrecedente, pagine, limiteMeseCent, sogliaOkCent, iniziali, onSalva, onAnnulla }: {
  companyId?: string;
  companyName: string;
  citta?: string | null;
  /** L'indirizzo usato nell'ultima campagna. */
  privacyPrecedente?: string;
  pagine: { asset_id: string; asset_name?: string | null }[];
  limiteMeseCent: number;
  /** Sopra questa cifra al giorno serve l'ok del titolare. 0 = mai. */
  sogliaOkCent: number;
  /** Le risposte di una bozza già salvata, quando si modifica. */
  iniziali?: RisposteGuidate | null;
  onSalva: (r: RisposteGuidate) => Promise<boolean>;
  onAnnulla: () => void;
}) {
  const t = useT();
  const [ripresa] = useState(() => iniziali ? null : leggiRisposte(companyId));
  const [passo, setPasso] = useState(iniziali ? DOMANDE.length - 1 : ripresa?.passo ?? 0);
  const [r, setR] = useState<RisposteGuidate>(() => iniziali ?? ripresa?.risposte ?? { ...RISPOSTE_VUOTE, zona: citta ?? "", privacy: privacyPrecedente ?? "" });
  const [dalRiepilogo, setDalRiepilogo] = useState(false);
  const [mostraErrore, setMostraErrore] = useState(false);
  const [fotoAperte, setFotoAperte] = useState(false);
  const [carico, setCarico] = useState(false);
  const [salvo, setSalvo] = useState(false);
  const testiToccati = useRef(!!iniziali || !!ripresa?.risposte.testi.length);
  const titolo = useRef<HTMLHeadingElement>(null);
  const salvata = useRef(false);
  const domanda: Domanda = DOMANDE[passo];
  const manca = cosaManca(domanda, r, pagine.length);
  const cambia = (p: Partial<RisposteGuidate>) => { setMostraErrore(false); setR((prima) => ({ ...prima, ...p })); };

  useEffect(() => { if (!iniziali && !salvata.current) salvaRisposte(companyId, r, passo); }, [companyId, r, passo, iniziali]);

  const libreria = useQuery({
    queryKey: ["foto-inserzioni-guidata", companyId], enabled: domanda === "annuncio" && !!companyId, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("ad_media").select("id, public_url, kind").eq("company_id", companyId!).neq("kind", "video").order("created_at", { ascending: false }).limit(12);
      if (error) throw error;
      return (data ?? []).filter((m) => m.public_url).map((m) => ({ id: m.id, url: m.public_url as string }));
    },
  });

  const vai = (n: number) => { setMostraErrore(false); setPasso(n); requestAnimationFrame(() => titolo.current?.focus()); };
  const avanti = () => {
    if (manca) { setMostraErrore(true); return; }
    // I testi si propongono dalle risposte finché nessuno li ha toccati: dopo non si sovrascrivono.
    if (!testiToccati.current) setR((p) => ({ ...p, testi: testiProposti(p) }));
    if (dalRiepilogo) { setDalRiepilogo(false); vai(DOMANDE.length - 1); } else vai(passo + 1);
  };
  const aggiungiFoto = async (file: File) => {
    if (!companyId) return;
    setCarico(true);
    try { const f = await salvaFotoInserzione(companyId, file); cambia({ foto: [...r.foto, f].slice(-ANNUNCI) }); }
    catch (err) { toast.error(t("La foto non è stata caricata"), { description: String((err as Error).message ?? err) }); }
    finally { setCarico(false); }
  };
  const salva = async () => {
    const n = DOMANDE.findIndex((d) => cosaManca(d, r, pagine.length));
    if (n >= 0) { setDalRiepilogo(true); vai(n); setMostraErrore(true); return; }
    setSalvo(true);
    try { if (await onSalva(r)) { salvata.current = true; if (!iniziali) dimenticaRisposte(companyId); } } finally { setSalvo(false); }
  };

  const budgetCent = r.budget * 100, serveOk = sogliaOkCent > 0 && budgetCent > sogliaOkCent;
  const oltreLimite = limiteMeseCent > 0 && spesaMassimaCent(budgetCent) > limiteMeseCent;
  const nomePagina = pagine.length === 1 ? pagine[0].asset_name : pagine.find((p) => p.asset_id === r.pagina)?.asset_name;
  const spesaMassima = <p className="text-sm">{t("Al massimo {v} in 30 giorni.", { v: euroCent(spesaMassimaCent(budgetCent)) })}{" "}
    <span className="text-muted-foreground">{t("In un singolo giorno la spesa può superare la media; si compensa negli altri giorni. Le tasse sono a parte.")}</span></p>;

  const contenuti: Record<Domanda, { titolo: string; aiuto: string; corpo: ReactNode }> = {
    lavoro: { titolo: t("Che lavoro vuoi vendere?"), aiuto: t("Uno solo: una campagna che parla di tutto non convince nessuno."), corpo: <>
      <Scelte valori={LAVORI} scelta={r.lavoro as (typeof LAVORI)[number]} onScegli={(lavoro) => cambia({ lavoro })} scrivi={(v) => t(v)} />
      <Input aria-label={t("Un altro lavoro")} placeholder={t("Un altro lavoro: scrivilo qui")} value={(LAVORI as readonly string[]).includes(r.lavoro) ? "" : r.lavoro} maxLength={60} onChange={(e) => cambia({ lavoro: e.target.value })} />
    </> },
    offerta: { titolo: t("Cosa ottiene chi ti contatta?"), aiuto: t("È il motivo per lasciarti il numero. Scegli una frase o scrivi la tua."), corpo: <>
      <Scelte colonne valori={OFFERTE} scelta={r.offerta as (typeof OFFERTE)[number]} onScegli={(offerta) => cambia({ offerta })} scrivi={(v) => t(v)} />
      <Textarea aria-label={t("La tua offerta")} value={r.offerta} maxLength={200} onChange={(e) => cambia({ offerta: e.target.value })} placeholder={t("Scrivi qui la tua")} />
    </> },
    zona: { titolo: t("Dove vuoi lavorare?"), aiuto: t("Gli annunci si vedono solo qui: scegli una distanza che copri davvero con i sopralluoghi."), corpo: <>
      <Input aria-label={t("Città")} placeholder={t("Per esempio: Monza")} value={r.zona} maxLength={80} onChange={(e) => cambia({ zona: e.target.value })} />
      <div className="space-y-1.5"><p className="text-sm font-medium">{t("Fino a che distanza?")}</p><Scelte valori={RAGGI} scelta={r.raggioKm as (typeof RAGGI)[number]} onScegli={(raggioKm) => cambia({ raggioKm })} scrivi={(v) => `${v} km`} /></div>
    </> },
    budget: { titolo: t("Quanto vuoi spendere al giorno?"), aiuto: t("Puoi cambiarlo o fermare tutto quando vuoi."), corpo: <>
      <Scelte valori={BUDGET} scelta={r.budget as (typeof BUDGET)[number]} onScegli={(budget) => cambia({ budget })} scrivi={(v) => t("{v} al giorno", { v: euroCent(v * 100) })} />
      <label className="flex items-center gap-2 text-sm">{t("Un'altra cifra")}<Input type="number" inputMode="numeric" min={BUDGET_MINIMO} max={BUDGET_MASSIMO} step={1} className="w-28" value={r.budget || ""} onChange={(e) => cambia({ budget: Math.floor(Number(e.target.value) || 0) })} />{t("€ al giorno")}</label>
      {r.budget > 0 && spesaMassima}
      {oltreLimite && <p className="text-sm font-medium text-orange-800 dark:text-orange-300">{t("È più del limite che hai messo per il mese ({v}): arrivati lì, le campagne si fermano.", { v: euroCent(limiteMeseCent) })}</p>}
      {serveOk && <p className="text-sm font-medium text-orange-800 dark:text-orange-300">{t("Sopra {v} al giorno serve l'ok del titolare prima di creare la campagna.", { v: euroCent(sogliaOkCent) })}</p>}
    </> },
    costo: { titolo: t("Quanto pagheresti un contatto?"), aiuto: t("Una persona che ti lascia il numero e chiede un preventivo. Serve a dirti se la campagna va bene: non cambia quanto spendi."), corpo: <>
      <Scelte valori={COSTI_CONTATTO} scelta={r.costoContatto as (typeof COSTI_CONTATTO)[number]} onScegli={(costoContatto) => cambia({ costoContatto })} scrivi={(v) => euroCent(v * 100)} />
      <label className="flex items-center gap-2 text-sm">{t("Un'altra cifra")}<Input type="number" inputMode="numeric" min={1} max={500} step={1} className="w-28" value={r.costoContatto || ""} onChange={(e) => cambia({ costoContatto: Math.floor(Number(e.target.value) || 0) })} />€</label>
      <p className="text-sm text-muted-foreground">{t("Un conto semplice: se chiudi un lavoro ogni dieci contatti e ci guadagni 1.000 euro, sopra i 100 euro a contatto ci perdi.")}</p>
    </> },
    annuncio: { titolo: t("Cosa si vede nell'annuncio?"), aiuto: t("Una foto vera di un tuo lavoro funziona meglio di una immagine finta. I testi li abbiamo preparati noi: correggili come parleresti tu."), corpo: <>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t("Foto")} <span className="font-normal text-muted-foreground">{t("una o due")}</span></p>
        {r.foto.length > 0 && <ul className="flex flex-wrap gap-2">{r.foto.map((f, i) => <li key={f.id} className="relative"><img src={f.url} alt={t("Foto {n}", { n: i + 1 })} className="h-24 w-24 rounded-lg border object-cover" />
          <button type="button" aria-label={t("Togli la foto {n}", { n: i + 1 })} onClick={() => cambia({ foto: r.foto.filter((x) => x.id !== f.id) })} className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white"><X aria-hidden="true" className="h-3 w-3" /></button></li>)}</ul>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={carico || r.foto.length >= ANNUNCI} onClick={() => setFotoAperte(true)}><Images aria-hidden="true" />{t("Da cantieri e render")}</Button>
          <Button type="button" variant="outline" size="sm" disabled={carico || r.foto.length >= ANNUNCI} asChild={!carico && r.foto.length < ANNUNCI}>
            {carico || r.foto.length >= ANNUNCI ? <>{carico ? <Loader2 aria-hidden="true" className="animate-spin" /> : <ImagePlus aria-hidden="true" />}{t("Carica dal dispositivo")}</>
              : <label className="cursor-pointer focus-within:ring-2 focus-within:ring-ring"><ImagePlus aria-hidden="true" />{t("Carica dal dispositivo")}<input type="file" accept={FOTO_AMMESSE.join(",")} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void aggiungiFoto(f); }} /></label>}
          </Button>
        </div>
        {(libreria.data ?? []).some((m) => !r.foto.some((f) => f.id === m.id)) && r.foto.length < ANNUNCI && <div><p className="pb-1 text-xs text-muted-foreground">{t("Già usate nelle inserzioni")}</p>
          <ul className="flex gap-2 overflow-x-auto pb-1">{libreria.data!.filter((m) => !r.foto.some((f) => f.id === m.id)).map((m, i) => <li key={m.id} className="shrink-0"><button type="button" aria-label={t("Usa la foto {n}", { n: i + 1 })} onClick={() => cambia({ foto: [...r.foto, m] })}><img src={m.url} alt="" loading="lazy" className="h-16 w-16 rounded-lg border object-cover hover:opacity-80" /></button></li>)}</ul></div>}
      </div>
      <div className="grid gap-4 md:grid-cols-[1fr_17rem]">
        <div className="space-y-2"><p className="text-sm font-medium">{t("Due testi, uno per annuncio")}</p>
          {r.testi.map((x, i) => <Textarea key={i} rows={3} maxLength={500} aria-label={t("Testo {n}", { n: i + 1 })} value={x} onChange={(e) => { testiToccati.current = true; cambia({ testi: r.testi.map((y, k) => (k === i ? e.target.value : y)) }); }} />)}</div>
        <div><p className="pb-2 text-sm font-medium">{t("Come si vede")}</p>
          <div className="overflow-hidden rounded-lg border bg-card text-sm">
            <p className="px-3 pt-2.5 font-semibold">{nomePagina || companyName}<span className="block text-xs font-normal text-muted-foreground">{t("Sponsorizzato")}</span></p>
            <p className="whitespace-pre-wrap break-words px-3 py-2">{r.testi[0]}</p>
            {r.foto[0] ? <img src={r.foto[0].url} alt="" className="aspect-square w-full object-cover" /> : <p className="flex aspect-[4/3] items-center justify-center bg-muted px-4 text-center text-xs text-muted-foreground">{t("Qui va la foto")}</p>}
            <p className="border-t px-3 py-2 text-right text-xs font-semibold">{t("Richiedi preventivo")}</p>
          </div></div>
      </div>
    </> },
    destinazione: { titolo: t("Dove arriva chi tocca l'annuncio?"), aiuto: t("Sulla pagina del tuo sito col modulo per chiederti il preventivo. Se il modulo è quello di Edilizia in Cloud, il contatto arriva qui da solo."), corpo: <>
      <label className="block space-y-1.5 text-sm"><span className="font-medium">{t("Link alla pagina col modulo")}</span>
        <Input type="url" inputMode="url" placeholder="https://www.lamiaimpresa.it/preventivo" value={r.arrivo} onChange={(e) => cambia({ arrivo: e.target.value.trim() })} />
        <span className="block text-xs text-muted-foreground">{t("Aprila dal telefono e provala: la maggior parte delle persone arriva da lì.")}</span></label>
      {pagine.length === 0 ? <p className="text-sm text-muted-foreground">{t("Nessuna pagina Facebook collegata: puoi salvare la campagna e collegarla dopo.")}</p>
        : pagine.length === 1 ? <p className="text-sm">{t("Pagina Facebook")}: <strong>{nomePagina}</strong></p>
          : <Scelte valori={pagine.map((p) => p.asset_id)} scelta={r.pagina} onScegli={(pagina) => cambia({ pagina })} scrivi={(id) => pagine.find((p) => p.asset_id === id)?.asset_name ?? id} />}
      <label className="block space-y-1.5 text-sm"><span className="font-medium">{t("Link alla tua informativa privacy")}</span>
        <Input type="url" inputMode="url" placeholder="https://www.lamiaimpresa.it/privacy" value={r.privacy} onChange={(e) => cambia({ privacy: e.target.value.trim() })} />
        <span className="block text-xs text-muted-foreground">{t("Facebook la pretende per raccogliere nomi e telefoni. Di solito è in fondo al tuo sito.")}</span></label>
    </> },
    riepilogo: { titolo: t("Controlla prima di salvare"), aiuto: t("Salvare non costa niente. La campagna si crea su Facebook e si avvia dopo, con due conferme separate."), corpo: <>
      <div className="rounded-lg bg-muted/50 px-4 py-3"><p className="text-xs text-muted-foreground">{t("Spesa massima in 30 giorni")}</p><p className="text-2xl font-semibold tabular-nums">{euroCent(spesaMassimaCent(budgetCent))}</p>
        <p className="text-xs text-muted-foreground">{t("{v} al giorno, per tutte le persone raggiunte insieme. Le tasse sono a parte.", { v: euroCent(budgetCent) })}</p></div>
      {r.foto.length === 0 && <p className="text-sm font-medium text-orange-800 dark:text-orange-300">{t("Manca la foto: l'annuncio uscirebbe senza immagine. Puoi salvare e aggiungerla dopo.")}</p>}
      {serveOk && <p className="text-sm font-medium text-orange-800 dark:text-orange-300">{t("Sopra {v} al giorno serve l'ok del titolare prima di creare la campagna.", { v: euroCent(sogliaOkCent) })}</p>}
      <dl className="divide-y border-y text-sm">{([
        ["lavoro", t("Lavoro"), r.lavoro ? t(r.lavoro) : ""], ["offerta", t("Offerta"), r.offerta ? t(r.offerta) : ""], ["zona", t("Zona"), r.zona && `${r.zona}, ${r.raggioKm} km`],
        ["budget", t("Budget"), r.budget ? t("{v} al giorno", { v: euroCent(budgetCent) }) : ""],
        ["costo", t("Contatto previsto a"), r.costoContatto ? euroCent(r.costoContatto * 100) : ""],
        ["annuncio", t("Annuncio"), `${r.foto.length === 0 ? t("nessuna foto") : r.foto.length === 1 ? t("1 foto") : t("{n} foto", { n: r.foto.length })}, ${t("{n} testi", { n: r.testi.length })}`],
        ["destinazione", t("Pagine"), [nomePagina, r.arrivo].filter(Boolean).join(" · ")],
      ] as [Domanda, string, string][]).map(([d, nome, valore]) => <div key={d} className="flex items-baseline gap-3 py-2">
        <dt className="w-28 shrink-0 text-muted-foreground">{nome}</dt><dd className="min-w-0 flex-1 break-words font-medium">{valore || "—"}</dd>
        <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" aria-label={t("Cambia: {nome}", { nome })} onClick={() => { setDalRiepilogo(true); vai(DOMANDE.indexOf(d)); }}>{t("Cambia")}</Button></div>)}</dl>
    </> },
  };
  const c = contenuti[domanda], ultimo = domanda === "riepilogo";

  return (
    <form className="mx-auto max-w-3xl rounded-xl border bg-card" onSubmit={(e) => { e.preventDefault(); if (ultimo) void salva(); else avanti(); }}>
      <div className="px-4 pt-4 sm:px-6">
        <p className="text-xs text-muted-foreground">{t("Passo {n} di {tot}", { n: passo + 1, tot: DOMANDE.length })}{ripresa && passo === ripresa.passo && <> · {t("Abbiamo ripreso da dove eri rimasto.")} <button type="button" className="font-semibold underline underline-offset-2" onClick={() => { dimenticaRisposte(companyId); testiToccati.current = false; setR({ ...RISPOSTE_VUOTE, zona: citta ?? "", privacy: privacyPrecedente ?? "" }); vai(0); }}>{t("Ricomincia")}</button></>}</p>
        <div role="progressbar" aria-label={t("Avanzamento")} aria-valuemin={1} aria-valuemax={DOMANDE.length} aria-valuenow={passo + 1} className="mt-2 h-1 overflow-hidden rounded-full bg-muted"><div className="h-full bg-orange-500 transition-[width]" style={{ width: `${((passo + 1) / DOMANDE.length) * 100}%` }} /></div>
      </div>
      <div className="space-y-4 px-4 py-5 sm:px-6">
        <div><h2 ref={titolo} tabIndex={-1} className="text-xl font-semibold outline-none">{c.titolo}</h2><p className="mt-1 text-sm text-muted-foreground">{c.aiuto}</p></div>
        {c.corpo}
      </div>
      <div className="sticky bottom-0 flex flex-wrap items-center gap-2 rounded-b-xl border-t bg-card px-4 py-3 sm:px-6">
        <Button type="button" variant="ghost" onClick={() => { if (dalRiepilogo) { setDalRiepilogo(false); vai(DOMANDE.length - 1); } else if (passo === 0) onAnnulla(); else vai(passo - 1); }}><ArrowLeft aria-hidden="true" />{passo === 0 && !dalRiepilogo ? t("Esci") : t("Indietro")}</Button>
        <p role="status" className={cn("min-w-0 flex-1 text-right text-xs", mostraErrore ? "font-semibold text-red-700 dark:text-red-300" : "text-muted-foreground")}>{manca && mostraErrore ? t(manca) : ""}</p>
        <Button type="submit" disabled={salvo || carico}>{salvo && <Loader2 aria-hidden="true" className="animate-spin" />}{ultimo ? t("Salva la campagna") : dalRiepilogo ? t("Torna al riepilogo") : <>{t("Avanti")}<ArrowRight aria-hidden="true" /></>}</Button>
      </div>
      <SceltaFotoAzienda aperta={fotoAperte} onChiudi={() => setFotoAperte(false)} companyId={companyId} onScegli={aggiungiFoto} />
    </form>
  );
}
