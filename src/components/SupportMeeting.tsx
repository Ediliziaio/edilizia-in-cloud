import { meetingUrl } from "@/lib/supportMeeting";

export function SupportMessageBody({ text }: { text: string }) {
  return <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{text.split("\n").map((line, i) => {
    const url = meetingUrl(line);
    return <span key={i}>{i > 0 && "\n"}{url
      ? <a href={url} rel="noopener noreferrer" target="_blank" className="inline-flex items-center gap-2 rounded-md border border-current px-3 py-2 font-semibold underline underline-offset-2">{new URL(url).hostname} ↗</a>
      : line}</span>;
  })}</p>;
}
