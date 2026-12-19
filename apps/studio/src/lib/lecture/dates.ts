const FORMAT = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

/** Date et heure françaises ; « date inconnue » si l'ISO est illisible. */
export function quand(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "date inconnue" : FORMAT.format(d);
}
