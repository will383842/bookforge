# Consignes de codage, septième vague (parties A de 5.3, 5.5 et 6.6)

Base lue : `lot-1-clarte` à `baaeb98` (20/12/2026). Revérifier les numéros de ligne avant de coder.

## 1. Cadre commun

- Appliquer le cadre de `CONSIGNES-VAGUE-2.md` (l.3) et le § 1 de `CONSIGNES-FIN-DE-LIVRE.md` (règles des parties A).
- Base `origin/lot-1-clarte`. PR en brouillon vers `lot-1-clarte`.
- Chaque lot crée exactement deux fichiers neufs dans `apps/worker/src/clarte/` : le module et son test. Aucun fichier existant n'est modifié.
- Besoin d'un autre fichier : arrêt et « ESCALADE ».
- Modules purs : ni base, ni réseau, ni horloge, ni appel IA. Même entrée, même sortie. Les entrées ne sont jamais modifiées.
- `EtatControle` s'importe de `./inspiration` (type).
- Écrire les tests d'abord et montrer dans la PR qu'ils échouent avant le code.
- Textes des tests inventés. Aucun extrait du « Second », aucun vrai nom d'inspiration.
- Preuves à coller dans la PR :
  - `pnpm vitest run <fichier de test>` ;
  - `pnpm typecheck` ;
  - `pnpm eslint` et `pnpm prettier --check` sur les deux fichiers.
- Texte de la décision dans la description de la PR, sans numéro.

## 2. Ordre

- Les quatre lots partent ensemble : aucun ne dépend d'un autre.
- Si les places manquent : lot 1, lot 4, lot 2, lot 3.
- Relecture des lots 1 (texte du livre) et 4 (prix affichés) : deux Sonnet (exactitude, données ou argent) et un Opus.
- Relecture des lots 2 et 3 : une Sonnet.

## 3. Lot 1, tâche 5.5-A1 : les constats de W5 deviennent des corrections

Branche `claude/tache-5-5a1-corrections-faits`.
Fichiers : `corrections-faits.ts`, `corrections-faits.test.ts`.

### Existant
- `factFindingSchema` et `factCheckReportSchema` : `packages/shared/src/schemas/prompts/reecriture.ts`, vers l.325-380.
- `extraireEditions` ignore ces constats : ils n'ont ni `chapterId`, ni `before`, ni `after` (`edits.ts`, `normaliserEdition`). Rien n'est corrigé et rien ne le dit.
- À réutiliser, sans recopier : `AnchoredEdit`, `appliquerEditions`, `resoudrePiece` (`../edits`) ; `FaitPourPrompt` (`./faits`) ; `normaliserTypographie` (`@bookforge/shared`).

### Interface
```ts
type PieceACorriger = Pick<PieceEcrite, "position" | "kind" | "title" | "content">; // import type de ../context

type MotifNonCorrige =
  | "passage-introuvable" | "passage-ambigu" | "phrase-incomplete" | "zone-protegee"
  | "valeur-absente-des-faits" | "sans-proposition" | "constat-contradictoire"
  | "chevauchement" | "non-tranche";

interface CorrectionFait { position: number; edition: AnchoredEdit; constat: FactFinding }
interface ConstatNonCorrige { claim: string; location: string; motif: MotifNonCorrige; detail: string }
interface PlanCorrections {
  corrections: CorrectionFait[];
  nonCorriges: ConstatNonCorrige[];
  avertissements: string[];
}

function preparerCorrections(
  rapport: FactCheckReport,
  pieces: readonly PieceACorriger[],
  faits: readonly FaitPourPrompt[],
  langue: string,
): PlanCorrections

interface ResultatCorrections { etat: EtatControle; restants: ConstatNonCorrige[]; positionsARelire: number[] }

function verifierCorrections(
  plan: PlanCorrections | null,
  piecesApres: readonly PieceACorriger[],
  langue: string,
): ResultatCorrections
```

### Règles de `preparerCorrections`
1. `sourcee` avec `conserver` : rien à faire, rien à signaler.
2. `sourcee` avec `supprimer` : `constat-contradictoire`. Tout autre statut avec `conserver` : idem.
3. Retrouver `claim` au caractère près, puis après `normaliserTypographie`. Ne jamais comparer de façon plus lâche.
   - Une seule occurrence dans tout le livre : c'est la pièce, même si `location` dit autre chose.
   - Plusieurs : prendre `location` avant la première virgule, la passer à `resoudrePiece`. Il faut une seule occurrence dans cette pièce, sinon `passage-ambigu`.
4. `edition.chapterId` vaut `String(position)`.
5. `suggestedText` présent et non vide : il remplace `claim`, après le contrôle des valeurs.
   - Tout nombre ou toute date en chiffres doit figurer dans `claim` ou `date` des faits. Si `factId` est donné, seul ce fait compte ; `factId` inconnu : refus.
   - Comparer les nombres sans les espaces de milliers (simple, insécable, fine), avec virgule et point décimaux équivalents. « 10 » n'est pas « 100 ».
   - Tout mot à majuscule hors début de phrase doit figurer dans ces faits ou dans le passage d'origine. Pour un constat `nom-propre`, dans les faits seulement.
   - Sinon : `valeur-absente-des-faits`.
6. `supprimer` sans `suggestedText` : retirer seulement une phrase entière.
   - Elle commence au début du paragraphe ou après une fin de phrase, et se termine par `.`, `!`, `?` ou `…`, guillemet fermant compris.
   - `before` contient la phrase et une espace voisine ; `after` vaut `""`. Ni double espace, ni paragraphe vide.
   - Morceau de phrase, ou seule phrase du paragraphe : `phrase-incomplete`.
7. Titre, tableau, liste, citation `>` ou balise `{{…}}` touchés : `zone-protegee`, même avec une proposition.
8. `sourcer` ou `attenuer` sans `suggestedText` : `sans-proposition`.
9. Deux corrections qui se chevauchent : garder la plus grave, à égalité la première. L'autre : `chevauchement`.
10. Chaque entrée de `unverifiable` : `non-tranche`.
11. Totaux du rapport différents du nombre de constats `orpheline`, `contredite` ou `imprecise` : avertissement, sans changer l'état.

### Règles de `verifierCorrections`
- `plan` nul (rapport absent ou illisible) : `non_fait`.
- Pour chaque correction : l'ancien passage a disparu de la pièce et le nouveau y est. Si le nouveau texte contient l'ancien, vérifier seulement la présence du nouveau.
- Un constat non corrigé ou une correction absente : `echoue`.
- Aucun constat à corriger, ou tout est appliqué : `reussi`.
- `positionsARelire` : pièces corrigées, triées, sans doublon.

### Tests rouges attendus
- Témoin : `extraireEditions` rend `[]` sur un rapport W5 valide ; `preparerCorrections` rend une correction pour ce même rapport.
- « 273 » remplacé par « 237 » présent dans le fait ; refusé si 237 n'est dans aucun fait.
- « 10 » refusé quand le fait dit « 100 » ; « 1 200 » accepté avec les trois sortes d'espace.
- Phrase entière supprimée proprement ; moitié de phrase non supprimée et signalée.
- Passage présent dans deux chapitres : choisi par `location`, sinon ambigu.
- Apostrophe droite dans `claim`, courbe dans le livre : trouvé.
- `$&` dans `suggestedText` : posé tel quel par `appliquerEditions`.
- Zone protégée, chevauchement, constat contradictoire, rapport nul, rapport vide.
- Bout en bout : `preparerCorrections`, puis `appliquerEditions`, puis `verifierCorrections` rend `reussi`.

### Limites à écrire en tête du module
- Un nombre en toutes lettres n'est pas contrôlé.
- Supprimer une phrase peut laisser « Ce chiffre… » orphelin dans la suivante : d'où `positionsARelire`.

### Partie B (plus tard)
- `persist.ts` l.609 : persisteur propre à W5, seulement en `clarte-1`. Les anciens livres gardent le persisteur actuel.
- Avant tout branchement, vérifier que les identifiants donnés à W5 sont ceux de `faits`. Ceux de la table `Fact` sont différents.
- `PersistInput` ne porte ni l'option ni les faits : il faut toucher `execute.ts`, donc attendre qu'il soit libre.
- Réutiliser `exigerApplication`. Garder `nonCorriges` dans la sortie de l'étape pour 5.6.
- **Argent** : dès que W5 écrit, `runRejudgeDiff` (`tribunal.ts`, vers l.1588) rejuge les chapitres touchés. Compter ces appels dans l'estimation et le plafond.

## 4. Lot 2, tâche 5.5-A2 : citations et copies comparées aux sources

Branche `claude/tache-5-5a2-citations`.
Fichiers : `citations-sources.ts`, `citations-sources.test.ts`.

### Existant
- `sourceRefSchema` (`packages/shared/src/schemas/common.ts` l.106) : `quote` est facultatif. Il est enregistré dans `Fact.sourceQuote`, nul s'il manque.
- `normalizeForQuoteSearch` (`@bookforge/tribunal`) : à réutiliser pour normaliser.
- Z5 (`persist.ts` l.272) vérifie les citations du livre, pas celles des sources. Ne pas y toucher.

### Interface
```ts
interface SourceEnregistree { factId: string; url: string; quote: string | null }
interface PassageCite { ou: string; passage: string }
interface CitationDeformee extends PassageCite { factId: string; attendu: string }
interface CopieLongue extends PassageCite { factId: string; mots: number }
interface ResultatCitations {
  etat: EtatControle;
  exactes: number;
  deformees: CitationDeformee[];
  copies: CopieLongue[];
  nonRattachees: PassageCite[];
  sourcesSansCitation: string[];
  detail: string;
}
const SEUIL_COPIE_MOTS = 25;

function controlerCitations(
  textes: readonly TexteAControler[],                // type de ./inspiration
  sources: readonly SourceEnregistree[] | undefined,
  options?: { seuilCopieMots?: number },
): ResultatCitations
```

### Règles
1. Passage cité : texte entre `«»`, `“”` ou `""`, ou bloc de lignes `>`, d'au moins 5 mots. Plus court : ignoré (terme, titre).
2. Comparer des suites de mots (lettres et chiffres) après `normalizeForQuoteSearch`. Les accents comptent.
3. Passage avec `[…]` ou `[...]` : chaque morceau doit se trouver dans la même source, dans l'ordre.
4. Classement :
   - exacte : suite entière trouvée dans une source ;
   - déformée : au moins 4 mots consécutifs communs, et plus longue sous-suite commune d'au moins 70 % des mots du passage. Garder la source la plus proche, à égalité la première ;
   - sinon `nonRattachees` : dialogue, exemple ou citation sans source. Information, pas un échec.
5. Copie : hors passages cités, suite d'au moins `seuilCopieMots` mots consécutifs commune avec une source. Rendre la plus longue, une seule fois. Une suite ne traverse ni une balise `{{…}}`, ni un passage cité.
6. État :
   - `sources` indéfini, aucun texte, ou sources présentes mais toutes sans citation : `non_fait` ;
   - `sources` vide : `reussi`, détail « aucune source à comparer » ;
   - une déformée ou une copie : `echoue` ;
   - sinon `reussi`, en nommant dans `detail` le nombre de sources sans citation.

### Tests rouges attendus
- Citation exacte avec apostrophe, guillemets ou espaces différents : exacte.
- Un mot changé ou « pas » retiré : déformée, avec le texte attendu.
- `[…]` correct ; morceaux dans le désordre : pas exacte.
- Dialogue inventé : `nonRattachees`, état `reussi`.
- 25 mots copiés hors guillemets : `echoue` ; 24 : `reussi` ; les mêmes entre guillemets : pas une copie.
- Les quatre cas d'état, dont « toutes sans citation » qui ne donne jamais `reussi`.
- Guillemet ouvert jamais fermé : pas de plantage, le reste du texte est contrôlé.
- Livre de 25 000 mots et 100 sources : moins de 5 secondes.

### Limites
- Une source en langue étrangère citée en français n'est pas rattachée.
- Une citation entièrement inventée n'est pas prouvée fausse : elle sort dans `nonRattachees`.
- Ce n'est pas un contrôle de plagiat sur internet.

### Partie B (plus tard)
- Après W6, sur les pièces finales, en lisant `Fact.sourceQuote` ; `execute.ts` doit être libre.
- `non_fait` et `echoue` bloquent la fin du livre (R32) et s'affichent tels quels.
- Envoyer `nonRattachees` au juge `X-exactitude`.

## 5. Lot 3, tâche 5.3-A : une liste unique et courte de corrections

Branche `claude/tache-5-3a-choix-corrections`.
Fichiers : `choix-corrections.ts`, `choix-corrections.test.ts`.

### Existant
- `Charge` (`packages/shared/src/schemas/judge.ts`) : `criterion`, `severity`, `quote`, `location`, `explanation`, `suggestion?`.
- `chargesDesVerdicts` (`tribunal.ts` l.662) : trois reproches par juge, huit au total, sans dédoublonner. Le budget est servi dans l'ordre des juges, pas par gravité.
- `findUnverifiableQuotes` et `normalizeForQuoteSearch` (`@bookforge/tribunal`) : à réutiliser.

### Interface
```ts
interface RefusDeJuge { judgeKey: string; charges: readonly Charge[] }
interface ReprocheChoisi extends Charge {
  judgeKey: string;
  aussi: { judgeKey: string; explanation: string; suggestion?: string }[];
}
interface ChoixCorrections {
  retenus: ReprocheChoisi[];
  reportes: ReprocheChoisi[];
  citationsIntrouvables: { judgeKey: string; quote: string }[];
}
const REPROCHES_MAX = 5;

function choisirCorrections(
  refus: readonly RefusDeJuge[],
  texte: string,
  options?: { maximum?: number; bloquantsSeulement?: boolean },
): ChoixCorrections
```

### Règles
1. Reproche dont la citation n'est plus dans `texte` : `citationsIntrouvables`, jamais retenu.
2. Doublons : citations normalisées égales, ou l'une contenue dans l'autre. Garder le mieux classé, mettre les autres dans `aussi`.
3. Ordre :
   - d'abord `X-exactitude`, gravité `majeur` puis `important` ;
   - puis tous les autres par gravité : `majeur`, `important`, `mineur` ;
   - à égalité : `X-exactitude`, `L12-clarte`, `H-harmonie`, `V-voix`, `L-lecteur`, puis juge inconnu ;
   - puis la position de la citation dans le texte, puis l'ordre reçu.
4. `retenus` : les `maximum` premiers (5 par défaut). Le reste va dans `reportes`, dans l'ordre.
5. `bloquantsSeulement` : retenir seulement les `majeur` d'un juge autre que `L-lecteur`. Le reste va dans `reportes`.
6. `maximum` nul, négatif ou non entier : erreur claire.
7. Le module ne compte pas les tours : ce compte se lit en base (partie B).

### Tests rouges attendus
- Six reproches : cinq retenus, un reporté, aucun perdu.
- Un fait `important` passe avant un `majeur` de voix ; un fait `mineur` passe après.
- Même passage visé par deux juges : un seul reproche, l'autre dans `aussi`.
- Trois citations emboîtées : même résultat quel que soit l'ordre des juges.
- Citation disparue écartée et signalée.
- `bloquantsSeulement` : `majeur` de `L-lecteur` reporté.
- Entrée vide : trois listes vides. Juge inconnu : gardé, classé dernier à gravité égale.

### Partie B (plus tard, après 5.2-B et 4b.1)
- `tribunal.ts`, en `clarte-1` : appel à la place de `chargesDesVerdicts`.
- `passForJudge` (`packages/tribunal/src/loop.ts` l.132) : vérifier les cinq juges de clarté. Pour une clé absente de la table, elle rend `undefined`.
- Le nombre de corrections déjà faites se relit en base, sinon une reprise en donne une de plus.
- 5.4 réutilise la fonction ; second tour avec `bloquantsSeulement`. Jamais de troisième tour.

## 6. Lot 4, tâche 6.6-A : la fiche Amazon au format de la console

Branche `claude/tache-6-6a-fiche-amazon`.
Fichiers : `fiche-amazon.ts`, `fiche-amazon.test.ts`. Ne pas confondre avec `fiche.ts` du même dossier (fiche de chapitre).

### Existant
- Lecteur et format : `apps/studio/src/lib/amazon-console/fiche.ts`, commentaire de tête. Le lecteur fait foi.
- Aucun producteur trouvé. `packages/fabrication/src/kit/kdp-kit.ts` écrit `metadonnees.md`, d'un autre format : ne pas y toucher.
- À réutiliser : `kdpPriceSchema` et `KDP_ALLOWED_HTML_TAGS` (`@bookforge/shared`) ; `chercherInspirations` (`./inspiration`).

### Interface
```ts
type PrixFiche = z.output<typeof kdpPriceSchema>;
interface EntreeFicheAmazon {
  titre: string; sousTitre: string | null; auteur: string;
  descriptionHtml: string | null;
  motsCles: readonly string[]; categories: readonly string[];
  prix: readonly PrixFiche[];
  nomsInspiration: readonly string[] | undefined;
}
type ResultatFicheAmazon =
  | { ok: true; markdown: string; avertissements: string[] }
  | { ok: false; erreurs: string[] };

function composerFicheAmazon(entree: EntreeFicheAmazon): ResultatFicheAmazon
function cheminFicheAmazon(codeLangue: string): string // "amazon/fiche-fr.md"
```

### Règles
1. Sections dans l'ordre : `## Titre`, `## Sous-titre`, `## Auteur`, `## Description`, `## Mots-clés`, `## Catégories`, `## Prix conseillé`. Noms en français pour toutes les langues : c'est ce que lit la console.
2. Sans sous-titre : ne pas écrire la section et le dire en avertissement. Jamais de texte de remplissage.
3. Retours Windows ramenés à `\n`, bords vides retirés. Rien d'autre n'est reformulé ni coupé.
4. Erreurs, toutes rendues d'un coup :
   - titre, auteur ou description vides ;
   - titre ou sous-titre de plus de 200 signes, comptés par caractère Unicode (`Array.from`) ;
   - retour à la ligne ou caractère de contrôle dans un champ d'une ligne ou un élément ;
   - ligne commençant par `##` dans un champ : elle casserait la lecture ;
   - balise HTML hors `KDP_ALLOWED_HTML_TAGS`, ou commentaire HTML ;
   - plus de 7 mots-clés, plus de 3 catégories, doublon sans casse ni accents ;
   - élément contenant `·`, `•` ou `|` : le lecteur le couperait ;
   - aucun prix, prix refusé par `kdpPriceSchema`, ou deux prix pour un marché ;
   - `chercherInspirations` ne rend pas `reussi`. Un contrôle `non_fait` bloque aussi.
5. Moins de 7 mots-clés ou de 3 catégories : avertissement. Zéro : erreur.
6. Mots-clés et catégories : une ligne `- ` par élément.
7. Prix : une ligne par marché, dans l'ordre reçu, par exemple `Amazon.fr, ebook : 6,99 EUR`. Deux décimales. Aucun calcul, aucun prix par défaut.
8. `cheminFicheAmazon` : valider avec `codeLangueSchema` ; code invalide : erreur.

### Tests rouges attendus
- Aller-retour : `analyserFiche` (importé seulement dans le test, chemin relatif `../../../studio/src/lib/amazon-console/fiche`) rend les mêmes valeurs, aucun champ manquant, aucun avertissement.
- Même aller-retour avec un seul mot-clé, et avec une catégorie qui contient une virgule.
- Description HTML sur plusieurs lignes rendue au caractère près.
- `## Titre` dans la description : refusé. Balise `script` : refusée.
- 200 signes acceptés, 201 refusés, avec un emoji dans le titre.
- Nom d'inspiration dans un mot-clé : refusé. Liste indéfinie : refusé.
- Deux prix pour `fr` ; aucun prix ; plusieurs erreurs à la fois.
- `fr` et `pt-BR` acceptés ; `../x` refusé.

### Partie B (plus tard)
- `runKdpKit` (`fabrication.ts` l.1322-1500), en `clarte-1` : mêmes données que `writeKdpKit`, déjà réunies à cet endroit.
- Passer `null` si la description manque, jamais `DESCRIPTION_ABSENTE_FR` ni `DESCRIPTION_EN_A_COMPLETER`.
- Prix : remplacer les constantes `PRIX_EBOOK_FR` et `PRIX_EBOOK_EN` (l.1171-1177) par les prix retenus du livre. Relecture argent.
- Publier sous `cheminFicheAmazon` et remplir `ficheAmazon` de l'état quand `scripts/lib/livre-github/**` sera libre.
- Sujet clair et vrais mots des lecteurs : se règle dans les gabarits Z3 et Z4, pas ici.

## 7. Arbitrages du pilote (aucun ne bloque)

- Copie d'une source : 25 mots consécutifs. Valeur de départ, aucun document ne la fixe ; à revoir après le premier livre.
- « Bloquant » correspond à la gravité `majeur` des juges.
- « Faits d'abord » ne vaut pas pour un fait `mineur`, sinon une imprécision sans conséquence prendrait la place d'un vrai défaut.

## 8. Pièges

- Lot 1 : une correction fausse abîme un livre jugé bon. En cas de doute, ne pas corriger et le dire.
- Lot 2 : ne pas faire échouer un livre à cause de ses dialogues.
- Lot 4 : si le lecteur de la console change, le test d'aller-retour doit casser. Ne pas recopier le lecteur dans le test.
- `5.5` seule ne finit pas le travail : sans partie B, le livre n'est toujours pas corrigé. Ne pas la marquer « faite » dans la fiche d'avancement.

## 9. Ce qui attend

- **4b.1** : `plan.ts`, `dag.ts` et `run.ts` sont pris ; dépend de 4a.4-B et 3.1.
- **5.4** : après 5.3 et 6.2-B2. Son tri est déjà couvert par le lot 3.
- **5.6** : après 4b.3 et 5.3 ; ses réponses passent par les commandes et la console.
- **3.4** : après 3.3-b ; tout se joue dans `livre-github` et `livre.yml`, pris.
- **6.6, questions-réponses** : `web-package.ts` fait déjà le reste de la page. Il faut d'abord choisir d'où viennent les vraies questions des lecteurs.
- **6.7** : après 6.6 ; une partie vit dans le dépôt axion-ia, à annoncer au journal des PC.
- **L2** : après 3.2 et 8.1. **L4** : après L2 (argent).
- **L5** : surtout des gabarits, après 8.1.
- **L6** : après L5. T1 autorise la conversion d'unités ; un contrôle des nombres écrit maintenant changerait de règle.
- **L7** : après 6.2-B2.
- **L8** : après 6.6 ; les prix ne couvrent que fr, com, de et co.uk, et les données des autres marchés restent à confirmer.
- **L9** : après L2, qui fixe la version source. `translate-sync` et `diffParChapitre` (`editions.ts` l.322) existent déjà et seront réutilisés.

## 10. Non vérifié

- Le défaut de W5 est déduit de la lecture ; le premier test du lot 1 doit le prouver.
- Les identifiants de faits réellement donnés à W5 n'ont pas été suivis jusqu'au gabarit compilé.
- L'import d'un fichier du studio dans un test du worker : aucune interdiction vue dans la partie lue d'`eslint.config.js`, et aucun précédent trouvé. Si la vérification le refuse : « ESCALADE », sans copier le lecteur.
- La limite de 200 signes vient du dépôt. Amazon peut compter titre et sous-titre ensemble.
- Les seuils de 70 %, 4 mots et 25 mots n'ont été mesurés sur aucun livre.
- Aucun test lancé. Le contenu des PR ouvertes n'a pas été relu, sauf la liste des fichiers de 4a.4-B : aucun en commun avec ces lots.

## 11. Arbitrage du pilote

- Les trois arbitrages du § 7 sont acceptés tels quels.
- Numéros de décision : lot 1 D-190, lot 2 D-191, lot 3 D-192, lot 4 D-193. Chaque lot écrit sa décision dans `DECISIONS.md` sous son numéro, malgré le § 1 : c'est le seul fichier existant qu'il modifie.
- Après les preuves locales, chaque lot lance le contrôle complet de `gate.yml` et ne pousse plus rien une fois qu'il est vert.
- Lot 4 : si l'import du lecteur du studio est refusé par le typage ou le lint, placer le seul test d'aller-retour dans `apps/studio/src/lib/amazon-console/`, qui importe alors le module du worker par chemin relatif. Si cela échoue aussi : « ESCALADE ».
- Un lot livré se note `partiel` dans la fiche d'avancement, jamais « fait ».
