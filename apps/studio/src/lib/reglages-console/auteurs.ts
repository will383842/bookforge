/** Les options de l'auteur par défaut : l'auteur choisi n'est jamais remplacé en silence. */
export interface FicheAuteur {
  id: string;
  nom: string;
  archive: boolean;
}

export function optionsAuteurs(
  fiches: readonly FicheAuteur[],
  auteurId: string | null,
): { options: { id: string; nom: string }[]; avertissement: string | null } {
  const options = fiches
    .filter((f) => !f.archive || f.id === auteurId)
    .map((f) => ({ id: f.id, nom: f.archive ? `${f.nom} (archivé)` : f.nom }));
  if (auteurId === null) return { options, avertissement: null };
  const choisie = fiches.find((f) => f.id === auteurId);
  if (choisie === undefined)
    return {
      options,
      avertissement: "L'auteur choisi avant n'existe plus. Choisis-en un autre ou saisis un nom.",
    };
  return {
    options,
    avertissement: choisie.archive
      ? "L'auteur choisi est archivé. Il reste gardé tant que tu n'en choisis pas un autre."
      : null,
  };
}
