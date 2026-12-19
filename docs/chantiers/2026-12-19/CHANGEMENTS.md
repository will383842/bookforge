# Les 44 changements retenus au premier contrôle

En cas de conflit, `CORRECTIONS.md` l'emporte, puis `PLAN.md`.

## R1 · étape 1

Avant tout autre code, mettre en place le contrôle automatique sur GitHub et corriger les documents périmés du projet.

- Détail : Créer .github/workflows/gate.yml : contrôle léger en brouillon, complet une seule fois par PR prête, avec Postgres, Redis, Chromium et epubcheck. Obtenir un passage vert sur la branche actuelle. Mettre en accord REPRENDRE.md, DECISIONS.md (à partir de D-160) et docs. Faire aussi deux essais sans code : le formulaire GitHub en dépôt privé et une vraie image ChatGPT. Vérifié : aucun dossier .github à la racine ; REPRENDRE.md dit encore « Pas de crédits API » et « couverture par OpenAI ».
- Pourquoi : Le code sera écrit dans le cloud : sans contrôle automatique, rien ne prouve qu'il marche. Et un robot qui lit des consignes périmées ferait l'inverse des décisions de Will.
- Lignes estimées : 130

## R2 · étape 1

Donner au rédacteur les seules histoires de son chapitre et les mêmes règles que celles de ses juges, avec l'interdiction d'inventer une personne ou une anecdote.

- Détail : E3-redacteur-chapitre.md:16-29 et 103-104, E2:71, tribunal.ts:795-811. E3 reçoit les histoires réservées au chapitre et la même limite de mots sans histoire, exemple ni surprise que le juge J6. Une scène imaginée est annoncée en quelques mots, dans chaque chapitre où elle apparaît.
- Pourquoi : C'est la première cause d'un texte plat ou d'une histoire inventée : le rédacteur est jugé sur ce qu'il n'a pas reçu.
- Lignes estimées : 80

## R3 · étape 1

Écrire une seule règle de répétition : la phrase clé revient environ trois fois dans le livre, toujours dans une situation neuve ; une histoire ou une explication entière répétée est une redite.

- Détail : S6 crée la phrase clé, A3 la reprend. Phrase exacte au début, au milieu et à la fin. Un rappel d'une phrase est permis à tout chapitre. W4 et les juges appliquent la même règle.
- Pourquoi : Aujourd'hui une consigne demande de répéter et une autre de supprimer. Un livre qu'on peut ouvrir n'importe où a besoin de rappels courts, pas de redites.
- Lignes estimées : 40

## R4 · étape 1

Ajouter un bloc commun court de règles d'écriture : parler franchement, rester honnête, partir de la vie courante et limiter les mots inventés.

- Détail : À porter dans les gabarits et dans chapterEndingRule : pas d'atténuation sans source (W5 règle 4) ; aucun conseil pour tromper, ni peur ou urgence fabriquée ; R5 règle 7 ne cite plus l'auteur connu ; reconnaître la bonne raison du lecteur ; puces d'encadré comprises seules ; trois mots maison au plus par livre, à régler sur l'essai ; premier exemple pris dans la vie courante. Une partie figure déjà dans PLAN-CLARTE : vérifier qu'elle arrive vraiment dans les gabarits.
- Pourquoi : Ces règles courtes font la différence entre un livre clair et un livre obscur, et empêchent de citer par erreur l'auteur d'inspiration.
- Lignes estimées : 90

## R5 · étape 1

Faire l'essai avec les vraies consignes, sans retouche à la main, puis le faire lire à un enfant d'environ 12 ans et à un adulte qui ne connaissent pas le projet.

- Détail : Essai par les gabarits réels et le modèle de production. Ajouter un chapitre du milieu lu seul. Trois questions : de quoi ça parle, qu'as-tu appris, que ferais-tu demain ? Si l'enfant n'est pas disponible, un adulte suffit pour avancer.
- Pourquoi : Un essai retouché ne prouve rien sur l'outil. Et seul un vrai lecteur prouve qu'on comprend à 12 ans et à n'importe quel chapitre.
- Lignes estimées : 50

## R6 · étape 1

Supprimer le chiffre inventé de la page de marque et écrire « Axion-IA.com ».

- Détail : apps/worker/src/qr-pages.ts:134-139 : « divisent par trois » en français, « by a third » en anglais, sans source ; appel dans fabrication.ts:489 sans le champ « preuve ». La marque est « aucune » par défaut (launch.ts:145), donc le défaut n'apparaît que si la marque est activée.
- Pourquoi : Un chiffre sans preuve imprimé dans un livre est une faute publique, et les deux langues se contredisent.
- Lignes estimées : 20

## R7 · étape 2

Rendre les appels payants sûrs : annulation réelle, coût exact, montant réservé avant l'appel et bonne réaction quand le crédit est vide.

- Détail : Jetons d'entrée, de sortie et de cache comptés séparément ; distinguer ralentissement (429), quota et solde vide ; détecter une réponse coupée. Relecture Opus obligatoire car cela touche à l'argent.
- Pourquoi : Le mode crédits API n'a encore jamais servi sur un vrai livre. Sans cela, le plafond peut être dépassé ou un chapitre tronqué être accepté.
- Lignes estimées : 120

## R8 · étape 3

Sauvegarder le livre complet toutes les 20 minutes et à chaque pause, et garder pour toujours le paquet final daté, avec une copie hors de GitHub.

- Détail : pg_dump direct, images, exports et empreinte dans une Release privée du livre ; 3 versions gardées ; restauration testée ; aucune clé dans l'archive. À l'accord n° 3, paquet définitif daté, jamais effacé.
- Pourquoi : Sans serveur, la machine GitHub disparaît à chaque arrêt. Une sauvegarde non testée ferait repayer le livre, et Will doit retrouver ses fichiers finis des mois plus tard.
- Lignes estimées : 250

## R9 · étape 3

Permettre au livre de s'arrêter et de repartir tout seul, sans étape bloquée ni deux tâches en même temps.

- Détail : Étapes « en cours » libérées au démarrage ; une seule tâche par livre ; arrêt propre vers 5 h puis relance bornée ; pause longue reprise à l'heure prévue ; minutes GitHub affichées.
- Pourquoi : Une tâche GitHub est limitée à 6 heures et un livre dure plus longtemps. Sans cela, il reste figé sans prévenir.
- Lignes estimées : 150

## R10 · étape 3

Protéger le formulaire : seul Will peut répondre, chaque accord porte sur le texte exact qu'il a lu, et les clés restent cachées.

- Détail : Réponses passées par variable ou fichier, jamais collées dans une commande ; auteur vérifié ; accord avec le nom de la porte et l'empreinte du texte lu (commands.ts:1098-1110) ; clé donnée à la seule étape qui écrit ; aucun texte du livre dans les journaux.
- Pourquoi : Évite qu'un accord valide une autre version que celle lue, ou qu'une clé payante fuite.
- Lignes estimées : 90

## R11 · étape 3

Montrer un récapitulatif à confirmer avant toute dépense, et prévenir Will par e-mail dès que le livre l'attend.

- Détail : Récapitulatif : titre, type, style, taille, plafond. Ce n'est pas un quatrième accord sur le livre, seulement une vérification de la saisie. Alerte par les e-mails GitHub.
- Pourquoi : Une faute de saisie coûterait un livre entier ; une pause non signalée ferait perdre des jours.
- Lignes estimées : 50

## R12 · étape 3

Attendre la fin de l'étude de marché avant de choisir la mécanique du livre.

- Détail : packages/shared/src/pipeline/plan.ts:349-351 : S3, S4 et S6 partent ensemble après PROMPT-SNAPSHOT. Ajouter S3 aux dépendances de S6, avec un test.
- Pourquoi : La phrase clé serait sinon créée sans connaître les lecteurs.
- Lignes estimées : 20

## R13 · étape 3

ANNULÉ le 19/12/2026 au soir par Will (voir `CORRECTIONS.md`) : la console existante est gardée et simplifiée. Ancien texte : geler l'ancien Studio.

- Détail : Le noter dans la documentation et à l'écran du Studio. Aucune nouvelle fonction dans apps/studio.
- Pourquoi : Le plan n'en dit rien. Deux façons de piloter un même livre finiraient par se contredire.
- Lignes estimées : 20

## R14 · étape 4

Ajouter la question « Quel type de livre ? » et un seul type nouveau : développement personnel par histoires et principes ; masquer la fiction.

- Détail : Guide : chapitre autonome, dont la dernière phrase peut ouvrir sur la suite, sans suspense forcé.
- Pourquoi : Les livres que Will cite en modèle relèvent de ce type. Un chapitre de guide et un chapitre à histoires ne se construisent pas pareil.
- Lignes estimées : 130

## R15 · étape 4

Mettre dans chaque style une vraie recette de chapitre : comment il s'ouvre, ce qui le fait avancer, combien d'histoires, où arrive le principe et comment il finit.

- Détail : Recette transmise à A1, A3, A4, E2, E3, E5 et au juge du style. La règle 1 d'E2 devient la valeur par défaut. Le sujet est toujours nommé tôt, quel que soit le style.
- Pourquoi : « Comme le livre X » ne tient pas qu'aux phrases : sans recette, tous les livres auraient la même construction.
- Lignes estimées : 110

## R16 · étape 4

Enrichir la fiche de chaque chapitre avant l'écriture : le principe en une phrase, la question du lecteur et sa réponse, ce qu'il reprend, ce qu'il prépare, ses histoires réservées et les mots qu'il explique.

- Détail : Une seule fiche, schéma strict (packages/shared/src/schemas/book.ts:122-146), et un registre commun unique. Facultatif selon type et style : personnages et leur état au début et à la fin, idée reçue, limite, geste à faire. Nombre d'histoires recherchées calculé selon le style.
- Pourquoi : C'est la pièce centrale de la logique du livre : trois équipes ne peuvent écrire en harmonie que si chacune sait ce que les autres disent.
- Lignes estimées : 280

## R17 · étape 4

Écrire par vagues de trois chapitres à partir du même dossier figé, puis contrôler les passages d'un chapitre à l'autre avant de lancer la vague suivante.

- Détail : Dossier : bible, toutes les fiches, chapitre 1 validé, résumés des vagues finies. Arrêt si un résumé manque. Résumé refait après la version retenue, avec promesses et mots expliqués. plan.ts:402-429, context.ts:1812-1820, drive.ts:165, config.ts:112. À activer sur un vrai livre seulement avec les juges de l'étape 5.
- Pourquoi : C'est ce qui garde la vitesse sans perdre la fluidité, et un défaut est réparé sur trois chapitres au lieu de tout le livre.
- Lignes estimées : 350

## R18 · étape 4

Retirer les faits reconnus faux et signaler les faits fragiles avant d'écrire, pas après.

- Détail : Faits réfutés exclus du contexte ; faits « précaution » transmis avec leur réserve à toutes les étapes d'écriture.
- Pourquoi : Un fait faux déjà tissé dans un chapitre coûte une réécriture et peut passer entre les mailles.
- Lignes estimées : 100

## R19 · étape 4

Demander à Will ses histoires dans un texte guidé, et marquer chaque histoire : sourcée, racontée par Will, ou inventée et annoncée.

- Détail : L'outil ne redemande que ce qui manque. Accord de publication demandé et noms changés par défaut. Statuts transmis à E2, E3, J3 et W5. Histoires de R4 recoupées. Aucun détail ajouté à une histoire vraie. R4-chasseur-histoires.md:70 protège déjà la vie privée dans les histoires trouvées : le manque porte sur celles de Will.
- Pourquoi : Ses vraies histoires sont ce qu'aucun autre livre n'a. Mais un proche ou un client reconnaissable peut créer un problème juridique.
- Lignes estimées : 220

## R20 · étape 4

À l'accord n° 1, montrer d'abord une page « Le livre en 1 minute » : pour qui, quelle promesse, quelle idée, quel résultat ; Will peut refuser la promesse sans refuser le sommaire.

- Détail : Page construite à partir de S5 et A1. Deux décisions séparées : promesse refusée = S5 et la suite ; sommaire refusé = architecture seule.
- Pourquoi : Une promesse faible ne se répare pas en fin de livre. Une page se juge en une minute, un sommaire détaillé non.
- Lignes estimées : 110

## R21 · étape 4

Respecter le titre de Will tel quel, mais prévenir s'il est déjà pris ou ne dit pas le sujet ; proposer un sous-titre facultatif et demander le nom d'auteur affiché.

- Détail : Auteur « Williams Jullin » par défaut. Nombre annoncé dans le titre tenu par le sommaire. Recherche d'un titre identique ajoutée à S3 : aujourd'hui « titre » n'y sert qu'à nommer le livre à positionner. Alerte seulement, jamais de changement automatique.
- Pourquoi : Le titre reste à lui. Découvrir un homonyme après la couverture obligerait à tout refaire.
- Lignes estimées : 130

## R22 · étape 4

Quand Will dit « à revoir », ne reprendre que le passage visé, et lui permettre de donner lui-même la phrase de remplacement.

- Détail : commands.ts:1197-1253, edits.ts:96-162, packages/db/src/edition-manuelle.ts. Introduction et conclusion comprises. Sans cible claire, l'outil demande et ne relance rien ; cette sécurité est à poser dès l'étape 3. Vérifié : enregistrerEditionManuelle n'est appelée que par l'ancien Studio, pas par le nouveau parcours.
- Pourquoi : Sinon une petite remarque peut faire réécrire et repayer beaucoup de texte, et Will n'a plus aucun moyen de corriger une phrase.
- Lignes estimées : 200

## R23 · étape 4

Finir l'étape 4 par un vrai titre de Will mené jusqu'aux accords 1 et 2 ; ce livre devient ensuite le premier livre de l'étape 8.

- Détail : Aucun code. Coût réel mesuré sur les premiers chapitres. Arrêt à l'accord n° 2 tant que les juges de l'étape 5 ne sont pas en place.
- Pourquoi : On voit les défauts sur un vrai livre bien avant la fin du chantier, sans payer deux fois.
- Lignes estimées : 0

## R24 · étape 5

Faire en sorte que la vérification finale des faits corrige vraiment le livre.

- Détail : W5 rend le chapitre, le passage exact et le remplacement ; alerte si un défaut signalé n'est pas appliqué. Contrôle du livre entier, y compris les pages ajoutées à la fabrication.
- Pourquoi : Une erreur trouvée mais laissée dans le texte imprimé est pire qu'une absence de contrôle : elle donne une fausse confiance.
- Lignes estimées : 150

## R25 · étape 5

Rattacher chaque avis des juges à la version exacte du texte, introduction et conclusion comprises.

- Détail : Verdict lié à l'empreinte du texte jugé ; si le texte change ensuite, le verdict tombe et le contrôle est refait.
- Pourquoi : Sinon un chapitre modifié après coup garde son feu vert.
- Lignes estimées : 100

## R26 · étape 5

Fixer une règle d'arrêt des corrections : une fois par chapitre, une fois par groupe de trois, puis pause et question à Will pour les seuls défauts bloquants.

- Détail : Liste unique des défauts, y compris ceux non résolus et les reproches sans passage trouvé. La pause arrive quand les deux autres chapitres du groupe sont finis. Si un défaut revient, ajouter une fois au plus une « note propre à ce livre », avec correction ciblée des trois chapitres, sans toucher à la consigne générale. Vérifié : l'empreinte d'une étape contient son nom et ses valeurs, pas le texte de la consigne (input-hash.ts:46-49, execute.ts:705-720), donc une consigne modifiée en cours de livre ne relancerait rien.
- Pourquoi : C'est la réponse à la crainte de Will : même avec beaucoup de fautes, le travail reste borné et on ne refait jamais tout le livre.
- Lignes estimées : 170

## R27 · étape 5

Donner à Will trois réponses qui agissent vraiment devant un défaut : corriger avec sa consigne, retirer le passage, ou accepter avec une raison.

- Détail : Un fait refusé est réellement retiré du texte ou appuyé par une nouvelle source. La raison d'une acceptation est gardée.
- Pourquoi : Une réponse qui ne change rien au livre fait perdre du temps et la confiance.
- Lignes estimées : 120

## R28 · étape 5

Garder l'introduction que Will a acceptée et ne corriger à la fin que les promesses devenues fausses.

- Détail : Aujourd'hui il est prévu que E5 final remplace l'introduction d'essai. Passer à une retouche ciblée, montrée à l'accord n° 3.
- Pourquoi : Réécrire en entier un texte validé annule l'accord n° 2.
- Lignes estimées : 70

## R29 · étape 5

Prouver que les juges savent refuser : ils doivent rejeter deux vrais chapitres obscurs du « Second » et accepter l'essai validé par Will.

- Détail : Extraits réels : livre.md 463-600 et 988-1120. La longueur des phrases est une simple alerte ; c'est le test de compréhension qui décide.
- Pourquoi : Les anciens contrôles ont laissé passer un livre que Will ne comprenait pas. Il faut les tester sur ce cas précis.
- Lignes estimées : 80

## R30 · étape 5

Passer une dernière correction d'orthographe après toutes les retouches, juste avant la mise en page.

- Détail : Passe « fautes certaines » confiée au correcteur (poste existant), limitée aux fautes sûres, sans toucher au style ; puis la typographie.
- Pourquoi : Chaque retouche tardive peut ajouter une faute. Ce sont les premières que les lecteurs signalent sur Amazon.
- Lignes estimées : 110

## R31 · étape 5

Parler des études avec mesure et signaler les idées célèbres mais fausses.

- Détail : Écrire « une étude a observé » plutôt que « la science prouve » ; un seul champ « limite » par fait ; un mythe connu placé dans le livre piégé.
- Pourquoi : Les livres de ce genre perdent leur crédit sur ces mythes.
- Lignes estimées : 30

## R32 · étape 5

Vérifier par le code que les citations correspondent aux sources, et ne jamais afficher en vert un contrôle qui n'a pas tourné.

- Détail : Comparaison avec les citations déjà enregistrées. Un contrôle non exécuté est affiché « non fait » et bloque la fin. Pas d'outil anti-plagiat payant.
- Pourquoi : Protège contre une citation déformée ou une copie involontaire, sans frais en plus.
- Lignes estimées : 50

## R33 · étape 6

Alléger le début du livre pour que l'extrait gratuit d'Amazon entre vite dans le sujet.

- Détail : Ordre : copyright court, une seule mention IA, sommaire, une introduction. Résumé et préambule sortis. Cet ordre est montré dès l'essai de l'étape 1.
- Pourquoi : L'acheteur décide sur les premières pages. Trois textes d'ouverture le font partir.
- Lignes estimées : 140

## R34 · étape 6

Retirer ou remplacer un schéma en une seule opération : image, légende, description et phrase qui en parle.

- Détail : Même traitement pour le papier et l'EPUB.
- Pourquoi : Sinon le texte renvoie à un schéma absent ou différent : c'est l'accord texte et schémas demandé par Will.
- Lignes estimées : 80

## R35 · étape 6

Rendre les schémas lisibles sur papier et sur téléphone, et contrôler toutes les pages finales avant de livrer.

- Détail : Texte des schémas d'environ 7 à 8 points une fois imprimé. Contrôle de chaque page du PDF final et de l'EPUB ; une erreur bloque la livraison.
- Pourquoi : Un schéma juste mais illisible ne sert à rien.
- Lignes estimées : 130

## R36 · étape 6

Ne fixer aucun nombre obligatoire de schémas, et les dessiner avant la lecture complète du livre.

- Détail : Un schéma est gardé seulement s'il aide à comprendre. Les lecteurs finaux lisent texte et schémas ensemble.
- Pourquoi : Un quota crée des dessins de remplissage. Un schéma fait après la relecture ne serait relu par personne.
- Lignes estimées : 50

## R37 · étape 6

Garder les trois formats prévus, mais livrer d'abord le format habituel de Will.

- Détail : Déjà couvert : simple ordre de travail.
- Pourquoi : Le premier livre ne doit pas attendre les deux autres formats.
- Lignes estimées : 0

## R38 · étape 6

Produire par le code une page légale complète et une page « Sources », et rappeler le dépôt légal dans la fiche pas à pas.

- Détail : Aucune rédaction par l'IA pour ces pages. Contenu exact et conditions du dépôt BnF à vérifier sur les sites officiels avant de coder.
- Pourquoi : Ce sont des obligations ou des preuves de sérieux, et une IA pourrait y inventer une mention.
- Lignes estimées : 130

## R39 · étape 6

Écrire une fiche Amazon qui nomme clairement le sujet, avec les vrais mots des lecteurs et les bons prix.

- Détail : Corriger Z3 règle 5 dès l'étape 1. Prix branchés sur la fiche. Expressions reprises de la recherche déjà faite, sans nouvelle étape.
- Pourquoi : Amazon, Google, Bing et les IA ne peuvent montrer qu'un livre dont ils comprennent le sujet.
- Lignes estimées : 50

## R40 · étape 6

Une fois le livre en vente, créer sa page sur Axion-IA.com à partir du lien Amazon, et permettre de corriger une faute sans refaire le livre.

- Détail : Bouton « c'est publié, voici le lien ». Côté BookForge : fiche prête au format du site. Côté axion-ia : tâche à part, à annoncer au journal des 3 PC, taille non mesurée. Vérifié : web-package.ts:4 dit que BookForge ne publie pas ; livres.ts:4 est recopié à la main ; livres.ts:16-21 cache la page aux moteurs tant que le lien Amazon est vide.
- Pourquoi : Sans cette dernière marche, la visibilité Google, Bing et IA promise par le plan n'arrive jamais.
- Lignes estimées : 70

## R41 · étape 6

Demander « Mentionner Axion-IA.com ? » (non par défaut), bloquer la fabrication si une adresse imprimée ne répond pas, et poser le choix de l'exclusivité Kindle à l'accord n° 3.

- Détail : Codes QR vers axion-ia.com/r/<code> (book.ts:200) ; aucune page de ce type trouvée dans le dépôt axion-ia ; docs/09-STRUCTURE-DU-LIVRE.md:77 dit que cette route relève de l'autre dépôt. Exclusivité : false par défaut (schemas/fabrication.ts:238). Si oui, limiter les extraits mis en ligne.
- Pourquoi : Un QR imprimé qui mène à une erreur ne se répare pas. Et publier trop d'extraits peut casser l'exclusivité Amazon.
- Lignes estimées : 50

## R42 · étape 7

Placer la couverture à sa vraie place : pages figées, demande ChatGPT prête avec les bonnes dimensions, pause pour déposer l'image, dos et arrière faits par l'outil, puis accord n° 3 sur le livre complet.

- Détail : La pause n'est pas un quatrième accord. Mode « face seule ». Contrôle de la taille et du titre. EPUB final après la couverture. Si l'image est trop petite ou le titre fautif, l'outil pose lui-même le titre sur un fond (mode existant). plan.ts:638-674, visuals.ts:965-1005, fond-importe.ts:41-42.
- Pourquoi : L'épaisseur du dos dépend du nombre de pages. Sans cet ordre, la couverture est à refaire et Will donne son accord sur un livre incomplet.
- Lignes estimées : 200

## R43 · étape 7

Faire correspondre la déclaration IA à la réalité du livre.

- Détail : Couverture ChatGPT déclarée ; pas de « traductions » si le livre n'est pas traduit. Règle Amazon à relire sur la page officielle.
- Pourquoi : Une déclaration fausse met en danger le compte Amazon de Will.
- Lignes estimées : 30

## R44 · étape 8

Commander une épreuve papier du premier livre, et de chaque nouveau format, avant de le mettre en vente.

- Détail : Aucun code : une ligne dans la fiche pas à pas. Le plan ne prévoit qu'un aperçu à l'écran. Vérifier aussi que les deux livres de l'étape 8 sont construits de façon visiblement différente.
- Pourquoi : Le blanc du fond, le dos, les marges et la taille des textes ne se jugent vraiment qu'en main.
- Lignes estimées : 0
