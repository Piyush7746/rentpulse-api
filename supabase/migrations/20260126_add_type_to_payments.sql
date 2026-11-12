-- Add type column to payments table
ALTER TABLE payments ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'rent';

-- Update existing records to have 'rent' as the type if it was NULL (though DEFAULT handles new ones)
UPDATE payments SET type = 'rent' WHERE type IS NULL;
