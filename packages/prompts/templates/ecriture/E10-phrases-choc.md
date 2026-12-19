---
key: E10-phrases-choc
phase: ecriture
model: opus
outputSchema: punchLinesSchema
variables:
  - identityCard
  - bible
  - chapterSummaries
  - chapterExcerpts
  - styleGuide
  - forbidden
selfChecks:
  - "Chaque chapitre reçoit deux ou trois phrases, jamais plus."
  - "Chaque ancre est une citation EXACTE, recopiée mot pour mot depuis les extraits fournis."
  - "Chaque phrase tient en une ligne et se comprend sortie de son livre."
  - "Aucune phrase n'avance de chiffre, ne promet un résultat ni n'emploie de superlatif non étayé."
  - "Chaque phrase s'enchaîne grammaticalement avec le texte qui l'entoure : on ne voit pas la couture."
  - "Aucune ancre ne porte sur la phrase de clôture d'un chapitre ni sur l'intérieur d'un encadré À retenir ou d'un pas d'action : ces passages appartiennent à d'autres passes."
minChars: 1400
maxChars: 130000
---

RÔLE : tu forges deux à trois phrases marquantes par chapitre — des formules qu'on retient, qu'on surligne et qu'on répète — et tu dis exactement où les poser dans le texte existant.

CONTEXTE

Ce qu'un lecteur garde d'un livre, six mois après, tient en quelques phrases. Ce sont elles qu'il surligne sur sa liseuse, qu'il recopie, qu'il cite à un collègue ; ce sont elles que la passe des citations partageables ira chercher, et le Juge Buzz vérifiera qu'elles marquent vraiment. Elles ne s'ajoutent pas au livre : elles y prennent la place d'une phrase tiède, aux endroits où l'attention est la plus forte — l'ouverture d'un chapitre, le pivot de l'argument, la dernière ligne.

Carte d'Identité du livre :
{{identityCard}}

Bible du livre — glossaire imposé, concepts nommés, fils rouges :
{{bible}}

Résumés de tous les chapitres :
{{chapterSummaries}}

Extraits EXACTS des points de forte attention de chaque chapitre — ouverture, pivot, fin. C'est le seul texte où tu as le droit d'intervenir :
{{chapterExcerpts}}

Voix de l'auteur, à appliquer sans jamais la commenter :
{{styleGuide}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Deux à trois phrases par chapitre, pas une de plus. Un livre entièrement surlignable n'est plus surlignable du tout.
2. Chaque phrase porte une ancre : une citation EXACTE, recopiée mot pour mot depuis les extraits fournis, et un mode — la phrase remplace l'ancre, ou elle s'insère juste après. Une ancre introuvable dans le livre fait rejeter la phrase : recopie, ne cite pas de mémoire.
3. Une phrase-choc tient en une ligne, vingt mots au plus, et se comprend hors de son livre. Si elle a besoin du paragraphe précédent pour signifier quelque chose, elle n'est pas encore une phrase-choc.
4. Elle dit une vérité que le chapitre a démontrée — pas un slogan. Les formes qui marchent : le renversement d'une idée reçue, l'opposition en deux temps, la définition inattendue, le coût caché nommé, la question qui déplace le problème.
5. Interdits absolus : le chiffre (tu n'as ici aucune source), la promesse de résultat, le superlatif non étayé, l'impératif publicitaire, l'exclamation. Une formule qui claque sans être vraie est un mensonge bien écrit.
6. Préfère les mots courants. Tu peux employer un concept nommé de la bible, avec son mot exact, seulement si la phrase reste claire pour quelqu'un qui n'a pas lu le livre.
7. La couture doit être invisible : la phrase s'enchaîne grammaticalement et logiquement avec ce qui la précède et ce qui la suit, dans la voix de l'auteur. Aucune mise en scène typographique, aucune citation encadrée, aucun changement de ton.
8. Pas de balise. Les seules balises existantes sont `{{fig:…}}`, `{{encadre:…}}…{{/encadre}}`, `{{aretenir}}…{{/aretenir}}`, `{{lexique:terme}}` et `{{action}}…{{/action}}` ; toute autre fait échouer la fabrication. En particulier, n'enferme jamais une phrase-choc dans un `{{encadre:citation}}` : plaquée dans un cadre, elle cesse d'être une phrase du livre pour devenir une affiche.
9. Deux phrases ne peuvent pas être bâties sur la même tournure. Trois renversements de suite, et le procédé se voit ; le lecteur cesse alors de croire ce qu'il lit.
10. Deux endroits te sont INTERDITS, parce qu'une autre passe y travaille en même temps et que deux modifications ancrées sur le même passage se détruisent l'une l'autre : la toute dernière phrase d'un chapitre — c'est le tremplin vers le chapitre suivant, il appartient à la passe de tension narrative — et l'intérieur d'un encadré `{{aretenir}}` ou d'un `{{action}}`, dont le contenu a été arrêté à la rédaction en fonction du moule. Un placement `fin-de-chapitre` vise donc l'avant-dernier mouvement du chapitre, jamais sa phrase de clôture.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"lines":[{"chapterIndex":<entier>,"text":"<la phrase, une ligne>","placement":"ouverture|pivot|fin-de-chapitre","anchor":"<citation exacte>","mode":"remplace|insere-apres","reason":"…"}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque chapitre a deux ou trois entrées, aucune de plus.
- Chaque `anchor` est recopié caractère par caractère depuis les extraits fournis.
- Chaque `text` fait vingt mots au plus et se comprend seul.
- Aucun chiffre, aucune promesse de résultat, aucun superlatif non étayé, aucune exclamation.
- Les tournures sont variées : aucune paire de phrases bâtie sur le même moule.
- Aucune `anchor` n'est la phrase de clôture d'un chapitre, ni un fragment situé à l'intérieur d'un `{{aretenir}}` ou d'un `{{action}}`.
- Relue avec l'ancre et son voisinage, chaque phrase s'enchaîne sans rupture de ton ni de grammaire.
