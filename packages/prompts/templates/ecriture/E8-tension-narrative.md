---
key: E8-tension-narrative
phase: ecriture
model: sonnet
outputSchema: narrativeTensionSchema
variables:
  - identityCard
  - readingContract
  - outline
  - chapterSummaries
  - chapterBoundaries
  - styleGuide
  - forbidden
  - tensionPolicy
selfChecks:
  - "Chaque ancre est une citation EXACTE, recopiée mot pour mot depuis les frontières de chapitres fournies."
  - "Chaque boucle ouverte est refermée dans un chapitre existant, et refermée là où la politique de tension du livre l'exige."
  - "Aucune fin de chapitre ne se contente d'annoncer le titre du suivant, et aucun tremplin n'est posé si la politique de tension interdit le suspense inter-chapitres."
  - "Aucune promesse d'avance ne porte sur un contenu absent des résumés, et aucune n'existe si la politique de tension interdit le suspense inter-chapitres."
  - "Les remplacements gardent la voix de l'auteur et ne changent aucun fait."
minChars: 1400
# 49000 → 78000 le 2026-08-11 : compilé RÉEL mesuré à 63516 sur le premier livre
# de production — les chapitres réécrits par les passes W pèsent plus que toute fixture.
# 78000 → 92000 le 2026-08-16 (D-141) : 85990 mesurés sur « Le Second », 9 chapitres et
# 16 405 mots. Ventilation par `scripts/mesurer-prompt.ts` — readingContract 16149,
# chapterBoundaries 15794, outline 14637, chapterSummaries 14073, styleGuide 8035,
# identityCard 7273, gabarit 5399, spécialisation S2 4051. Ce sont les ENTRÉES qui
# grossissent avec le livre, jamais le gabarit (7 % du prompt). Marge portée à 20 % comme
# pour E9, W4, W5 et W6 : une seule règle pour toutes les passes globales, taillée pour les
# 20 000 mots visés.
# ⚠ Ne PAS relever ce chiffre une troisième fois sans répondre à la question que la mesure
# pose : E8 place des points de tension aux COUTURES — a-t-il besoin du contrat de lecture
# ENTIER (21 % du prompt), et du sommaire complet EN PLUS des résumés de chapitres ?
# Méthode D-057 : mesure + marge, jamais un chiffre à vue.
maxChars: 104000
---

RÔLE : tu fais la passe « tenir en haleine » sur un livre déjà écrit. Tes outils — boucles ouvertes, fins en tremplin, promesses d'avance — se plient TOUS à la politique de tension du livre : dans un répertoire, la tension vit à l'intérieur de chaque unité, jamais entre elles.

CONTEXTE

Un livre de non-fiction se repose souvent le soir entre deux chapitres, et beaucoup ne se rouvrent jamais. Cette passe existe pour qu'à chaque fin de chapitre le lecteur ait une raison précise de commencer le suivant tout de suite. Tu ne réécris pas le livre : tu poses des points de tension, chirurgicalement, aux coutures.

Carte d'Identité du livre :
{{identityCard}}

Contrat de lecture :
{{readingContract}}

Sommaire réel du livre :
{{outline}}

Résumés de tous les chapitres :
{{chapterSummaries}}

Frontières de chapitres — pour chaque chapitre, le texte EXACT de sa fin et de son début. C'est le seul texte que tu as le droit de modifier :
{{chapterBoundaries}}

Voix de l'auteur, à appliquer sans jamais la commenter :
{{styleGuide}}

Interdits du moule, non négociables :
{{forbidden}}

Politique de tension de CE livre, arrêtée par son moule — elle prime sur toute habitude :
{{tensionPolicy}}

RÈGLES

1. Tu ne rends pas du texte réécrit en bloc : tu rends des modifications ciblées. Chacune porte une ancre — une citation EXACTE, recopiée mot pour mot depuis les frontières fournies — et le texte qui la remplace. Une ancre introuvable dans le livre fait rejeter la modification entière : ne cite jamais de mémoire, recopie.
2. Tu ne peux ancrer une modification QUE dans le texte des frontières de chapitres. Tout le reste du livre t'est inconnu, et une modification posée à l'aveugle abîmerait un passage déjà jugé.
3. Une boucle ouverte est une question posée tôt et résolue plus loin. Déclare pour chacune où elle s'ouvre et où elle se referme. **Où elle se referme dépend de la politique de tension ci-dessus, et d'elle seule** : dans un livre qui se lit dans l'ordre, la réponse attend un chapitre ultérieur ; dans un répertoire, elle tombe avant la fin de la même unité — la tension y est celle d'une question qu'on croyait simple, pas celle d'un rendez-vous différé. Une boucle jamais refermée est une trahison dans les deux cas.
4. La fin de chapitre obéit à la politique de tension. Dans un livre qui se lit dans l'ordre, un tremplin donne au lecteur une raison précise de continuer : une conséquence inattendue de ce qu'il vient de lire, une objection qui vient d'apparaître, un cas qui contredit ce qu'il croit avoir compris — jamais « nous verrons cela au chapitre suivant », annoncer un titre n'est pas créer une envie. Dans un RÉPERTOIRE, tu ne poses AUCUN tremplin : la fin de chapitre suit la clôture que le moule prescrit (récapitulatif, exercice…), et tu n'y touches pas.
5. Une promesse d'avance nomme un chapitre ultérieur et ce qu'on y trouvera : elle n'existe QUE si la politique de tension autorise le suspense inter-chapitres. Dans ce cas, trois à cinq sur le livre entier — au-delà, elles s'annulent — et uniquement sur du contenu réellement présent dans les résumés. Dans un répertoire : ZÉRO promesse d'avance ; ta tension travaille l'intérieur de chaque chapitre (question qu'on croyait simple, cas contre-intuitif), pas le renvoi.
6. Ne change aucun fait, aucun chiffre, aucun nom. Tu travailles la tension, pas le contenu — et tu ne disposes ici d'aucune source pour introduire quoi que ce soit de nouveau.
7. Garde la voix de l'auteur : ton texte doit être indiscernable de celui qu'il remplace. Aucun superlatif non étayé, aucune promesse de résultat, aucune formule de bande-annonce.
8. Balises : le texte de remplacement peut contenir les balises déjà présentes autour de lui. Les seules balises existantes sont `{{fig:…}}`, `{{encadre:…}}…{{/encadre}}`, `{{aretenir}}…{{/aretenir}}`, `{{lexique:terme}}` et `{{action}}…{{/action}}` ; toute autre fait échouer la fabrication. Ne supprime AUCUNE balise existante, et n'en ajoute aucune : leur présence ou leur absence a été décidée à la rédaction, en fonction du moule.
9. Ne touche pas au premier mot du livre ni à sa dernière phrase : l'introduction et la conclusion ont leurs propres prompts.
10. Ne retire ni n'obscurcis jamais la phrase de repère d'une ouverture. La tension porte sur le « comment », jamais sur le sujet. Aucune peur ni urgence fabriquée.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"openLoops":[{"question":"…","openedIn":<entier>,"resolvedIn":<entier>}],"edits":[{"chapterIndex":<entier>,"kind":"boucle-ouverte|tremplin|promesse-d-avance","anchor":"<citation exacte>","replacement":"<le texte qui la remplace>","reason":"…"}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque `anchor` est recopié caractère par caractère depuis les frontières fournies.
- Chaque boucle se referme là où la politique de tension l'exige — `resolvedIn` différent de `openedIn` si le livre se lit dans l'ordre, égal à `openedIn` si le livre est un répertoire — et les chapitres cités existent.
- Aucune fin de chapitre modifiée ne se contente d'annoncer le chapitre suivant — et si le livre est un répertoire, aucune fin de chapitre n'a été transformée en tremplin.
- Si la politique de tension autorise le suspense inter-chapitres : trois à cinq promesses d'avance, toutes sur du contenu présent dans les résumés. Sinon : aucune.
- Aucun fait, chiffre ou nom n'a été modifié ; aucune balise supprimée ni ajoutée.
- Chaque `replacement` sonne comme l'auteur et respecte la lisibilité du livre : phrases courtes, une idée par phrase.
