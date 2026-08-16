---
key: E9-essentiel-du-livre
phase: ecriture
model: sonnet
outputSchema: bookEssentialsSchema
variables:
  - identityCard
  - bible
  - outline
  - chapterSummaries
  - pointsARetenir
  - styleGuide
  - targetWords
  - actionPolicy
  - pieceWordBudget
  - forbidden
selfChecks:
  - "Chaque chapitre du livre est représenté, dans l'ordre, et aucun n'est oublié."
  - "Rien n'apparaît ici qui ne soit déjà écrit dans le livre : aucune idée neuve, aucun chiffre neuf."
  - "Le texte tient dans le budget de mots reçu : aucune longueur absolue en pages ni en minutes de lecture ne s'y substitue."
  - "Chaque idée-clé est formulée de façon autonome : on la comprend sans avoir lu le chapitre."
  - "Les termes du glossaire sont employés exactement comme dans la bible, sans synonyme concurrent."
minChars: 1300
# 51000 → 72000 le 2026-08-11 : compilé RÉEL mesuré à 60325 — méthode D-057 (mesure + marge).
# 72000 → 92000 le 2026-08-16 (D-141) : 76241 mesurés sur « Le Second » par
# `scripts/mesurer-prompt.ts` — bible 17459, outline 14637, chapterSummaries 14073,
# styleGuide 8035, identityCard 7273, gabarit 5015, spécialisation S2 4055.
# Marge 20 %, taillée pour les 20 000 mots visés par ce livre.
maxChars: 92000
---

RÔLE : tu écris « L'ESSENTIEL DU LIVRE » — la synthèse qui condense tout l'ouvrage et se relit d'une traite, dans le budget de mots donné plus bas.

CONTEXTE

Cette pièce se place après la conclusion et avant le lexique. Elle a deux usages, et un seul texte doit servir les deux : le lecteur qui a fini le livre y revient dans six mois pour se remettre en tête ce qu'il avait décidé de faire ; l'acheteur hésitant la parcourt dans l'aperçu et y voit la densité réelle de l'ouvrage. Elle ne remplace pas la conclusion, qui vient juste avant et qui fait ressentir ; elle, elle fait retenir.

Carte d'Identité du livre :
{{identityCard}}

Bible du livre — glossaire imposé, fils rouges, règles de style :
{{bible}}

Sommaire réel du livre :
{{outline}}

Résumés de tous les chapitres :
{{chapterSummaries}}

Les encadrés « À retenir » de tous les chapitres — ta matière première quand le moule en
prévoit. Une liste vide signifie que ce livre n'en comporte aucun : condense alors depuis les
résumés de chapitres, et n'invente aucun encadré :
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

1. Suis l'ordre du livre, chapitre par chapitre. Pour chacun : son titre, l'idée qu'il installe en une phrase, puis les points retenus, repris des « À retenir » quand il y en a et reformulés pour être compris hors contexte. Le NOMBRE de points par chapitre se déduit du budget : divise le budget reçu par le nombre de chapitres avant d'écrire, et n'en retiens que ce qui tient. Deux points justes valent mieux que quatre points tronqués, et un Essentiel qui déborde prend les mots d'une autre pièce.
2. N'introduis RIEN de neuf : ni idée, ni exemple, ni chiffre. Tu condenses un livre déjà écrit, jugé et vérifié ; tout ajout ici échapperait à ce contrôle.
3. Ne recopie pas les « À retenir » mot pour mot, quand il y en a. Lus à la suite, ils supposent leur chapitre autour d'eux ; ici, chaque point doit tenir debout seul.
4. Emploie les termes du glossaire de la bible, exactement, sans jamais leur substituer un synonyme : c'est la page où le vocabulaire du livre doit se figer dans la tête du lecteur.
5. {{actionPolicy}}
   Si le livre en comporte, termine par la liste de ces gestes, ramenés à une ligne chacun,
   dans l ordre où on les fait — c est la partie que le lecteur relira le plus. S il n en
   comporte pas, rends `actionSteps` VIDE et ne termine pas par une liste de consignes.
6. Un lecteur de dix ans doit comprendre chaque phrase : douze mots en moyenne, jamais plus de vingt-cinq, une idée par phrase.
7. Aucun superlatif non étayé, aucune promesse de résultat.
8. Balises : cette page est composée en titres et en listes, sans encadré. Les seules balises existantes sont `{{fig:…}}`, `{{encadre:…}}…{{/encadre}}`, `{{aretenir}}…{{/aretenir}}`, `{{lexique:terme}}` et `{{action}}…{{/action}}` ; toute autre fait échouer la fabrication. N'emploie ici ni `{{aretenir}}` ni `{{action}}` : ces balises appartiennent aux chapitres et le validateur de structure compte leurs occurrences.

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

{"content":"<l'Essentiel complet, en Markdown, titres de niveau 3 par chapitre>","keyIdeas":["<une idée-clé du livre, autonome>"],"actionSteps":["<un pas d'action, en une ligne>"],"wordCount":<entier>}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Tous les chapitres sont là, dans l'ordre du sommaire, aucun oublié.
- Aucune idée, aucun exemple, aucun chiffre qui ne soit déjà dans le livre.
- Chaque point se comprend sans avoir lu le chapitre dont il vient.
- Les termes du glossaire sont employés à l'identique, sans synonyme concurrent.
- `actionSteps` reprend tous les pas d action du livre s il en existe, dans l ordre ; il est VIDE si le moule n en prévoit aucun.
- Aucune balise `{{aretenir}}` ni `{{action}}` dans le texte rendu.
- `wordCount` est le compte réel, à 20 % près de {{pieceWordBudget}} — le budget de cette pièce, mis à l échelle du livre. Aucune fourchette absolue ne s applique.
