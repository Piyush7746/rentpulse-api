-- Create table for contact form submissions
CREATE TABLE IF NOT EXISTS contact_submissions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT,
    message TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    read BOOLEAN DEFAULT FALSE
);

-- Add comments
COMMENT ON TABLE contact_submissions IS 'Stores contact form inquiries from the public website';
COMMENT ON COLUMN contact_submissions.read IS 'Tracks whether the submission has been read by an admin';

-- Set up RLS (Row Level Security)
ALTER TABLE contact_submissions ENABLE ROW LEVEL SECURITY;

-- Policy: Anyone can insert (public submission)
CREATE POLICY "Public can insert contact submissions" 
ON contact_submissions FOR INSERT 
TO public 
WITH CHECK (true);

-- Policy: Only authenticated users (admins/landlords) can view
CREATE POLICY "Authenticated users can view submissions" 
ON contact_submissions FOR SELECT 
TO authenticated 
USING (true);
