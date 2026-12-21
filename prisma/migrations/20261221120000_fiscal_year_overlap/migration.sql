-- Deux exercices d'une même entreprise ne peuvent pas se chevaucher (garanti par la base,
-- y compris en cas de requêtes concurrentes).
ALTER TABLE fiscal_year
  ADD CONSTRAINT fiscal_year_no_overlap
  EXCLUDE USING gist (tenant_id WITH =, daterange(start_date, end_date, '[]') WITH &&);

ALTER TABLE fiscal_year
  ADD CONSTRAINT fiscal_year_dates_check CHECK (end_date > start_date);
