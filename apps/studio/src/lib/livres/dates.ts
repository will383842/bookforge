/** Dates en français pour la console : heure de Paris, jamais de message technique. */

const FORMAT = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Europe/Paris",
  hourCycle: "h23",
});

/** « 12 janvier à 17 h 30 ». Date illisible : « date inconnue ». */
export function formaterDateHeure(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "date inconnue";
  const parts = FORMAT.formatToParts(new Date(t));
  const v = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
  const minute = v("minute");
  return `${v("day")} ${v("month")} à ${Number(v("hour"))} h ${minute}`;
}
