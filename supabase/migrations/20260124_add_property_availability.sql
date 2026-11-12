-- Add is_available column to properties table
ALTER TABLE properties ADD COLUMN IF NOT EXISTS is_available BOOLEAN DEFAULT true;

-- Update existing properties to be available by default
UPDATE properties SET is_available = true WHERE is_available IS NULL;
