-- Add separate columns for test mode Stripe data
ALTER TABLE subscriptions 
ADD COLUMN IF NOT EXISTS stripe_customer_id_test TEXT,
ADD COLUMN IF NOT EXISTS stripe_subscription_id_test TEXT;

-- Add comment to clarify usage
COMMENT ON COLUMN subscriptions.stripe_customer_id IS 'Stripe Customer ID for LIVE mode';
COMMENT ON COLUMN subscriptions.stripe_customer_id_test IS 'Stripe Customer ID for TEST mode';
COMMENT ON COLUMN subscriptions.stripe_subscription_id_test IS 'Stripe Subscription ID for TEST mode';
