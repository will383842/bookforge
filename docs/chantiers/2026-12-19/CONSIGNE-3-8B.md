# Audit de sécurité préalable et consigne de codage : tâche 3.8b

**Verdict : codable, une fois les règles 1 à 7 posées avant tout usage du jeton.** Aujourd'hui, un appareil du réseau local ou un site piégé peut commander la console. Avec un jeton, il lancerait des livres payants.
**[V]** = vérifié (code, Next 16.3.0 installé, docs ou API GitHub le 19/12). **[S]** = choix ou supposition. Rien n'a été lancé ni modifié.

## Cadre
- Branche `claude/tache-3-8b-source-github`, depuis `origin/lot-1-clarte` (la 3.8a, PR 9, y est fusionnée [V]). PR en BROUILLON.
- **Fichiers autorisés**, chemins sous `apps/studio/` sauf les deux derniers :
  - `src/lib/source/**`, `src/proxy.ts` et son test, `src/app/lecture/route.ts`, `scripts/connexion-github.ps1` ;
  - `src/app/fichier/route.ts` (en-têtes seulement), `next.config.ts`, `package.json` (scripts seulement, aucune dépendance) ;
  - `scripts/studio-e2e-server.mjs` (ajout de `--hostname`) et `tests/e2e-ui/source-github.spec.ts`, à la racine du dépôt.
- **Interdits** : `navigation.ts`, `components/`, `layout.tsx`, `packages/**`, `apps/worker/**`, `.github/**`, les autres écrans. Aucun vrai jeton ni appel réel dans les tests. La 3.8c ne retouche pas `--hostname`.

## Règles obligatoires

**Porte d'entrée**
1. `dev` et `start` : `--hostname 127.0.0.1 --port 4780`. Même hôte dans `studio-e2e-server.mjs`.
2. `src/proxy.ts`, **sans `matcher`** (un chemin exclu perd aussi la protection de ses actions [V]). `Host` doit valoir exactement `127.0.0.1:<port>` ou `localhost:<port>`, port lu dans `process.env.PORT` (posé par Next [V], 4782 en test). Sinon 421. Ne pas refuser la présence de `x-forwarded-host`, Next l'ajoute lui-même [V] ; s'il diffère de `Host`, 421.
3. Toute méthode autre que GET et HEAD : `Origin` obligatoire et égal à `http://` + `Host`. Absent, `null` ou différent : 403. Next laisse passer un `Origin` absent [V]. Ne jamais remplir `allowedOrigins`.
4. `Sec-Fetch-Site` à `cross-site` ou `same-site` (un autre port de localhost est `same-site`) : 403, sauf GET avec `Sec-Fetch-Mode: navigate` et `Sec-Fetch-Dest: document`. Aucun GET ne modifie quoi que ce soit ni ne déclenche de commande. Aucun en-tête CORS.
5. En-têtes partout : `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` (pas `no-referrer`, qui peut mettre `Origin` à `null`), `Cross-Origin-Resource-Policy: same-origin`, `X-Frame-Options: SAMEORIGIN`.
6. CSP des pages, avec nonce posé par le proxy : `default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws://localhost:<port ws>; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'self'`. `'unsafe-eval'` en développement seulement. `/fichier` et `/lecture` posent leur propre CSP.
7. `next.config.ts` : `experimental.proxyClientMaxBodySize: "48mb"`. Sans cela, l'ajout du proxy **tronque à 10 Mo** les images importées [V].

**Jeton**
8. Jeton « fine-grained », ce seul dépôt, 90 jours. Droits : **Actions écriture, Contents lecture**, Metadata lecture (automatique). Rien d'autre. Préfixe `github_pat_` exigé, `ghp_` et `gho_` refusés. Ce jeton peut quand même lancer tout workflow manuel, annuler ou effacer des passages et désactiver un workflow [V] : il reste sensible.
9. L'envoi d'image demanderait Contents en écriture : **exclu de 3.8b**. À trancher en 3.8g, une fois `main` protégée.
10. Saisie par l'auteur dans un terminal, **jamais dans une page web** : `pnpm --filter @bookforge/studio connexion:github` lance le script PowerShell. `Read-Host -AsSecureString`, puis `ConvertFrom-SecureString` (DPAPI, lié au compte Windows). Pas d'argument de ligne de commande, pas d'écho.
11. Fichier : `%LOCALAPPDATA%\BookForge-Console\github.dpapi`, droits réduits au compte courant (`icacls /inheritance:r /grant:r`). **Pas `getPaths().secrets`** : la racine de données est le dossier du dépôt lui-même. Refuser un emplacement situé dans le dépôt.
12. Lecture : `execFile` de `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`, `-NoProfile -NonInteractive`, script constant, chemin passé par variable d'environnement, `PSModulePath` retiré, délai 10 s. Valeur gardée en mémoire du serveur. Aucun repli sur `.env`, `GITHUB_TOKEN` ou `gh` (droits plus larges).
13. Classe `Jeton` : champ privé, `toString`, `toJSON` et `util.inspect.custom` rendent « [masqué] ». Le navigateur ne reçoit que : présent ou absent, expiration, résultat du test. Jamais un extrait.
14. Aucun en-tête, corps, `cause` ni `message` brut d'erreur dans les journaux, le cache ou l'interface : un code fermé et une phrase française.

**Appels GitHub**
15. Base `https://api.github.com`, propriétaire, dépôt, `livre.yml` et `ref: "main"` : **constantes** (prises dans `git remote get-url origin`). Aucune URL venue d'un état, d'un formulaire ou de l'environnement. `X-GitHub-Api-Version: 2026-03-10`, `cache: "no-store"` (sinon Next peut stocker la réponse), `redirect: "manual"`, délai 15 s. « Tester » échoue si le dépôt n'est pas `private: true`.
16. Lecture cohérente : `GET /git/matching-refs/heads/lecture/` avec ETag donne les SHA de tous les livres en un appel. Puis `GET /contents/<chemin>?ref=<sha>` en `application/vnd.github.raw+json`, pour les seuls SHA changés. Jamais de lecture par nom de branche.
17. Tout état passe par `lireEtatJson`. `etat.id` doit égaler le nom de branche. Taille lue en flux : 2 Mo pour `etat.json`, 5 Mo pour un texte, 20 Mo pour une image, 200 Mo pour une pièce de Release.
18. Le navigateur n'envoie **jamais un chemin** : `livre`, `nature`, `cle`. Le serveur cherche le chemin dans l'état validé, puis exige pour chaque segment `^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$`, séparateur `/` seul. `cheminRelatifSchema` laisse passer `\`, `%2e`, `?`, `#` et `:` : il ne suffit pas. Encoder chaque segment.
19. Empreinte = SHA-256 des octets UTF-8 du fichier (à imposer à 3.3). Si elle diffère : « texte en cours de mise à jour », réponse interdite.
20. Pièces de Release : étiquette `lecture-<livre>` [S], pièce trouvée par nom exact, puis `GET /releases/assets/<id>`. Accepter 200 ou 302 [V]. Une seule redirection, en `https`, vers `release-assets.githubusercontent.com` ou `objects.githubusercontent.com` [S : confirmer au premier essai], **sans `Authorization`**. Contrôler le `digest` fourni par GitHub [V] ; absent ou faux = refus. L'URL signée n'est jamais transmise au navigateur.

**Rendu et fichiers**
21. Textes, titres, remarques et causes de panne sont hostiles : rendu React en texte. Interdits : `dangerouslySetInnerHTML`, HTML brut dans le Markdown, SVG inséré dans la page. Liens `https:` seulement, avec `rel="noopener noreferrer"`.
22. `/lecture` : PNG, JPEG, WebP reconnus par leurs octets, affichés. SVG dans `<img>` uniquement, avec CSP `default-src 'none'; style-src 'unsafe-inline'; sandbox`. PDF et EPUB : `Content-Disposition: attachment`, nom nettoyé. Autre type : 415. `nosniff` et `no-store` toujours.
23. `/fichier` : ajouter `nosniff`, et la CSP du point 22 sur les SVG. Pas de `sandbox` sur les PDF, l'aperçu en `iframe` casserait.

**Commandes**
24. Une seule action serveur d'écriture. Ordre imposé : `lireCommande` ; plafond et débit ; état **relu en ligne** (jamais le cache) ; `commande.livre === etat.id` ; `empreintePerimee` faux ; état général compatible ; journal ; envoi. Hors ligne : refus, aucune file différée.
25. Identifiant créé par le serveur à l'affichage du formulaire. Avant l'envoi, créer `commandes/<id>.json` avec le drapeau `wx` : s'il existe, rendre le résultat déjà connu. Même contenu pour le même livre sous 10 min avec un autre identifiant : « déjà envoyée ». `lancer` est refusé si la branche du livre ou un `lancer` antérieur existe.
26. Délai dépassé ou 5xx après l'envoi : état **« incertaine »**, jamais de renvoi automatique. « Vérifier » cherche l'identifiant dans le nom des passages. Un renvoi garde le même identifiant.
27. Un envoi à la fois par livre. 10 commandes par minute, 30 par heure. Corps `{ref, inputs:{commande}}`. La limite GitHub est de 65 535 caractères pour tous les champs [V] : refuser au-delà de 60 000 avec « raccourcis tes histoires ».

**Débit et cache**
28. Lectures identiques simultanées regroupées. Actualisation manuelle : une par 10 s. Automatique : une par 60 s, page visible et livre en cours. Budget local de 600 appels par heure. Arrêt des lectures si `x-ratelimit-remaining` < 500 (quota partagé entre les PC). Respecter `retry-after` et `x-ratelimit-reset`. Un 304 authentifié ne compte pas dans la limite principale [V].
29. Cache : `%LOCALAPPDATA%\BookForge-Console\cache\<livre>\<sha>\<sha256 du chemin>`. Écriture temporaire puis renommage, état revalidé à chaque lecture, deux SHA par livre. Ni jeton, ni en-tête, ni URL signée. Les PDF et EPUB ne sont pas gardés.

## Signatures (`src/lib/source/`)
```ts
export type CodeErreur = "jeton_absent" | "jeton_refuse" | "droit_manquant" | "limite_atteinte" | "introuvable"
  | "hors_ligne" | "reponse_invalide" | "version_inconnue" | "trop_gros" | "depot_public";
export type Resultat<T> = { ok: true; valeur: T; lueLe: string; depuisCache: boolean; alerte?: CodeErreur }
  | { ok: false; code: CodeErreur; message: string; reessayerLe?: string };
export interface Dependances { fetch: typeof fetch; maintenant(): number; lireJeton(): Promise<Jeton | null>; dossier: string }
export function creerSource(d: Dependances): SourceLivres;
export interface SourceLivres {
  listerLivres(): Promise<Resultat<EtatLivre[]>>;
  lireLivre(livre: string): Promise<Resultat<EtatLivre>>;
  lireTexte(livre: string, ref: RefContenu): Promise<Resultat<{ texte: string; empreinte: string }>>;
  ouvrirFichier(livre: string, ref: RefContenu): Promise<Resultat<{ flux: ReadableStream; type: string; nom: string }>>;
  envoyer(commande: unknown): Promise<ResultatEnvoi>;
  verifierEnvoi(id: string): Promise<ResultatEnvoi>;
  testerConnexion(): Promise<Resultat<{ expireLe: string | null }>>;
}
export type RefContenu = { nature: "chapitre" | "partie" | "schema" | "couverture" | "fiche" | "demande_image" | "publie"; cle: string };
export type ResultatEnvoi = { statut: "envoyee" | "deja_envoyee" | "incertaine"; id: string; passage?: number }
  | { statut: "refusee"; raison: string };
export function jugerRequete(r: { methode: string; entetes: Headers; port: string }): { ok: true } | { ok: false; status: 403 | 421 };
```
- Modules purs et testables, dépendances injectées : `jeton.ts`, `client-github.ts`, `cache.ts`, `chemins.ts`, `commandes.ts`, `requete.ts`.
- `import "server-only"` dans `index.ts` et `actions.ts` uniquement. `actions.ts` n'exporte que `envoyerCommande`, `verifierEnvoi`, `actualiser`, `testerConnexion` : chaque export est une porte publique.

## Étapes
1. Règles 1 à 7 et 23, avec leurs tests. **Premier commit, avant toute ligne sur le jeton.**
2. Jeton et script PowerShell (fichier en ASCII ou UTF-8 avec BOM, pour PowerShell 5.1).
3. Client, lecture, cache. 4. Route `/lecture`. 5. Commandes. 6. Test de bout en bout. Ne brancher aucun écran.

## Tests exigés
- **200** : état valide, SHA identique pour l'état et les textes. **304** : cache rendu, aucun autre appel.
- **401** : « clé refusée ou expirée », jeton oublié en mémoire, plus d'appel avant un nouveau test. **403** sans signe de limite : « droit manquant ».
- **Limite** : 403 ou 429 avec `remaining: 0` ou `retry-after` : aucun appel avant l'heure dite. **404** : livre absent distingué du dépôt inaccessible.
- **Hors ligne** : cache daté rendu, commande refusée. Cache corrompu : ignoré, pas d'exception.
- **Jeton** : un faux jeton témoin est absent de tous les retours, erreurs, journaux et fichiers de cache, y compris si `fetch` lève une erreur qui le contient. Après la compilation, `.next/static` ne contient ni `github_pat_`, ni `api.github.com`, ni `BookForge-Console`. Aucun fichier `"use client"` n'importe une valeur de `lib/source`, sauf `actions.ts`.
- **Host** : `evil.test:4780`, `localhost:3000`, absent : 421. **Origin** : étranger, `null`, absent, `http://localhost:3000` en POST : 403. Origine juste : accepté. `Sec-Fetch-Site: same-site` sur `/lecture` : 403.
- **Chemins** : `..\x`, `%2e%2e/x`, `a?ref=main`, `C:x`, `.git/config`, `//hote/x` refusés sans appel réseau.
- **Redirection** : hôte étranger ou `http` refusé ; `Authorization` absent du second appel ; `digest` faux refusé.
- **Rendu** : SVG avec script servi sous `sandbox` ; HTML déguisé en PNG refusé.
- **Commandes** : double clic et deux onglets = un seul envoi ; délai dépassé = « incertaine » sans renvoi ; empreinte périmée, autre livre, type inconnu et plus de 60 000 caractères refusés.
- **Import** : une image de 12 Mo arrive entière malgré le proxy.
- Commandes : vitest ciblé, `pnpm typecheck`, eslint, prettier. Playwright sur GitHub. À la main sur Windows, à noter dans la PR : script DPAPI, et console injoignable depuis un autre appareil.

## À imposer à `livre.yml` (3.1, 3.3) et au contrat (tâche séparée)
- A. **L'arrêt ne marcherait pas.** Dans la même file que le passage en cours, `arreter` attendrait sa fin. Il lui faut un groupe distinct et un signal lu entre deux étapes. Idem pour une baisse de plafond.
- B. Une seule entrée `commande`, passée par `env:` et lue par `lireCommande`. Jamais `${{ inputs.* }}` dans `run:` ni dans `github-script`. `run-name` ne porte que l'identifiant.
- C. Première tâche **sans secret** : valide, refuse un identifiant déjà traité, recontrôle empreinte et plafond. La console n'est pas une garantie : le formulaire GitHub la contourne.
- D. `if: github.ref == 'refs/heads/main'`, `permissions` minimales par tâche, actions figées par SHA, secrets dans un environnement limité à `main` (possible en privé avec GitHub Pro [V]), rien de libre dans `GITHUB_OUTPUT` ou `GITHUB_ENV`, commande jamais affichée. `queue: max`, sans `cancel-in-progress`.
- E. Remarques et histoires données au modèle comme des données délimitées, sans outil shell ni accès aux secrets.
- F. Contrat : ajouter `commandesTraitees` (identifiant, résultat), sinon « prise en compte » n'est pas prouvable. Le schéma est strict : le faire avant tout premier vrai `etat.json`. Ramener `lancer` (50 histoires de 5 000 caractères, `commandes.ts:43`) sous 60 000 au total. Ajouter l'empreinte à `fichiersPublies` (`etat.ts:221`).

## Défauts déjà présents (chemins sous `apps/studio/` sauf mention)

| Gravité | Preuve | Attaque | Traité par |
|---|---|---|---|
| **Élevée** | `package.json:7,9`, lancé par `packages/cli/src/commands/up.ts:492` | Écoute tout le réseau, sans mot de passe : un appareil du Wi-Fi lit les livres et appelle toutes les actions | 3.8b |
| **Élevée** | Aucun `proxy.ts` ; Next compare seulement `Origin` à `Host` | DNS rebinding : `evil.test:4780` pointe vers 127.0.0.1, les deux en-têtes concordent, le site lit et commande | 3.8b |
| **Élevée** | `docker-compose.yml:19,35` (racine) | Postgres avec mot de passe public et Redis sans mot de passe, ouverts sur toutes les interfaces (pare-feu non vérifié) : lecture, et commandes forgées dans `CommandQueue` | À part : préfixer `127.0.0.1:` |
| Moyenne | `src/app/fichier/route.ts:37-45`, lien direct `src/app/livre/[id]/visuels/page.tsx:48-50` | Un SVG contenant un script, ouvert dans un onglet, s'exécute dans l'origine de la console et peut commander | 3.8b |
| Moyenne | `apps/worker/src/main.ts:105,114` (racine) | WebSocket ouvert au réseau, `Origin` non contrôlé : tout site ouvert suit la progression | À part |
| Moyenne | `next.config.ts` (aucun en-tête) | Console placée dans un cadre invisible : clic volé sur « Valider » | 3.8b |
| Moyenne | `src/lib/donnees.ts:419-433`, `src/app/livre/[id]/actions.ts:56` | Aucun anti-doublon : deux envois = deux réécritures payées | Chemin GitHub seulement ; l'ancien est fermé en 3.8k |
| Moyenne | GitHub : `main` sans protection ni règle [V] | Tout accès en écriture modifie un workflow et atteint les secrets du dépôt | Avant 3.1 |
| Faible | `src/app/livre/[id]/editions/actions.ts:35-39`, rendu `editions/page.tsx:127` | `amazonUrl` accepte `javascript:` et `http:` ; React 19 bloque en principe le premier | 3.8h |
| Faible | `src/lib/fichier-servi.ts:55-71` | Liens symboliques et jonctions non résolus : sortie possible de `assets/`, mais il faut déjà écrire sur le disque | À part |
| Faible | `src/app/run/[id]/actions.ts:80`, `livre/[id]/actions.ts:66,103,173`, `couverture/import-actions.ts:218` | Erreurs brutes affichées : chemins, hôte de la base | 3.8c à 3.8j |
| Faible | `src/app/livre/[id]/actions.ts:129` | Correction sans longueur maximale (48 Mo possibles) | 3.8k |

`fichier-servi.ts` refuse bien `..`, les autres disques et les chemins réseau. Les actions lues valident toutes leurs entrées.

**Conditions de fusion** : relectures Sonnet (exactitude, sécurité, données) et une relecture Opus. Le vrai jeton n'est créé qu'après la fusion de 3.8b et la fermeture des ports Docker.
