-- Create suggestions table
CREATE TABLE IF NOT EXISTS public.suggestions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    content TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.suggestions ENABLE ROW LEVEL SECURITY;

-- Policy: Users can insert their own suggestions
CREATE POLICY "Users can insert own suggestions" 
ON public.suggestions FOR INSERT 
WITH CHECK (auth.uid() = user_id);

-- Policy: Users can view their own suggestions (optional, mostly for confirmation if needed)
CREATE POLICY "Users can view own suggestions" 
ON public.suggestions FOR SELECT 
USING (auth.uid() = user_id);
