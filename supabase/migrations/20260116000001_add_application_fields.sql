-- Add missing columns to applications table for rental application form

ALTER TABLE applications 
ADD COLUMN IF NOT EXISTS first_name TEXT,
ADD COLUMN IF NOT EXISTS last_name TEXT,
ADD COLUMN IF NOT EXISTS email TEXT,
ADD COLUMN IF NOT EXISTS phone TEXT,
ADD COLUMN IF NOT EXISTS move_in_date DATE,
ADD COLUMN IF NOT EXISTS employment_status TEXT,
ADD COLUMN IF NOT EXISTS monthly_income NUMERIC,
ADD COLUMN IF NOT EXISTS previous_landlord TEXT,
ADD COLUMN IF NOT EXISTS applicant_references TEXT;

-- Add comments to clarify the purpose
COMMENT ON COLUMN applications.first_name IS 'Applicant first name';
COMMENT ON COLUMN applications.last_name IS 'Applicant last name';
COMMENT ON COLUMN applications.email IS 'Applicant email address';
COMMENT ON COLUMN applications.phone IS 'Applicant phone number';
COMMENT ON COLUMN applications.move_in_date IS 'Desired move-in date';
COMMENT ON COLUMN applications.employment_status IS 'Employment status: employed, self-employed, student, retired, other';
COMMENT ON COLUMN applications.monthly_income IS 'Applicant monthly income in dollars';
COMMENT ON COLUMN applications.previous_landlord IS 'Previous landlord contact information';
COMMENT ON COLUMN applications.applicant_references IS 'Personal or professional references';
