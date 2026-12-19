# Auteur et biographie (demande de Will, 19/12/2026)

## Existe déjà
- Fiche auteur `AuthorPersona` (nom de plume, bio, photo, page web, profils) et écran `apps/studio/src/app/personas`.
- `Z7-page-auteur` : bio courte et longue, faits fournis seulement, les manques sont déclarés.
- Page « À propos de l'auteur » en fin de livre français (`fabrication.ts` l. 479-481), bio au dos (`mise-en-page.ts` l. 260), `bio-author-central.md` dans le kit KDP.

## Manque
1. Choix de l'auteur caché dans « Mode avancé » (`nouveau/formulaire.tsx` l. 345-359) : le mettre à l'étape 1, avec « + Nouvel auteur ».
2. La fiche mélange identité et style d'écriture : le style choisi au lancement doit l'emporter.
3. `photoPath` n'est utilisé nulle part dans la fabrication : dépôt de la photo, page auteur du livre, 4e de couverture.
4. Aucun mot d'ouverture « Pourquoi j'ai écrit ce livre » : une page au plus, tirée des histoires vraies données par Will.
5. Éditions traduites : bio absente (voir `LANGUES.md`).
6. Validation des textes d'auteur à l'accord n° 3.

## Règles
- Aucun fait inventé, y compris pour un nom de plume : pas de diplôme, client, chiffre, ni de personne fictive présentée comme un expert réel.
- Un nom de plume n'a pas de photo d'une autre personne ni de visage fabriqué.
- Le nom est identique partout (couverture, page de titre, fiche Amazon).
- Rattachement : 3.8 (écran), 4a (mot d'ouverture), 6 (page auteur, photo, kit), L5 (langues).

## Page « Auteurs » de la console (Will, 19/12/2026 : « dans la console, comme ça je pourrai la modifier ou l'étoffer »)
- Entrée « Auteurs » dans le menu à gauche : liste des auteurs, « + Nouvel auteur », fiche modifiable à tout moment.
- Champs guidés, tous facultatifs sauf le nom : parcours, ce que j'ai créé, moments marquants et échecs, pourquoi j'écris, photo, site et profils. Saisie en vrac acceptée, enregistrement automatique.
- Aperçu des textes tirés de la fiche (dos, fin du livre, Amazon).
- Chaque livre garde une copie de la fiche utilisée. Un livre fini ne change que par « Mettre à jour la biographie » ; ses fichiers, traductions comprises, sont alors refaits.
- À ajouter à la maquette avant tout code d'écran.
