/**
 * Les figures du manuscrit que le menu « rafraîchir » propose. Les fonds et couvertures finales n'y
 * sont pas (c'est le studio de couverture qui les refait), ni une figure retirée du livre
 * (`schema_ecarte`, `chart_ecarte`) : la rafraîchir la ferait revenir.
 */
export function figuresARafraichir(
  assets: readonly { figKey: string | null; type: string }[],
): { figKey: string; type: string }[] {
  return assets.flatMap((asset) =>
    asset.figKey !== null &&
    !asset.type.startsWith("cover_") &&
    asset.type !== "aplus" &&
    !asset.type.endsWith("_ecarte")
      ? [{ figKey: asset.figKey, type: asset.type }]
      : [],
  );
}
