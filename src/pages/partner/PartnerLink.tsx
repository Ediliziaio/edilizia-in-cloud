import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { PartnerPageHeading, PartnerPageLink, PartnerLoadError } from "@/components/partner/PartnerPageHeading";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Copy, Check, QrCode, Share2, Link2 } from "lucide-react";
import { toast } from "sonner";
import { subDays } from "date-fns";
import { serieRoma } from "@/lib/reteReport";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { buildReferralLink } from "@/lib/referral";

type ReferralClickRow = {
  created_at: string | null;
  utm_source: string | null;
};

export default function PartnerLink() {
  const { user } = useAuth();
  const [copied, setCopied] = useState(false);
  const [copiedUtm, setCopiedUtm] = useState(false);
  const [utmSource, setUtmSource] = useState("");
  const [medium, setMedium] = useState("");
  const [utmCampaign, setUtmCampaign] = useState("");
  const [showQR, setShowQR] = useState(false);

  const { data: referrer, isLoading, isError: referrerError, refetch: reloadReferrer } = useQuery({
    queryKey: ["my-referrer", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("referrers")
        .select("id, referral_code, total_clicks")
        .eq("user_id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: clicks = [], isError: clicksError, refetch: reloadClicks } = useQuery<ReferralClickRow[]>({
    queryKey: ["my-clicks-7d", referrer?.id],
    enabled: !!referrer?.id,
    queryFn: async () => {
      const sevenDaysAgo = subDays(new Date(), 7).toISOString();
      return leggiTutteLeRighe((start, end, options) => supabase
        .from("referral_clicks")
        .select("created_at, utm_source", options)
        .eq("referrer_id", referrer!.id)
        .gte("created_at", sevenDaysAgo).order("id").range(start, end));
    },
  });

  const baseLink = referrer ? buildReferralLink(referrer.referral_code) : "";

  const utmLink = referrer ? buildReferralLink(referrer.referral_code, {
    utm_medium: medium,
    utm_source: utmSource,
    utm_campaign: utmCampaign,
  }) : "";

  const { data: qrUrl, isError: qrError, refetch: retryQr } = useQuery({
    queryKey: ["partner-link-qr", utmLink],
    enabled: showQR && !!baseLink,
    staleTime: Infinity,
    queryFn: async () => {
      const QRCode = await import("qrcode");
      return QRCode.toDataURL(utmLink, { width: 200, margin: 2 });
    },
  });

  const chartData = serieRoma(subDays(new Date(), 7), new Date(), clicks);

  // Top sources
  const sources = useMemo(() => {
    const map: Record<string, number> = {};
    clicks.forEach((c) => {
      const src = c.utm_source || "direct";
      map[src] = (map[src] || 0) + 1;
    });
    return Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [clicks]);

  const copyToClipboard = async (text: string, setCopiedFn: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFn(true);
      toast.success("Link copiato!");
      setTimeout(() => setCopiedFn(false), 2000);
    } catch {
      toast.error("Non riesco a copiare il link", {
        description: "Puoi selezionarlo e copiarlo manualmente dal campo.",
      });
    }
  };

  const shareWhatsApp = () => {
    const text = encodeURIComponent(`Prova il gestionale con il mio link: ${utmLink || baseLink}`);
    window.open(`https://wa.me/?text=${text}`, "_blank");
  };

  if (isLoading) {
    return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }

  if (referrerError) return <PartnerLoadError message="Impossibile caricare il link referral." retry={() => void reloadReferrer()} />;

  if (!referrer) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <Link2 className="h-12 w-12 mx-auto mb-4 opacity-40" />
            <h1 className="text-xl font-semibold text-foreground">Link referral non disponibile</h1>
            <p className="mt-2 text-sm">Il tuo account non è ancora associato a un profilo partner attivo.</p>
          </CardContent>
        </Card>
      </div>
    );
  }


  return (
    <div className="space-y-5 p-3 sm:p-6 max-w-4xl mx-auto">
      <PartnerPageHeading title="Link referral" description="Condividi il link diretto o aggiungi una campagna per riconoscere la provenienza delle visite." actions={<PartnerPageLink to="/partner/performance">Vedi performance</PartnerPageLink>} />

      {/* Main link */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Link diretto</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-2">
            <code className="flex-1 bg-muted px-3 py-2 rounded text-sm font-mono truncate">{baseLink}</code>
            <Button variant="outline" size="sm" onClick={() => copyToClipboard(baseLink, setCopied)} aria-label={copied ? "Link copiato" : "Copia link referral"}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
          {utmLink !== baseLink && <p className="text-sm text-primary">QR e condivisione usano la campagna selezionata.</p>}
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" size="sm" onClick={() => setShowQR(!showQR)} aria-expanded={showQR}>
              <QrCode className="h-4 w-4 mr-1.5" /> QR Code
            </Button>
            <Button variant="outline" size="sm" onClick={shareWhatsApp}>
              <Share2 className="h-4 w-4 mr-1.5" /> WhatsApp
            </Button>
          </div>
          {showQR && (
            <div className="flex justify-center p-4 bg-white rounded-lg">
              {qrUrl ? <img src={qrUrl} alt="Codice QR del link referral" className="h-48 w-48" />
                : qrError ? <PartnerLoadError message="Impossibile generare il codice QR." retry={() => void retryQr()} />
                : <p role="status" className="text-sm text-muted-foreground">Generazione del codice QR…</p>}
            </div>
          )}
        </CardContent>
      </Card>

      {/* UTM Builder */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Crea una campagna</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {["WhatsApp", "Facebook", "Instagram", "Newsletter"].map(canale => <Button key={canale} variant="outline" size="sm"
              aria-pressed={utmSource === canale.toLowerCase()} onClick={() => {
                setUtmSource(canale.toLowerCase());
                setMedium(canale === "Newsletter" ? "email" : canale === "WhatsApp" ? "messaggio" : "social");
              }}>{canale}</Button>)}
            <Button size="sm" variant="ghost" onClick={() => {setUtmSource(""); setMedium(""); setUtmCampaign("");}}>Azzera</Button>
          </div>
          <div className="grid sm:grid-cols-3 gap-4">
            <label className="space-y-1.5 text-xs">Mezzo<Input placeholder="es. social" value={medium} onChange={e => setMedium(e.target.value)} /></label>
            <div className="space-y-1.5">
              <Label className="text-xs">Fonte (utm_source)</Label>
              <Input placeholder="es. facebook" value={utmSource} onChange={(e) => setUtmSource(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Campagna (utm_campaign)</Label>
              <Input placeholder="es. estate-2026" value={utmCampaign} onChange={(e) => setUtmCampaign(e.target.value)} />
            </div>
          </div>
          {utmLink !== baseLink && (
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-muted px-3 py-2 rounded text-xs font-mono truncate">{utmLink}</code>
              <Button variant="outline" size="sm" aria-label="Copia link campagna" onClick={() => copyToClipboard(utmLink, setCopiedUtm)}>
                {copiedUtm ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {clicksError ? <PartnerLoadError message="Statistiche dei clic non disponibili." retry={() => void reloadClicks()} /> :
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Chart */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Click ultimi 7 giorni</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }} />
                <Bar dataKey="click" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} name="Click" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Top Sources */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Top Sorgenti</CardTitle>
          </CardHeader>
          <CardContent>
            {sources.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">Nessun click ancora</p>
            ) : (
              <div className="space-y-3">
                {sources.map(([src, count]) => (
                  <div key={src} className="flex items-center justify-between">
                    <span className="text-sm font-medium">{src}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">{count} click</span>
                      <span className="text-xs text-muted-foreground">
                        ({clicks.length > 0 ? Math.round((count / clicks.length) * 100) : 0}%)
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>}
    </div>
  );
}
