import { personalizeBody } from "../../../supabase/functions/send-email-campaign/policy";
import { useMemo, useState, useRef } from "react";
import DOMPurify from "dompurify";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Code, Eye, Variable, Monitor, Smartphone } from "lucide-react";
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
  const [phone, setPhone] = useState(false);
  const [images, setImages] = useState(false);
  const [examples, setExamples] = useState(true);
  const previewHtml = useMemo(() => {
    if (!preview) return "";
    const html = examples ? personalizeBody(value, {
      first_name:"Andrea", last_name:"Rossi", email:"andrea@example.test",
      phone:"+39 000 0000000", city:"Bologna", province:"BO", company_name:"Casa Esempio",
    }, "Edilizia Esempio") : value;
    const safe = DOMPurify.sanitize(html,{FORBID_TAGS:["form","base","meta"],FORBID_ATTR:["href","action","target"]});
    return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: ${images ? "https:" : ""}; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width, initial-scale=1">${safe}`;
  }, [preview,examples,images,value]);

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
      <div className="flex flex-wrap items-center gap-2">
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
        {preview ? <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={examples} onChange={e=>setExamples(e.target.checked)} />{t("Dati di esempio")}</label>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={images} onChange={e=>setImages(e.target.checked)} />{t("Immagini")} HTTPS</label>
          <Button type="button" aria-label={t("Desktop")} size="icon" variant={phone?"ghost":"secondary"} aria-pressed={!phone} onClick={()=>setPhone(false)}><Monitor size={16}/></Button>
          <Button type="button" aria-label={t("Telefono")} size="icon" variant={phone?"secondary":"ghost"} aria-pressed={phone} onClick={()=>setPhone(true)}><Smartphone size={16}/></Button>
        </div> : <DropdownMenu>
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
        </DropdownMenu>}
      </div>

      {preview ? (
        <iframe
          style={{maxWidth: phone ? 375 : "100%"}} className="mx-auto block w-full h-80 border rounded-md bg-white"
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
