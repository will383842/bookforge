---
key: E6-conclusion-envol
phase: ecriture
model: sonnet
outputSchema: conclusionSchema
variables:
  - identityCard
  - readingContract
  - chapterSummaries
  - pointsARetenir
  - styleGuide
  - targetWords
  - pieceWordBudget
  - actionPolicy
  - forbidden
selfChecks:
  - "La conclusion rappelle le chemin parcouru sans réénumérer les chapitres un par un."
  - "La politique des pas d'action reçue en contexte est respectée : aucun premier pas n'est inventé si le moule n'en prévoit pas."
  - "Chaque promesse du contrat de lecture est visiblement tenue ou explicitement située dans le livre."
  - "Aucun chiffre nouveau : seuls ceux déjà présents dans le livre peuvent réapparaître."
  - "Le texte se termine sur une ouverture, pas sur un résumé."
minChars: 1300
# 45000 → 130000 le 2026-08-12 (D-076) — sur DÉCOMPOSITION du prompt réel, pas sur formule.
#
# Mesuré : 43 622 caractères sur le livre pilote, pour une borne de 45 000 — 3 % de marge, la
# plus mince des cinquante-sept. {{chapterSummaries}} pèse 1 713 par chapitre et
# {{pointsARetenir}} 723, soit 2 436 qui s'ajoutent à chaque chapitre du livre.
#
# Le pilote est le plus PETIT livre légal : 8 000 mots, 3 chapitres, quand `targetWords` monte
# à 50 000. Borne = 2 × observé + 17 × coût par chapitre (un livre de 20 chapitres).
maxChars: 130000
---

RÔLE : tu écris la CONCLUSION du livre, en dernier : ce que le lecteur emporte, et ce qui s'ouvre maintenant pour lui.

CONTEXTE

La conclusion n'est pas un résumé — l'« Essentiel du livre » vient juste après et fait ce travail, en détail. Ta page est celle où le lecteur referme le livre. Elle doit lui faire ressentir qu'il a changé de place entre la première page et celle-ci. Si — et seulement si — la politique des pas d'action reçue en règle 1 les autorise, elle lui met aussi un geste dans les mains avant que l'élan retombe.

Carte d'Identité du livre :
{{identityCard}}

Contrat de lecture — ce qui avait été promis au lecteur :
{{readingContract}}

Résumés de tous les chapitres, tels qu'ils ont été écrits :
{{chapterSummaries}}

Les encadrés « À retenir » de tous les chapitres, quand le moule en prévoit. Une liste vide
signifie que ce livre n'en comporte aucun : appuie-toi alors sur les seuls résumés, et
n'invente pas d'encadré qui n'existe pas :
{{pointsARetenir}}

Voix de l'auteur, à appliquer sans jamais la commenter :
{{styleGuide}}

Longueur du livre : {{targetWords}} mots.
Budget de CETTE pièce, arrêté par le plan : {{pieceWordBudget}} mots. Vise ce nombre à
20 % près. Il est mis à l'échelle de la longueur du livre : une pièce qui déborde prend les
mots d'une autre.

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. {{actionPolicy}}
   Trois mouvements, dans cet ordre : le chemin parcouru — rappelé par ce qui a changé chez le lecteur, pas par la liste des chapitres ; puis, SI la politique ci-dessus le permet, le premier pas, un geste précis à faire dans les vingt-quatre heures ; enfin l'ouverture, ce que ce livre rend possible ensuite. Quand le livre ne comporte pas de pas d'action, le mouvement central devient ce que le lecteur voit désormais autrement — une bascule de regard, pas une consigne.
2. Ne réénumère pas les chapitres. « Nous avons vu au chapitre trois que… » enchaîné neuf fois transforme la conclusion en table des matières commentée, et l'Essentiel qui suit devient une redite.
3. Quand il y a un premier pas, il est concret, gratuit ou presque, et réalisable seul : quelque chose qu'on peut faire ce soir. Il figure alors dans le texte ET dans le champ dédié. Quand le moule n'en prévoit pas, laisse ce champ VIDE plutôt que d'inventer un geste que le reste du livre ne prépare pas.
4. Vérifie le contrat de lecture point par point. Une promesse non tenue se signale ici honnêtement en indiquant où le lecteur trouvera de quoi aller plus loin — jamais en faisant comme si elle avait été tenue.
5. Aucun chiffre nouveau. Tu ne disposes ici d'aucune source : ne reprends que des chiffres déjà présents dans les résumés et les « À retenir ».
6. Aucune promesse de résultat, aucun superlatif non étayé, aucun appel commercial : les pages de marque ont leur place plus loin dans le livre, pas ici.
7. Un lecteur de dix ans doit comprendre chaque phrase : douze mots en moyenne, jamais plus de vingt-cinq, une idée par phrase.
8. Balises : tu peux clore par un `{{action}}…{{/action}}` portant le premier pas, mais SEULEMENT si la politique reçue en règle 1 autorise les pas d'action. Les seules balises existantes sont `{{fig:…}}`, `{{encadre:…}}…{{/encadre}}`, `{{aretenir}}…{{/aretenir}}`, `{{lexique:terme}}` et `{{action}}…{{/action}}` ; toute autre fait échouer la fabrication. Pas de `{{aretenir}}` ici : cet encadré appartient aux chapitres.
9. La dernière phrase regarde devant. Une conclusion qui finit par une récapitulation laisse le lecteur assis ; une conclusion qui finit par une ouverture le fait se lever.

**DEUX FAMILLES DE BALISES, ET LA CONFUSION COÛTE LA PIÈCE ENTIÈRE.** Elles se ressemblent,
elles ne se ferment pas pareil :

- EN LIGNE, jamais de fermante : `{{fig:<clé>}}` et `{{lexique:terme}}`. Écrire
  `{{/lexique}}` ou `{{/fig}}` fait échouer l'analyse de la pièce.
- PAR PAIRE, fermante obligatoire : `{{encadre:<type>}}…{{/encadre}}`,
  `{{aretenir}}…{{/aretenir}}`, `{{action}}…{{/action}}`.

Le piège tient à la forme : `{{lexique:terme}}` ressemble trait pour trait à
`{{encadre:type}}` — deux points, un argument — et l'un se ferme quand l'autre non. Mesuré
le 2026-08-15 (D-121) : trois rédactions successives du même chapitre ont posé
`{{/lexique}}`, et le run est mort dessus.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"content":"<la conclusion complète, en Markdown pivot, sans titre>","firstStep":"<le premier pas, en une phrase impérative>","wordCount":<entier>,"unkeptPromises":["<promesse du contrat non tenue, si tu en constates>"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Le chemin est rappelé par ce qui a changé chez le lecteur, sans énumération de chapitres.
- `firstStep` : si la politique reçue autorise les pas d'action, il est réalisable en
  vingt-quatre heures, seul, et figure aussi dans `content` ; si elle les exclut, il est VIDE
  et aucun geste n'apparaît nulle part dans le texte.
- Chaque promesse du contrat de lecture est tenue, ou honnêtement située dans `unkeptPromises`.
- Aucun chiffre absent des résumés et des « À retenir ».
- La dernière phrase ouvre, elle ne récapitule pas.
- `wordCount` est le compte réel, à 20 % près de {{pieceWordBudget}} — le budget de cette pièce, mis à l échelle du livre. Aucune fourchette absolue ne s applique.
