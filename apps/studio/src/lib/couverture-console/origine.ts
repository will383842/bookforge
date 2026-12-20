/**
 * D'où vient un livre : un ancien livre de la base locale porte un identifiant `cuid`
 * (25 caractères, commence par « c ») ; un livre de la console porte un identifiant du
 * contrat (`identifiantSchema`). Les deux ne se mélangent jamais dans un écran.
 */
export function estAncienLivre(id: string): boolean {
  return /^c[a-z0-9]{24}$/.test(id);
}
