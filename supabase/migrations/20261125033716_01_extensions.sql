-- UP: required extensions for MEMENTO OS Seoul
-- DOWN: drop extension pgcrypto cascade (destructive)

create extension if not exists "pgcrypto";
