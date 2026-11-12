-- Add carrier column to tenants table to support free Email-to-SMS gateways
ALTER TABLE public.tenants 
ADD COLUMN IF NOT EXISTS carrier text;

-- Create chore_rotations table
CREATE TABLE IF NOT EXISTS public.chore_rotations (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
    week_start_date date NOT NULL,
    chore_name text NOT NULL,
    completed boolean DEFAULT false,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Enable RLS
ALTER TABLE public.chore_rotations ENABLE ROW LEVEL SECURITY;

-- Create RLS Policies
CREATE POLICY "Users can view their own house chore rotations"
    ON public.chore_rotations FOR SELECT
    USING (auth.uid() = owner_id);

CREATE POLICY "Users can insert their own house chore rotations"
    ON public.chore_rotations FOR INSERT
    WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "Users can update their own house chore rotations"
    ON public.chore_rotations FOR UPDATE
    USING (auth.uid() = owner_id);

CREATE POLICY "Users can delete their own house chore rotations"
    ON public.chore_rotations FOR DELETE
    USING (auth.uid() = owner_id);

-- Create index for performance
CREATE INDEX IF NOT EXISTS chore_rotations_owner_idx ON public.chore_rotations(owner_id);
CREATE INDEX IF NOT EXISTS chore_rotations_tenant_idx ON public.chore_rotations(tenant_id);
