-- Diagram bodies kept in D1 when the Worker has no R2 bucket (cloud/src/blobs.ts): one body in parts under 2 MB.
CREATE TABLE blobs (
  key TEXT NOT NULL,
  part INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (key, part)
);
