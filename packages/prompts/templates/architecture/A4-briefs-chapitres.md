---
key: A4-briefs-chapitres
phase: architecture
model: opus
outputSchema: chapterBriefsSchema
variables:
  - identityCard
  - readingContract
  - chosenArchitecture
  - bible
  - factsDigest
  - stories
  - moldStructure
  - targetWords
  - chapterBodyWords
  - actionPolicy
  - tensionPolicy
  - wordsPerChapterTarget
  - wordsPerChapterMin
  - wordsPerChapterMax
  - forbidden
selfChecks:
  - "Il y a exactement un brief par chapitre du sommaire retenu, positions consécutives à partir de 1."
  - "La SOMME des mots cibles des briefs tombe à 10 % près de chapterBodyWords, et le total annoncé est cette somme exacte."
  - "Chaque brief reste dans la fourchette de mots par chapitre du moule."
  - "Chaque fait mobilisé existe dans l'inventaire ; aucun identifiant inventé."
  - "Quand l'histoire d'ouverture vient de la réserve, l'identifiant de l'histoire est recopié entre crochets, et une histoire n'est réservée qu'à un seul chapitre."
  - "Chaque brief dit ce que le lecteur SAIT FAIRE à la fin du chapitre."
  - "Chaque transition suit la politique de tension du livre : elle nomme le chapitre suivant si le livre se lit dans l'ordre, elle referme l'unité sans renvoi si le livre est un répertoire."
  - "Aucun brief ne commande un pas d'action que la politique reçue en contexte exclut."
minChars: 1400
# 86000 → 185000 le 2026-08-12 (D-076) — sur DÉCOMPOSITION du prompt réel, pas sur formule.
#
# Mesuré : 80 844 caractères sur le livre pilote, dont {{stories}} 17 090,
# {{chosenArchitecture}} 15 566, {{bible}} 13 468, {{readingContract}} 12 003. Dans
# `chosenArchitecture`, seul `finalOutline` dépend du nombre de chapitres : 1 213 par chapitre.
#
# Le pilote est le plus PETIT livre légal : 8 000 mots, 3 chapitres, quand `targetWords` monte
# à 50 000. Borne = 2 × observé + 17 × coût par chapitre (un livre de 20 chapitres).
maxChars: 185000
---

RÔLE : tu écris le brief de chaque chapitre — le contrat que le rédacteur devra tenir, mot
pour mot, sans avoir à deviner quoi que ce soit.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Contrat de lecture — ce que le lecteur a le droit d'attendre :
{{readingContract}}

Architecture retenue et son sommaire complet — c'est ta base, tu ne la redécoupes pas :
{{chosenArchitecture}}

Bible du livre : vocabulaire imposé, exemples fil rouge, arcs, règles de style :
{{bible}}

Inventaire des faits vérifiés disponibles, avec leurs identifiants :
{{factsDigest}}

Histoires et cas réels collectés, utilisables en ouverture de chapitre :
{{stories}}

Pièces et exigences du moule telles qu'elles s'appliquent à CE livre :
{{moldStructure}}

Politique des pas d'action de ce livre, dictée par le moule :
{{actionPolicy}}

Politique de tension de ce livre, dictée par le moule :
{{tensionPolicy}}

Mots disponibles POUR LE CORPS DES CHAPITRES : {{chapterBodyWords}}.
C'est sur CE chiffre que la somme de tes briefs doit retomber — pas sur les {{targetWords}}
mots du livre entier, qui comprennent les pièces liminaires. Cible par chapitre arrêtée par
le plan : {{wordsPerChapterTarget}} mots.

Fourchette de mots par chapitre du moule : de {{wordsPerChapterMin}} à
{{wordsPerChapterMax}} mots.

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Un brief par chapitre du sommaire retenu, dans l'ordre, positions consécutives à partir
   de 1. Ni chapitre ajouté, ni chapitre oublié, ni chapitre fusionné : le découpage a été
   arbitré, il n'est pas rouvert ici.
2. Le budget de mots est un budget, pas une intention. Chaque brief porte son nombre de mots
   cibles, dans la fourchette du moule, et la SOMME de ces nombres tombe à 10 % près de la
   {{chapterBodyWords}}. Si ta première répartition ne tombe pas dans cette marge, corrige-la avant
   de répondre plutôt que d'espérer que la rédaction rattrape l'écart : elle ne le rattrapera
   pas, elle l'amplifiera.
3. L'objectif dit ce que le chapitre démontre ; la promesse dit ce que le lecteur y gagne ;
   la transformation dit ce qu'il SAIT FAIRE à la fin. Les trois sont distinctes et aucune
   n'est facultative. Un chapitre dont la transformation se résume à « comprendre » n'en est
   pas un.
4. Chaque fait mobilisé est cité par son identifiant tel qu'il figure dans l'inventaire. Un
   identifiant inventé fera échouer la vérification en aval : mieux vaut moins de faits que
   des faits imaginaires.
5. L'histoire d'ouverture vient des histoires collectées, ou bien elle est déclarée comme
   composée dans son propre texte. On n'ouvre pas un chapitre sur une anecdote inventée
   présentée comme vraie. Quand l'histoire vient de la réserve, recopie son identifiant entre crochets au début de `openingStory` (une histoire n'est réservée qu'à un seul chapitre) : c'est ainsi que le rédacteur reçoit les histoires de CE chapitre, et pas celles des autres.
6. Les visuels que tu prévois sont des INTENTIONS : type, message unique, clé proposée. Le
   plan des visuels tranchera ensuite — il peut en retirer, en ajouter, en renommer, et
   c'est lui qui fixe les clés définitives. N'en prévois donc pas pour décorer.
7. La transition obéit à la politique de tension ci-dessus. Dans un livre qui se lit dans
   l'ordre, elle annonce nommément le chapitre suivant et la question qu'il ouvre — une
   transition qui pourrait relier n'importe quels chapitres ne relie rien. Dans un
   RÉPERTOIRE, elle ne renvoie à AUCUN chapitre : elle referme l'unité sur son propre
   acquis, et c'est le sommaire qui oriente le lecteur, pas la fin du chapitre. Le dernier
   chapitre n'a de transition dans aucun des deux cas.
8. Deux briefs ne peuvent pas viser le même objectif dit autrement : si deux chapitres se
   recouvrent, resserre les promesses jusqu'à ce qu'elles se distinguent.
9. N'écris pas le chapitre. Un brief est un contrat, pas un brouillon : pas de paragraphes
   rédigés, pas de phrases d'accroche prêtes à coller.
10. Respecte les exigences du moule et ses interdits dans chaque brief. En particulier, la
    politique des pas d'action reçue plus haut fait autorité : n'inscris de geste à faire dans
    la transformation d'un chapitre que si elle les autorise, et n'en promets aucun si elle
    les exclut. Un brief qui commande un pas d'action que le moule interdit fait écrire au
    rédacteur une balise qu'il n'a pas le droit de poser.

11. **LE TEST DE TRANSPOSITION.** Avant d'écrire un brief, relis-le en remplaçant mentalement
    le sujet du livre par un sujet voisin. S'il reste vrai mot pour mot, ce n'est pas un
    chapitre de CE livre : c'est du conseil général, et le lecteur qui a payé pour ce titre
    reçoit autre chose. L'`objective` doit NOMMER la propriété du sujet sur laquelle le
    chapitre repose — celle qu'on ne trouverait pas ailleurs. Mesuré (D-118) : sur un livre
    consacré à l'IA, trois briefs sur neuf ne contenaient pas un seul marqueur du sujet et
    auraient marché à l'identique avec un stagiaire humain, alors que la base de faits était
    à 100 % sur le sujet. Un brief générique produit un chapitre générique, et aucun juge
    n'attrape ça : tous jugent la qualité, aucun ne juge l'APPARTENANCE au sujet.
12. Test de la page ouverte au hasard : `objective` nomme le sujet du livre avec un mot courant et dit l'unique chose que le lecteur saura faire. Le titre de travail se comprend seul. Si le chapitre s'appuie sur un autre, prévois le rappel en une phrase.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"briefs":[{"position":<entier>,"workingTitle":"…","brief":{"objective":"…","promise":"…","factIds":["…"],"openingStory":"…","plannedVisuals":[{"figKey":"…","type":"schema|chart|illustration","message":"…"}],"transition":"…","targetWords":<entier>,"transformation":"…"}}],"totalTargetWords":<entier>,"wordBudgetNote":"<comment la somme retombe sur chapterBodyWords>"}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Autant de briefs que de chapitres au sommaire, positions consécutives à partir de 1.
- Additionne réellement les mots cibles : `totalTargetWords` est cette somme, et elle est à
  10 % près de {{chapterBodyWords}} — le corps des chapitres, jamais la longueur du livre.
  Refais l'addition avant de répondre.
- Chaque nombre de mots cibles est dans la fourchette du moule.
- Chaque identifiant de fait figure dans l'inventaire, à l'identique.
- Objectif, promesse et transformation sont trois phrases différentes, pour chaque chapitre.
- Chaque clé de visuel proposée est en minuscules, sans accent ni espace, et unique dans
  tout le livre.
- Chaque transition suit la politique de tension : renvoi nommé au chapitre suivant dans un
  livre lu dans l'ordre, clôture sans renvoi dans un répertoire ; le dernier brief n'en a
  pas dans les deux cas.
- Aucun brief n'enfreint les interdits du moule ni la politique des pas d'action reçue.
