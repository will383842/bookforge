# 05 — Intégration Claude Max : la passerelle LLM (`packages/llm`)

C'est le module le plus critique : toute la génération passe par lui, et il encapsule la contrainte n°1 du projet — **abonnement Claude Max, pas de crédits API**.

## 1. Principe

La passerelle expose UNE interface au reste du système :

```ts
interface LlmGateway {
  run(req: {
    promptKey: string;            // ex. "E3-redacteur-chapitre"
    compiled: string;             // prompt spécialisé du livre (CompiledPrompt)
    model: "opus" | "sonnet";    // intention ; la passerelle résout vers le modèle réel disponible
    outputSchema: ZodSchema;      // sortie structurée exigée
    tools?: "web_search"[];      // outillage autorisé pour cet appel (recherche uniquement)
    attachments?: { type: "image"; path: string }[];  // pour les juges multimodaux (J11)
    meta: { runId?: string; stepKey?: string; context: string };  // runId absent pour les
    // appels hors-run : édition interactive, calibrate, analyse de narrateur, suggestions wizard
  }): Promise<Result<unknown>>;   // objet validé par le schéma, ou erreur typée
}
```

Implémentations : `ClaudeMaxGateway` (production), `MockGateway` (tests/dev, ADR-8), `ApiKeyGateway` (repli, même interface — ADR-10).

## 2. `ClaudeMaxGateway` — fonctionnement

- S'appuie sur le **Claude Agent SDK** avec l'authentification de votre Claude Code déjà connecté au compte Max (aucun secret supplémentaire à gérer ; `bookforge doctor` vérifie que la session est valide — le plan d'abonnement est affiché s'il est détectable, sinon « inconnu » : ce n'est pas un critère de gate).
- **Un appel = une session éphémère** : system prompt minimal fixe + le prompt compilé. Pas de conversation continue entre étapes — tout le contexte nécessaire est dans le prompt (c'est le pipeline qui gère la mémoire via la bible, les résumés E4, etc.). Avantages : reproductibilité, pas de dérive de contexte, journalisation exacte.
- **Sorties structurées** : chaque appel exige une réponse conforme au `outputSchema` (zod). Non conforme → 1 relance automatique avec l'erreur de validation citée → sinon échec typé `schema_error` remonté à la machine à états.
- **Recherche web** : pour les prompts de la phase recherche (R1-R5, S3) et le Juge Exactitude indépendant (N.1), l'appel active l'outil de recherche intégré de Claude — inclus dans l'abonnement, pas de clé tierce. La passerelle exige alors dans le schéma de sortie les URL et citations exactes des sources.
- **Journalisation** : chaque appel écrit une ligne `LlmCall` complète (ADR-7) AVANT de retourner.

## 3. Gestion des quotas Max (le cœur du module)

Réalité assumée : l'abonnement Max a des fenêtres d'usage (rolling ~5 h) et des limites hebdomadaires ; un livre complet consomme beaucoup. Le pipeline doit vivre AVEC, pas lutter contre.

- **File unique sérialisée** : tous les appels LLM du système passent par une file à concurrence 1 (configurable à 2 max) — pas de parallélisme agressif (ADR-10). Le débit est celui que votre abonnement permet, point.
- **Détection de limite** : réponse d'erreur de quota → la passerelle publie `quota_exhausted`, la machine à états passe le run en `paused_quota` avec l'heure de reprise estimée si connue, et **planifie la reprise automatique** (réessai progressif : 15 min, puis 30, puis 60). Aucune intervention humaine nécessaire ; l'UI affiche « en pause quota — reprise automatique ~HH:MM ».
- **Budget par étape** : chaque étape déclare sa taille attendue ; la passerelle mesure la consommation réelle (approximation tokens) et alimente le modèle de coût-temps affiché dans le wizard (« ce livre ≈ 2-3 fenêtres de génération »).
- **Priorités** : file à priorités — les petites requêtes interactives de l'UI (ex. « réécris ce paragraphe » dans l'éditeur) passent devant les gros jobs de fond, pour que l'outil reste agréable pendant qu'un livre se génère.
- **Choix de modèle** : `opus` pour stratégie/architecture/juges de fond/traduction finale, `sonnet` pour rédaction/passes mécaniques (mapping central dans `packages/llm/models.ts`, modifiable sans toucher au reste). Si le plan ne donne pas accès au modèle demandé, repli déclaré et loggé vers le meilleur disponible.

## 4. Robustesse

- Retries réseau : 3 tentatives exponentielles sur erreurs transitoires ; ensuite `failed` propre dans `StepState` (jamais de crash du worker).
- Timeout par appel (configurable, défaut 15 min) avec abandon propre de la session.
- **Interdiction absolue de boucler stupidement** : un même `stepKey` qui échoue 3 fois passe en `failed` et alerte l'UI — le pipeline continue ce qui ne dépend pas de lui.
- Coupure machine pendant un appel : au redémarrage, l'étape `running` orpheline est re-marquée `pending` (l'idempotence par inputHash évite tout double artefact).

## 5. `MockGateway` (exigence de testabilité, ADR-8)

- Réponses déterministes par `promptKey` à partir de fixtures versionnées (`packages/llm/fixtures/`), conformes aux schémas de sortie — dont un JEU COMPLET pour le Livre d'Or (mini-livre de 3 chapitres, doc 16).
- Simule aussi : erreur de schéma (1 fois puis succès), pause quota, timeout — pour tester la machine à états sans toucher au vrai quota.
- Mode `RECORD` : en dev, possibilité d'enregistrer de vraies réponses (anonymisées) comme nouvelles fixtures.

## 6. Conformité d'usage (ADR-10)

Un seul utilisateur (vous) sur votre machine, concurrence 1-2, pas de contournement de quotas, pas de partage de session. Si les conditions d'usage de l'Agent SDK sous abonnement évoluent, basculer `ApiKeyGateway` est un changement de config, pas de code. Ce point est réévalué à chaque montée de version du SDK (note dans `DECISIONS.md`).
