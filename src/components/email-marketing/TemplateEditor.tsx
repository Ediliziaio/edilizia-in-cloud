import { useMemo, useState, useRef } from "react";
import DOMPurify from "dompurify";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Code, Eye, Variable } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TemplateEditorProps {
  value: string;
  onChange: (value: string) => void;
}

const VARIABLES = [
  { label: "Nome contatto", value: "{{contact.first_name}}" },
  { label: "Cognome contatto", value: "{{contact.last_name}}" },
  { label: "Email contatto", value: "{{contact.email}}" },
  { label: "Nome azienda", value: "{{company.name}}" },
  { label: "Link disiscrizione", value: "{{unsubscribe_url}}" },
];

export function TemplateEditor({ value, onChange }: TemplateEditorProps) {
  const t = useT();
  const input = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const previewHtml = useMemo(
    () => DOMPurify.sanitize(value || "<p>Anteprima vuota</p>"),
    [value]
  );

  const insertVariable = (variable: string) => {
    const start = input.current?.selectionStart ?? value.length;
    const end = input.current?.selectionEnd ?? start;
    onChange(value.slice(0,start) + variable + value.slice(end));
    setPreview(false);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(start + variable.length, start + variable.length);
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={preview ? "outline" : "default"}
          onClick={() => setPreview(false)}
        >
          <Code className="h-3.5 w-3.5 mr-1" /> HTML
        </Button>
        <Button
          type="button"
          size="sm"
          variant={preview ? "default" : "outline"}
          onClick={() => setPreview(true)}
        >
          <Eye className="h-3.5 w-3.5 mr-1" /> {t("Anteprima")}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="sm" variant="outline">
              <Variable className="h-3.5 w-3.5 mr-1" /> {t("Variabili")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {VARIABLES.map((v) => (
              <DropdownMenuItem key={v.value} onClick={() => insertVariable(v.value)}>
                {t(v.label)} <span className="ml-auto text-xs text-muted-foreground">{v.value}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {preview ? (
        <iframe
          className="w-full h-80 border rounded-md bg-background"
          sandbox=""
          srcDoc={previewHtml}
          title={t("Anteprima email")}
        />
      ) : (
        <Textarea
          ref={input}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="font-mono text-sm min-h-[320px]"
          placeholder="<html><body><h1>Ciao {{contact.first_name}}</h1></body></html>"
        />
      )}
    </div>
  );
}
