/** What a right-click deletes at once: everything selected, when 2+ items are selected and the click is on one of them (or on the selection box). */
export function bulkTargets(sel: { nodes: string[]; edges: string[] }, clicked?: string): string[] | null {
  const ids = [...sel.edges, ...sel.nodes];
  if (ids.length < 2) return null;
  if (clicked !== undefined && !ids.includes(clicked)) return null;
  return ids;
}
