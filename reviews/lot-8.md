# Relecture adversariale — lot 8 (Studio UI)

Deux sous-agents indépendants, docs/17 §5, lancés sur le commit `fcf1781..8d128b2`
(socle, atelier, point de contrôle, suite Playwright).

- **Conformité** — docs/14 intégral, plus docs/02, docs/06 §6, docs/10 §1, docs/15 §2 bis,
  docs/16 §1, docs/17 §4 : 5 écarts critiques, 13 importants, 12 mineurs.
- **Casseur** — 6 casses critiques, 12 importantes, 7 « verts menteurs » du harnais.

Les deux rapports se recoupent sur trois points (le vocabulaire des commandes, le mode
avancé du wizard, les assertions increvables) : ils l'ont trouvé par des chemins
différents, ce qui est le meilleur signe qu'un défaut est réel.

---

## Ce que la relecture a trouvé, et qui a été corrigé

### Deux défauts rendaient le Studio inopérant en production

**Le vocabulaire des commandes était inventé** (Conformité C1, Casseur C2). `COMMAND_NAMES`
fixe neuf noms depuis le lot 1 ; le Studio en utilisait huit autres, **sans une seule
intersection**. `commandPayloadSchema` étant `.strict()`, chaque ligne posée dans
`CommandQueue` était une ligne que le worker aurait refusée. Un test du lot 1
(`pipeline.test.ts:708`) interdisait littéralement la forme que le lot 8 écrivait.
« Générer » créait donc un livre qui restait `draft` pour toujours, et « Valider ce livre »
affichait un message de succès pour une action qui n'aurait jamais lieu.

**Le wizard proposait des publics inexistants** (Conformité C2). « Initié » et
« professionnel » ne figurent dans aucun référentiel : l'annexe 99 L.2bis en fixe cinq, et
`audienceValueSchema` refuse le reste à la sortie de S1. Le livre entrait en base, puis le
pipeline cassait à sa **première étape**. La faille venait d'un `audience: z.string()`
recopié à la main au lieu d'`audienceSchema`.

Dans les deux cas, **mes propres tests e2e certifiaient la divergence** : l'un interrogeait
la base avec les noms inventés, l'autre cliquait « Professionnel ».

### Quatre calculs mentaient sur l'écran qui décide de publier

- **Le reproche disparaissait** (Casseur C1). Le Studio lisait `problem` et `fix` ;
  `chargeSchema` dit `explanation` et `suggestion`. Lecture permissive → charge amputée :
  la citation s'affichait, le reproche jamais. L'exigence UX 5 était rompue sur toute
  donnée réelle, et verte en test parce que la fixture écrivait les mêmes champs inventés.
- **« Aucune cible sous le seuil » sur un tribunal qui n'avait pas siégé** (Casseur C4). Le
  rapport lisait le dernier run, pas le dernier run ayant jugé.
- **Un juge non rejugé sortait du calcul** (Casseur I7). En ne gardant que la dernière
  boucle globale, une cible dont un juge n'avait jamais retiré sa charge s'affichait
  « Accepté ».
- **`passed` valait `true` sur zéro verdict** (Casseur I8) — un « accepté » par défaut dans
  le code qui décide de publier.

### L'heure de reprise était celle de l'incident

(Casseur C5.) Le motif de pause porte deux horodatages ; une expression régulière maison
prenait le premier. L'écran annonçait 09:12 pour une reprise réelle à 14:30, et rien
n'écartait une heure passée. Le Studio appelle désormais `parseResetHint`, celui dont le
worker se sert pour **décider** — deux analyseurs pour une même phrase, c'est un écran qui
contredit le moteur.

### Une base injoignable faisait tomber tout le Studio

(Casseur C6.) `prisma()` lève sans `DATABASE_URL`, et l'appel était hors du `try` d'un
composant rendu par la coque racine. Toutes les routes affichaient l'erreur générique de
Next — sur exactement le cas que l'exigence UX 4 vise, et le plus probable au premier
lancement. Une ligne déplacée.

### Le produit était incomplet, et ne le disait pas

Écrans absents sans aucune mention : **Journal** (sa fonction de lecture existait et
n'était appelée par personne), **Réglages**, **écran Publication** de docs/15 §2 bis.
Sous-exigences avalées : les deux vues commutables de la couverture, la vignette 80 px, les
zones de sécurité, le code-barres, la 4e relue, les scores des juges en marge du manuscrit,
le bouton « régénérer avec consigne », la validation humaine des faits, les compteurs et le
flux d'événements du tableau de bord, la grille de couvertures — **aucune balise `img` dans
quatorze écrans**. Toutes livrées.

### Sept verts menteurs dans le harnais lui-même

- `Number(null) === 0` : une barre de progression **absente** passait le test de
  « progression honnête ».
- Le test de l'indicateur d'activité vérifiait le libellé **au repos**.
- Le compteur de clics d'UX 1 était incrémenté par le test lui-même.
- « Contrastes AA » n'était testé par rien.
- Le websocket — nommé dans le gate — n'était exercé par aucun test, et son assertion
  acceptait les deux issues.
- La borne « lisible en moins de deux minutes » ne tenait que par la petitesse de la scène.
- `pnpm gate e2e-ui` gardait le drapeau de réutilisation de build en sautant l'étape qui la
  produit : GATE VERT sur un `.next` vieux de trois jours.

Et la fixture écrivait **trois formes que le pipeline ne peut pas produire** (charges,
composition de couverture, motif de pause français rédigé à la main). C'est le mécanisme le
plus dangereux du lot : deux erreurs qui se confirment l'une l'autre.

---

## Ce qui a été jugé sain

À porter au crédit du lot, les deux relecteurs le disent :

- Le Studio n'exécute rien — prouvé par la bonne assertion, celle qui vérifie que l'édition
  reste `awaiting_review` après validation.
- `server-only` en tête de la couche de données, rendu serveur systématique, aucun cache
  maison.
- La progression passe par `runProgress` du DAG partagé, avec repli à 0 sur plan illisible
  plutôt qu'un chiffre inventé.
- `epubcheck NON EXÉCUTÉ` distingué de « refusé » : la doctrine « un contrôle absent n'est
  pas un contrôle vert » est tenue là où elle compte.
- Le jeu de prompts affiché est celui **gelé du run**, pas les gabarits du dépôt.
- La palette tient AA sur les onze couples réels, dans les deux thèmes — vérifié par calcul
  par le relecteur, puis **mesuré en continu** par un test.
- Le harnais Playwright résiste à ce qu'on lui oppose : base séparée par étiquette de
  suite, port occupé détecté, PostgreSQL arrêté → rouge, scène incomplète refusée, filtre
  d'étape inconnu → sortie 2.
- Les quatre parcours non livrés sont des `test.fixme` **nommés**, visibles au rapport.

---

## Ce qui reste, et pourquoi

Tout est daté en **D-032**. Trois choses méritent d'être dites ici :

1. **`CoverDesign.layers` porte deux formes** — celle de l'éditeur (docs/11 §3, D-012) et
   la composition figée que la fabrication y écrit depuis le lot 5 en contournant le schéma
   miroir. J'ai commencé à unifier, puis reculé : cela réécrivait des décisions et des
   tests du lot 5 délibérés. Le Studio lit donc la forme réelle par un lecteur testé, et
   l'unification est du lot 9, avec l'éditeur qui en a besoin.
2. **Aucun consommateur ne lit `CommandQueue`** : le worker ne connaît pas encore cette
   table. Les commandes sont désormais écrites dans le vocabulaire qu'il attendra, et les
   messages de succès disent « le worker la prendra », pas « c'est fait ».
3. **L'éditeur de manuscrit, l'éditeur de couverture et l'édition des prompts** restent
   absents — les trois seules sous-exigences de docs/14 §2 encore ouvertes.

**Enseignement du lot.** Le vert menteur du lot 7 venait des données de test ; celui du lot
8 vient d'un cran plus haut — de la **forme** des données. Un cast TypeScript vers une
structure inventée ne proteste jamais : il rend `undefined` et l'écran affiche du vide avec
aplomb. Trois défauts de ce lot sont exactement cela, et les trois étaient verts parce que
la fixture avait inventé la même forme que l'écran. La parade est mécanique et vaut pour la
suite : **tout JSON lu ou écrit passe par son schéma miroir**, dans le produit comme dans
les fixtures.
