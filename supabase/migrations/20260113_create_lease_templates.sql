-- Create lease_templates table
CREATE TABLE IF NOT EXISTS public.lease_templates (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    province TEXT NOT NULL UNIQUE,
    file_url TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.lease_templates ENABLE ROW LEVEL SECURITY;

-- Allow truly public read access (no auth required)
DROP POLICY IF EXISTS "Public read access for authenticated users" ON public.lease_templates;
DROP POLICY IF EXISTS "Public read access for all" ON public.lease_templates;
CREATE POLICY "Public read access for all" 
ON public.lease_templates FOR SELECT 
USING (true);

-- Storage RLS: Allow public to read/select from lease-templates bucket
-- This is necessary for the frontend to be able to use createSignedUrl
DROP POLICY IF EXISTS "Public access to lease templates" ON storage.objects;
CREATE POLICY "Public access to lease templates"
ON storage.objects FOR SELECT
USING (bucket_id = 'lease-templates');

-- Insert initial templates
INSERT INTO public.lease_templates (id, province, file_url, name)
VALUES 
('f7fa9b31-456a-45ca-ad64-9dd1fa93b002', 'NL', 'storage://lease-templates/NL_rental.pdf', 'Newfoundland and Labrador Standard Rental Agreement'),
('0f41a1f0-f706-4594-a518-6c1ed0a4d1ac', 'BC', 'storage://lease-templates/BC_rental.pdf', 'British Columbia Standard Rental Agreement')
ON CONFLICT (province) DO UPDATE 
SET file_url = EXCLUDED.file_url, name = EXCLUDED.name;
