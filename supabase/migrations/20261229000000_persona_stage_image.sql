-- Add optional Stage Mode standing image settings to user personas.
ALTER TABLE public.personas
  ADD COLUMN IF NOT EXISTS stage_image jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'personas_stage_image_is_object'
      AND conrelid = 'public.personas'::regclass
  ) THEN
    ALTER TABLE public.personas
      ADD CONSTRAINT personas_stage_image_is_object
      CHECK (stage_image IS NULL OR jsonb_typeof(stage_image) = 'object');
  END IF;
END $$;
