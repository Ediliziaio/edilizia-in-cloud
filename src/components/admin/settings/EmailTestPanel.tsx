import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { StatoTesto } from "@/components/admin/settings/StatoTesto";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Mail,
  Send,
  CheckCircle2,
  XCircle,
  Trash2,
  Loader2,
} from "lucide-react";
import { useEmailTest, type EmailTemplate } from "@/hooks/useEmailTest";
import { format, formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";

const TEMPLATE_LABELS: Record<EmailTemplate, string> = {
  plain: "Testo libero",
  welcome: "Email di benvenuto",
  notification: "Notifica sistema",
};

const DEFAULT_SUBJECTS: Record<EmailTemplate, string> = {
  plain: "[TEST] Email di prova",
  welcome: "[TEST] Benvenuto in Edilizia in Cloud",
  notification: "[TEST] Notifica dalla piattaforma",
};

// Validazione leggera lato client: evita invii a indirizzi palesemente
// malformati (il controllo vero resta al provider).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function EmailTestPanel() {
  const { sendEmail, isSending, history, clearHistory } = useEmailTest();

  const [to, setTo] = useState("");
  const [template, setTemplate] = useState<EmailTemplate>("plain");
  const [subject, setSubject] = useState(DEFAULT_SUBJECTS.plain);
  const [body, setBody] = useState("");

  const toTrimmed = to.trim();
  const toIsValid = EMAIL_RE.test(toTrimmed);
  const showToError = toTrimmed.length > 0 && !toIsValid;

  // FIX: standardizza reset su template change — prima il body veniva resettato
  // solo per non-plain ma il subject cambiava sempre, creando inconsistenza
  // percepita. Ora: subject usa sempre il default del nuovo template, body
  // resettato se il vecchio template era plain e il nuovo no (o viceversa).
  const handleTemplateChange = (t: EmailTemplate) => {
    setTemplate(t);
    setSubject(DEFAULT_SUBJECTS[t]);
    if (t !== "plain") setBody("");
  };

  const handleSend = () => {
    if (!toIsValid) return;
    // FIX: form veniva lasciato popolato dopo l'invio → rischio doppio-invio
    // accidentale allo stesso destinatario. Ora reset body/subject on success,
    // `to` viene mantenuto (utile per re-send rapido con altro template).
    // Usiamo mutate(variables, options) che è supportato da TanStack Query.
    sendEmail(
      {
        to: to.trim(),
        subject: subject.trim() || DEFAULT_SUBJECTS[template],
        template,
        body: template === "plain" ? body : undefined,
      },
      {
        onSuccess: () => {
          setBody("");
          setSubject(DEFAULT_SUBJECTS[template]);
        },
      },
    );
  };

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="email-test-to">Destinatario *</Label>
              <Input
                id="email-test-to"
                type="email"
                placeholder="test@esempio.it"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                disabled={isSending}
                aria-invalid={showToError || undefined}
                className={showToError ? "border-destructive focus-visible:ring-destructive" : undefined}
              />
              {showToError && (
                <p className="text-xs text-destructive">
                  Indirizzo email non valido (es. nome@dominio.it)
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Template</Label>
              <Select
                value={template}
                onValueChange={(v) => handleTemplateChange(v as EmailTemplate)}
                disabled={isSending}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="plain">Testo libero</SelectItem>
                  <SelectItem value="welcome">Email di benvenuto</SelectItem>
                  <SelectItem value="notification">Notifica sistema</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="email-test-subject">Oggetto</Label>
            <Input
              id="email-test-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              disabled={isSending}
            />
          </div>

          {template === "plain" && (
            <div className="space-y-1.5">
              <Label>Corpo email</Label>
              <Textarea
                placeholder="Testo del messaggio di prova..."
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={4}
                disabled={isSending}
              />
            </div>
          )}

          <Button
            onClick={handleSend}
            disabled={isSending || !toIsValid}
            className="w-full sm:w-auto"
          >
            {isSending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            {isSending ? "Invio in corso..." : "Invia email di test"}
          </Button>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle>Ultimi test inviati{history.length > 0 && ` (${history.length})`}</CardTitle>
          {history.length > 0 && (
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={clearHistory}>
              <Trash2 className="mr-1 h-3 w-3" />
              Cancella
            </Button>
          )}
        </CardHeader>
        <CardContent className="!p-0">
          {history.length === 0 ? (
            <StatoVuoto icona={Mail} titolo="Nessun test inviato in questa sessione" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Quando</TableHead>
                  <TableHead>Destinatario</TableHead>
                  <TableHead>Esito</TableHead>
                  <TableHead>Template</TableHead>
                  <TableHead>Oggetto</TableHead>
                  <TableHead>Errore</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((r) => (
                  <TableRow key={r.id} className="whitespace-nowrap">
                    <TableCell className="tabular-nums text-muted-foreground" title={formatDistanceToNow(new Date(r.sentAt), { addSuffix: true, locale: it })}>{format(new Date(r.sentAt), "HH:mm:ss")}</TableCell>
                    <TableCell className="max-w-56 truncate font-medium" title={r.to}>{r.to}</TableCell>
                    <TableCell>{r.success ? <StatoTesto icona={CheckCircle2}>Inviata</StatoTesto> : <StatoTesto icona={XCircle} tono="errore">Fallita</StatoTesto>}</TableCell>
                    <TableCell className="text-muted-foreground">{TEMPLATE_LABELS[r.template]}</TableCell>
                    <TableCell className="max-w-72 truncate" title={r.subject}>{r.subject}</TableCell>
                    <TableCell className="max-w-72 truncate text-destructive" title={r.error}>{r.error || <span className="text-muted-foreground">—</span>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
