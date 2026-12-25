/**
 * Come si vedrà il post (25/12/2026): ogni canale ha la sua forma. Su Facebook il testo sta sopra la foto, su Instagram
 * sotto e tagliato alla seconda riga; storie e Reel occupano tutto lo schermo. Testo e hashtag sono quelli che partono davvero.
 */
import { Bookmark, Globe2, Heart, ImageIcon, MessageCircle, MoreHorizontal, Play, Repeat2, Send, Share2, ThumbsUp } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { SocialPostMedia } from "@/lib/social/types";
import { cn } from "@/lib/utils";

/** Dove ogni canale taglia il testo e scrive «altro». Sono misure indicative: cambiano col telefono di chi guarda. */
const TAGLIO: Record<string, number> = { facebook: 470, instagram: 125, linkedin: 210, youtube: 100, tiktok: 100 };

export interface DatiAnteprima { canale: string; nome: string; quando: string; testo: string; hashtags: string[]; media: SocialPostMedia[]; formato: string; logo?: string | null }

function File({ m, className }: { m?: SocialPostMedia; className?: string }) {
  const t = useT();
  if (!m?.url) return <div className={cn("flex w-full items-center justify-center bg-muted text-xs text-muted-foreground", className)}><ImageIcon aria-hidden="true" className="mr-1.5 h-4 w-4" />{t("Qui va la foto")}</div>;
  return m.type === "video"
    ? <div className={cn("relative w-full bg-black", className)}><video src={m.url} muted playsInline preload="metadata" className="h-full w-full object-cover" /><Play aria-hidden="true" className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 fill-white text-white" /></div>
    : <img src={m.url} alt="" className={cn("w-full object-cover", className)} />;
}

function Avatar({ nome, logo, tondo = true }: { nome: string; logo?: string | null; tondo?: boolean }) {
  return logo ? <img src={logo} alt="" className={cn("h-8 w-8 shrink-0 border bg-white object-contain", tondo ? "rounded-full" : "rounded-sm")} />
    : <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center bg-blue-900 text-xs font-bold uppercase text-white", tondo ? "rounded-full" : "rounded-sm")}>{nome.trim().charAt(0) || "A"}</span>;
}

export function AnteprimaPost({ canale, nome, quando, testo, hashtags, media, formato, logo }: DatiAnteprima) {
  const t = useT();
  const intero = [testo.trim(), hashtags.join(" ")].filter(Boolean).join("\n\n");
  const taglio = TAGLIO[canale] ?? 200;
  const corto = intero.length > taglio;
  const scritta = intero
    ? <>{corto ? intero.slice(0, taglio).trimEnd() : intero}{corto && <span className="text-muted-foreground">… {t("altro")}</span>}</>
    : <span className="text-muted-foreground">{t("Qui va il testo")}</span>;
  const scorre = media.length > 1 && <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">1/{media.length}</span>;

  if (formato === "story" || formato === "reel" || canale === "tiktok") return (
    <div className="relative mx-auto aspect-[9/16] w-full max-w-[15rem] overflow-hidden rounded-xl bg-slate-900 text-white">
      {media[0]?.url ? <File m={media[0]} className="absolute inset-0 h-full" /> : <p className="absolute inset-0 flex items-center justify-center text-xs text-white/70">{formato === "story" ? t("Qui va la foto o il video") : t("Qui va il video")}</p>}
      <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/60 to-transparent p-3 text-xs font-semibold"><Avatar nome={nome} logo={logo} /><span className="truncate">{nome}</span></div>
      {/* Nelle storie il testo non viene scritto sulla foto: si dice, così nessuno ci conta. */}
      {formato === "story" ? !!intero && <p className="absolute inset-x-0 bottom-0 bg-black/60 p-2 text-xs">{t("Il testo non compare nelle storie: scrivilo sulla foto.")}</p>
        : <p className="absolute inset-x-0 bottom-0 line-clamp-3 whitespace-pre-line break-words bg-gradient-to-t from-black/70 to-transparent p-3 pt-8 text-xs">{scritta}</p>}
    </div>
  );

  if (canale === "instagram") return (
    <div className="overflow-hidden rounded-lg border bg-card text-[13px]">
      <div className="flex items-center gap-2 px-3 py-2"><Avatar nome={nome} logo={logo} /><span className="min-w-0 flex-1 truncate font-semibold">{nome}</span><MoreHorizontal aria-hidden="true" className="h-4 w-4" /></div>
      <div className="relative"><File m={media[0]} className="aspect-[4/5]" />{scorre}</div>
      <div aria-hidden="true" className="flex items-center gap-3 px-3 pt-2.5"><Heart className="h-5 w-5" /><MessageCircle className="h-5 w-5" /><Send className="h-5 w-5" /><Bookmark className="ml-auto h-5 w-5" /></div>
      <p className="whitespace-pre-line break-words px-3 pt-1.5 leading-5"><span className="font-semibold">{nome}</span> {scritta}</p>
      <p className="px-3 pb-3 pt-1 text-xs text-muted-foreground">{quando}</p>
    </div>
  );

  if (canale === "youtube") return (
    <div className="overflow-hidden rounded-lg border bg-card text-[13px]">
      <File m={media[0]} className="aspect-video" />
      <div className="flex gap-2 p-3"><Avatar nome={nome} logo={logo} /><div className="min-w-0"><p className="break-words font-semibold leading-5">{scritta}</p><p className="text-xs text-muted-foreground">{nome} · {quando}</p></div></div>
    </div>
  );

  const linkedin = canale === "linkedin";
  return (
    <div className="overflow-hidden rounded-lg border bg-card text-[13px]">
      <div className="flex items-center gap-2 px-3 pb-2 pt-3">
        <Avatar nome={nome} logo={logo} tondo={!linkedin} />
        <div className="min-w-0 flex-1"><p className="truncate font-semibold leading-4">{nome}</p><p className="flex items-center gap-1 text-xs text-muted-foreground">{quando} · <Globe2 aria-hidden="true" className="h-3 w-3" /></p></div>
        <MoreHorizontal aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
      </div>
      <p className="whitespace-pre-line break-words px-3 pb-2.5 leading-5">{scritta}</p>
      {/* Su Facebook la foto non è obbligatoria: senza, il post è solo testo. */}
      {media.length > 0 && <div className="relative"><File m={media[0]} className="aspect-[4/5] max-h-80" />{scorre}</div>}
      <div aria-hidden="true" className="flex justify-around border-t px-2 py-2 text-xs font-medium text-muted-foreground">
        <span className="flex items-center gap-1"><ThumbsUp className="h-4 w-4" />{linkedin ? t("Consiglia") : t("Mi piace")}</span>
        <span className="flex items-center gap-1"><MessageCircle className="h-4 w-4" />{t("Commenta")}</span>
        {linkedin ? <span className="flex items-center gap-1"><Repeat2 className="h-4 w-4" />{t("Diffondi")}</span> : <span className="flex items-center gap-1"><Share2 className="h-4 w-4" />{t("Condividi")}</span>}
      </div>
    </div>
  );
}
