# SQLite migration archive (superseded)

The folders under `migrations/` are the historical Prisma migration history
from when the portal used the SQLite provider (`provider = "sqlite"`). Their
SQL is SQLite-specific (file paths, `TEXT`/`DATETIME` quirks) and **must never
be applied to PostgreSQL**.

The application now targets Supabase PostgreSQL. The authoritative migration
history lives in `prisma/migrations/`, starting with the clean PostgreSQL
baseline `20261210000000_postgres_baseline`, which was generated from
`prisma/schema.prisma` with `prisma migrate diff --from-empty
--to-schema-datamodel prisma/schema.prisma --script`.

Existing SQLite databases keep working as archived local data files only
(`prisma/dev.db` is preserved but no longer read by the application). There is
no automated SQLite → PostgreSQL data migration: the PostgreSQL deployment is
initialized with the baseline migration and seeded with mock data, per the
Supabase setup guide in `docs/SUPABASE_SETUP.md`.
