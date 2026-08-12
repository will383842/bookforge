-- UN SEUL Export par (édition, type) — D-080, docs/13.
--
-- `Export` était écrit par `prisma.export.create()` à chaque fabrication, alors que le
-- fichier, lui, est RÉÉCRIT SUR PLACE au même chemin. Le livre pilote du 2026-08-12 porte
-- donc SIX lignes `pdf_print` pour un seul `interieur-print.pdf`, dont quatre annoncent une
-- taille que le fichier n'a plus, et un `checksLog` qui décrit une fabrication remplacée
-- depuis. Le kit KDP s'en tirait en triant par date décroissante ; l'onglet Exports du
-- Studio, non — il les afficherait toutes les six.
--
-- Une ligne qui décrit un fichier écrasé ne vaut pas une trace : elle vaut un mensonge. La
-- traçabilité des fabrications successives vit dans `StepState` (ADR-7), pas ici.
--
-- Deux gestes, dans cet ordre. D'abord SUPPRIMER les doublons en gardant le plus RÉCENT par
-- (édition, type) — c'est le seul qui décrive le fichier réellement présent. Puis rendre la
-- situation IMPOSSIBLE plutôt que la corriger après coup (leçon de D-069) : sans cet index,
-- le prochain oubli d'`upsert` reconstituerait le tas en silence.

DELETE FROM "Export" a
  USING "Export" b
  WHERE a."editionId" = b."editionId"
    AND a."type" = b."type"
    AND (a."createdAt" < b."createdAt"
         OR (a."createdAt" = b."createdAt" AND a."id" < b."id"));

CREATE UNIQUE INDEX "Export_editionId_type_key" ON "Export" ("editionId", "type");
