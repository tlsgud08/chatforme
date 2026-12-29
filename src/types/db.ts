// DB 테이블에 대응하는 TypeScript 타입 (supabase/migrations/0001_init.sql 와 일치)

export type Provider = 'openrouter';
export type Role = 'user' | 'assistant';

export interface Profile {
  id: string;
  image_cache_max_entries?: number;
  image_cache_max_age_days?: number | null;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  default_output_tokens: number | null;
  default_temperature: number;
  default_temperature_enabled: boolean;
  default_frequency_penalty: number;
  default_frequency_penalty_enabled: boolean;
  default_reasoning_enabled: boolean;
  default_reasoning: import('@/lib/llm/types').ReasoningSelection | null;
  default_provider: Provider;
  default_model: string;
  prefer_work_theme?: boolean;
  use_legacy_status?: boolean;
  preferred_theme_mode?: 'dark' | 'light' | 'custom' | null;
  preferred_theme_id?: string | null;
  preferred_theme_variant?: 'dark' | 'light';
  summary_model: string | null;
  summary_reasoning: import('@/lib/llm/types').ReasoningSelection | null;
  summary_interval: number;
  summary_level: number;
  summary_allow_omission: boolean;
  summary_narrative_target_tokens: string;
  summary_narrative_target_chars: string;
  summary_parameters_enabled: boolean;
  summary_extra_note: string;
  summary_source_mode: 'incremental' | 'full';
  summary_cost_enabled: boolean;
  summary_cost_currency: 'USD' | 'KRW';
  summary_cost_threshold: number;
  favorite_models: string[];
  created_at: string;
}

export interface PlatformConfig {
  knowledge_config?: Partial<import('@/lib/knowledge/types').KnowledgeConfig>;
  semi_multichat_prompt?: string;
  semi_sync_summary_prompt?: string;
  persona_death_prompt?: string;
  persona_living_archive_prompt?: string;
  summary_prompt: string;
  id: number;
  system_prompt: string;
  multichat_system_prompt: string;
  theme_prompt: string;
  work_combination_prompt?: string;
  updated_at: string;
}

export interface Work {
  id: string;
  creator_id: string;
  title: string;
  description: string;
  detailed_description?: string;
  thumbnail_url: string | null;
  default_theme_id?: string | null;
  default_theme_variant?: 'dark' | 'light' | null;
  main_prompt: string;
  start_with_parts?: boolean;
  prompt_parts?: import("@/lib/promptParts").PromptDocument | null;
  stage_config?: import("@/lib/stageConfig").StageWorkConfig | null;
  stage_main_prompt?: string | null;
  multichat_prompt: string;
  is_published: boolean;
  visibility: 'public' | 'unlisted' | 'private';
  created_at: string;
  updated_at: string;
}

export interface MultichatRoom {
  id: string; invite_code: string; work_id: string; host_user_id: string; title: string;
  status: 'lobby' | 'active' | 'ended'; current_round: number; model: string;
  output_tokens: number | null; total_input_tokens: number; total_output_tokens: number;
  total_cost: number; started_at: string | null; created_at: string; updated_at: string;
  billing_mode: 'alternate' | 'pc1' | 'pc2'; billing_pc1_turns: number; billing_pc2_turns: number;
  billing_first_slot: 1 | 2; billing_start_round: number;
  progress_mode: 'together' | 'solo'; solo_slot: 1 | 2 | null; progress_revision: number;
  summary_request_id: string | null; summary_request: { through: number; mergeIds: string[] } | null;
  summary_claimed_by: string | null; summary_claim_token: string | null; summary_claimed_at: string | null; summary_error: string | null;
}

export interface MultichatMember {
  room_id: string; user_id: string; slot: 1 | 2; persona_id: string | null; joined_at: string;
  profiles?: { display_name: string; avatar_url: string | null } | null;
  personas?: { name: string; description: string } | null;
  user_note: string;
}

export interface WorkEditor {
  work_id: string;
  user_id: string;
  granted_by: string;
  created_at: string;
}

export interface StartConfig {
  id: string;
  work_id: string;
  name: string;
  initial_message: string;
  initial_context: string;
  keep_turns: number;
  sort_order: number;
  is_default: boolean;
  created_at: string;
}

export interface KeywordBook {
  id: string;
  work_id: string;
  name: string;
  keywords: string[];
  content: string;
  activation_turns: number;
  sort_order: number;
  created_at: string;
}

export interface Persona {
  sort_order?: number | null;
  id: string;
  user_id: string;
  name: string;
  description: string;
  is_default: boolean;
  stage_image?: import('@/lib/stageConfig').PersonaStageImageConfig | null;
  created_at: string;
}

export interface ActivePlugin {
  id: string;
  name: string;
  description: string;
  prompt: string;
  stage_characters?: import('@/lib/stageConfig').StageCharacter[] | null;
}

export interface Plugin extends Command {
  stage_characters?: import('@/lib/stageConfig').StageCharacter[] | null;
}

export interface Session {
  stage_mode?: import('@/lib/stageConfig').StageDisplayMode | null;
  stage_cut_mode?: import('@/lib/stageConfig').StageCutMode | null;
  stage_breathing_enabled?: boolean | null;
  use_theme_code_block?: boolean;
  code_block_style?: import('@/lib/codeBlockStyles').CodeBlockStyle | null;
  knowledge_enabled?: boolean;
  knowledge_revision?: number;
  multichat_room_id?: string | null;
  work_combination_enabled?: boolean;
  /** Ordered work IDs only. Index 0 is the highest additional-work priority. */
  combined_work_ids?: string[];
  theme_day_night_enabled?: boolean;
  theme_period?: 'day' | 'night' | null;
  auto_theme_enabled?: boolean; // Legacy compatibility only; automation follows theme_override == null.
  theme_override?: 'builtin' | 'custom' | null;
  theme_id?: string | null;
  theme_variant?: 'dark' | 'light' | null;
  active_plugins?: ActivePlugin[];
  prompt_cache_enabled?: boolean;
  prompt_cache_auto_latest?: boolean;
  /** Null selects the leading system message. A UUID pins one exact assistant variant. */
  prompt_cache_message_id?: string | null;
  id: string;
  user_id: string;
  work_id: string;
  title: string;
  persona_id: string | null;
  start_config_id: string | null;
  user_note: string;
  output_tokens_override: number | null;
  output_settings_override_enabled: boolean;
  model_override: string | null;
  reasoning_override: import('@/lib/llm/types').ReasoningSelection | null;
  temperature_override: number | null;
  temperature_enabled_override: boolean | null;
  frequency_penalty_override: number | null;
  frequency_penalty_enabled_override: boolean | null;
  summary: string;
  total_input_tokens: number;
  total_output_tokens: number;
  total_cost: number;
  auto_summary_enabled: boolean;
  summary_interval: number;
  summary_last_turn: number;
  summary_model_override: string | null;
  summary_reasoning_override: import('@/lib/llm/types').ReasoningSelection | null;
  summary_interval_override: number | null;
  summary_level_override: number | null;
  summary_allow_omission_override: boolean | null;
  summary_narrative_target_tokens_override: string | null;
  summary_narrative_target_chars_override: string | null;
  summary_parameters_enabled_override: boolean | null;
  summary_source_mode_override: 'incremental' | 'full' | null;
  summary_cost_enabled_override: boolean | null;
  summary_cost_currency_override: 'USD' | 'KRW' | null;
  summary_cost_threshold_override: number | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface SummaryVersion {
  narrative_target_chars?: string | null;
  narrative_target_enabled?: boolean | null;
  finish_reason?: string | null;
  native_finish_reason?: string | null;
  id: string;
  session_id: string;
  content: string;
  summarized_through_turn: number;
  is_active: boolean;
  input_tokens: number;
  output_tokens: number;
  cost: number;
  created_at: string;
}

export interface StoryNote {
  id: string;
  session_id: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface Message {
  content_version?: number;
  id: string;
  session_id: string;
  role: Role;
  content: string;
  turn_index: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  cost: number;
  is_hidden: boolean;
  is_summarized: boolean;
  reroll_group_id: string | null;
  reroll_index: number;
  is_active_variant: boolean;
  generation_status: 'streaming' | 'complete' | 'interrupted';
  command_id: string | null;
  command_name: string | null;
  command_prompt: string | null;
  created_at: string;
}

export interface Command {
  id: string;
  work_id?: string | null;
  owner_id: string;
  name: string;
  description: string;
  prompt: string;
  is_published: boolean;
  copied_from_id: string | null;
  created_at: string;
  updated_at: string;
}
