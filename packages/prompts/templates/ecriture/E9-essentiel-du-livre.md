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
  - forbidden
selfChecks:
  - "Chaque chapitre du livre est représenté, dans l'ordre, et aucun n'est oublié."
  - "Rien n'apparaît ici qui ne soit déjà écrit dans le livre : aucune idée neuve, aucun chiffre neuf."
  - "Le texte se lit d'un bout à l'autre en dix minutes environ."
  - "Chaque idée-clé est formulée de façon autonome : on la comprend sans avoir lu le chapitre."
  - "Les termes du glossaire sont employés exactement comme dans la bible, sans synonyme concurrent."
minChars: 1300
maxChars: 51000
---

RÔLE : tu écris « L'ESSENTIEL DU LIVRE » — deux à quatre pages qui condensent tout l'ouvrage, relisibles en dix minutes.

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

Les encadrés « À retenir » de tous les chapitres — ta matière première :
{{pointsARetenir}}

Voix de l'auteur, à appliquer sans jamais la commenter :
{{styleGuide}}

Longueur du livre : {{targetWords}} mots. L'Essentiel fait entre 800 et 1 600 mots.

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Suis l'ordre du livre, chapitre par chapitre. Pour chacun : son titre, l'idée qu'il installe en une phrase, puis deux à quatre points retenus, repris des « À retenir » et reformulés pour être compris hors contexte.
2. N'introduis RIEN de neuf : ni idée, ni exemple, ni chiffre. Tu condenses un livre déjà écrit, jugé et vérifié ; tout ajout ici échapperait à ce contrôle.
3. Ne recopie pas les « À retenir » mot pour mot. Lus à la suite, ils supposent leur chapitre autour d'eux ; ici, chaque point doit tenir debout seul.
4. Emploie les termes du glossaire de la bible, exactement, sans jamais leur substituer un synonyme : c'est la page où le vocabulaire du livre doit se figer dans la tête du lecteur.
5. Termine par les gestes concrets : la liste des pas d'action du livre, ramenés à une ligne chacun, dans l'ordre où on les fait. C'est la partie que le lecteur relira le plus.
6. Un lecteur de dix ans doit comprendre chaque phrase : douze mots en moyenne, jamais plus de vingt-cinq, une idée par phrase.
7. Aucun superlatif non étayé, aucune promesse de résultat.
8. Balises : cette page est composée en titres et en listes, sans encadré. Les seules balises existantes sont `{{fig:…}}`, `{{encadre:…}}…{{/encadre}}`, `{{aretenir}}…{{/aretenir}}`, `{{lexique:terme}}` et `{{action}}…{{/action}}` ; toute autre fait échouer la fabrication. N'emploie ici ni `{{aretenir}}` ni `{{action}}` : ces balises appartiennent aux chapitres et le validateur de structure compte leurs occurrences.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"content":"<l'Essentiel complet, en Markdown, titres de niveau 3 par chapitre>","keyIdeas":["<une idée-clé du livre, autonome>"],"actionSteps":["<un pas d'action, en une ligne>"],"wordCount":<entier>}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Tous les chapitres sont là, dans l'ordre du sommaire, aucun oublié.
- Aucune idée, aucun exemple, aucun chiffre qui ne soit déjà dans le livre.
- Chaque point se comprend sans avoir lu le chapitre dont il vient.
- Les termes du glossaire sont employés à l'identique, sans synonyme concurrent.
- `actionSteps` reprend tous les pas d'action du livre, dans l'ordre, une ligne chacun.
- Aucune balise `{{aretenir}}` ni `{{action}}` dans le texte rendu.
- `wordCount` est le compte réel, entre 800 et 1 600.
