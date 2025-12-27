/*
  # Create weather data cache table

  1. New Tables
    - `weather_cache`
      - `id` (uuid, primary key)
      - `location_key` (text, composite key with date)
      - `date` (text, ISO format)
      - `weather_data` (jsonb, cached weather response)
      - `created_at` (timestamp)
      - `expires_at` (timestamp, for TTL-based cleanup)
  2. Security
    - Enable RLS on `weather_cache` table
    - Add policy for anonymous access (public cache)
  3. Indexes
    - Index on (location_key, date) for fast lookups
    - Index on expires_at for cleanup queries
*/

CREATE TABLE IF NOT EXISTS weather_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_key text NOT NULL,
  date text NOT NULL,
  weather_data jsonb NOT NULL,
  created_at timestamptz DEFAULT now(),
  expires_at timestamptz DEFAULT (now() + interval '24 hours'),
  UNIQUE(location_key, date)
);

CREATE INDEX IF NOT EXISTS weather_cache_lookup ON weather_cache(location_key, date);
CREATE INDEX IF NOT EXISTS weather_cache_expiry ON weather_cache(expires_at);

ALTER TABLE weather_cache ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read weather cache"
  ON weather_cache
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Anyone can insert weather cache"
  ON weather_cache
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Anyone can update weather cache"
  ON weather_cache
  FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);
