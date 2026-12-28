-- Migration 0008: Add location, category, and attributes metadata columns to resources
-- Preserves all existing rows, foreign keys, and booking history.

ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS location text NULL,
  ADD COLUMN IF NOT EXISTS category text NULL,
  ADD COLUMN IF NOT EXISTS attributes jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_resources_tenant_category
  ON public.resources (tenant_id, category)
  WHERE category IS NOT NULL;
