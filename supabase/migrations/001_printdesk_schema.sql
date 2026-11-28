-- PrintDesk Supabase PostgreSQL Migration (Permanent Per-PC QR Architecture)
-- Each PC station (e.g., HP240, VICTUS15) has a permanent identity, permanent upload_code,
-- live heartbeat status, and an isolated print queue.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Permanent PC Stations
CREATE TABLE IF NOT EXISTS public.pc_stations (
  pc_id TEXT PRIMARY KEY,
  shop_name TEXT NOT NULL DEFAULT 'PrintDesk Cyber Café',
  display_name TEXT NOT NULL,
  upload_code TEXT NOT NULL UNIQUE,
  uploads_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  bw_printer TEXT NOT NULL DEFAULT '',
  color_printer TEXT NOT NULL DEFAULT '',
  same_printer BOOLEAN NOT NULL DEFAULT FALSE,
  upload_limit_mb INTEGER NOT NULL DEFAULT 25,
  auto_print BOOLEAN NOT NULL DEFAULT FALSE,
  auto_clear_minutes INTEGER NOT NULL DEFAULT 30,
  theme TEXT NOT NULL DEFAULT 'dark',
  last_heartbeat_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Per-PC Print Jobs (isolated by pc_id; metadata only)
CREATE TABLE IF NOT EXISTS public.station_print_jobs (
  job_id TEXT PRIMARY KEY,
  pc_id TEXT NOT NULL REFERENCES public.pc_stations(pc_id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'cloud',
  client_request_id TEXT,
  customer_name TEXT,
  job_name TEXT,
  job_type TEXT NOT NULL DEFAULT 'document',
  print_settings JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review',
  error_message TEXT,
  assigned_printer TEXT,
  file_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_station_print_jobs_pc_submitted
  ON public.station_print_jobs (pc_id, submitted_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_station_print_jobs_dedup
  ON public.station_print_jobs (pc_id, client_request_id)
  WHERE client_request_id IS NOT NULL;

-- 3. Temporary Job Files
CREATE TABLE IF NOT EXISTS public.station_job_files (
  file_id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES public.station_print_jobs(job_id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  slot TEXT NOT NULL DEFAULT 'file',
  page_count INTEGER NOT NULL DEFAULT 1,
  rotation INTEGER NOT NULL DEFAULT 0,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_station_job_files_expiry
  ON public.station_job_files (expires_at)
  WHERE deleted_at IS NULL;

-- 4. Private Temporary Storage Bucket (Zero Public Document URLs)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'printdesk-temp-uploads',
  'printdesk-temp-uploads',
  FALSE,
  26214400,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- 5. Realtime Publication
ALTER PUBLICATION supabase_realtime ADD TABLE public.station_print_jobs;
ALTER PUBLICATION supabase_realtime ADD TABLE public.pc_stations;
