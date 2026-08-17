-- La page d'autorité de l'auteur et ses profils publics (D-158).
--
-- Le `@id` du nœud `Person` des livres était dérivé du nom (`{site}/auteurs/{slug}`). Le
-- site sert sa fiche sous `/fr/equipe/{slug}` : le livre déclarait donc une entité qui ne
-- correspondait à aucune page, et qu'aucun moteur ne pouvait fusionner avec celle du site.
-- L'URL appartient à la PERSONNE, pas à la fabrication : elle vit ici.
--
-- Les deux colonnes sont facultatives. `pageUrl` à NULL conserve exactement l'ancien
-- comportement dérivé — aucune ligne existante ne change de sens.
ALTER TABLE "AuthorPersona" ADD COLUMN "pageUrl" TEXT;
ALTER TABLE "AuthorPersona" ADD COLUMN "sameAs" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
