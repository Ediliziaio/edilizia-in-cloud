import { arruolaPagine } from "@/components/admin/outreach/enrollPages";
/**
 * CrmMapTab — tab "Mappa" della dashboard commerciale CRM (Leaflet puro:
 * react-leaflet@5 crasha su React 18).
 *
 * Quattro livelli, uno alla volta:
 *  • Trattative aperte, Lead arrivati, Clienti: pochi nomi, caricati interi
 *    (useCrmMappaLivelli). Filtri, ricerca ed elenco valgono a ogni zoom.
 *  • Rubrica: 96.000 nomi di liste. Il database li raggruppa per riquadro
 *    (useCrmMapViewport); sotto POINT_THRESHOLD arrivano i singoli nomi.
 * Prima era tutto insieme, e i pochi che contano sparivano sotto la rubrica.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.heat";
import { useNavigate } from "react-router-dom";
import {
  useCrmMapCells, useCrmMapPointsBbox, useCrmRegionStats, precFromZoom, type BBox,
} from "@/hooks/useCrmMapViewport";
import { COLORI, useCrmMappaLivello, type Livello, type PuntoMappa, type SenzaZona } from "@/hooks/useCrmMappaLivelli";
import { REGION_CENTROIDS, resolveCoord } from "@/lib/crm/provinceCentroids";
import { nomeProvincia, nomeRegione, trovaProvincia } from "@/lib/crm/provinceItalia";
import { diametroBolla, raggruppa } from "@/lib/crm/mappaCrm";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Loader2, Search, AlertTriangle, RefreshCw, Filter, Download, X, Crosshair, Flame, Eraser, Target, Send, Navigation, Maximize, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { messaggioErrore } from "@/lib/messaggioErrore";

// leaflet.heat non ha i tipi ufficiali → wrapper tipizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const heatLayer = (L as any).heatLayer as (latlngs: Array<[number, number, number]>, opts?: Record<string, unknown>) => L.Layer;

/** Sotto questa soglia di punti nel riquadro → pin dettagliati; sopra → cluster. */
const POINT_THRESHOLD = 800;

/** Distanza minima in pixel fra due bolle: più del diametro massimo, così non si coprono. */
const DISTANZA_BOLLE = 52;
/** Da qui in poi ogni nome ha il suo segno, anche se vicino a un altro. */
const ZOOM_SINGOLI = 13;
const ITALIA: L.LatLngBoundsLiteral = [[36.4, 6.6], [47.1, 18.6]];
const VOCI_ELENCO = 100;

const LIVELLI: Array<{ v: Livello; nome: string; legenda: Array<[string, string]> }> = [
  { v: "trattative", nome: "Trattative aperte", legenda: [[COLORI.arancio, "azione scaduta"], [COLORI.blu, "in corso"]] },
  { v: "lead", nome: "Lead arrivati", legenda: [[COLORI.arancio, "ultimi 30 giorni"], [COLORI.blu, "prima"]] },
  { v: "clienti", nome: "Clienti e prove", legenda: [[COLORI.verde, "attive"], [COLORI.ambra, "in prova"], [COLORI.blu, "gratuite"], [COLORI.grigio, "scadute o sospese"]] },
  { v: "rubrica", nome: "Rubrica", legenda: [[COLORI.grigio, "nomi delle liste"]] },
];

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
// Mappa i tipi attività reali (eventi CRM) → icona + etichetta leggibile.
// L'ordine conta: pattern più specifici prima.
const ACT_META: Array<[RegExp, string, string]> = [
  [/opportunity/, "🎯", "Opportunità"],
  [/stage/, "🔀", "Cambio fase"],
  [/site_lead|lead_submitted/, "🌐", "Lead dal sito"],
  [/assigned/, "🙋", "Assegnazione"],
  [/note|nota/, "📝", "Nota"],
  [/whatsapp/, "💬", "WhatsApp"],
  [/call|chiamata|phone/, "📞", "Chiamata"],
  [/message|email|sent/, "✉️", "Messaggio"],
  [/created|contact/, "👤", "Contatto"],
  [/updated|modif/, "✏️", "Modifica"],
];
function actMeta(t: string): { ic: string; lab: string } {
  const k = t.toLowerCase();
  for (const [re, ic, lab] of ACT_META) if (re.test(k)) return { ic, lab };
  return { ic: "•", lab: t };
}
function pesoTier(num: number | null): number {
  if (num == null) return 0;
  if (num >= 5_000_000) return 4;
  if (num >= 1_000_000) return 3;
  if (num >= 500_000) return 2;
  if (num >= 100_000) return 1;
  return 0;
}
function fmtEuro(num: number | null): string | null {
  if (num == null) return null;
  if (num >= 1_000_000) return `${(num / 1_000_000).toLocaleString("it-IT", { maximumFractionDigits: 1 })} Mln €`;
  if (num >= 1_000) return `${Math.round(num / 1_000)}k €`;
  return `${Math.round(num)} €`;
}
function waLink(phone: string): string {
  let d = phone.replace(/\D/g, "");
  if (d.length >= 9 && d.length <= 10 && d.startsWith("3")) d = "39" + d;
  return `https://wa.me/${d}`;
}
function fmtN(n: number): string {
  return n >= 1000 ? `${(n / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 })}k` : String(n);
}

function popupHtml(p: PuntoMappa): string {
  const righe: string[] = [];
  const riga = (label: string, value: string) =>
    `<div style="margin-top:3px"><span style="color:#64748b">${label}:</span> <span style="color:#1e293b">${value}</span></div>`;
  if (p.nota) righe.push(`<div style="margin-top:3px;color:${p.urgente ? COLORI.arancio : "#1e293b"};font-weight:${p.urgente ? 600 : 400}">${escapeHtml(p.nota)}</div>`);
  if (p.categoria) righe.push(riga("Categoria", escapeHtml(p.categoria)));
  const fatt = fmtEuro(p.fatturato);
  if (fatt) righe.push(riga("Fatturato", escapeHtml(fatt)));
  const luogo = [p.citta, p.provincia ? nomeProvincia(p.provincia) : null].filter((x, i, a): x is string => !!x && a.findIndex((y) => y?.toLowerCase() === x.toLowerCase()) === i);
  if (luogo.length) righe.push(riga("Zona", luogo.map(escapeHtml).join(" · ")));
  if ((p.indirizzo ?? "").trim().length > 3) righe.push(riga("Indirizzo", escapeHtml(p.indirizzo!)));
  const acts = Object.entries(p.attivita || {}).filter(([, n]) => Number(n) > 0);
  if (acts.length) {
    const chips = acts.sort((a, b) => Number(b[1]) - Number(a[1]))
      .map(([t, n]) => { const m = actMeta(t); return `<span title="${escapeHtml(m.lab)}">${m.ic} ${Number(n)}</span>`; }).join(" · ");
    righe.push(riga("Attività", chips));
  }
  const btn = (href: string, label: string, blank = false) =>
    `<a href="${href}"${blank ? ' target="_blank" rel="noopener"' : ""} style="font-size:12px;font-weight:600;padding:4px 9px;border-radius:6px;background:#f1f5f9;color:#334155;text-decoration:none">${label}</a>`;
  const azioni: string[] = [];
  if (p.telefono) azioni.push(btn(`tel:${escapeHtml(p.telefono)}`, "Chiama"));
  if (p.telefono) azioni.push(btn(waLink(p.telefono), "WhatsApp", true));
  if (p.email) azioni.push(btn(`mailto:${escapeHtml(p.email)}`, "Email"));
  const apri = p.href
    ? `<button data-crm-apri="${escapeHtml(p.href)}" style="margin-top:8px;width:100%;cursor:pointer;font-size:12px;font-weight:600;padding:6px 8px;border-radius:6px;background:#173b67;color:#fff;border:none">${p.id.startsWith("opp-") ? "Apri trattativa" : "Apri scheda"}</button>`
    : "";
  const segna = p.id.startsWith("mkt-")
    ? `<button data-crm-client="${escapeHtml(p.id)}" style="margin-top:5px;width:100%;cursor:pointer;font-size:12px;padding:5px 8px;border-radius:6px;background:#fff;color:#166534;border:1px solid #86efac">Segna come cliente</button>`
    : "";
  return `
    <div style="min-width:210px;max-width:280px;font-size:12.5px;line-height:1.4">
      <div style="font-weight:600;font-size:13.5px;padding-right:12px">${escapeHtml(p.nome)}</div>
      ${p.stato ? `<div style="margin-top:2px;color:${p.colore};font-weight:600">${escapeHtml(cap(p.stato))}</div>` : ""}
      ${righe.join("")}
      ${azioni.length ? `<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:5px">${azioni.join("")}</div>` : ""}
      ${apri}${segna}
      ${!p.precise ? `<div style="margin-top:6px;color:#b45309;font-size:11px">Posizione indicativa: si conosce solo la provincia</div>` : ""}
    </div>`;
}

function csvCell(v: unknown): string {
  const s = (v ?? "").toString();
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const FATT_OPTS = [
  { v: "0", label: "Qualsiasi fatturato" }, { v: "1", label: "≥ 100k €" },
  { v: "2", label: "≥ 500k €" }, { v: "3", label: "≥ 1 Mln €" }, { v: "4", label: "≥ 5 Mln €" },
];

export function CrmMapTab({ companyId }: { companyId: string }) {
  const navigate = useNavigate();
  const [livello, setLivello] = useState<Livello>("trattative");
  const [pannello, setPannello] = useState<"zone" | "elenco" | "senza">("zone");
  const [provincia, setProvincia] = useState("tutte");
  const [categoria, setCategoria] = useState("tutte");
  const [temperatura, setTemperatura] = useState("tutte");
  const [stato, setStato] = useState("tutti");
  const [regione, setRegione] = useState("tutte");
  const [fattMin, setFattMin] = useState("0");
  const [soloEmail, setSoloEmail] = useState(false);
  const [soloContattabili, setSoloContattabili] = useState(false);
  const [soloEsatti, setSoloEsatti] = useState(false);
  const [search, setSearch] = useState("");
  const [showAdv, setShowAdv] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [heatMode, setHeatMode] = useState(false);
  const [viewport, setViewport] = useState<{ bbox: BBox | null; zoom: number }>({ bbox: null, zoom: 6 });

  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const renderRef = useRef<L.LayerGroup | null>(null);
  const heatRef = useRef<L.Layer | null>(null);

  const prec = precFromZoom(viewport.zoom);
  const inRubrica = livello === "rubrica";
  const cellsQ = useCrmMapCells(companyId, viewport.bbox, prec, inRubrica);
  // «n_prospect»: la funzione conta nello stesso mucchio anche le aziende iscritte, che qui hanno il loro livello.
  const cells = useMemo(() => (inRubrica ? cellsQ.data ?? [] : []).filter((c) => Number(c.n_prospect) > 0), [cellsQ.data, inRubrica]);
  const totalInView = useMemo(() => cells.reduce((s, c) => s + Number(c.n_prospect), 0), [cells]);
  const rubricaSingoli = inRubrica && totalInView > 0 && totalInView <= POINT_THRESHOLD;
  const pointsQ = useCrmMapPointsBbox(companyId, viewport.bbox, rubricaSingoli);

  const trattativeQ = useCrmMappaLivello(companyId, "trattative");
  const leadQ = useCrmMappaLivello(companyId, "lead");
  const clientiQ = useCrmMappaLivello(companyId, "clienti");
  const livelloQ = { trattative: trattativeQ, lead: leadQ, clienti: clientiQ, rubrica: null }[livello];
  const datiLivello = livelloQ?.data;

  /** Ci sono nomi singoli da filtrare, elencare e selezionare (non solo bolle contate dal database). */
  const pointMode = !inRubrica || rubricaSingoli;
  const points = useMemo<PuntoMappa[]>(() => {
    if (!inRubrica) return datiLivello?.punti ?? [];
    if (!rubricaSingoli) return [];
    return (pointsQ.data ?? []).filter((p) => p.tipo === "prospect").map((p): PuntoMappa => {
      // Senza indirizzo il server li mette tutti sullo stesso punto, il capoluogo: si sparpagliano un poco.
      const pos = p.precise ? null : resolveCoord(p.id, null, null, trovaProvincia(p.provincia, p.citta)?.sigla, p.regione);
      return {
        ...p, ...(pos ? { lat: pos.lat, lng: pos.lng } : {}), regione: p.regione ? nomeRegione(p.regione) : null,
        contactId: p.id.slice(4), colore: COLORI.grigio, href: `/admin/marketing/contatti/${p.id.slice(4)}`, nota: null, urgente: false,
      };
    });
  }, [inRubrica, datiLivello, rubricaSingoli, pointsQ.data]);
  const senzaZona = useMemo<SenzaZona[]>(() => (inRubrica ? [] : datiLivello?.senzaZona ?? []), [inRubrica, datiLivello]);

  const regionQ = useCrmRegionStats(companyId);
  const rubricaPerRegione = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of regionQ.data ?? []) if (Number(r.n_prospect)) m.set(nomeRegione(r.regione), (m.get(nomeRegione(r.regione)) ?? 0) + Number(r.n_prospect));
    return m;
  }, [regionQ.data]);
  const rubricaTotale = useMemo(() => [...rubricaPerRegione.values()].reduce((s, n) => s + n, 0), [rubricaPerRegione]);
  const rubricaSenza = rubricaPerRegione.get("Sconosciuta") ?? 0;

  const quanti = (l: Livello): number | null => {
    if (l === "rubrica") return regionQ.data ? rubricaTotale : null;
    const d = { trattative: trattativeQ, lead: leadQ, clienti: clientiQ }[l].data;
    return d ? d.punti.length + d.senzaZona.length : null;
  };

  const tuttaItalia = () => mapRef.current?.fitBounds(ITALIA, { animate: false });
  const flyToRegion = (nome: string) => {
    const c = REGION_CENTROIDS[nome.toLowerCase()];
    if (c && mapRef.current) mapRef.current.setView(c, 8, { animate: false });
  };
  /** Porta la mappa su un nome dell'elenco e ne apre il riquadro. */
  const mostra = (p: PuntoMappa) => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([p.lat, p.lng], Math.max(map.getZoom(), 11), { animate: false });
    L.popup({ maxWidth: 300 }).setLatLng([p.lat, p.lng]).setContent(popupHtml(p)).openOn(map);
  };

  const isLoading = inRubrica ? cellsQ.isLoading || (rubricaSingoli && pointsQ.isLoading) : !!livelloQ?.isLoading;
  const isError = inRubrica ? cellsQ.isError || pointsQ.isError : !!livelloQ?.isError;
  const isFetching = inRubrica ? cellsQ.isFetching || pointsQ.isFetching : !!livelloQ?.isFetching;

  const { province, categorie, temperature, stati, regioni } = useMemo(() => {
    const u = (sel: (p: PuntoMappa) => string | null) => {
      const s = new Set<string>();
      points.forEach((p) => { const v = sel(p); if (v) s.add(v); });
      return Array.from(s).sort();
    };
    return {
      province: u((p) => p.provincia), categorie: u((p) => p.categoria),
      temperature: u((p) => p.temperatura), stati: u((p) => p.stato), regioni: u((p) => p.regione),
    };
  }, [points]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minTier = Number(fattMin);
    return points.filter((p) => {
      if (provincia !== "tutte" && p.provincia !== provincia) return false;
      if (categoria !== "tutte" && p.categoria !== categoria) return false;
      if (temperatura !== "tutte" && p.temperatura !== temperatura) return false;
      if (stato !== "tutti" && p.stato !== stato) return false;
      if (regione !== "tutte" && p.regione !== regione) return false;
      if (minTier > 0 && pesoTier(p.fatturato) < minTier) return false;
      if (soloEmail && !p.email) return false;
      if (soloContattabili && !p.email && !p.telefono) return false;
      if (soloEsatti && !p.precise) return false;
      if (q && !`${p.nome} ${p.categoria ?? ""} ${p.citta ?? ""} ${p.provincia ? nomeProvincia(p.provincia) : ""} ${p.email ?? ""} ${p.telefono ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [points, provincia, categoria, temperatura, stato, regione, fattMin, soloEmail, soloContattabili, soloEsatti, search]);

  const inVista = useMemo(() => {
    const b = viewport.bbox;
    return filtered
      .filter((p) => !b || (p.lat >= b.minLat && p.lat <= b.maxLat && p.lng >= b.minLng && p.lng <= b.maxLng))
      .sort((a, z) => Number(z.urgente) - Number(a.urgente) || a.nome.localeCompare(z.nome, "it"));
  }, [filtered, viewport.bbox]);
  const perRegione = useMemo(() => {
    const m = new Map<string, number>();
    if (inRubrica) rubricaPerRegione.forEach((n, r) => { if (r !== "Sconosciuta") m.set(r, n); });
    else for (const p of filtered) if (p.regione) m.set(p.regione, (m.get(p.regione) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [inRubrica, rubricaPerRegione, filtered]);

  // Nella rubrica la ricerca interroga il database: 96.000 nomi non stanno nel browser.
  const [cercato, setCercato] = useState("");
  useEffect(() => { const t = setTimeout(() => setCercato(search.trim()), 400); return () => clearTimeout(t); }, [search]);
  const chiave = cercato.replace(/[%,()"\\*]/g, " ").trim();
  const cercaQ = useQuery({
    queryKey: ["crm-map-cerca", companyId, chiave],
    enabled: inRubrica && !rubricaSingoli && chiave.length >= 3,
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<PuntoMappa[]> => {
      const { data, error } = await supabase.from("marketing_contacts")
        .select("id,company_name,first_name,last_name,email,phone,city,province,region,address,lat,lng,fatturato,ai_score_tier")
        .eq("company_id", companyId).is("deleted_at", null).ilike("company_name", `%${chiave}%`).limit(30);
      if (error) throw error;
      return (data ?? []).flatMap((c): PuntoMappa[] => {
        const prov = trovaProvincia(c.province, c.city);
        const pos = resolveCoord(`mkt-${c.id}`, c.lat, c.lng, prov?.sigla, c.region);
        if (!pos) return [];
        return [{
          id: `mkt-${c.id}`, contactId: c.id, tipo: "prospect" as const, nome: c.company_name || "Contatto", categoria: null, stato: null,
          temperatura: c.ai_score_tier, fatturato: c.fatturato, email: c.email, telefono: c.phone, citta: c.city, provincia: prov?.sigla ?? null,
          regione: prov?.regione ?? null, indirizzo: c.address, ...pos, attivita: {}, colore: COLORI.grigio,
          href: `/admin/marketing/contatti/${c.id}`, nota: null, urgente: false,
        }];
      });
    },
  });
  const cercaNelDatabase = inRubrica && !rubricaSingoli && chiave.length >= 3;
  const elenco = cercaNelDatabase ? cercaQ.data ?? [] : inVista;

  const cambiaLivello = (l: Livello) => {
    setLivello(l); setSelectedIds(new Set()); setSelectMode(false); setSearch(""); resetFilters();
    if (pannello === "senza") setPannello("zone");
    mapRef.current?.closePopup();
  };

  const filteredRef = useRef(filtered);
  useEffect(() => { filteredRef.current = filtered; }, [filtered]);

  // Init mappa (una volta): canvas renderer + layer base + selettore.
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const street = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19 });
// CARTO ora stampa «API KEY REQUIRED» sulle tessere: lo sfondo chiaro è OpenStreetMap schiarito.
    const light = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19, className: "saturate-50 opacity-60" });
    const satellite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { attribution: "Tiles &copy; Esri", maxZoom: 19 });
    const map = L.map(mapElRef.current, { scrollWheelZoom: true, layers: [light], preferCanvas: true, minZoom: 5, zoomSnap: 0.5, maxBounds: [[33, 1], [50, 24]], maxBoundsViscosity: 0.8 });
    map.fitBounds(ITALIA);
    L.control.layers({ Chiara: light, Stradale: street, Satellite: satellite }, {}, { position: "topright" }).addTo(map);
    renderRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const readViewport = () => {
      const b = map.getBounds();
      setViewport({
        bbox: { minLat: b.getSouth(), minLng: b.getWest(), maxLat: b.getNorth(), maxLng: b.getEast() },
        zoom: map.getZoom(),
      });
    };
    let t: ReturnType<typeof setTimeout>;
    const onMoveEnd = () => { clearTimeout(t); t = setTimeout(readViewport, 300); };
    map.on("moveend", onMoveEnd);
    const t0 = setTimeout(() => { map.invalidateSize(); map.fitBounds(ITALIA, { animate: false }); readViewport(); }, 80);
    const misura = new ResizeObserver(() => { map.invalidateSize(); onMoveEnd(); });
    misura.observe(mapElRef.current);
    return () => {
      clearTimeout(t); clearTimeout(t0); misura.disconnect(); map.off("moveend", onMoveEnd);
      map.remove(); mapRef.current = null; renderRef.current = null; heatRef.current = null;
    };
  }, []);

  // Rendering: heatmap | pin dettagliati (pointMode) | cluster-bolle (server cells).
  useEffect(() => {
    const map = mapRef.current;
    const layer = renderRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (heatRef.current) { map.removeLayer(heatRef.current); heatRef.current = null; }

    if (heatMode) {
      const heatData: Array<[number, number, number]> = pointMode
        ? filtered.map((p) => [p.lat, p.lng, 0.4])
        : cells.map((c) => [c.clat, c.clng, Math.min(1, 0.25 + Math.log10(Number(c.n_prospect) + 1) * 0.2)]);
      heatRef.current = heatLayer(heatData, { radius: 26, blur: 18, maxZoom: 12, minOpacity: 0.35 }).addTo(map);
      return;
    }

    const zoom = map.getZoom();
    const px = (lat: number, lng: number) => map.project([lat, lng], zoom);
    const bolla = (lat: number, lng: number, n: number, colore: string, titolo: string, click: () => void, scadute = 0) => {
      const d = diametroBolla(n);
      const icon = L.divIcon({
        html: `<div style="width:${d}px;height:${d}px;border-radius:9999px;background:${colore};opacity:.92;border:2px solid #fff;box-shadow:0 1px 4px rgba(15,23,42,.35);color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;font-size:${n > 999 ? 11 : 12}px">${fmtN(n)}</div>${scadute ? `<span style="position:absolute;top:-5px;right:-5px;min-width:17px;height:17px;padding:0 4px;border-radius:9999px;background:${COLORI.arancio};border:1.5px solid #fff;color:#fff;font-size:10px;font-weight:700;line-height:14px;text-align:center">${scadute}</span>` : ""}`,
        className: "", iconSize: [d, d],
      });
      L.marker([lat, lng], { icon, title: titolo, alt: titolo }).on("click", click).addTo(layer);
    };

    if (pointMode) {
      const segno = (p: PuntoMappa) => {
        L.circleMarker([p.lat, p.lng], {
          radius: 7 + pesoTier(p.fatturato), weight: 2, color: p.precise ? "#ffffff" : p.colore,
          fillColor: p.colore, fillOpacity: p.precise ? 0.95 : 0.35,
        }).bindTooltip(escapeHtml(p.nome), { direction: "top", offset: [0, -6] }).bindPopup(() => popupHtml(p), { maxWidth: 300, minWidth: 210 }).addTo(layer);
      };
      if (zoom >= ZOOM_SINGOLI) { filtered.forEach(segno); return; }
      for (const g of raggruppa(filtered.map((p) => ({ ...px(p.lat, p.lng), n: 1, p })), DISTANZA_BOLLE * 0.8)) {
        if (g.membri.length === 1) { segno(g.seme.p); continue; }
        const urgenti = g.membri.filter((m) => m.p.urgente).length;
        const scadute = livello === "trattative" ? urgenti : 0;
        const conta = new Map<string, number>();
        for (const m of g.membri) conta.set(m.p.colore, (conta.get(m.p.colore) ?? 0) + 1);
        const colore = [...conta.entries()].sort((a, b) => b[1] - a[1])[0][0];
        bolla(g.seme.p.lat, g.seme.p.lng, g.n, colore, `${g.n} nomi${scadute ? `, ${scadute} con azione scaduta` : ""}: clicca per avvicinarti`, () =>
          map.fitBounds(L.latLngBounds(g.membri.map((m) => [m.p.lat, m.p.lng] as [number, number])).pad(0.2), { maxZoom: Math.max(ZOOM_SINGOLI, zoom + 1) }), scadute);
      }
      return;
    }

    // Rubrica: celle contate dal database, unite finché non si coprono.
    for (const g of raggruppa(cells.map((c) => ({ ...px(c.clat, c.clng), n: Number(c.n_prospect), c })), DISTANZA_BOLLE)) {
      bolla(g.seme.c.clat, g.seme.c.clng, g.n, COLORI.grigio, `${g.n.toLocaleString("it-IT", { useGrouping: "always" })} nomi: clicca per avvicinarti`, () =>
        map.setView([g.seme.c.clat, g.seme.c.clng], Math.min(zoom + 2, 16)));
    }
  }, [cells, filtered, pointMode, heatMode, livello, viewport.zoom]);

  // Selezione ad area (solo in point mode: seleziona i pin dentro il rettangolo).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectMode) return;
    map.dragging.disable();
    map.getContainer().style.cursor = "crosshair";
    const draw: { start: L.LatLng | null; rect: L.Rectangle | null } = { start: null, rect: null };
    const onDown = (e: L.LeafletMouseEvent) => {
      draw.start = e.latlng;
      if (draw.rect) draw.rect.remove();
      draw.rect = L.rectangle(L.latLngBounds(e.latlng, e.latlng), { color: "#f97316", weight: 1, fillOpacity: 0.1 }).addTo(map);
    };
    const onMove = (e: L.LeafletMouseEvent) => { if (draw.start && draw.rect) draw.rect.setBounds(L.latLngBounds(draw.start, e.latlng)); };
    const onUp = () => {
      if (!draw.start || !draw.rect) return;
      const b = draw.rect.getBounds();
      const sel = new Set<string>();
      for (const p of filteredRef.current) if (b.contains(L.latLng(p.lat, p.lng))) sel.add(p.id);
      setSelectedIds(sel);
      draw.start = null;
    };
    map.on("mousedown", onDown); map.on("mousemove", onMove); map.on("mouseup", onUp);
    return () => {
      map.off("mousedown", onDown); map.off("mousemove", onMove); map.off("mouseup", onUp);
      if (draw.rect) draw.rect.remove();
      map.dragging.enable(); map.getContainer().style.cursor = "";
    };
  }, [selectMode]);

  const selectedPoints = useMemo(() => filtered.filter((p) => selectedIds.has(p.id)), [filtered, selectedIds]);
  const exportCsv = () => {
    const header = ["Tipo", "Nome", "Categoria", "Stato", "Temperatura", "Fatturato", "Città", "Provincia", "Regione", "Indirizzo", "Email", "Telefono"];
    const body = selectedPoints.map((p) =>
      [p.tipo, p.nome, p.categoria, p.stato, p.temperatura, fmtEuro(p.fatturato), p.citta, p.provincia, p.regione, p.indirizzo, p.email, p.telefono].map(csvCell).join(";"));
    const url = URL.createObjectURL(new Blob(["﻿" + [header.join(";"), ...body].join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `mappa-${livello}-${selectedPoints.length}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  const selCls = (v: string) => (v && v !== "tutte" && v !== "tutti" && v !== "0" ? "border-orange-300 bg-orange-50" : "");
  const activeAdv = [
    provincia !== "tutte", regione !== "tutte", categoria !== "tutte",
    temperatura !== "tutte", stato !== "tutti", fattMin !== "0", soloEmail, soloContattabili, soloEsatti,
  ].filter(Boolean).length;
  const resetFilters = () => {
    setProvincia("tutte"); setRegione("tutte"); setCategoria("tutte");
    setTemperatura("tutte"); setStato("tutti"); setFattMin("0");
    setSoloEmail(false); setSoloContattabili(false); setSoloEsatti(false);
  };

  // ── Azioni outreach dalla selezione ────────────────────────────────────
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [sequenceId, setSequenceId] = useState("");
  // I clienti sono già acquisiti, e chi ha una trattativa aperta non se ne vede creare una seconda.
  const selContatti = livello === "clienti" ? [] : [...new Map(selectedPoints.filter((p) => p.contactId).map((p) => [p.contactId!, p])).values()];
  const selProspectIds = selContatti.map((p) => p.contactId!);
  const conTrattativa = useMemo(() => new Set((trattativeQ.data?.punti ?? []).map((p) => p.contactId)), [trattativeQ.data]);
  const senzaTrattativa = selContatti.filter((p) => !conTrattativa.has(p.contactId));
  const [oppOpen, setOppOpen] = useState(false);
  const [pipelineId, setPipelineId] = useState("");

  const pipelineQ = useQuery({
    queryKey: ["crm-map-pipeline", companyId],
    enabled: !!companyId,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_pipelines")
        .select("id, name, marketing_pipeline_stages(id, name, position)")
        .eq("company_id", companyId).order("position");
      if (error) throw error;
      return ((data ?? []) as unknown as Array<{ id: string; name: string | null; marketing_pipeline_stages: Array<{ id: string; name: string | null; position: number }> }>)
        .map((p) => {
          const primo = [...(p.marketing_pipeline_stages ?? [])].sort((a, b) => a.position - b.position)[0];
          return { id: p.id, nome: p.name ?? "—", stageId: primo?.id ?? null, stadio: primo?.name ?? "" };
        })
        .filter((p) => p.stageId);
    },
  });

  const seqsQ = useQuery({
    queryKey: ["crm-map-seqs", companyId],
    enabled: !!companyId && enrollOpen,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("outreach_sequences").select("*").eq("company_id", companyId);
      if (error) throw error;
      return (data ?? []) as unknown as Array<{ id: string; name?: string; nome?: string }>;
    },
  });

  const queryClient = useQueryClient();
  // Invalida (→ refetch) tutte le query della mappa: cells, points, region-stats.
  const refreshMap = useCallback(() => {
    queryClient.invalidateQueries({
      predicate: (q) => typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith("crm-map-"),
    });
  }, [queryClient]);

  const createOpp = useMutation({
    mutationFn: async () => {
      const pl = pipelineQ.data?.find((p) => p.id === pipelineId);
      if (!pl?.stageId) throw new Error("Scegli la pipeline");
      if (!trattativeQ.data) throw new Error("Non riesco a controllare chi ha già una trattativa aperta");
      // Il valore resta vuoto: prima ci finiva il fatturato dell'azienda, che non è il valore della trattativa.
      const rows = senzaTrattativa.map((p) => ({
        contact_id: p.contactId!, company_id: companyId, pipeline_id: pl.id, stage_id: pl.stageId,
        name: p.nome, status: "open", source: "mappa",
      }));
      if (!rows.length) throw new Error("Chi hai selezionato ha già una trattativa aperta");
      const { error } = await supabase.from("marketing_opportunities").insert(rows as never);
      if (error) throw error;
      return rows.length;
    },
    onSuccess: (n) => { toast.success(n === 1 ? "Trattativa creata" : `${n} trattative create`); setOppOpen(false); setSelectedIds(new Set()); refreshMap(); },
    onError: (e: unknown) => toast.error(messaggioErrore(e)),
  });

  const enroll = useMutation({
    mutationFn: async () => {
      if (!sequenceId) throw new Error("Scegli una sequenza");
      if (!selProspectIds.length) throw new Error("Nessun prospect selezionato");
      return arruolaPagine({ sequence_id: sequenceId, contact_ids: selProspectIds }, { quanti: selProspectIds.length });
    },
    onSuccess: (report) => {
      toast.success(`${report.enrolled} contatti iscritti alla sequenza`, {
        description: report.altri ? "Ci sono ancora contatti da esaminare. Ripeti l'iscrizione." : undefined,
      });
      if (!report.altri) { setEnrollOpen(false); setSelectedIds(new Set()); }
    },
    onError: (e: unknown) => toast.error(messaggioErrore(e)),
  });

  // Geocodifica stradale precisa: sposta i pin dal centroide provincia alla via reale.
  const geocodeBatch = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("crm-geocode-batch", {
        body: { target: "both", limit: 40 },
      });
      if (error) throw error;
      return (data ?? {}) as { geocoded?: number; processed?: number; remaining?: number };
    },
    onSuccess: (r) => {
      const g = r?.geocoded ?? 0;
      const rem = r?.remaining ?? 0;
      if (g > 0) toast.success(`${g} indirizzi geocodificati${rem ? ` · ${rem} ancora da fare (premi di nuovo)` : " · completato"}`);
      else if (rem > 0) toast.warning(`Nessun indirizzo risolto in questo blocco · ${rem} rimasti`);
      else toast.success("Tutti gli indirizzi disponibili sono già geocodificati");
      refreshMap();
    },
    onError: (e: unknown) => toast.error(messaggioErrore(e)),
  });

  // "Segna come cliente" dal popup: il nome passa tra le aziende clienti.
  const markClient = useMutation({
    mutationFn: async (contactUuid: string) => {
      const { error } = await supabase.from("marketing_contacts")
        .update({ contact_type: "cliente" }).eq("id", contactUuid).eq("company_id", companyId);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Segnata come cliente: la trovi in «Clienti e prove»"); refreshMap(); },
    onError: (e: unknown) => toast.error(messaggioErrore(e)),
  });

  // Aggiornamento in tempo reale: quando un'opportunità cambia (es. diventa "vinta"
  // → il contatto è cliente) la mappa si ri-sincronizza da sola.
  useEffect(() => {
    if (!companyId) return;
    let t: ReturnType<typeof setTimeout>;
    const bump = () => { clearTimeout(t); t = setTimeout(refreshMap, 700); };
    const ch = supabase
      .channel(`crm-map-${companyId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "marketing_opportunities", filter: `company_id=eq.${companyId}` }, bump)
      .subscribe();
    return () => { clearTimeout(t); supabase.removeChannel(ch); };
  }, [companyId, refreshMap]);

  // Bottone "Segna come cliente" dei popup (HTML Leaflet) → mutazione, via event delegation.
  useEffect(() => {
    const el = mapElRef.current;
    if (!el) return;
    const onClick = (ev: MouseEvent) => {
      const apri = (ev.target as HTMLElement | null)?.closest("[data-crm-apri]")?.getAttribute("data-crm-apri");
      if (apri) { navigate(apri); return; }
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-crm-client]");
      if (!btn) return;
      const cid = btn.getAttribute("data-crm-client") || "";
      if (cid.startsWith("mkt-")) { markClient.mutate(cid.slice(4)); mapRef.current?.closePopup(); }
    };
    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  }, [markClient, navigate]);

  const infoLivello = LIVELLI.find((l) => l.v === livello)!;
  const collocati = inRubrica ? rubricaTotale - rubricaSenza : points.length;
  const massimo = Math.max(1, ...perRegione.map(([, n]) => n));
  const nSenza = inRubrica ? rubricaSenza : senzaZona.length;
  const schedaPannello = (v: typeof pannello, nome: string, n: number | null) => (
    <button key={v} type="button" aria-pressed={pannello === v} onClick={() => setPannello(v)}
      className={"flex-1 whitespace-nowrap border-b-2 px-2 py-2 text-xs font-medium " + (pannello === v ? "border-orange-500 text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
      {nome}{n != null && <span className="ml-1 tabular-nums text-muted-foreground">{n.toLocaleString("it-IT", { useGrouping: "always" })}</span>}
    </button>
  );

  return (
    <div className="space-y-2">
      <Card>
        <CardContent className="space-y-2 p-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex max-w-full overflow-x-auto rounded-lg bg-muted p-0.5" role="group" aria-label="Cosa mostrare sulla mappa">
              {LIVELLI.map((l) => (
                <button key={l.v} type="button" aria-pressed={livello === l.v} onClick={() => cambiaLivello(l.v)}
                  className={"shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm " + (livello === l.v ? "bg-background font-semibold shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                  {l.nome} <span className="tabular-nums text-muted-foreground">{quanti(l.v)?.toLocaleString("it-IT", { useGrouping: "always" }) ?? "…"}</span>
                </button>
              ))}
            </div>
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input className="h-9 pl-8" aria-label="Cerca sulla mappa" placeholder={inRubrica && !pointMode ? "Cerca un'azienda nella rubrica…" : "Cerca nome, città, telefono…"} value={search}
                onChange={(e) => { setSearch(e.target.value); if (e.target.value.trim()) setPannello("elenco"); }} />
            </div>
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant={showAdv ? "default" : "outline"} className="h-9" onClick={() => setShowAdv((v) => !v)} aria-expanded={showAdv}>
                <Filter className="mr-1.5 h-4 w-4" aria-hidden="true" /> Filtri{activeAdv > 0 && ` · ${activeAdv}`}
              </Button>
              <Button size="sm" variant={selectMode ? "default" : "outline"} className="h-9" onClick={() => setSelectMode((v) => !v)} disabled={!pointMode} aria-pressed={selectMode}
                title={pointMode ? "Trascina un rettangolo sulla mappa" : "Avvicinati finché compaiono i singoli nomi"}>
                <Crosshair className="mr-1.5 h-4 w-4" aria-hidden="true" /> {selectMode ? "Fine" : "Seleziona"}
              </Button>
              <Button size="icon" variant={heatMode ? "default" : "outline"} className="h-9 w-9" onClick={() => setHeatMode((v) => !v)} aria-pressed={heatMode} aria-label="Mostra la densità" title="Mostra la densità">
                <Flame className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button size="icon" variant="outline" className="h-9 w-9" onClick={refreshMap} disabled={isFetching} aria-label="Aggiorna la mappa" title="Aggiorna la mappa">
                <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
              </Button>
            </div>
          </div>

          {showAdv && (
            <div className="border-t pt-2">
              {pointMode ? (
              <div className="flex flex-wrap items-center gap-2">
                <Select value={provincia} onValueChange={setProvincia}>
                  <SelectTrigger className={`h-9 w-44 ${selCls(provincia)}`}><SelectValue placeholder="Provincia" /></SelectTrigger>
                  <SelectContent><SelectItem value="tutte">Tutte le province</SelectItem>{province.map((p) => <SelectItem key={p} value={p}>{nomeProvincia(p)}</SelectItem>)}</SelectContent>
                </Select>
                <Select value={regione} onValueChange={setRegione}>
                  <SelectTrigger className={`h-9 w-44 ${selCls(regione)}`}><SelectValue placeholder="Regione" /></SelectTrigger>
                  <SelectContent><SelectItem value="tutte">Tutte le regioni</SelectItem>{regioni.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                </Select>
                <Select value={categoria} onValueChange={setCategoria}>
                  <SelectTrigger className={`h-9 w-44 ${selCls(categoria)}`}><SelectValue placeholder="Categoria" /></SelectTrigger>
                  <SelectContent><SelectItem value="tutte">Tutte le categorie</SelectItem>{categorie.map((c) => <SelectItem key={c} value={c}>{cap(c)}</SelectItem>)}</SelectContent>
                </Select>
                {temperature.length > 0 && (
                  <Select value={temperatura} onValueChange={setTemperatura}>
                    <SelectTrigger className={`h-9 w-40 ${selCls(temperatura)}`}><SelectValue placeholder="Temperatura" /></SelectTrigger>
                    <SelectContent><SelectItem value="tutte">Ogni temperatura</SelectItem>{temperature.map((t) => <SelectItem key={t} value={t}>{cap(t)}</SelectItem>)}</SelectContent>
                  </Select>
                )}
                {stati.length > 0 && (
                  <Select value={stato} onValueChange={setStato}>
                    <SelectTrigger className={`h-9 w-40 ${selCls(stato)}`}><SelectValue placeholder="Stato" /></SelectTrigger>
                    <SelectContent><SelectItem value="tutti">Ogni stato</SelectItem>{stati.map((s) => <SelectItem key={s} value={s}>{cap(s)}</SelectItem>)}</SelectContent>
                  </Select>
                )}
                <Select value={fattMin} onValueChange={setFattMin}>
                  <SelectTrigger className={`h-9 w-44 ${selCls(fattMin)}`}><SelectValue /></SelectTrigger>
                  <SelectContent>{FATT_OPTS.map((o) => <SelectItem key={o.v} value={o.v}>{o.label}</SelectItem>)}</SelectContent>
                </Select>
                <label className={`flex h-9 cursor-pointer select-none items-center gap-2 rounded-md border px-3 text-sm ${soloEmail ? "border-orange-300 bg-orange-50 text-orange-800" : "bg-background"}`}>
                  <Checkbox checked={soloEmail} onCheckedChange={(v) => setSoloEmail(v === true)} /> Solo con email
                </label>
                <label className={`flex h-9 cursor-pointer select-none items-center gap-2 rounded-md border px-3 text-sm ${soloContattabili ? "border-orange-300 bg-orange-50 text-orange-800" : "bg-background"}`}>
                  <Checkbox checked={soloContattabili} onCheckedChange={(v) => setSoloContattabili(v === true)} /> Solo contattabili
                </label>
                <label className={`flex h-9 cursor-pointer select-none items-center gap-2 rounded-md border px-3 text-sm ${soloEsatti ? "border-orange-300 bg-orange-50 text-orange-800" : "bg-background"}`} title="Mostra solo le aziende geolocalizzate all'indirizzo civico esatto">
                  <Checkbox checked={soloEsatti} onCheckedChange={(v) => setSoloEsatti(v === true)} /> Solo indirizzo esatto
                </label>
              </div>
              ) : (
                <p className="text-sm text-muted-foreground">I filtri della rubrica valgono sui singoli nomi: avvicinati finché nel riquadro ce ne sono al massimo {POINT_THRESHOLD}.</p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {activeAdv > 0 && <Button variant="ghost" size="sm" className="h-8" onClick={resetFilters}><Eraser className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Azzera i filtri</Button>}
                <Button variant="ghost" size="sm" className="h-8" onClick={() => geocodeBatch.mutate()} disabled={geocodeBatch.isPending} title="Cerca le coordinate della via per 40 indirizzi alla volta">
                  {geocodeBatch.isPending ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Navigation className="mr-1 h-3.5 w-3.5" aria-hidden="true" />} Trova le vie esatte (40 alla volta)
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {selectedIds.size > 0 && (
        <Card className="border-orange-200 bg-orange-50">
          <CardContent className="flex flex-wrap items-center gap-2 p-2">
            <span className="px-1 text-sm font-semibold text-orange-900">{selectedPoints.length === 1 ? "1 selezionata" : `${selectedPoints.length} selezionate`}</span>
            <Button size="sm" variant="outline" onClick={exportCsv}><Download className="mr-1.5 h-4 w-4" aria-hidden="true" /> CSV</Button>
            {livello !== "clienti" && livello !== "trattative" && (
              <Button size="sm" onClick={() => { setPipelineId(""); setOppOpen(true); }} disabled={!selProspectIds.length}>
                <Target className="mr-1.5 h-4 w-4" aria-hidden="true" /> Crea trattative
              </Button>
            )}
            {livello !== "clienti" && (
              <Button size="sm" onClick={() => setEnrollOpen(true)} disabled={!selProspectIds.length}>
                <Send className="mr-1.5 h-4 w-4" aria-hidden="true" /> Aggiungi a sequenza
              </Button>
            )}
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelectedIds(new Set())}><X className="mr-1 h-4 w-4" aria-hidden="true" /> Svuota</Button>
          </CardContent>
        </Card>
      )}

      <Card className="grid overflow-hidden lg:h-[calc(100dvh-22rem)] lg:min-h-[540px] lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="relative isolate h-[60dvh] min-h-[380px] lg:h-full">
          <div ref={mapElRef} className="h-full w-full" />
          <Button size="sm" variant="outline" className="absolute left-14 top-2.5 z-[1000] h-8 bg-white text-slate-700 shadow-sm hover:bg-slate-50 hover:text-slate-900" onClick={tuttaItalia}>
            <Maximize className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Italia
          </Button>
          {!isError && (
            <div className="pointer-events-none absolute bottom-3 left-3 z-[1000] flex max-w-[calc(100%-1.5rem)] flex-wrap gap-x-3 gap-y-0.5 rounded-md bg-white/95 px-2.5 py-1.5 text-xs text-slate-700 shadow">
              {infoLivello.legenda.map(([colore, nome]) => (
                <span key={nome} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: colore }} /> {nome}</span>
              ))}
              {pointMode && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border-2 border-slate-500 bg-slate-200" /> posizione indicativa</span>}
            </div>
          )}
          {selectMode && (
            <div className="pointer-events-none absolute left-1/2 top-3 z-[1000] -translate-x-1/2 rounded-full bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
              Trascina un rettangolo sulla mappa
            </div>
          )}
          {isLoading && !isError && (
            <div role="status" className="absolute inset-0 z-[999] flex items-center justify-center bg-background/70 text-sm text-muted-foreground"><Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" /> Carico la mappa…</div>
          )}
          {isError && (
            <div role="alert" className="absolute inset-0 z-[1000] flex flex-col items-center justify-center gap-3 bg-background/85 text-muted-foreground">
              <AlertTriangle className="h-6 w-6 text-amber-500" aria-hidden="true" />
              <span className="text-sm">Non riesco a caricare la mappa.</span>
              <Button variant="outline" size="sm" onClick={refreshMap}><RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" /> Riprova</Button>
            </div>
          )}
        </div>

        <div className="flex min-h-0 flex-col border-t lg:border-l lg:border-t-0">
          <div className="flex border-b px-1">
            {schedaPannello("zone", "Regioni", null)}
            {schedaPannello("elenco", cercaNelDatabase ? "Trovate" : "In vista", cercaNelDatabase ? elenco.length : pointMode ? inVista.length : totalInView)}
            {schedaPannello("senza", "Senza zona", nSenza)}
          </div>
          <div className="max-h-80 min-h-0 flex-1 overflow-y-auto p-1.5 lg:max-h-none">
            {pannello === "zone" && (
              <>
                <p className="px-2 pb-1.5 pt-1 text-xs text-muted-foreground">{collocati.toLocaleString("it-IT", { useGrouping: "always" })} sulla mappa{nSenza > 0 && `, ${nSenza.toLocaleString("it-IT", { useGrouping: "always" })} senza una zona`}.</p>
                {perRegione.map(([nome, n]) => (
                  <button key={nome} type="button" onClick={() => { flyToRegion(nome); if (!inRubrica) setPannello("elenco"); }} className="block w-full rounded-md px-2 py-1.5 text-left hover:bg-muted">
                    <span className="flex justify-between gap-2 text-sm"><span>{nome}</span><span className="tabular-nums text-muted-foreground">{n.toLocaleString("it-IT", { useGrouping: "always" })}</span></span>
                    <span className="mt-1 block h-1 rounded-full bg-muted"><span className="block h-1 rounded-full bg-eic-navy-deep dark:bg-blue-400" style={{ width: `${Math.max(1, (n / massimo) * 100)}%` }} /></span>
                  </button>
                ))}
                {!isLoading && perRegione.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">Nessun nome con questi filtri.</p>}
              </>
            )}
            {pannello === "elenco" && (
              !pointMode && !cercaNelDatabase ? (
                <p className="p-4 text-center text-sm text-muted-foreground">{totalInView.toLocaleString("it-IT", { useGrouping: "always" })} nomi nel riquadro. Avvicinati, oppure cerca un'azienda per nome: sotto i {POINT_THRESHOLD} compaiono uno per uno.</p>
              ) : cercaNelDatabase && cercaQ.isLoading ? (
                <p role="status" className="p-4 text-center text-sm text-muted-foreground">Cerco…</p>
              ) : cercaNelDatabase && cercaQ.isError ? (
                <p role="alert" className="p-4 text-center text-sm text-muted-foreground">La ricerca non è riuscita. Prova con un nome più preciso.</p>
              ) : elenco.length === 0 ? (
                <p className="p-4 text-center text-sm text-muted-foreground">{cercaNelDatabase ? "Nessuna azienda con questo nome e una zona." : "Nessun nome in questa zona della mappa."}</p>
              ) : (
                <>
                  {elenco.slice(0, VOCI_ELENCO).map((p) => (
                    <button key={p.id} type="button" onClick={() => mostra(p)} className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted">
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: p.colore }} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{p.nome}</span>
                        <span className="block truncate text-xs text-muted-foreground">{[p.citta || (p.provincia && nomeProvincia(p.provincia)), p.stato].filter(Boolean).join(" · ")}</span>
                        {p.nota && <span className={"block truncate text-xs " + (p.urgente ? "font-medium text-orange-700 dark:text-orange-400" : "text-muted-foreground")}>{p.nota}</span>}
                      </span>
                    </button>
                  ))}
                  {cercaNelDatabase && <p className="p-2 text-center text-xs text-muted-foreground">Al massimo 30 nomi con una zona: se manca, scrivi un nome più preciso.</p>}
                  {elenco.length > VOCI_ELENCO && <p className="p-2 text-center text-xs text-muted-foreground">Primi {VOCI_ELENCO} di {elenco.length}: avvicinati o filtra.</p>}
                </>
              )
            )}
            {pannello === "senza" && (
              inRubrica ? (
                <p className="p-4 text-center text-sm text-muted-foreground">{rubricaSenza.toLocaleString("it-IT", { useGrouping: "always" })} nomi della rubrica non hanno né provincia né regione, quindi non sono sulla mappa.</p>
              ) : senzaZona.length === 0 ? (
                <p className="p-4 text-center text-sm text-muted-foreground">Hanno tutti una zona.</p>
              ) : (
                <>
                  <p className="px-2 pb-1.5 pt-1 text-xs text-muted-foreground">Non hanno una provincia, quindi non compaiono sulla mappa. Aprili per aggiungerla.</p>
                  {senzaZona.map((v) => (
                    <button key={v.id} type="button" disabled={!v.href} onClick={() => v.href && navigate(v.href)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{v.nome}</span>
                        {v.nota && <span className="block truncate text-xs text-muted-foreground">{v.nota}</span>}
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </button>
                  ))}
                </>
              )
            )}
          </div>
        </div>
      </Card>

      <Dialog open={oppOpen} onOpenChange={setOppOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Crea trattative</DialogTitle>
            <DialogDescription>
              {senzaTrattativa.length === 1 ? "Nasce 1 trattativa" : `Nascono ${senzaTrattativa.length} trattative`} nel primo stadio della pipeline scelta.
              {selContatti.length > senzaTrattativa.length && ` Esclusi ${selContatti.length - senzaTrattativa.length} che ne hanno già una aperta.`}
            </DialogDescription>
          </DialogHeader>
          <Select value={pipelineId} onValueChange={setPipelineId}>
            <SelectTrigger aria-label="Pipeline"><SelectValue placeholder={pipelineQ.isLoading ? "Carico…" : "Scegli la pipeline"} /></SelectTrigger>
            <SelectContent>{(pipelineQ.data ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.nome} · {p.stadio}</SelectItem>)}</SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOppOpen(false)}>Annulla</Button>
            <Button onClick={() => createOpp.mutate()} disabled={!pipelineId || !senzaTrattativa.length || createOpp.isPending}>
              {createOpp.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />} Crea {senzaTrattativa.length}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={enrollOpen} onOpenChange={setEnrollOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Aggiungi a sequenza outreach</DialogTitle>
            <DialogDescription>{selProspectIds.length} prospect verranno iscritti alla sequenza scelta (chi ha già risposto / opt-out viene escluso).</DialogDescription>
          </DialogHeader>
          <Select value={sequenceId} onValueChange={setSequenceId}>
            <SelectTrigger><SelectValue placeholder={seqsQ.isLoading ? "Carico…" : "Scegli una sequenza"} /></SelectTrigger>
            <SelectContent>
              {!seqsQ.isLoading && (seqsQ.data ?? []).length === 0 && (
                <div className="px-3 py-2 text-sm text-muted-foreground">Nessuna sequenza. Creane una in Outreach.</div>
              )}
              {(seqsQ.data ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.name || s.nome || s.id}</SelectItem>)}
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEnrollOpen(false)}>Annulla</Button>
            <Button onClick={() => enroll.mutate()} disabled={!sequenceId || enroll.isPending}>
              {enroll.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Iscrivi {selProspectIds.length}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
