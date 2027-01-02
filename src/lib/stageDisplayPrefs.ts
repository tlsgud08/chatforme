import type { StageCutMode } from './stageConfig';

export const STAGE_DISPLAY_PREFS_KEY = 'inuchat_stage_display_prefs';
export const STAGE_DISPLAY_PREFS_EVENT = 'inuchat:stage-display-prefs-refreshed';

export interface StageDisplayPrefs {
  cutMode: StageCutMode | null;
  breathingEnabled: boolean | null;
  disableMutedEmphasis: boolean;
  emotesEnabled: boolean;
  typewriterEnabled: boolean;
  pcPriorityVisible: boolean;
  interruptEnabled: boolean;
}

export const DEFAULT_STAGE_DISPLAY_PREFS: StageDisplayPrefs = {
  cutMode: null,
  breathingEnabled: null,
  disableMutedEmphasis: false,
  emotesEnabled: true,
  typewriterEnabled: true,
  pcPriorityVisible: false,
  interruptEnabled: false,
};

export function normalizeStageDisplayPrefs(raw: unknown): StageDisplayPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_STAGE_DISPLAY_PREFS };
  const obj = raw as Record<string, unknown>;
  const cutMode: StageCutMode | null =
    obj.cutMode === 'paragraph' || obj.cutMode === 'sentence' ? obj.cutMode : null;
  const breathingEnabled: boolean | null =
    typeof obj.breathingEnabled === 'boolean' ? obj.breathingEnabled : null;
  return {
    cutMode,
    breathingEnabled,
    disableMutedEmphasis: obj.disableMutedEmphasis === true,
    emotesEnabled: obj.emotesEnabled !== false,
    typewriterEnabled: obj.typewriterEnabled !== false,
    pcPriorityVisible: obj.pcPriorityVisible === true,
    interruptEnabled: obj.interruptEnabled === true,
  };
}
