-- 0002_wave1_deactivation_grace.sql
-- Store previous_pin_proof_key during the 24-hour pre-deactivation offline sync grace window
-- while still rotating active pin_proof_key immediately on user deactivation (F-14 + V3-HIGH-04).

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS previous_pin_proof_key TEXT;
