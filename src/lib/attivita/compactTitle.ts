/** Keep the original in the detail view and in exports. */
export function compactTitle(title: string) {
  return title.replace(/^\s*(?:\p{Extended_Pictographic}[\uFE0F\u200D]*\s*)+/u, "") || title;
}
