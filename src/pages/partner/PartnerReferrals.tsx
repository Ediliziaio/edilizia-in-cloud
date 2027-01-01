import { ReportRete } from "@/components/portali/ReportRete";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { PartnerPageHeading, PartnerPageLink, PartnerLoadError } from "@/components/partner/PartnerPageHeading";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Search, Users } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";

type ReferralRow = {
  id: string;
  company_id: string | null;
  status: string;
  revenue: number | null;
  commission_amount: number | null;
  fraud_status: string | null;
  created_at: string;
  companies?: { name?: string | null; status?: string | null; subscription_plan_id?: string | null } | null;
};

const statusLabel: Record<string, string> = {
  click: "Click",
  registered: "Registrato",
  active: "Attivo",
  paying: "Pagante",
  approved: "Approvato",
  rejected: "Rifiutato",
  expired: "Scaduto",
};

function statusBadge(status: string, fraudStatus?: string | null) {
  if (fraudStatus === "blocked") return <Badge variant="destructive">Bloccato</Badge>;
  if (fraudStatus === "review") return <Badge className="bg-amber-100 text-amber-800">In verifica</Badge>;
  if (status === "paying" || status === "approved") return <Badge className="bg-emerald-100 text-emerald-800">{statusLabel[status] || status}</Badge>;
  if (status === "rejected" || status === "expired") return <Badge variant="secondary">{statusLabel[status] || status}</Badge>;
  return <Badge variant="outline">{statusLabel[status] || status}</Badge>;
}

export default function PartnerReferrals() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");

  const { data: referrer, isLoading: isReferrerLoading, isError: profileError, refetch: reloadProfile } = useQuery({
    queryKey: ["my-referrer-referrals", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("referrers")
        .select("id")
        .eq("user_id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: referrals = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["partner-referral-conversions", referrer?.id],
    enabled: !!referrer?.id,
    queryFn: async () => {
      return leggiTutteLeRighe((start, end, options) => supabase
        .from("referral_conversions")
        .select("id, company_id, status, revenue, commission_amount, fraud_status, created_at, companies(name,status,subscription_plan_id)", options)
        .eq("referrer_id", referrer!.id)
        .order("created_at", { ascending: false }).order("id").range(start, end)) as Promise<ReferralRow[]>;
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return referrals.filter((row) => {
      const name = row.companies?.name?.toLowerCase() || "";
      const matchesSearch = !q || name.includes(q) || row.company_id?.toLowerCase().includes(q);
      const matchesStatus = status === "all" || row.status === status;
      return matchesSearch && matchesStatus;
    });
  }, [referrals, search, status]);

  const totals = useMemo(() => {
    const paying = filtered.filter((r) => r.status === "paying" || r.status === "approved").length;
    const pending = filtered.filter((r) => r.status === "registered" || r.status === "active").length;
    const revenue = filtered.reduce((sum, r) => sum + Number(r.revenue || 0), 0);
    return { paying, pending, revenue };
  }, [filtered]);

  if (profileError || isError) return <PartnerLoadError message="Impossibile caricare le referenze." retry={() => void (profileError ? reloadProfile() : refetch())} />;
  if (isReferrerLoading || isLoading) {
    return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }

  if (!referrer) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <Users className="h-12 w-12 mx-auto mb-4 opacity-40" />
            <h1 className="text-xl font-semibold text-foreground">Referenze non disponibili</h1>
            <p className="mt-2 text-sm">Il tuo account non è ancora associato a un profilo partner attivo.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5 p-3 sm:p-6 max-w-6xl mx-auto">
      <PartnerPageHeading title="Referenze" description="Segui le aziende segnalate dalla registrazione all’attivazione." actions={<><ReportRete titolo="Referenze" sintesi={`${filtered.length} di ${referrals.length} referenze · Valore ${formatCurrency(totals.revenue)}`}
        righe={filtered.map(r => ({ Azienda: r.companies?.name || r.company_id || "—", Stato: r.fraud_status === "blocked" ? "Bloccato" : r.fraud_status === "review" ? "In verifica" : statusLabel[r.status] || r.status,
          Data: new Date(r.created_at).toLocaleDateString("it-IT", { timeZone: "Europe/Rome" }),
          "Valore €": Number(r.revenue || 0).toFixed(2), "Commissione €": Number(r.commission_amount || 0).toFixed(2) }))} />
        <PartnerPageLink to="/partner/link">Apri il tuo link</PartnerPageLink></>} />

      <div className="grid gap-2 min-[380px]:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Referenze selezionate</CardTitle></CardHeader>
          <CardContent><p className="text-2xl font-bold">{filtered.length}</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Paganti</CardTitle></CardHeader>
          <CardContent><p className="text-2xl font-bold text-emerald-600">{totals.paying}</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">In attesa</CardTitle></CardHeader>
          <CardContent><p className="text-2xl font-bold text-amber-600">{totals.pending}</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Valore attribuito</CardTitle></CardHeader>
          <CardContent><p className="text-2xl font-bold">{formatCurrency(totals.revenue)}</p></CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <CardTitle className="text-base">Lista referral</CardTitle>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <div className="relative w-full sm:w-auto">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input className="pl-8 w-full sm:w-64" aria-label="Cerca azienda o identificativo" placeholder="Cerca azienda o ID…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger aria-label="Filtra per stato" className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tutti gli stati</SelectItem>
                  <SelectItem value="registered">Registrati</SelectItem>
                  <SelectItem value="active">Attivi</SelectItem>
                  <SelectItem value="paying">Paganti</SelectItem>
                  <SelectItem value="approved">Approvati</SelectItem>
                  <SelectItem value="rejected">Rifiutati</SelectItem>
                  <SelectItem value="expired">Scaduti</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin" /></div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Users className="h-10 w-10 mx-auto mb-3 opacity-40" />
              <p>Nessuna referenza trovata</p>
            </div>
          ) : (
            <><ul className="divide-y md:hidden">{filtered.map(row => (
              <li key={row.id} className="space-y-2 p-4 text-sm">
                <div className="font-semibold break-words">{row.companies?.name || row.company_id || "Azienda non disponibile"}</div>
                <div className="flex flex-wrap justify-between gap-2">{statusBadge(row.status, row.fraud_status)}
                  {new Date(row.created_at).toLocaleDateString("it-IT", {timeZone:"Europe/Rome"})}</div>
                <div>Valore {formatCurrency(Number(row.revenue || 0))}</div>
                <strong>Commissione {formatCurrency(Number(row.commission_amount || 0))}</strong>
              </li>))}</ul><div className="hidden md:block"><Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Azienda</TableHead>
                  <TableHead>Stato</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead className="text-right">Valore</TableHead>
                  <TableHead className="text-right">Commissione</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-medium">{row.companies?.name || row.company_id || "Azienda non disponibile"}</TableCell>
                    <TableCell>{statusBadge(row.status, row.fraud_status)}</TableCell>
                    <TableCell>{new Date(row.created_at).toLocaleDateString("it-IT", {timeZone:"Europe/Rome"})}</TableCell>
                    <TableCell className="text-right">{formatCurrency(Number(row.revenue || 0))}</TableCell>
                    <TableCell className="text-right font-semibold">{formatCurrency(Number(row.commission_amount || 0))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table></div></>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
