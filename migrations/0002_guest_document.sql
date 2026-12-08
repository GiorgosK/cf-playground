-- Each guest can have one uploaded document (stored in R2; this column keeps its key).
ALTER TABLE guests ADD COLUMN document_key TEXT;
