-- Retour de publication sur `Edition` (D-014, docs/04, docs/15 §2 bis).
--
-- Amazon RENVOIE des informations que l'outil ne peut pas connaître avant la mise en
-- ligne : l'ASIN est attribué à la publication, l'URL de fiche et l'ISBN broché aussi.
-- Ces quatre champs sont donc nullables par construction — un `NOT NULL` ici rendrait
-- toute édition impossible à créer avant sa propre publication.
--
-- `campaignCode` : code du QR de la page 5 (docs/09 §6) et de la page Axion-IA
-- (docs/09 §6 bis). UN SEUL par `Edition`, qui porte déjà le livre, la langue et le
-- numéro de version. Le FORMAT (`?f=p|e`) et la DESTINATION (`?d=news|appel|contact`)
-- sont des paramètres d'URL posés à la fabrication, jamais des composants du code :
-- un `@unique` simple ne saurait porter un axe format (défaut corrigé par D-015 §2).
-- Le code n'est jamais réutilisé ni retiré : des exemplaires papier d'une édition
-- `superseded` circulent pour toujours avec le leur, et un QR imprimé est irrévocable.
--
-- Toutes les colonnes sont ajoutées nullables : la migration est donc sûre sur une base
-- contenant déjà des éditions, sans valeur par défaut à inventer.

ALTER TABLE "Edition" ADD COLUMN "campaignCode" TEXT;
ALTER TABLE "Edition" ADD COLUMN "asin" TEXT;
ALTER TABLE "Edition" ADD COLUMN "amazonUrl" TEXT;
ALTER TABLE "Edition" ADD COLUMN "printIsbn" TEXT;
ALTER TABLE "Edition" ADD COLUMN "webPublishedAt" TIMESTAMP(3);

-- L'unicité porte sur les codes RÉELLEMENT attribués. Postgres autorise plusieurs NULL
-- dans un index unique : les éditions dont le code n'est pas encore posé coexistent sans
-- se gêner, et deux éditions ne peuvent jamais partager un code imprimé.
CREATE UNIQUE INDEX "Edition_campaignCode_key" ON "Edition"("campaignCode");
