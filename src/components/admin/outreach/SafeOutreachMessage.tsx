import { useMemo } from "react";
import DOMPurify from "dompurify";

/** Templates and imported messages are data, even when sent by our system. */
export function SafeOutreachMessage({ html }: { html: string }) {
  const safe = useMemo(() => DOMPurify.sanitize(html || "—", {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "input", "button", "iframe"],
    FORBID_ATTR: ["srcdoc"],
  }), [html]);
  return <div
    className="prose prose-sm max-w-none break-words text-sm text-foreground [&_a]:text-primary [&_p]:my-1"
    dangerouslySetInnerHTML={{ __html: safe }}
  />;
}
