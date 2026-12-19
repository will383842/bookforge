/** Date et heure en français, fuseau de Paris. Date illisible : « date inconnue ». */
export function quand(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "date inconnue";
  const d = new Date(t);
  const jour = new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "long",
    timeZone: "Europe/Paris",
  }).format(d);
  const heure = new Intl.DateTimeFormat("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Paris",
  }).format(d);
  return `le ${jour} à ${heure.replace(":", " h ")}`;
}
