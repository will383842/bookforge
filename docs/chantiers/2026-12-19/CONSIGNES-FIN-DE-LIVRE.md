# Consignes de codage : fin de livre (5.7, 6.4, 6.5, 7.1, 7.2)

Base lue : `origin/lot-1-clarte` à `a4ce699` (20/12/2026). Les numéros de ligne valent pour ce commit : les revérifier avant de coder.
Abréviations : `FAB` = `apps/worker/src/fabrication.ts` ; `VIS` = `apps/worker/src/visuals.ts` ; `PLAN` = `packages/shared/src/pipeline/plan.ts` ; `PDF` = `packages/fabrication/src/print/pdf.ts`.

## 1. Cadre commun

- Reprendre le cadre de `CONSIGNES-VAGUE-2.md` l.3 : départ `origin/lot-1-clarte`, PR en brouillon vers `lot-1-clarte`, fichiers autorisés seulement, aucun secret, aucun appel payant, aucun test affaibli, aucun extrait réel du « Second ».
- **Partie A** : fichiers neufs et purs, lançables maintenant. Ni base, ni appel IA, ni étape de plan. Le réseau est injecté et simulé dans les tests.
- **Partie B** : branchement, en série (§ 7).
- Une partie A ne modifie AUCUN fichier existant : ni `index.ts`, ni `package.json`, ni `DECISIONS.md`, ni `PROGRESS.md`. Le texte de la décision va dans la description de la PR ; la partie B l'inscrit au premier numéro libre.
- Les tests d'une partie A importent le fichier directement. La partie B ajoute l'export.
- État d'un contrôle : `"non_fait" | "reussi" | "echoue"`, valeurs de `packages/shared/src/console/etat.ts` l.50. Ne jamais écrire `ok: true` pour un contrôle non exécuté.
- Nouveau comportement seulement si `chaine: "clarte-1"`. Le test d'or `apps/worker/src/clarte/ancienne-chaine.test.ts` reste vert et inchangé.
- **Aucune migration prévue dans ces cinq tâches.** Si un codeur en découvre le besoin : arrêt et « ESCALADE ».

## 2. Ordre et dépendances

| Partie | Lançable | Attend |
|---|---|---|
| COMMUN-A, 6.4-A, 6.5-A, 7.1-A1, 7.1-A2, 7.2-A, 5.7-A | maintenant, toutes en parallèle | rien |
| 7.1-B0 (contrat console) | dès que `packages/shared` est libre | décision D1 |
| 6.5-B | non | 5.5, 4a.1-B |
| 6.4-B | non | 6.2-B2, 6.5-B, 6.8 (PR 39), PR 40 |
| 7.1-B | non | 7.1-A1, A2, B0, 6.4-B, 4a.5 (`PLAN`) |
| 7.2-B | non | 7.1-B |
| 5.7-B | non | 5.4, 5.2-B, décision D2, `PLAN` libre |

Les dépendances des fiches sont dans `avancement/fiches.json` : l.712 (5.7), l.774 (6.4), l.789 (6.5), l.865 (7.1), l.879 (7.2).

## 3. COMMUN-A : noms d'inspiration

Branche `claude/tache-commun-a-inspiration`.

**Existant.** `controleInspiration`, `normaliser` et `contientMotsEntiers` existent dans `packages/cli/src/lib/essai/controles.ts` l.23-84 (mots entiers, sans casse ni accents). Le worker ne dépend pas de la CLI (`apps/worker/package.json` l.26-32). Les noms vivent dans `analysisSources` (`packages/shared/src/schemas/persona.ts` l.102).

**Créer** `apps/worker/src/clarte/inspiration.ts` et son test.
```ts
interface TexteAControler { ou: string; texte: string }
interface ResultatInspiration { etat: EtatControle; trouves: { nom: string; ou: string }[]; detail: string }
function chercherInspirations(textes: readonly TexteAControler[], noms: readonly string[] | undefined): ResultatInspiration
```
- `noms` indéfini (donnée illisible) : `non_fait`. Liste vide (aucune inspiration choisie) : `reussi`, détail « aucun nom à chercher ».
- Aucun texte fourni : `non_fait`, jamais `reussi`.
- Reprendre la logique de la CLI à l'identique ; ne pas modifier la CLI. La fusion des deux copies viendra plus tard.

**Tests d'abord** : apostrophe courbe, accents, nom coupé par un retour à la ligne, « Marc » absent de « marché », liste indéfinie, nom présent seulement dans la quatrième.
**Limites** : un nom écrit dans une image n'est pas détecté. Un prénom seul qui est aussi un mot courant (« marc de café ») donne un faux positif : fournir des noms complets.

## 4. Tâche 6.4 : contrôle de toutes les pages

### Existant
- `PDF` l.668 mesure déjà toutes les pages (veuves, intertitres, figures cassées, texte hors page). Il manque les pages vides et les en-têtes (l.773-789).
- Aperçus : quatre au plus, l.1111-1166. Ghostscript « NON EXÉCUTÉ » avec `ok: true`, l.1098-1108.
- EPUB : rendu de contrôle « NON EXÉCUTÉ » avec `ok: true`, `FAB` l.743-751.
- J18 est non bloquant et passe après les contrôles bloquants (`FAB` l.1053-1060, `apps/worker/src/maquette.ts` l.9-14).
- **Défaut : le PDF papier semble ne contenir aucun QR malgré un contrôle vert.** `entreesPrint` appelle `assemblerPieces` sans `qr` (`FAB` l.826) ; les QR sont composés après le rendu (l.981-986) ; `checkQr` (l.87-130) constate seulement qu'ils ont été composés. Déduit de la lecture, non reproduit par un test.
- Aucun code ne vérifie qu'une adresse répond (`apps/worker/src/qr-pages.ts` l.58-102).

### 6.4-A (maintenant)
Branche `claude/tache-6-4a-controle-pages`. Créer dans `packages/fabrication/src/controle-pages/` : `juger-pages.ts`, `juger-qr.ts`, `verifier-lien.ts`, et leurs tests.
```ts
interface MesurePage {
  numero: number; blancheVoulue: boolean; tauxEncre: number | null;
  debordements: { element: string; depassementMm: number }[];
  enTeteDansMarge: boolean | null; corpsMinPt: number | null;
  figures: { figKey: string; chargee: boolean; dpi: number | null; texteMinPt: number | null }[];
}
interface DefautPage { page: number; code: string; gravite: "bloquant" | "avertissement"; detail: string }
interface RapportPages { etat: EtatControle; pagesAttendues: number; pagesControlees: number; defauts: DefautPage[]; nonMesure: string[] }
function jugerPages(support: "papier" | "epub", pagesAttendues: number, mesures: readonly MesurePage[]): RapportPages

interface QrAttendu { code: string; url: string }
interface QrLu { page: number; url: string }
function jugerQr(attendus: readonly QrAttendu[], lus: readonly QrLu[] | null): { etat: EtatControle; manquants: string[]; inattendus: string[] }

interface OptionsLien { requete: typeof fetch; hotesPermis: readonly string[]; delaiMs: number; essais: number }
interface ResultatLien { etat: EtatControle; statut: number | null; adresseFinale: string | null; detail: string }
function verifierLien(url: string, options: OptionsLien): Promise<ResultatLien>
```
Règles de `jugerPages` :
- `pagesControlees` différent de `pagesAttendues`, numéro en double ou manquant : `non_fait`. Zéro page : `non_fait`.
- Une mesure `null` va dans `nonMesure` et donne `non_fait`, sauf si un défaut bloquant donne déjà `echoue`.
- Bloquants : débordement, page vide non voulue, en-tête hors marge, figure absente, police sous 7 pt, image sous 300 DPI (seuils : `docs/chantiers/2026-12-19/fabrication.md` l.81-93).
- EPUB : `numero` est le rang du document dans l'ordre de lecture ; les règles de marge et de DPI ne s'appliquent pas.

Règles de `verifierLien` :
- HTTPS et hôte de la liste seulement, y compris à chaque redirection (suivie à la main, cinq au plus). Sinon `echoue`, sans requête vers cet hôte.
- 2xx final : `reussi`. 404, 410 et autres 4xx : `echoue`. 405 sur HEAD : refaire en GET. 429, 5xx, délai dépassé, panne réseau : nouvel essai, puis `non_fait`.
- **`non_fait` bloque la livraison d'un vrai livre, mais se relance sans rien refabriquer.**

**Tests d'abord** : 200 pages dont une seule mauvaise (la 137) ; mesure manquante ; page blanche voulue acceptée ; EPUB avec une image non chargée ; QR attendu absent des pages ; QR inconnu ; 404 ; redirection vers un autre hôte ; 503 puis 200 ; trois délais dépassés.

### 6.4-B (en série)
Branche `claude/tache-6-4b-branchement`. Modifier `PDF`, `FAB`, `packages/fabrication/src/epub/validate.ts`, `packages/fabrication/src/index.ts`. Créer `controle-pages/mesurer-epub.ts`.
1. Passer les QR à `entreesPrint` et les composer AVANT le rendu. Si 4a.1-B n'est pas encore fusionnée, c'est elle qui corrige : elle possède `FAB`.
2. Collecter `MesurePage` pour chaque page dans Chromium, une page à la fois, sans garder toutes les captures en mémoire. Relire les QR sur la capture de la page (`relireQr`, `packages/fabrication/src/qr/index.ts` l.150).
3. EPUB : ouvrir chaque document dans Chromium en deux largeurs (téléphone et liseuse).
4. Enregistrer le rapport, PUIS lever l'erreur si l'état n'est pas `reussi`, comme le fait déjà l'EPUB (`FAB` l.766-786).
5. Donner un état « non fait » aux entrées de contrôle : `EpubCheckEntry` n'en a pas (`validate.ts` l.124-128). Anciens livres : sortie inchangée.
6. En simulé : aucune requête réseau, lien `non_fait` et non bloquant, dit comme tel.

**Test d'intégration** (liste `exigences` de `gate.yml`) : PDF piégé (débordement, page vide, en-tête hors marge) refusé ; QR retiré d'une page refusé ; livre sain accepté.

**Non prouvable sans essai réel** : l'existence de la route `axion-ia.com/r/<code>` (`CHANGEMENTS.md` l.325-331 : non trouvée dans le dépôt axion-ia) ; l'effet de la vérification sur le compteur de visites ; le rendu sur une vraie Kindle ; l'acceptation par Amazon. Le contrôle porte sur les pages rendues par Chromium, pas sur le fichier PDF rouvert : je n'ai trouvé aucun lecteur de PDF dans les dépendances consultées.

## 5. Tâche 6.5 : page légale et page Sources

### Existant
- Copyright en dur : `FAB` l.426-438, et seconde version pour le papier dans `PDF` l.168-173, en français même pour l'anglais.
- La mention IA apparaît deux fois (copyright, puis avertissement l.467-476), contre R33 (`CHANGEMENTS.md` l.263-267). Elle cite des « traductions » même sans traduction (l.382-384).
- Aucune page Sources n'est fabriquée ; seul le libellé existe (`packages/shared/src/langues.ts` l.116 et l.138).
- `Fact` contient déjà `claim`, `sourceUrl`, `sourceTitle`, `sourceQuote`, `sourceDate`, `usedIn` (`schema.prisma` l.297-315).

### Règles officielles consultées le 20/12/2026 (via un outil de résumé : à relire avant fusion)
- BnF, [autoédition](https://www.bnf.fr/fr/le-depot-legal-de-lautoedition-la-bnf) : nom et adresse de l'éditeur, imprimeur ou pays d'impression, date d'achèvement du tirage, ISBN s'il existe, « dépôt légal » avec mois et année (date prévue d'envoi), prix ou « gratuit ». En impression à la demande, la mention « impression à la demande » convient.
- BnF, [mode d'emploi éditeur](https://www.bnf.fr/fr/centre-d-aide/depot-legal-editeur-mode-demploi) : un exemplaire pour un imprimé ; l'autoédition et l'impression à la demande sont soumises au dépôt.
- **Non trouvés** : délai de dépôt, règles du livre numérique.

### 6.5-A (maintenant)
Branche `claude/tache-6-5a-pages-legales`. Créer dans `apps/worker/src/clarte/` : `page-legale.ts`, `page-sources.ts`, et leurs tests.
```ts
interface DonneesLegales {
  support: "papier" | "ebook"; langue: string; titre: string; auteur: string; annee: number;
  editeur: { nom: string; adresse?: string }; isbn?: string;
  depotLegal?: { mois: number; annee: number }; prix?: string; impressionALaDemande: boolean; mentionIa: string;
}
interface PageProduite { kind: "copyright" | "sources"; titre: string; contenu: string }
interface ResultatPage { page: PageProduite | null; absents: string[]; erreurs: string[] }
function composerPageLegale(d: DonneesLegales): ResultatPage

interface FaitPourSources {
  id: string; sourceUrl: string | null; sourceTitle: string | null; sourceDate: string | null;
  verdict: "confirme" | "precaution" | "refute" | null; chapitres: number[];
}
function composerPageSources(faits: readonly FaitPourSources[], langue: string): ResultatPage
```
- Donnée absente : la ligne n'est pas imprimée et son nom va dans `absents`, affiché dans le contrôle et la liste à cocher. Jamais de ligne « ISBN : à venir » dans le livre.
- ISBN : clé de contrôle vérifiée ; faux = erreur. Jamais « imprimé en France » : le lieu d'impression n'est pas connu.
- Langue sans texte prévu (autre que `fr` et `en`) : erreur claire, pas de repli vers le français.
- Sources : seulement les faits utilisés dans un chapitre, dédoublonnés par adresse, ordre stable (chapitre, puis adresse). Titre absent : afficher le nom de domaine. Date absente : ne rien mettre. Adresse absente ou non HTTP : fait listé dans `absents`.
- Fait réfuté ou sans verdict encore utilisé : erreur bloquante. Reprendre le verdict le plus sévère (`apps/worker/src/clarte/faits.ts` l.41).
- Aucun fait utilisé : `page: null`, sans erreur.

**Tests d'abord** : tout fourni ; tout absent ; ISBN faux ; une seule mention IA ; pas de « traduction » si la mention reçue n'en parle pas ; deux faits avec la même source ; titre contenant du Markdown ou des accolades (échappé) ; même entrée dans un autre ordre = même sortie.

### 6.5-B (en série)
Branche `claude/tache-6-5b-branchement`. Modifier `FAB`, `PDF` (page de copyright), et `packages/fabrication/src/epub/builder.ts` si le type `sources` y est refusé (non vérifié).
- Garder copyright, message, avertissement dans l'ordre exigé (`packages/shared/src/pivot/structure.ts` l.149-217). L'avertissement perd seulement la mention IA. La page Sources va à la fin.
- La page Sources ne compte pas dans la longueur du livre (`FAB` l.143-270) : à tester.
- Transmettre l'ISBN papier (`Edition.printIsbn`, `schema.prisma` l.222 ; champ déjà prévu dans `PDF` l.53).

**Non prouvable** : la conformité juridique finale ; l'exactitude du mois de dépôt légal, donné par l'auteur.

## 6. Tâches 7.1, 7.2 et 5.7

### 7.1 Existant
- Image dépliée complète : `jugerCouvertureComplete` (`packages/visuals/src/cover/fond-importe.ts` l.143). Aucun mode « face seule ». Largeur minimale 1200 px (l.42).
- **Fond importé disparu : remplacé en silence par un fond génératif** (`VIS` l.825-828).
- La couverture passe AVANT la fabrication (`PLAN` l.669-676), l'inverse de R42 (`CHANGEMENTS.md` l.333-339).
- `exportEbookJpg` recadre (`packages/visuals/src/cover/exports.ts` l.34) : il peut couper un titre incorporé.
- La console ne sait ni représenter la pause « dépose l'image » (`console/etat.ts` l.295-300), ni recevoir l'image ou le choix du titre (`console/commandes.ts` l.217-232).

### 7.1-A1 (maintenant) : demande pour ChatGPT
Branche `claude/tache-7-1a1-demande-image`. Créer `apps/worker/src/clarte/couverture/demande-image.ts` et son test.
```ts
type ModeFace = "texte-incorpore" | "fond-sans-texte";
interface EntreeDemande { mode: ModeFace; titre: string; sousTitre?: string; auteur: string; idee: string; cotes: { largeurPx: number; hauteurPx: number }; nomsInterdits: readonly string[] }
type ResultatDemande = { ok: true; texte: string; empreinte: string } | { ok: false; erreurs: string[] }
function preparerDemandeImage(e: EntreeDemande): ResultatDemande
```
- Fond blanc, une seule image forte, textes cités au caractère près, portrait, marge intérieure, aucun logo ni code-barres. En mode « fond sans texte » : interdiction de toute lettre et zone libre pour le titre.
- Nom d'inspiration dans une entrée : refus. Reproduire localement la recherche par mots entiers ; 7.1-B la remplacera par COMMUN-A.
- L'empreinte change si titre, sous-titre, auteur, mode ou cotes changent.

### 7.1-A2 (maintenant) : jugement et composition
Branche `claude/tache-7-1a2-face-seule`. Créer dans `packages/visuals/src/cover/` : `face-seule.ts`, `assembler-face.ts`, et leurs tests.
```ts
function cotesFace(g: CoverGeometry, dpi?: number): { largeurPx: number; hauteurPx: number } // 300 par défaut, arrondi supérieur
interface JugementFace { accepte: boolean; dpiEffectif: number; raisons: string[]; issues: ("autre-image" | "titre-par-outil")[] }
function jugerFace(image: { largeurPx: number; hauteurPx: number; format: string }, g: CoverGeometry, dpiMinimum: number): JugementFace
interface ConfirmationTexte { titre: boolean; sousTitre: boolean; auteur: boolean; aucunAutreNom: boolean }
function confirmationComplete(c: ConfirmationTexte | null): boolean
type Face = { mode: "texte-incorpore"; imageUri: string } | { mode: "fond-sans-texte"; imageUri: string; titre: string; sousTitre?: string; auteur: string }
function assemblerCouverture(face: Face, g: CoverGeometry, dos: { texte: string } | null, arriere: { accroche: string; texte: string }): ComposedCover
```
- Face = une page plus le fond perdu extérieur. Valeurs attendues (`fabrication.md` l.64-68) : 5×8 = 1538×2475 ; 5,5×8,5 = 1688×2625 ; 6×9 = 1838×2775.
- Proportions à 2 % près (`ECART_PROPORTIONS_MAX`, `fond-importe.ts` l.121). Jamais d'étirement. Le message donne la taille reçue et la taille attendue.
- Mode « texte incorporé » : l'outil n'ajoute AUCUN texte sur la face. Mode « fond sans texte » : réutiliser `paveDeTexte` et les contrôles de marge et de contraste existants.
- Texte de dos seulement si `dosPeutPorterDuTexte` (`packages/shared/src/schemas/prompts/images.ts` l.713). Zone du code-barres toujours vide.
- Arrière : texte trop long = erreur, jamais coupé.
- Ebook : compléter par des bandes blanches vers 1600×2560 au lieu de recadrer, plus un contour gris fin.
- **Avantage** : la taille de la face ne dépend pas du nombre de pages. Si la pagination change, seuls le dos et l'ensemble sont recomposés ; l'image reste valable.

**Tests d'abord** : les trois tailles ; image trop petite avec ses deux issues ; paysage ; les DEUX chemins complets jusqu'au SVG ; aucun texte ajouté en mode incorporé ; dos fin sans texte ; rien dans la zone du code-barres ; confirmation partielle = incomplète.

### 7.1-B0 : contrat (écrivain unique de `packages/shared`)
Branche `claude/tache-7-1b0-contrat-couverture`. Modifier `console/etat.ts`, `console/commandes.ts` et leurs tests.
- Une attente « image de couverture », distincte des trois accords : ce n'est pas un quatrième accord.
- Deux commandes : `deposer_image_couverture` (référence, empreinte SHA-256, empreinte de la demande, confirmation des textes) et `choisir_titre_par_outil`.
- Champs nouveaux facultatifs : un ancien état et une ancienne commande restent lisibles (test exigé).

### 7.1-B : branchement
Branche `claude/tache-7-1b-branchement`. Modifier `PLAN`, `VIS`, `FAB`, les `index.ts` concernés, et l'écran `apps/studio/src/app/livre/[id]/couverture/**` après fusion de la PR 35.
- Ordre `clarte-1` : intérieur papier figé, demande, pause, face + dos + arrière, contrôle, accord final existant, EPUB, kit. Anciens plans inchangés.
- Le contrôle final regarde la couverture ET l'intérieur.
- Enregistrer le mode et les empreintes dans `CoverDesign.layers`, type d'asset `cover_face` : `Asset.type` est une chaîne libre (`schema.prisma` l.471 et l.495), donc pas de migration.
- **Fichier d'image absent : erreur, jamais de fond génératif de remplacement.**
- Contrôle d'inspiration bloquant sur demande, dos et arrière.

**Non prouvable sans essai réel** : taille réellement fournie par ChatGPT (D3) ; orthographe du texte dans l'image (aucune lecture automatique, d'où la confirmation humaine) ; fidélité des couleurs imprimées ; acceptation par Amazon.

### 7.2 Déclaration IA exacte
**Existant** : textes fixes `FAB` l.1235-1254 (« couverture composée » est faux avec une image ChatGPT) ; `aiDisclosurePrepared: true` en dur l.1445 ; schéma `aiDisclosureSchema` (`packages/shared/src/schemas/fabrication.ts` l.132-140).
**Règle** : [page KDP](https://kdp.amazon.com/en_US/help/topic/G200672390) consultée le 20/12/2026. Texte, images et traductions générés par IA sont à déclarer, couverture comprise, même fortement retouchés ; le contenu seulement « assisté » n'est pas à déclarer.

**7.2-A (maintenant)**, branche `claude/tache-7-2a-declaration-ia`. Créer `apps/worker/src/clarte/declaration-ia.ts` et son test.
```ts
type Provenance = "ia" | "ia-mise-en-forme-par-code" | "code" | "humain" | "inconnue";
interface FaitsDuLivre { langue: "fr" | "en"; texte: Provenance; imagesInterieures: Provenance[]; couverture: Provenance; traduction: Provenance | "aucune" }
type ResultatDeclaration = { ok: true; declaration: AiDisclosure; mentionLivre: string } | { ok: false; inconnus: string[] }
function deduireDeclarationIa(f: FaitsDuLivre): ResultatDeclaration
```
- Une provenance inconnue : `ok: false`, aucune déclaration.
- `ia` et `ia-mise-en-forme-par-code` : `ai-generated` (choix prudent). Une seule image IA suffit pour le champ images. Image ChatGPT = `ia`, même avec un titre posé par l'outil.
- Traduction `aucune` : valeur `none`, et le mot « traduction » n'apparaît nulle part.
- `mentionLivre` alimente 6.5 : une seule source de vérité.

**Tests** : table de toutes les provenances ; texte et valeurs toujours cohérents ; couverture ChatGPT sans « couverture composée » ; français et anglais ; inconnue refusée.
**7.2-B**, branche `claude/tache-7-2b-branchement` : remplacer les constantes dans `FAB` (l.1445, l.1491, l.1530) et la mention du livre ; une déclaration impossible bloque le kit. Zone des prix non touchée. Si la provenance n'est pas enregistrée pour un livre existant : `inconnue`, pas d'hypothèse.

### 5.7 Orthographe finale
**Existant** : R30 confie les « fautes certaines » au « correcteur (poste existant) » (`CHANGEMENTS.md` l.237-243). Mais ce poste les exclut : « Grammaire, orthographe, syntaxe et style : ce n'est pas ce poste » (`packages/prompts/templates/reecriture/W6-polisseur-typographique.md` l.84). Voir D2.
Réutiliser `appliquerEditions` (`apps/worker/src/edits.ts` l.96).
**Piège trouvé** : l.153, `courant.replace(ancre, pose)` interprète les suites `$&`, `$'` ou `$$` du texte de remplacement. Correction à faire par le propriétaire de `edits.ts` : `replace(ancre, () => pose)`. En attendant, 5.7-A refuse tout `after` contenant `$`.

**5.7-A (maintenant)**, branche `claude/tache-5-7a-garde-orthographe`. Créer `apps/worker/src/clarte/orthographe.ts` et son test.
```ts
interface RefusOrthographe { edit: AnchoredEdit; motif: string }
function garderFautesSures(pieces: readonly PieceEcrite[], edits: readonly AnchoredEdit[]): { gardees: AnchoredEdit[]; refusees: RefusOrthographe[] }
interface AttestationOrthographe { empreinteAvant: string; empreinteApres: string; appliquees: number; refusees: RefusOrthographe[] }
function appliquerOrthographe(pieces: readonly PieceEcrite[], edits: readonly AnchoredEdit[], langue: string): { pieces: PieceEcrite[]; attestation: AttestationOrthographe }
```
- Refuser toute retouche qui change un chiffre, une adresse, une balise `{{…}}`, un titre, un passage entre guillemets, un mot à majuscule hors début de phrase, une négation, ou plus de trois mots. Refuser les retouches qui se chevauchent.
- Une retouche refusée n'annule pas les autres ; elle est listée. Typographie ensuite (`normaliserTypographie`, `packages/shared/src/pivot/typographie.ts` l.94).
- Aucune retouche : succès. Rejeu sur un texte déjà corrigé : aucun changement.

**Tests** : accord simple corrigé ; chaque motif de refus ; « 10 » vers « 100 » ; « ne … pas » retiré ; citation fautive laissée ; `$&` refusé ; ancre ambiguë ; rejeu.
**5.7-B**, branche `claude/tache-5-7b-branchement` : étape dans `PLAN` et `execute.ts`, après 5.4 et avant toute mise en page. Une retouche change l'empreinte du texte, donc périme les verdicts liés au texte (`Verdict.textHash`, 5.2-B) : le contrôle final accepte l'attestation si `empreinteAvant` est celle du texte jugé. Les contrôles mécaniques sont rejoués ; pas de nouveau tour de juges.
**Non prouvable** : la qualité réelle de la détection des fautes (essai payant).

## 7. Collisions, concurrence, rejeu

**Propriété des fichiers neufs (parties A) : aucun recouvrement.** COMMUN-A, 6.5-A, 7.2-A, 5.7-A et 7.1-A1 écrivent des fichiers distincts sous `apps/worker/src/clarte/` ; 6.4-A seul dans `controle-pages/` ; 7.1-A2 seul dans `cover/`.

| Fichier partagé | Ordre de passage |
|---|---|
| `FAB` | 4a.1-B et 6.2-B2 (jamais ensemble), 6.5-B, 6.4-B, 7.1-B, 7.2-B |
| `PDF` | PR 39, 6.5-B, 6.4-B |
| `VIS` | 4a.1-B et 6.2-B2, 7.1-B |
| `PLAN` | 6.2-B2, 4a.5, puis 5.7-B et 7.1-B l'un après l'autre |
| `packages/shared/src/console/**` | 7.1-B0 seul |
| `execute.ts` | PR 38, 6.2-B2, 5.7-B, 7.1-B si besoin |
| écran `couverture/**` | PR 35, 7.1-B |

- **Deux dépôts d'image à la suite** : dédoublonner par identifiant de commande et SHA-256 ; le dernier dépôt valable l'emporte ; refuser une image dont l'empreinte de demande est périmée.
- **Papier et ebook tournent en parallèle** (`PLAN` l.678-689) : aucun fichier temporaire commun ; le kit attend les deux.
- **Rejeu** : chaque étape refaite écrase le même export (`upsert`, `FAB` l.775-779) et refait son contrôle. Un rapport porte l'empreinte du fichier contrôlé ; empreinte différente = `non_fait`.
- **Texte modifié après la mise en page** : pages, dos, contrôles et kit périmés ; la face est gardée si sa demande est inchangée.
- **Plans archivés** : une étape nouvelle absente d'un ancien plan ne doit ni échouer ni bloquer.

## 8. Contradictions et recommandations

| N° | Contradiction | Recommandation |
|---|---|---|
| **D1** à trancher | R42 demande la face seule ; l'écran 3.8g (PR 35) attend l'image dépliée complète | Face seule ; garder l'image dépliée pour les anciens livres |
| **D2** à trancher | R30 confie l'orthographe au poste W6, qui l'exclut ; les gabarits sont figés à 57 | Autoriser un 58e gabarit dédié ; ne pas détourner W6 |
| **D3** à trancher | 300 DPI exigés ; ChatGPT peut livrer une image plus petite (non vérifié) | Garder 300 comme blocage, tester UNE vraie image avant 7.1-B, ne jamais agrandir en silence |
| **D4** à trancher | Mentions BnF obligatoires, mais adresse, dépôt légal et prix peuvent manquer | Signaler pour l'ebook ; pour le papier, bloquer seulement la ligne « prêt à publier » |
| 5 | Couverture avant fabrication (`PLAN` l.669-676) ; R42 dit après | R42, pour `clarte-1` seulement |
| 6 | `checklist.ts` l.395-401 affirme le dépôt légal obligatoire ; `fabrication.md` l.110 le dit non vérifié | Obligation confirmée par la BnF ; le délai reste « à vérifier » |
| 7 | Pause image et « pas un quatrième accord » | Attente distincte (7.1-B0) |
| 8 | 6.4 bloquante ; J18 non bloquant | Le code bloque ; J18 reste un avis |
| 9 | `controleInspiration` dit absent (`DECISIONS.md` l.7804) mais présent dans la CLI | COMMUN-A |

## 9. Non vérifié

- État actuel des PR 29 à 40 et liste complète des fichiers des PR 39 et 40.
- Détail de `epub/xhtml.ts`, `cover/invariants.ts`, `persist.ts`, `scripts/lib/livre-github/**` ; `epub/builder.ts` lu en partie.
- Pages officielles relues seulement à travers un outil de résumé, pas dans leur texte intégral.
- Aucun test exécuté : le QR absent du papier et le piège `$` viennent de la lecture du code. Écrire d'abord le test rouge.
- Le volume de code estimé dans `CHANGEMENTS.md` n'a pas été recalculé.

## 10. Arbitrage du pilote (l'emporte sur tout ce qui précède)

- **D1** : image de la face seule. L'image dépliée reste acceptée pour les anciens livres.
- **D2** : un 58e gabarit dédié à l'orthographe. W6 n'est pas détourné.
- **D3** : 300 points par pouce reste la cible, et le seuil est un paramètre, jamais une constante cachée. Une vraie image ChatGPT est mesurée (tâche 1.2) avant 7.1-B. Si elle est plus petite, l'outil propose les deux issues (autre image, ou fond sans texte avec titre posé par l'outil) ; il n'agrandit jamais en silence.
- **D4** : mentions manquantes signalées pour l'ebook ; pour le papier, seule la ligne « prêt à publier » est bloquée.
- **Tests d'intégration** : tout nouveau test d'intégration entre dans la liste `exigences` de `gate.yml`, dans la partie B.
- **Deux défauts à prouver d'abord par un test rouge** : QR codes absents du PDF papier malgré un contrôle vert (6.4-B), et suites `$&` interprétées dans `apps/worker/src/edits.ts` (correction faite avec 3.5-b, qui précède).
