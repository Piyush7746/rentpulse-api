-- Migration: Add multi-image support to properties
ALTER TABLE public.properties 
ADD COLUMN IF NOT EXISTS images jsonb DEFAULT '[]'::jsonb;

-- Comment for clarity
COMMENT ON COLUMN public.properties.images IS 'Stores an array of property image URL objects: [{url: string, id: string}]';
