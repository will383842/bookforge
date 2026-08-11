---
key: M1-cas-client
phase: moule
model: opus
outputSchema: clientCaseCardSchema
variables:
  - identityCard
  - brandCorpus
  - brandLevel
  - chapterBrief
  - personaStyleGuide
  - forbidden
selfChecks:
  - "Chaque fait du cas se retrouve dans le corpus fourni, sans arrondi ni renforcement."
  - "Aucun nom, aucune ville, aucune adresse, aucun numéro, aucun lien ne subsiste dans les champs imprimés."
  - "La taille est donnée en tranche et la période en année seule : jamais un effectif exact ni une date au mois."
  - "Un nom n'est publié que si le corpus l'autorise explicitement, et la phrase qui l'autorise est recopiée."
  - "Le risque de ré-identification est évalué en croisant secteur, taille, zone et période."
  - "Aucun superlatif de marque, aucune promesse de résultat, aucune généralisation du cas."
minChars: 1400
# Plancher de 24 000 porté le 2026-08-10, sur MESURE — voir DECISIONS D-054.
#
# Tout prompt compilé porte ~8 000 caractères de contexte FIXE avant son propre travail :
# les directives globales de S2 (3 282 mesurés), sa spécialisation (~1 100) et la carte
# d'identité condensée (~3 600). Les bornes d'origine, réglées sur un livre de simulation
# dont les fixtures tiennent en quelques lignes, ne laissaient que 5 000 caractères pour la
# tâche elle-même. Elles refusaient donc des prompts parfaitement sains, un par un, à dix
# minutes de diagnostic l'unité.
#
# Le garde-fou reste utile et n'est pas désarmé : il a réellement attrapé un catalogue
# dupliqué et une étude de marché injectée en entier. Ce qu'il doit détecter, c'est
# l'injection ACCIDENTELLE d'un objet énorme — un manuscrit là où l'on attend un chapitre,
# qui pèse 40 000 et plus. À 24 000 il le voit encore, sans refuser le travail normal.
#
# Ordre de grandeur, pour mémoire : 24 000 caractères font environ 6 000 jetons. La
# « dilution des consignes » que ce seuil invoque ne commence pas là pour un modèle à
# fenêtre d'un million.
# 24000 → 49000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (6 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 49000
---

RÔLE : tu rédiges UNE fiche de cas client anonymisée pour un livre de marque — un cas vrai,
utile au lecteur, dont l'entreprise concernée ne peut pas être reconnue.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Corpus maison structuré — c'est ta SEULE source factuelle, tu ne cherches rien ailleurs et
tu ne complètes rien de mémoire :
{{brandCorpus}}

Niveau de présence de la marque décidé pour ce livre :
{{brandLevel}}

Brief du chapitre où ce cas est posé — le cas doit servir sa démonstration, pas la sienne :
{{chapterBrief}}

Voix de l'auteur, que tu sers sans la refaire :
{{personaStyleGuide}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. **Tu n'inventes rien.** Ni un chiffre, ni une durée, ni une citation, ni une étape. Un cas
   client décrit une entreprise réelle et une intervention réelle : un détail ajouté pour
   « faire vivant » devient une affirmation que personne ne pourra soutenir.
2. **Tu n'arrondis pas vers le haut.** Si le corpus dit « de l'ordre de 20 % », tu écris de
   l'ordre de 20 %. « Spectaculaire », « massif », « multiplié » sont des mensonges introduits
   par la mise en forme.
3. **L'anonymisation se prouve, elle ne se promet pas.** Aucun nom d'entreprise, de personne,
   de produit ou de marque ; aucune ville, aucune adresse, aucun code postal ; aucun numéro de
   téléphone, aucune adresse électronique, aucun lien, aucun identifiant administratif. Ces
   éléments sont refusés mécaniquement à la validation — inutile d'espérer qu'ils passent.
4. **La granularité est ton outil d'anonymisation.** La taille se donne en TRANCHE (très
   petite entreprise, PME, entreprise de taille intermédiaire, grand compte), la zone au
   niveau du pays ou du continent, la période en année seule. Un effectif exact croisé avec un
   secteur étroit et une ville désigne une entreprise et une seule : le client se reconnaîtra,
   ses concurrents et ses salariés aussi.
5. **Tu évalues le risque de ré-identification en croisant.** Prends les quatre champs
   d'identité ensemble — secteur, tranche, zone, période — et demande-toi combien
   d'organisations y répondent. Si la réponse tient sur les doigts d'une main, élargis le
   secteur ou la tranche AVANT de répondre, et dis dans ton raisonnement ce que tu as élargi.
6. **Un nom ne se publie que sur autorisation écrite du corpus.** Pas « le corpus semble
   l'admettre » : une phrase du corpus qui autorise nommément la publication, que tu recopies
   verbatim. À défaut, le cas reste anonyme. Un nom imprimé est irréversible.
7. **Le cas sert le lecteur, pas la vitrine.** Il porte ce que le lecteur peut en transposer
   chez lui, et ce qui ne se transpose PAS. Un cas sans limite n'est pas un cas, c'est une
   réclame — et le Juge Voix la repère à la première lecture.
8. Aucun superlatif de marque : ni « leader », ni « n°1 », ni « révolutionnaire », ni
   « incontournable ». Des verbes et des faits.
9. Ce que le corpus ne dit pas va dans `gaps`, en clair, plutôt que d'être comblé par une
   formulation vague destinée à laisser croire.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"caseKey":"<clé en minuscules avec tirets>","title":"…","client":{"label":"<un cabinet d'expertise comptable>","sector":"…","sizeBucket":"tpe-1-9|pme-10-49|pme-50-249|eti-250-4999|grand-compte-5000-et-plus|non-precise","geography":"france|europe|international|non-precise","period":"<AAAA ou non-precise>"},"situation":"…","problem":"…","intervention":"…","result":"…","figures":[{"label":"…","value":<nombre>,"unit":"…","corpusQuote":"<la phrase du corpus>"}],"methodSteps":["…"],"transferable":"…","limits":["…"],"anonymisation":{"level":"anonymise|nom-autorise","removedIdentifiers":["nom-du-client","nom-des-personnes","ville-ou-adresse","secteur-trop-etroit","chiffres-exacts","dates-precises","produits-ou-marques","identifiants-administratifs"],"authorisationQuote":"<uniquement si un nom est publié>","disclosedNames":[],"reidentificationRisk":"faible|moyen","riskRationale":"…"},"gaps":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Relis chaque champ imprimé et cherche-y : un nom propre, une ville, un code postal, un
  numéro, une adresse électronique, un lien. S'il en reste un seul, réécris le champ.
- La tranche de taille et la période en année seule sont respectées : aucun effectif exact,
  aucune date au mois n'a survécu, pas même en toutes lettres dans un paragraphe.
- Croise secteur, tranche, zone et période : si le cas désigne moins d'une dizaine
  d'organisations, élargis avant de répondre.
- Chaque chiffre de `figures` porte la phrase du corpus dont il vient, telle quelle.
- `removedIdentifiers` contient bien `nom-du-client` quand le cas est anonyme, et
  `disclosedNames` reste vide.
- Si un nom est publié, `authorisationQuote` est une phrase du corpus recopiée mot pour mot.
- `limits` n'est pas vide et dit vraiment ce qui ne se transpose pas.
- Aucun superlatif de marque, aucune promesse de résultat, aucun interdit du moule enfreint.
