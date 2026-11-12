-- Add status column to tenants table
ALTER TABLE public.tenants 
ADD COLUMN IF NOT EXISTS status text DEFAULT 'active';

-- Add check constraint to ensure status is either active or past
ALTER TABLE public.tenants 
ADD CONSTRAINT tenants_status_check 
CHECK (status IN ('active', 'past'));

-- Index for faster filtering
CREATE INDEX IF NOT EXISTS tenants_status_idx ON public.tenants(status);
