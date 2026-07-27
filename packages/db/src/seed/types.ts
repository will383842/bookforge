/** Types partagés par les jeux de seeds — réexportés depuis `@bookforge/shared`. */

import type { LOCALES, MODEL_INTENTS, PROMPT_PHASES } from "@bookforge/shared";

export type Locale = (typeof LOCALES)[number];
export type ModelIntent = (typeof MODEL_INTENTS)[number];
export type PromptPhase = (typeof PROMPT_PHASES)[number];
