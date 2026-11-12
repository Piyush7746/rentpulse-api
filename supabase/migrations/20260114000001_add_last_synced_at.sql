-- Add last_synced_at column to subscriptions table
ALTER TABLE public.subscriptions 
ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMP WITH TIME ZONE DEFAULT NOW();

-- Update existing records to have a sync time
UPDATE public.subscriptions SET last_synced_at = NOW() WHERE last_synced_at IS NULL;
