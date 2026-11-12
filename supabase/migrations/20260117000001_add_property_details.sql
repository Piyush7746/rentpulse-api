-- Add new columns for enhanced property details
ALTER TABLE properties
ADD COLUMN IF NOT EXISTS property_structure text CHECK (property_structure IN ('single-unit', 'multi-unit')),
ADD COLUMN IF NOT EXISTS units_count integer DEFAULT 1,
ADD COLUMN IF NOT EXISTS sq_ft numeric,
ADD COLUMN IF NOT EXISTS year_built integer,
ADD COLUMN IF NOT EXISTS furnishing_status text CHECK (furnishing_status IN ('unfurnished', 'semi-furnished', 'fully-furnished')),
ADD COLUMN IF NOT EXISTS parking_type text CHECK (parking_type IN ('street', 'driveway', 'garage', 'underground', 'none')),
ADD COLUMN IF NOT EXISTS utilities jsonb DEFAULT '{}'::jsonb,
ADD COLUMN IF NOT EXISTS safety_features jsonb DEFAULT '{}'::jsonb;

-- Comment on columns for clarity
COMMENT ON COLUMN properties.utilities IS 'Stores who pays for utilities (tenant, landlord, included). Keys: electricity, water, heat, internet, garbage';
COMMENT ON COLUMN properties.safety_features IS 'Stores boolean flags for safety items. Keys: smoke_alarm, co_detector';
