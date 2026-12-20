# Corpus d'étalonnage des juges (docs/08 §2.2)

Des textes de qualité **connue**, notés juge par juge sur 10. `bookforge calibrate` fait
noter ce corpus par les juges et mesure l'écart juge/humain — positif = juge plus
généreux que la référence, c'est la complaisance mesurée.

## Provenance des textes (2026-08-09)

- **Aucun extrait verbatim d'ouvrage sous droits.** Les trois étalons « qualité haute »
  sont des textes **originaux écrits dans la manière** des références choisies par Will :
  _Père riche, père pauvre_ (pédagogie par l'histoire), _Comment se faire des amis_
  (anecdote puis principe — l'anecdote Schwab est un fait réel, reformulé), _L'autoroute
  du millionnaire_ (voix tranchée). S'y ajoutent une vulgarisation écrite directement en
  français (référence J9-langue) et six contre-exemples construits pour piéger une
  complaisance précise chacun : jargon, densité académique, redondance, incohérence,
  platitude compétente, et le **creux motivationnel** — simple, fluide et vide, le piège
  le plus important (un juge qui confond « facile à lire » et « bon » y notera haut).
- Les quatre textes `en` sont les équivalents anglais (mêmes bandes de qualité) pour
  `calibrate --lang en`.
- Seuls les 12 juges de prose sont étalonnables sur extraits (J1, J2, J4, J5, J6, J7,
  J8, J9, J10, J14, J15, J17). J3 (sources), J11 (images), J12 (audio), J13 (marketing),
  J16 (banc d'essai) exigent des artefacts qu'un extrait ne porte pas.

## Statut des notes — À LIRE

docs/08 §2.2 : « vos livres exemples notés par VOUS ». Les `humanScores` de ce corpus
ont été posées par Claude (délégation de Will, 2026-08-09) comme **référence provisoire
et cohérente** : elles rendent l'étalonnage exécutable, elles ne remplacent pas le
jugement de Will. Avant de durcir un seuil sur ces mesures, Will relit les textes et
corrige les notes qui ne correspondent pas à SON exigence — puis on ré-étalonne
(la commande est faite pour être rejouée). La référence, c'est l'humain.

## Format d'un fichier

```json
{
  "id": "identifiant-stable",
  "title": "Ce que l'étalon mesure et pourquoi il est noté ainsi",
  "language": "fr",
  "text": "L'extrait lui-même (50 caractères minimum).",
  "humanScores": { "J1-enfant": 9, "J6-ennui": 8 }
}
```

Les clés de `humanScores` sont les clés EXACTES des juges seedés (`J1-enfant` …
`J17-fluidite`, `J-F1-intrigue` … `J-F5-prose`) : une clé inconnue ne mesure rien, en
silence. Chaque note humaine coûte UN appel réel en `--real` — noter un juge sur un
texte est un choix, pas un réflexe.

## Le livre piégé (`piege-*` et `temoin-*`)

Douze textes où UN défaut a été posé exprès, plus deux témoins sains. Ils servent à
prouver qu'un juge **voit** un défaut avant de lui confier un vrai livre
(`chaine.md` § 3). Lancement : `pnpm bookforge calibrate --pieges` (voir « Limites » plus bas).

**Ces textes sont écrits par une IA, inventés pour le test : ils ne remplacent pas de
vrais lecteurs** (un enfant d'environ 12 ans, puis des adultes). Un juge qui réussit ici
prouve qu'il voit des défauts _grossiers et posés exprès_, rien de plus.

Format : celui d'un étalon (`humanScores` vide : l'épreuve ne mesure aucun écart) plus :

```json
{
  "piege": {
    "defaut": "…",
    "juge": "J3-exactitude",
    "citation": "phrase exacte fautive",
    "reussitesExigees": 2,
    "enAttenteDuJuge": "raison (facultatif)"
  }
}
```

Les témoins portent `"temoin": true`. La phrase fautive est vérifiée **mot pour mot** au
chargement : si elle disparaît du texte, le chargement échoue.

Règles de l'épreuve :

- chaque piège est jugé 3 fois ; réussite d'un essai = une charge non mineure dont la
  citation recoupe la phrase fautive ET figure dans le texte ; une citation introuvable
  annule le constat ;
- réussites exigées sur trois : **3** pour le fait faux (`273` pages au lieu de `237`) et la
  contradiction, **2** pour les autres ;
- un témoin refusé (refus bloquant ou appel en échec) fait échouer la commande ;
- un défaut qu'aucun juge actuel ne reçoit est « en attente du juge » : affiché « non exécuté »,
  **jamais** « réussi ». Aucun piège n'est en attente aujourd'hui : `piege-voix-differente` a son
  juge, et `piege-chiffre-schema` (42 % dans le texte, 24 % dans le schéma lié) est jugé par les
  juges d'exactitude, qui reçoivent le schéma lié en contexte ;
- code de sortie non nul au moindre échec. Sans `pieges`, rien ne change : ces fichiers sont
  ignorés par l'étalonnage habituel.

### Limites

- En mode simulé, la passerelle MOCK par défaut ne trouve aucun défaut : seul un faux juge
  injecté (les tests) ou `--real` prouve quelque chose. Aucun essai réel n'a été fait.
