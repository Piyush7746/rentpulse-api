-- =====================================================================
-- RentPulse base schema
--
-- Creates the core tables that the later migrations ALTER but never
-- CREATE. Reconstructed from how the API routes (routes/*.js) and the
-- UI forms read and write each table.
--
-- Columns added by later migrations (e.g. properties.is_public,
-- tenants.status, payments.type, applications.first_name) are left to
-- those migrations so their constraints and comments still apply.
--
-- Delete behaviour: the UI expects FK violations (23503) when deleting a
-- property/tenant/lease that still has dependants, so core relationships
-- use NO ACTION. History rows keep snapshots and use SET NULL.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- Shared trigger function (20260110 re-creates it identically)
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------

-- One row per landlord auth user (id = auth.users.id).
-- Created on OTP verification (routes/auth.js) and edited in Settings.
CREATE TABLE IF NOT EXISTS public.landlords (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT,
    email TEXT,
    phone TEXT,
    address_line1 TEXT,
    address_line2 TEXT,
    city TEXT,
    province TEXT,
    postal_code TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- Properties
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.properties (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT,
    address TEXT,
    street_address TEXT,
    apartment_number TEXT,
    city TEXT,
    province TEXT,
    postal_code TEXT,
    type TEXT,
    rental_strategy TEXT DEFAULT 'whole_unit',
    status TEXT DEFAULT 'active',
    rent NUMERIC,
    monthly_rent NUMERIC,
    damage_deposit NUMERIC,
    bedrooms NUMERIC,
    bathrooms NUMERIC,
    description TEXT,
    image_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS properties_owner_idx ON public.properties(owner_id);

-- ---------------------------------------------------------------------
-- Tenants
-- Landlord-created tenants get a random id and owner_id = landlord.
-- Self-signed-up tenant profiles use id = auth user id and no owner_id
-- (routes/auth.js). user_id links a tenant record to its login.
-- The tenant form also round-trips lease fields on edit, so they exist
-- here as optional columns.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    name TEXT,
    email TEXT,
    phone TEXT,
    emergency_contact TEXT,
    emergency_phone TEXT,
    property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
    unit_id UUID,
    monthly_rent NUMERIC,
    security_deposit NUMERIC,
    start_date DATE,
    end_date DATE,
    invitation_status TEXT DEFAULT 'pending',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS tenants_owner_idx ON public.tenants(owner_id);
CREATE INDEX IF NOT EXISTS tenants_user_idx ON public.tenants(user_id);
CREATE INDEX IF NOT EXISTS tenants_email_idx ON public.tenants(lower(email));

-- ---------------------------------------------------------------------
-- Leases
-- signing_status values seen in code: draft, pending_tenant,
-- pending_tenant_signature, fully_signed.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.leases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    property_id UUID REFERENCES public.properties(id),
    unit_id UUID,
    tenant_id UUID REFERENCES public.tenants(id),
    start_date DATE,
    end_date DATE,
    monthly_rent NUMERIC,
    security_deposit NUMERIC,
    pet_deposit NUMERIC,
    deposit_date DATE,
    rent_due_day INTEGER,
    parking_included BOOLEAN DEFAULT FALSE,
    parking_spaces INTEGER,
    province TEXT,
    status TEXT DEFAULT 'active',
    signing_status TEXT DEFAULT 'draft',
    custom_lease_data JSONB,
    landlord_signed_at TIMESTAMPTZ,
    tenant_signed_at TIMESTAMPTZ,
    signed_date DATE,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS leases_owner_idx ON public.leases(owner_id);
CREATE INDEX IF NOT EXISTS leases_property_idx ON public.leases(property_id);
CREATE INDEX IF NOT EXISTS leases_tenant_idx ON public.leases(tenant_id);

-- ---------------------------------------------------------------------
-- Payments (type column added in 20260126)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    tenant_id UUID REFERENCES public.tenants(id),
    lease_id UUID REFERENCES public.leases(id),
    amount NUMERIC,
    due_date DATE,
    paid_date DATE,
    status TEXT DEFAULT 'pending',
    payment_method TEXT,
    stripe_session_id TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS payments_owner_idx ON public.payments(owner_id);
CREATE INDEX IF NOT EXISTS payments_tenant_idx ON public.payments(tenant_id);
CREATE INDEX IF NOT EXISTS payments_lease_idx ON public.payments(lease_id);
CREATE INDEX IF NOT EXISTS payments_status_paid_idx ON public.payments(owner_id, status, paid_date);

-- ---------------------------------------------------------------------
-- Maintenance requests
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.maintenance_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    property_id UUID REFERENCES public.properties(id),
    unit_id UUID,
    tenant_id UUID REFERENCES public.tenants(id),
    title TEXT,
    description TEXT,
    priority TEXT DEFAULT 'medium',
    status TEXT DEFAULT 'new',
    category TEXT DEFAULT 'general',
    vendor_id UUID,
    estimated_cost NUMERIC,
    actual_cost NUMERIC,
    scheduled_date DATE,
    completed_date DATE,
    images JSONB DEFAULT '[]'::jsonb,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS maintenance_owner_idx ON public.maintenance_requests(owner_id);
CREATE INDEX IF NOT EXISTS maintenance_tenant_idx ON public.maintenance_requests(tenant_id);
CREATE INDEX IF NOT EXISTS maintenance_property_idx ON public.maintenance_requests(property_id);

-- ---------------------------------------------------------------------
-- Documents (files live in the 'documents' storage bucket)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    name TEXT,
    type TEXT,
    category TEXT,
    status TEXT DEFAULT 'active',
    description TEXT,
    file_url TEXT,
    file_size BIGINT,
    mime_type TEXT,
    property_id UUID REFERENCES public.properties(id),
    tenant_id UUID REFERENCES public.tenants(id),
    lease_id UUID REFERENCES public.leases(id),
    maintenance_request_id UUID REFERENCES public.maintenance_requests(id),
    effective_date DATE,
    expiration_date DATE,
    internal_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS documents_owner_idx ON public.documents(owner_id);
CREATE INDEX IF NOT EXISTS documents_tenant_idx ON public.documents(tenant_id);
CREATE INDEX IF NOT EXISTS documents_lease_idx ON public.documents(lease_id);

-- ---------------------------------------------------------------------
-- Rental applications
-- (first_name, last_name, email, phone, move_in_date, employment_status,
--  monthly_income, previous_landlord, applicant_references come in 20260116)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.applications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    landlord_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
    unit_id UUID,
    listing_id UUID,
    status TEXT DEFAULT 'pending',
    emergency_contact TEXT,
    emergency_phone TEXT,
    num_adults INTEGER DEFAULT 1,
    num_children INTEGER DEFAULT 0,
    has_pets BOOLEAN DEFAULT FALSE,
    pet_details TEXT,
    smokes_inside BOOLEAN DEFAULT FALSE,
    desired_move_in DATE,
    employer TEXT,
    job_title TEXT,
    income NUMERIC,
    current_landlord_name TEXT,
    current_landlord_phone TEXT,
    authorize_reference_check BOOLEAN DEFAULT FALSE,
    additional_info TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS applications_landlord_idx ON public.applications(landlord_id);

-- ---------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
    category TEXT,
    amount NUMERIC NOT NULL DEFAULT 0,
    date DATE NOT NULL DEFAULT CURRENT_DATE,
    description TEXT,
    receipt_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS expenses_owner_date_idx ON public.expenses(owner_id, date);

-- ---------------------------------------------------------------------
-- Activity history (append-only, keeps snapshots)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.property_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
    tenant_id UUID REFERENCES public.tenants(id) ON DELETE SET NULL,
    lease_id UUID REFERENCES public.leases(id) ON DELETE SET NULL,
    activity_type TEXT NOT NULL,
    title TEXT,
    description TEXT,
    metadata JSONB DEFAULT '{}'::jsonb,
    property_snapshot JSONB,
    tenant_snapshot JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS property_history_owner_idx ON public.property_history(owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.tenant_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    tenant_id UUID REFERENCES public.tenants(id) ON DELETE SET NULL,
    property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
    lease_id UUID REFERENCES public.leases(id) ON DELETE SET NULL,
    activity_type TEXT NOT NULL,
    title TEXT,
    description TEXT,
    amount NUMERIC DEFAULT 0,
    metadata JSONB DEFAULT '{}'::jsonb,
    tenant_snapshot JSONB,
    property_snapshot JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS tenant_history_owner_idx ON public.tenant_history(owner_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.create_property_history(
    p_owner_id UUID,
    p_property_id UUID,
    p_tenant_id UUID,
    p_lease_id UUID,
    p_activity_type TEXT,
    p_title TEXT,
    p_description TEXT,
    p_metadata JSONB,
    p_property_snapshot JSONB,
    p_tenant_snapshot JSONB
) RETURNS public.property_history
LANGUAGE sql
SET search_path = public
AS $$
    INSERT INTO public.property_history
        (owner_id, property_id, tenant_id, lease_id, activity_type, title,
         description, metadata, property_snapshot, tenant_snapshot)
    VALUES
        (p_owner_id, p_property_id, p_tenant_id, p_lease_id, p_activity_type, p_title,
         p_description, COALESCE(p_metadata, '{}'::jsonb), p_property_snapshot, p_tenant_snapshot)
    RETURNING *;
$$;

CREATE OR REPLACE FUNCTION public.create_tenant_history(
    p_owner_id UUID,
    p_tenant_id UUID,
    p_property_id UUID,
    p_lease_id UUID,
    p_activity_type TEXT,
    p_title TEXT,
    p_description TEXT,
    p_amount NUMERIC,
    p_metadata JSONB,
    p_tenant_snapshot JSONB,
    p_property_snapshot JSONB
) RETURNS public.tenant_history
LANGUAGE sql
SET search_path = public
AS $$
    INSERT INTO public.tenant_history
        (owner_id, tenant_id, property_id, lease_id, activity_type, title,
         description, amount, metadata, tenant_snapshot, property_snapshot)
    VALUES
        (p_owner_id, p_tenant_id, p_property_id, p_lease_id, p_activity_type, p_title,
         p_description, COALESCE(p_amount, 0), COALESCE(p_metadata, '{}'::jsonb),
         p_tenant_snapshot, p_property_snapshot)
    RETURNING *;
$$;

-- Only the API (service role) writes history; callers pass p_owner_id.
REVOKE EXECUTE ON FUNCTION public.create_property_history(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT, JSONB, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_tenant_history(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, JSONB, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_property_history(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT, JSONB, JSONB, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_tenant_history(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, JSONB, JSONB, JSONB) TO service_role;

-- ---------------------------------------------------------------------
-- Platform admins (used directly by the UI: AdminContext, AdminDashboard)
-- Grant admin with:
--   INSERT INTO public.admin_users (user_id) VALUES ('<auth user id>');
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'admin',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.admin_activity_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID REFERENCES public.admin_users(id) ON DELETE SET NULL,
    action_type TEXT NOT NULL,
    resource_type TEXT,
    resource_id TEXT,
    details JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.admin_users
        WHERE user_id = auth.uid() AND is_active
    );
$$;

CREATE OR REPLACE FUNCTION public.log_admin_activity(
    p_admin_id UUID,
    p_action_type TEXT,
    p_resource_type TEXT,
    p_resource_id TEXT,
    p_details JSONB DEFAULT '{}'::jsonb
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- Callers may only log as themselves
    IF NOT EXISTS (
        SELECT 1 FROM public.admin_users
        WHERE id = p_admin_id AND user_id = auth.uid() AND is_active
    ) THEN
        RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.admin_activity_log (admin_id, action_type, resource_type, resource_id, details)
    VALUES (p_admin_id, p_action_type, p_resource_type, p_resource_id, COALESCE(p_details, '{}'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.get_platform_statistics()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
    END IF;

    RETURN jsonb_build_object(
        'total_landlords',      (SELECT COUNT(DISTINCT owner_id) FROM public.properties),
        'total_properties',     (SELECT COUNT(*) FROM public.properties),
        'total_tenants',        (SELECT COUNT(*) FROM public.tenants),
        'total_leases',         (SELECT COUNT(*) FROM public.leases),
        'active_leases',        (SELECT COUNT(*) FROM public.leases WHERE status = 'active'),
        'total_payments',       (SELECT COUNT(*) FROM public.payments),
        'pending_payments',     (SELECT COUNT(*) FROM public.payments WHERE status = 'pending'),
        'total_revenue',        (SELECT COALESCE(SUM(amount), 0) FROM public.payments WHERE status = 'paid'),
        'maintenance_requests', (SELECT COUNT(*) FROM public.maintenance_requests),
        'open_maintenance',     (SELECT COUNT(*) FROM public.maintenance_requests WHERE status NOT IN ('completed', 'closed', 'cancelled')),
        'total_documents',      (SELECT COUNT(*) FROM public.documents)
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_admin_activity(UUID, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_platform_statistics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_admin_activity(UUID, TEXT, TEXT, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_platform_statistics() TO authenticated;

-- ---------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['landlords','properties','tenants','leases','payments',
                             'maintenance_requests','documents','applications','expenses']
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS update_%1$s_updated_at ON public.%1$I', t);
        EXECUTE format('CREATE TRIGGER update_%1$s_updated_at BEFORE UPDATE ON public.%1$I
                        FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t);
    END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- The API uses the service-role key (bypasses RLS) and filters by owner
-- itself. These policies protect direct client access via the anon key:
-- owners see their own rows, platform admins can read everything.
-- landlords/tenants self-profile policies come from 20260127.
-- ---------------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['properties','tenants','leases','payments','maintenance_requests',
                             'documents','expenses','property_history','tenant_history']
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS "Owners manage own rows" ON public.%I', t);
        EXECUTE format('CREATE POLICY "Owners manage own rows" ON public.%I FOR ALL TO authenticated
                        USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid())', t);
        EXECUTE format('DROP POLICY IF EXISTS "Admins read all" ON public.%I', t);
        EXECUTE format('CREATE POLICY "Admins read all" ON public.%I FOR SELECT TO authenticated
                        USING (public.is_admin())', t);
    END LOOP;
END $$;

ALTER TABLE public.landlords ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read all" ON public.landlords;
CREATE POLICY "Admins read all" ON public.landlords FOR SELECT TO authenticated
    USING (public.is_admin());

ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Landlords manage own applications" ON public.applications;
CREATE POLICY "Landlords manage own applications" ON public.applications FOR ALL TO authenticated
    USING (landlord_id = auth.uid()) WITH CHECK (landlord_id = auth.uid());
DROP POLICY IF EXISTS "Admins read all" ON public.applications;
CREATE POLICY "Admins read all" ON public.applications FOR SELECT TO authenticated
    USING (public.is_admin());

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read own record" ON public.admin_users;
CREATE POLICY "Admins read own record" ON public.admin_users FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Admins update own record" ON public.admin_users;
CREATE POLICY "Admins update own record" ON public.admin_users FOR UPDATE TO authenticated
    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

ALTER TABLE public.admin_activity_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read activity" ON public.admin_activity_log;
CREATE POLICY "Admins read activity" ON public.admin_activity_log FOR SELECT TO authenticated
    USING (public.is_admin());

-- ---------------------------------------------------------------------
-- Storage buckets
--   documents       - lease PDFs and uploaded documents (public URLs)
--   property-images - listing photos (public URLs)
--   lease-templates - province lease PDFs referenced by 20260113
-- The API uploads with the service role; reads go through public URLs.
-- ---------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES
    ('documents', 'documents', TRUE),
    ('property-images', 'property-images', TRUE),
    ('lease-templates', 'lease-templates', TRUE)
ON CONFLICT (id) DO NOTHING;
