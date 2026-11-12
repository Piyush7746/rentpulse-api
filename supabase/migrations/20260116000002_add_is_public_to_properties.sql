-- Add is_public column to properties table
ALTER TABLE properties ADD COLUMN IF NOT EXISTS is_public BOOLEAN DEFAULT FALSE;

-- Update existing properties to be public for initial discovery (optional)
-- UPDATE properties SET is_public = TRUE;
