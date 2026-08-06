# Relecture adversariale — lot 9 (Éditions & mises à jour)

Deux sous-agents indépendants, docs/17 §5, sur les commits `23bb45c`, `9d73deb`, `c2ce5d3`.

- **Conformité** — docs/15 intégral, plus docs/13 §3/§3 bis, docs/06 §5, docs/02 §3,
  docs/12 §2, docs/14 §2 : 5 écarts critiques, 10 importants.
- **Casseur** — 7 casses critiques, 17 importantes, 10 « verts menteurs ».

Les deux ont **mesuré** les plans en exécutant `buildUpdateRunPlan` hors tests, et sont
arrivés indépendamment au même chiffre sur le défaut central. C'est le meilleur signe qu'un
défaut est réel — et c'était le mien.

---

## Le défaut central : la promesse chiffrée était fausse

`update-chapter` sur UN chapitre coûtait **65 % du quota d'un livre entier** (79 % si le
chapitre était le premier), là où docs/15 §2 promet « un douzième ». Mon commit affirmait
pourtant, mot pour mot, que la correction du sens de fermeture « rend vraie la promesse
chiffrée ».

La cause : le DAG mêle deux natures d'arêtes que rien ne distinguait. Les arêtes de
**donnée** (`E3:chapitre:3 → E4:chapitre:3` — le résumé se calcule sur le texte) et les
arêtes d'**ordre** (`TRIBUNAL:chapitre:3 → E2:chapitre:4`, qui n'existe que pour que les
chapitres s'écrivent dans l'ordre ; `DOUBLE-JURY → I2:visuel:N`, qui retient le départ des
visuels). Propager les descendants à travers les secondes réécrivait tous les chapitres
suivants et reconcevait les vingt et un visuels.

docs/15 §1 décrivait pourtant le bon comportement : « réécriture ciblée → juges sur diff →
**passes globales allégées** → re-fabrication ».

**Corrigé** (`fd4a32b`). Mesuré après : update-chapter **6 %**, update-visuals 8 %,
refresh-facts 22 %, refabricate 0 %.

**Et mon test était le vert menteur.** Il s'appelait « ne réécrit QUE les chapitres
demandés » et vérifiait l'absence du chapitre 2 quand on demandait le 3 — un ASCENDANT,
absent par construction dès que la fermeture va vers l'aval. Le chapitre 4 était au plan et
n'était vérifié nulle part. Le test mesure désormais le COÛT, seule grandeur que le dossier
engage.

---

## Corrigé dans ce lot

- **La promesse chiffrée** (ci-dessus), avec le test de coût qui manquait.
- **`approve-checkpoint` posait « prêt à publier » sur un livre sans un chapitre écrit.**
  `porte === undefined` couvrait deux situations opposées : « c'est le point de contrôle
  final » et « aucune porte n'était franchissable ». Le commentaire du code nommait
  exactement le danger, et le code le faisait. Chemin réel : l'écran est ouvert, le run
  échoue en arrière-plan, l'utilisateur clique « valider ». Le test existait — il
  s'arrêtait à l'étape et ne regardait ni l'édition ni le livre, c'est-à-dire une
  assertion avant le vrai dégât.
- **Les phrases de coût du Studio**, qui répétaient le chiffre faux, et qui **avouent**
  désormais les trois ciblages non tenus (voir dette).
- **La checklist du kit** : le worker écrivait ses cases à la main, deux états pour quatre
  situations. Il utilise le module testé.

---

## Non corrigé, daté en D-033 — et c'est ce qui empêche de clore le lot

Par ordre de gravité. Aucun n'est un « détail » : ce sont des chemins réels.

1. **`translate-sync` supersède l'édition FRANÇAISE publiée et crée une édition FR vide.**
   Le plan ne contient que des étapes EN, mais l'édition créée est FR : la 1.0 (celle qui
   porte l'ASIN, les exports, la couverture) passe `superseded`, et la nouvelle édition
   courante ne contient aucun fichier.
2. **Une traversée de chemin par `fileName`** dans le kit KDP : `join(targetDir, nom)`
   résout les `..`, et le manifeste annonce le chemin échappé comme faisant partie du kit.
3. **`INCOMPLET.md` ne disparaît jamais** quand l'ASIN arrive : le cycle normal régénère
   dans le même dossier, et des deux fichiers contradictoires c'est celui en majuscules que
   l'humain croit. Même mécanique pour un `livre.epub` périmé laissé dans un kit —
   c'est un fichier qu'on téléverse chez Amazon.
4. **Un run de mise à jour échoué supersède définitivement la bonne édition** : le
   `superseded` est posé au lancement, dans la transaction, et rien ne revient en arrière.
5. **L'ASIN n'est pas repris par l'édition suivante** : chaque mise à jour recasse le
   paquet web et redemande une donnée déjà saisie — la « vente perdue » de docs/15 §2 bis,
   réintroduite à chaque édition.
6. **Le réveil de quota marque `running` AVANT d'avoir réussi à enfiler** : si Redis est
   indisponible au moment exact de la reprise, le run reste `running` avec rien en file, et
   le battement ne le reverra jamais. Le défaut que le lot 9 corrigeait, décalé d'un cran.
7. **Les éditions de langue traduite naissent sans `campaignCode`** — docs/15 §2 bis dit
   « chaque `Edition` naît avec le sien ».
8. **Trois ciblages promis et non tenus** : `update-visuals` ignore `figKeys`,
   `translate-sync` retraduit tout le livre, `refresh-facts` revérifie tous les faits.
   Dits à l'écran depuis `fd4a32b`, pas encore implémentés.
9. **Une commande prise puis abandonnée n'est reprise par personne** : `CommandQueue` n'a
   ni `startedAt` ni bail, et un `SIGKILL` laisse la ligne `processing` pour toujours.
10. **Rien ne chaîne `translate-sync` après une mise à jour FR** : l'édition sort avec le
    nouveau chapitre en français et l'ancien en anglais, sous le même numéro de version.

---

## Ce qui a été jugé sain

- La mécanique d'édition : `1.9 → 1.10`, ancienne `superseded` jamais supprimée, changelog
  d'intention puis mesuré, sans jamais écraser une main humaine.
- Le `campaignCode` : tirage cryptographique uniforme, `@unique` en base, **jamais
  réécrit**, non modifiable par l'UI.
- `refabricate` tient sa promesse « zéro LLM », avec un garde-fou runtime qui le dirait si
  ça changeait.
- Les refus explicites du plan partiel, **doublés en français à l'écran avant la dépense**.
- La zone ARGENT : aucun chemin trouvé faisant sortir un chiffre faux.
- La prise de commande est réellement atomique ; le verrou « un seul run actif » tient.
- La convention de numérotation des chapitres est cohérente aux six endroits qui la
  portent — le piège signalé par deux escouades est refermé.
- Le réveil des pauses quota est branché, exercé, et verrouillé par un test de câblage
  vérifié par mutation.

---

## Enseignements du lot

**Le vert menteur a encore changé d'étage.** Lot 7 : les données de test. Lot 8 : leur
forme. Lot 9 : **le sens de l'assertion**. Un test peut porter le bon nom, viser la bonne
fonction, et regarder du mauvais côté du graphe. « Le chapitre 2 n'est pas là » est vrai et
sans intérêt quand la question est « le chapitre 4 y est-il ? ». La parade n'est pas une
règle de plus : c'est de **mesurer la grandeur que le document engage**. Le dossier promet
un coût ; le test doit compter un coût, pas une présence.

**Deux relecteurs indépendants valent mieux qu'un plus long.** Les six défauts les plus
graves ont été trouvés par les deux, par des chemins différents — l'un en lisant docs/15
ligne à ligne, l'autre en exécutant le code. Aucun des deux seul n'aurait eu la même force
de conviction.

**Une note de forme qui est un angle mort réel** : deux fichiers du dépôt sont encodés en
UTF-16, donc git les traite comme des binaires et `ripgrep` ne les indexe pas. Un fichier
de 32 ko livré sans diff relisible, dans un lot dont la règle est la relecture
adversariale, échappe à la relecture par construction. À convertir en UTF-8.
