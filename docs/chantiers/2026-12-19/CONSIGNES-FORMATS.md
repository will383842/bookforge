# Consignes : format poche et changement de taille (6.8, 6.9)

Demande de Will (20/12/2026) : choisir les dimensions du livre, « y compris plus petites ».
Cadre commun : celui en tête de `CONSIGNES-VAGUE-2.md`.

## 6.8 Format poche, côté moteur

Branche `claude/tache-6-8-format-poche`, créée depuis `origin/lot-1-clarte`. Lançable tout de suite.

1. Ajouter la clé `4.33x7.09` (11 × 18 cm) à `TRIM_FORMAT_IDS` et à `TRIM_FORMATS` (`packages/fabrication/src/formats.ts`). Libellé : « Poche, 11 × 18 cm ».
2. Amazon (aide KDP G201834180 et GVBQ3CMEQW3W2VL6, lues le 20/12) : taille personnalisée acceptée si largeur de 4 à 8,5 po et hauteur de 6 à 11,69 po ; marges extérieures de 0,25 po au moins sans fond perdu, 0,375 avec ; reliure 0,375 (24 à 150 pages), 0,5 (151 à 300), 0,625 (301 à 500), 0,75 (501 à 700), 0,875 (701 à 828). Un test compare TOUS les formats et `gouttiereIn` à ces minimums. Retirer de `A_CONFIRMER` seulement ce que ces lignes prouvent. Le nombre de pages maximal d'une taille personnalisée n'est pas publié : il entre dans `A_CONFIRMER`.
3. Colonne de 50 caractères au moins, corps de 9 pt au moins. Si les deux ne tiennent pas, garder 9 pt et écrire la mesure réelle dans `DECISIONS.md` (D-174). Ne pas relâcher le contrôle pour les autres formats.
4. Couverture, dos et quatrième : vérifier la géométrie avec ce format (dos mince compris).
5. Schémas : les quatre modèles doivent rester lisibles (minimum déjà imposé par `controlerSchema`). Un schéma trop chargé est refusé avec une consigne de raccourcir, jamais rétréci sous le minimum. Utiliser les marges de `formats.ts` ; s'il faut toucher `packages/visuals/src/modeles/format.ts`, supprimer la copie des marges plutôt que d'en ajouter une.
6. `scripts/lib/livre-github/lancer.ts` : accepter la nouvelle clé.
7. Les trois formats existants et un livre sans format se rendent comme avant (test avant/après).

Interdits : `apps/studio/**`, `packages/shared/**`, `schema.prisma`, `execute.ts`.

## 6.9 Changer la taille d'un livre déjà écrit

Après 6.8, 3.3-b et les écrans 3.8d et 3.8e. Branche `claude/tache-6-9-changer-taille`.

1. Commande `changer_format` (contrat `packages/shared/src/console/commandes.ts`) : langue et format voulus.
2. Le texte n'est jamais modifié, aucun appel payant. Nouvelle mise en page, nouvelle version ; les anciens fichiers restent.
3. Dos, marges, prix conseillé et droits Amazon recalculés avec le nouveau nombre de pages.
4. Image de couverture aux mauvaises proportions : le dire avec la taille attendue, ne jamais déformer.
5. Schéma illisible à cette taille : la fabrication s'arrête en le nommant.
6. Écrans : format poche dans « Nouveau livre » ; bouton « Changer la taille du papier » sur la page du livre, avec confirmation. Un test compare la liste de l'écran à `TRIM_FORMAT_IDS`.
7. Refus pendant qu'un livre est en cours d'écriture, avec une phrase simple.

## 6.10 Estimer les pages selon le format

Après 6.8 et 3.5-b. Branche `claude/tache-6-10-estimation-pages`.

1. `packages/fabrication/src/pages.ts` estime le nombre de pages sans tenir compte du format : 18 000 mots donnent 99 pages estimées, 84 réelles au poche et 71 en 6×9. L'écart toléré est de ±8 (`fabrication.ts:964`) : une première fabrication peut sortir rouge sans défaut du livre.
2. Estimer selon le format, étalonné sur des rendus réels des quatre formats à 5 000, 25 000 et 50 000 mots.
3. Si le nombre réel sort quand même de la tolérance, recalculer dos, marges et couverture avec le nombre réel, une seule fois, sans appel payant.
4. Le contrôle et sa tolérance ne sont pas relâchés.
