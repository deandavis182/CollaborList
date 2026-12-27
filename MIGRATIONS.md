# Database migrations

The backend owns the schema. On every start it:

1. creates the base tables if the database is empty (`backend/db/baseSchema.js`), then
2. runs each migration in `backend/db/migrations.js` that is not yet in the `migrations` table.

New and existing databases go through the same steps, so there is one path to test. If a migration fails, the server stops with the error instead of running against a half-updated schema.

## Adding one

Append to the array in `backend/db/migrations.js`:

```javascript
{
  name: '019_add_something',
  sql: `ALTER TABLE list_items ADD COLUMN IF NOT EXISTS something TEXT;`
}
```

- Never edit or reorder a migration that has shipped. Add a new one.
- Keep it safe to run twice (`IF NOT EXISTS`).
- Prefer adding to changing or dropping, so the previous release still runs if you have to roll back.
- `npm run test:integration` runs every migration against a real database.

## Before deploying

```bash
docker exec listapp-db pg_dump -U listuser listapp > backup-$(date +%Y%m%d-%H%M%S).sql
```

## Checking

```bash
docker exec listapp-db psql -U listuser -d listapp -c "SELECT * FROM migrations ORDER BY applied_at;"
docker logs listapp-backend | grep -i migration
```

## What version 3 changed

`016` to `018` only add tables and columns, and give each list that had no project a home: it moves to its owner's General project and stays private.
