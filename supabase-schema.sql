-- OSP Digital Stamp — Supabase PostgreSQL Schema
-- Run this in the Supabase SQL Editor to set up your database

CREATE TABLE customers (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT UNIQUE,
  email TEXT UNIQUE,
  points_balance INTEGER DEFAULT 0,
  total_points_earned INTEGER DEFAULT 0,
  total_points_redeemed INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  last_scan TIMESTAMPTZ,
  voided BOOLEAN DEFAULT false
);

CREATE TABLE admins (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL
);

CREATE TABLE point_events (
  id SERIAL PRIMARY KEY,
  customer_id UUID NOT NULL REFERENCES customers(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('earn', 'redeem')),
  points INTEGER NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE passes (
  serial_number UUID PRIMARY KEY,
  customer_id UUID NOT NULL REFERENCES customers(id),
  auth_token UUID NOT NULL,
  last_updated TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE registrations (
  id SERIAL PRIMARY KEY,
  device_library_id TEXT NOT NULL,
  serial_number UUID NOT NULL REFERENCES passes(serial_number),
  push_token TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(device_library_id, serial_number)
);

CREATE TABLE wallet_design (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  foreground_color TEXT NOT NULL DEFAULT 'rgb(255, 255, 255)',
  background_color TEXT NOT NULL DEFAULT 'rgb(18, 38, 64)',
  label_color TEXT NOT NULL DEFAULT 'rgb(120, 214, 224)',
  organization_name TEXT NOT NULL DEFAULT 'Orphan Sponsorship Program',
  description TEXT NOT NULL DEFAULT 'OSP Digital Loyalty Card',
  logo_text TEXT NOT NULL DEFAULT '',
  header_fields JSONB NOT NULL DEFAULT '[{"key":"points","label":"POINTS","value":"{{points_balance}}","changeMessage":"You now have %@ points."}]',
  secondary_fields JSONB NOT NULL DEFAULT '[{"key":"name","label":"MEMBER","value":"{{name}}"},{"key":"earned","label":"EARNED","value":"{{total_points_earned}}"},{"key":"redeemed","label":"REDEEMED","value":"{{total_points_redeemed}}"}]',
  auxiliary_fields JSONB NOT NULL DEFAULT '[]',
  back_fields JSONB NOT NULL DEFAULT '[{"key":"info","label":"How it works","value":"Earn points with every purchase! Show your QR code and points will be added to your card.\n\nSave up your points and redeem them for rewards."}]',
  barcode_format TEXT NOT NULL DEFAULT 'PKBarcodeFormatQR',
  image_type TEXT NOT NULL DEFAULT 'thumbnail',
  updated_at TIMESTAMPTZ DEFAULT now()
);

INSERT INTO wallet_design (id) VALUES (1);

-- Indexes for common queries
CREATE INDEX idx_passes_customer_id ON passes(customer_id);
CREATE INDEX idx_registrations_device ON registrations(device_library_id);
CREATE INDEX idx_registrations_serial ON registrations(serial_number);
CREATE INDEX idx_point_events_customer ON point_events(customer_id);

-- ══════════════════════════════════════════════════════════
-- Row Level Security (RLS)
-- ══════════════════════════════════════════════════════════
-- The server connects with the service_role key, which bypasses RLS.
-- These policies block all access via the anon key / client-side,
-- ensuring that even if the anon key leaks, no data is exposed.

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE point_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE registrations ENABLE ROW LEVEL SECURITY;

-- Deny all access via the anon role (no policies = no access when RLS is on).
-- The service_role key used by the server bypasses RLS entirely,
-- so the server continues to work without any policy grants.

-- Revoke direct table access from anon and authenticated roles as an extra layer
REVOKE ALL ON customers FROM anon, authenticated;
REVOKE ALL ON admins FROM anon, authenticated;
REVOKE ALL ON point_events FROM anon, authenticated;
REVOKE ALL ON passes FROM anon, authenticated;
REVOKE ALL ON registrations FROM anon, authenticated;
REVOKE ALL ON wallet_design FROM anon, authenticated;

ALTER TABLE wallet_design ENABLE ROW LEVEL SECURITY;
