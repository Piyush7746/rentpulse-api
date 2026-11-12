-- Fix RLS policies for landlords and tenants tables
-- This ensures users can update their own profiles from the UI

-- 1. Landlords Table
ALTER TABLE IF EXISTS landlords ENABLE ROW LEVEL SECURITY;

-- Drop existing policies with the SAME names we are about to create to ensure idempotency
DROP POLICY IF EXISTS "Users can view their own landlord profile" ON landlords;
DROP POLICY IF EXISTS "Users can update their own landlord profile" ON landlords;
DROP POLICY IF EXISTS "Users can insert their own landlord profile" ON landlords;

-- Create comprehensive policies
CREATE POLICY "Users can view their own landlord profile"
  ON landlords FOR SELECT
  USING (auth.uid() = id);

CREATE POLICY "Users can update their own landlord profile"
  ON landlords FOR UPDATE
  USING (auth.uid() = id);

CREATE POLICY "Users can insert their own landlord profile"
  ON landlords FOR INSERT
  WITH CHECK (auth.uid() = id);


-- 2. Tenants Table
ALTER TABLE IF EXISTS tenants ENABLE ROW LEVEL SECURITY;

-- Drop existing policies with the SAME names we are about to create to ensure idempotency
DROP POLICY IF EXISTS "Users can view their own tenant profile" ON tenants;
DROP POLICY IF EXISTS "Users can update their own tenant profile" ON tenants;
DROP POLICY IF EXISTS "Users can insert their own tenant profile" ON tenants;

-- Create comprehensive policies
CREATE POLICY "Users can view their own tenant profile"
  ON tenants FOR SELECT
  USING (auth.uid() = id);

CREATE POLICY "Users can update their own tenant profile"
  ON tenants FOR UPDATE
  USING (auth.uid() = id);

CREATE POLICY "Users can insert their own tenant profile"
  ON tenants FOR INSERT
  WITH CHECK (auth.uid() = id);
