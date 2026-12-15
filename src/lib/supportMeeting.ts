export function meetingUrl(text: string) {
  try {
    const url = new URL(text.trim());
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    const host = url.hostname;
    const valid = (host === "meet.google.com" && /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/.test(url.pathname))
      || ((host === "zoom.us" || host.endsWith(".zoom.us")) && /^\/j\/\d+/.test(url.pathname))
      || ((host === "teams.microsoft.com" || host === "teams.live.com") && /^\/(l\/meetup-join|meet)\//.test(url.pathname));
    return valid ? url.href : null;
  } catch { return null; }
}
