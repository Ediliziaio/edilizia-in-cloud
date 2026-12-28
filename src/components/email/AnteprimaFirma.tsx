import DOMPurify from "dompurify";

/** La firma com'è nell'email che arriva: stesso html, su fondo bianco anche col tema scuro. */
export function AnteprimaFirma({ html, className = "" }: { html: string; className?: string }) {
  return <div className={`overflow-auto rounded-md bg-white ${className}`} dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />;
}
