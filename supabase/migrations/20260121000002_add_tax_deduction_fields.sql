-- Add tax deduction fields to properties table
-- These fields store annual amounts for tax calculation purposes

ALTER TABLE properties
ADD COLUMN IF NOT EXISTS annual_mortgage_interest numeric DEFAULT 0,
ADD COLUMN IF NOT EXISTS annual_property_tax numeric DEFAULT 0,
ADD COLUMN IF NOT EXISTS annual_insurance_premium numeric DEFAULT 0,
ADD COLUMN IF NOT EXISTS mortgage_property_address text;

-- Add comments for clarity
COMMENT ON COLUMN properties.annual_mortgage_interest IS 'Annual mortgage interest paid (from lender statement) - tax deductible';
COMMENT ON COLUMN properties.annual_property_tax IS 'Total municipal + school taxes paid in the year - tax deductible';
COMMENT ON COLUMN properties.annual_insurance_premium IS 'Total insurance premium paid for the rental period - tax deductible';
COMMENT ON COLUMN properties.mortgage_property_address IS 'Property address linked to the mortgage (optional reference)';
