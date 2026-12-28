-- Optional Stage Mode character definitions attached to plugins (for character-adding plugins).
alter table public.plugins
  add column if not exists stage_characters jsonb
  check (stage_characters is null or jsonb_typeof(stage_characters) = 'array');

comment on column public.plugins.stage_characters is
  'Optional Stage Mode character definitions (StageCharacter[]) attached to a plugin.';
