const sharedPool = require('./pool');

const migrations = [
  {
    name: '001_add_notes_column',
    sql: `ALTER TABLE list_items ADD COLUMN IF NOT EXISTS notes TEXT`
  },
  {
    name: '002_add_parent_id_column',
    sql: `
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS parent_id INTEGER REFERENCES list_items(id) ON DELETE CASCADE;
      CREATE INDEX IF NOT EXISTS idx_list_items_parent_id ON list_items(parent_id);
      CREATE INDEX IF NOT EXISTS idx_list_items_list_parent ON list_items(list_id, parent_id);
    `
  },
  {
    name: '003_create_workspaces',
    sql: `
      CREATE TABLE IF NOT EXISTS workspaces (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS workspace_members (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER REFERENCES workspaces(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL DEFAULT 'member',
        created_at TIMESTAMP DEFAULT NOW(),
        UNIQUE(workspace_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_ws_members_user ON workspace_members(user_id);
    `
  },
  {
    name: '004_create_projects',
    sql: `
      CREATE TABLE IF NOT EXISTS projects (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER REFERENCES workspaces(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        color VARCHAR(20),
        wedding_date DATE,
        archived BOOLEAN DEFAULT FALSE,
        position INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_projects_workspace ON projects(workspace_id);
    `
  },
  {
    name: '005_add_list_project_id',
    sql: `
      ALTER TABLE lists ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_lists_project ON lists(project_id);
    `
  },
  {
    name: '006_create_tags',
    sql: `
      CREATE TABLE IF NOT EXISTS tags (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER REFERENCES workspaces(id) ON DELETE CASCADE,
        name VARCHAR(100) NOT NULL,
        color VARCHAR(20),
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS item_tags (
        item_id INTEGER REFERENCES list_items(id) ON DELETE CASCADE,
        tag_id INTEGER REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (item_id, tag_id)
      );
    `
  },
  {
    name: '007_create_fields',
    sql: `
      CREATE TABLE IF NOT EXISTS field_defs (
        id SERIAL PRIMARY KEY,
        list_id INTEGER REFERENCES lists(id) ON DELETE CASCADE,
        key VARCHAR(100) NOT NULL,
        type VARCHAR(20) NOT NULL,
        label VARCHAR(255),
        config JSONB DEFAULT '{}'::jsonb,
        position INTEGER DEFAULT 0,
        UNIQUE(list_id, key)
      );
      CREATE TABLE IF NOT EXISTS item_fields (
        id SERIAL PRIMARY KEY,
        item_id INTEGER REFERENCES list_items(id) ON DELETE CASCADE,
        key VARCHAR(100) NOT NULL,
        type VARCHAR(20) NOT NULL,
        value JSONB,
        UNIQUE(item_id, key)
      );
      CREATE INDEX IF NOT EXISTS idx_item_fields_item ON item_fields(item_id);
    `
  },
  {
    name: '008_create_comments',
    sql: `
      CREATE TABLE IF NOT EXISTS comments (
        id SERIAL PRIMARY KEY,
        item_id INTEGER REFERENCES list_items(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        body TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_comments_item ON comments(item_id);
    `
  },
  {
    name: '009_create_activity',
    sql: `
      CREATE TABLE IF NOT EXISTS activity (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER REFERENCES workspaces(id) ON DELETE CASCADE,
        project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
        actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        verb VARCHAR(50) NOT NULL,
        target JSONB,
        meta JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_activity_workspace ON activity(workspace_id, created_at DESC);
    `
  },
  {
    name: '010_create_push_and_prefs',
    sql: `
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT NOT NULL,
        keys JSONB NOT NULL,
        created_at TIMESTAMP DEFAULT NOW(),
        UNIQUE(endpoint)
      );
      CREATE TABLE IF NOT EXISTS notification_prefs (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        prefs JSONB NOT NULL DEFAULT '{}'::jsonb
      );
    `
  },
  {
    name: '011_add_item_collab_columns',
    sql: `
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS due_date TIMESTAMP;
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS status VARCHAR(20);
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS reminder_sent BOOLEAN DEFAULT FALSE;
      CREATE INDEX IF NOT EXISTS idx_list_items_assignee ON list_items(assignee_id);
      CREATE INDEX IF NOT EXISTS idx_list_items_due ON list_items(due_date);
    `
  },
  {
    name: '012_backfill_workspaces_projects',
    sql: `
      -- 1. A "Personal" workspace for every user who doesn't own one yet
      INSERT INTO workspaces (name, owner_id)
      SELECT 'Personal', u.id FROM users u
      WHERE NOT EXISTS (
        SELECT 1 FROM workspaces w WHERE w.owner_id = u.id AND w.name = 'Personal'
      );

      -- 2. Owner membership for every workspace owner
      INSERT INTO workspace_members (workspace_id, user_id, role)
      SELECT w.id, w.owner_id, 'owner' FROM workspaces w
      WHERE NOT EXISTS (
        SELECT 1 FROM workspace_members m
        WHERE m.workspace_id = w.id AND m.user_id = w.owner_id
      );

      -- 3. A "General" project in each Personal workspace
      INSERT INTO projects (workspace_id, name)
      SELECT w.id, 'General' FROM workspaces w
      WHERE w.name = 'Personal'
        AND NOT EXISTS (
          SELECT 1 FROM projects p WHERE p.workspace_id = w.id AND p.name = 'General'
        );

      -- 4. Attach each orphan list to its owner's General project
      UPDATE lists l SET project_id = p.id
      FROM workspaces w
      JOIN projects p ON p.workspace_id = w.id AND p.name = 'General'
      WHERE w.owner_id = l.user_id AND l.project_id IS NULL;

      -- 5. Backfill status from completed (only where unset)
      UPDATE list_items SET status = CASE WHEN completed THEN 'Done' ELSE 'To do' END
      WHERE status IS NULL;
    `
  },
  {
    name: '013_collab_defaults_and_watermark',
    sql: `
      ALTER TABLE workspace_members ADD COLUMN IF NOT EXISTS last_seen_activity TIMESTAMP;
      ALTER TABLE list_items ALTER COLUMN status SET DEFAULT 'To do';
      UPDATE list_items SET status = CASE WHEN completed THEN 'Done' ELSE 'To do' END WHERE status IS NULL;
    `
  },
  {
    name: '014_create_attachments',
    sql: `
      CREATE TABLE IF NOT EXISTS attachments (
        id SERIAL PRIMARY KEY,
        item_id INTEGER NOT NULL REFERENCES list_items(id) ON DELETE CASCADE,
        uploader_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        storage_key TEXT NOT NULL UNIQUE,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_attachments_item ON attachments(item_id);
    `
  },
  {
    name: '015_add_recurrence_columns',
    sql: `
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS recur_unit VARCHAR(10);
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS recur_interval INTEGER;
    `
  },
  {
    name: '016_v3_core',
    sql: `
      ALTER TABLE users ADD COLUMN IF NOT EXISTS name VARCHAR(80);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_color VARCHAR(20);

      ALTER TABLE workspace_members ADD COLUMN IF NOT EXISTS capacity_hours REAL NOT NULL DEFAULT 40;

      ALTER TABLE projects ADD COLUMN IF NOT EXISTS icon VARCHAR(16);

      ALTER TABLE lists ADD COLUMN IF NOT EXISTS kind VARCHAR(12) NOT NULL DEFAULT 'tasks';
      ALTER TABLE lists ADD COLUMN IF NOT EXISTS visibility VARCHAR(12) NOT NULL DEFAULT 'workspace';
      ALTER TABLE lists ADD COLUMN IF NOT EXISTS icon VARCHAR(16);
      ALTER TABLE lists ADD COLUMN IF NOT EXISTS position DOUBLE PRECISION NOT NULL DEFAULT 0;
      ALTER TABLE lists ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT FALSE;

      ALTER TABLE list_items ALTER COLUMN position TYPE DOUBLE PRECISION;
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS priority SMALLINT NOT NULL DEFAULT 0;
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS estimate REAL;
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS start_date DATE;
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP;
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS completed_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP;
      UPDATE list_items SET completed_at = updated_at WHERE completed AND completed_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_list_items_live ON list_items(list_id) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_list_items_completed_at ON list_items(completed_at);

      ALTER TABLE activity ADD COLUMN IF NOT EXISTS item_id INTEGER;
      ALTER TABLE activity ADD COLUMN IF NOT EXISTS list_id INTEGER;
      UPDATE activity a SET item_id = li.id, list_id = li.list_id
        FROM list_items li WHERE a.item_id IS NULL AND (a.target->>'itemId') = li.id::text;
      CREATE INDEX IF NOT EXISTS idx_activity_item ON activity(item_id, created_at DESC);
    `
  },
  {
    // Lists made without a project were invisible in the workspace UI. Give each
    // one a home in its owner's Personal > General project (same rule as 012).
    name: '017_rehome_orphan_lists',
    sql: `
      INSERT INTO projects (workspace_id, name)
      SELECT w.id, 'General' FROM workspaces w
      WHERE w.name = 'Personal'
        AND EXISTS (SELECT 1 FROM lists l WHERE l.user_id = w.owner_id AND l.project_id IS NULL)
        AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.workspace_id = w.id AND p.name = 'General');
      -- These lists were only ever visible to their owner and direct shares, so
      -- keep them private rather than exposing them to the workspace.
      UPDATE lists l SET visibility = 'private', project_id = (
        SELECT p.id FROM projects p JOIN workspaces w ON w.id = p.workspace_id
        WHERE w.owner_id = l.user_id AND w.name = 'Personal' AND p.name = 'General'
        ORDER BY p.id LIMIT 1
      ) WHERE l.project_id IS NULL;
    `
  },
  {
    name: '018_v3_productivity',
    sql: `
      CREATE TABLE IF NOT EXISTS item_dependencies (
        item_id INTEGER NOT NULL REFERENCES list_items(id) ON DELETE CASCADE,
        depends_on_id INTEGER NOT NULL REFERENCES list_items(id) ON DELETE CASCADE,
        PRIMARY KEY (item_id, depends_on_id),
        CHECK (item_id <> depends_on_id)
      );
      CREATE INDEX IF NOT EXISTS idx_item_dependencies_rev ON item_dependencies(depends_on_id);

      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id INTEGER REFERENCES workspaces(id) ON DELETE CASCADE,
        item_id INTEGER REFERENCES list_items(id) ON DELETE CASCADE,
        actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        kind VARCHAR(20) NOT NULL,
        body TEXT,
        read_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS saved_views (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(80) NOT NULL,
        shared BOOLEAN NOT NULL DEFAULT FALSE,
        config JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_saved_views_ws ON saved_views(workspace_id);

      CREATE TABLE IF NOT EXISTS goals (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        name VARCHAR(160) NOT NULL,
        description TEXT,
        owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        metric VARCHAR(10) NOT NULL DEFAULT 'tasks',
        project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
        list_id INTEGER REFERENCES lists(id) ON DELETE SET NULL,
        start_value REAL NOT NULL DEFAULT 0,
        current_value REAL NOT NULL DEFAULT 0,
        target_value REAL NOT NULL DEFAULT 100,
        unit VARCHAR(16),
        start_date DATE NOT NULL DEFAULT CURRENT_DATE,
        due_date DATE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_goals_ws ON goals(workspace_id);

      CREATE TABLE IF NOT EXISTS automations (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
        list_id INTEGER REFERENCES lists(id) ON DELETE CASCADE,
        created_by INTEGER REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        trigger JSONB NOT NULL,
        actions JSONB NOT NULL,
        run_count INTEGER NOT NULL DEFAULT 0,
        last_run_at TIMESTAMP,
        last_error TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_automations_ws ON automations(workspace_id) WHERE enabled;
      CREATE TABLE IF NOT EXISTS automation_overdue_runs (
        automation_id INTEGER NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL REFERENCES list_items(id) ON DELETE CASCADE,
        due_date DATE NOT NULL,
        PRIMARY KEY (automation_id, item_id, due_date)
      );

      CREATE TABLE IF NOT EXISTS time_entries (
        id SERIAL PRIMARY KEY,
        item_id INTEGER NOT NULL REFERENCES list_items(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        minutes INTEGER NOT NULL CHECK (minutes > 0),
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_time_entries_item ON time_entries(item_id);

      CREATE TABLE IF NOT EXISTS day_plans (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL REFERENCES list_items(id) ON DELETE CASCADE,
        plan_date DATE NOT NULL,
        PRIMARY KEY (user_id, item_id, plan_date)
      );

      CREATE TABLE IF NOT EXISTS invites (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        token_hash CHAR(64) NOT NULL UNIQUE,
        email VARCHAR(255),
        role VARCHAR(20) NOT NULL DEFAULT 'member',
        created_by INTEGER REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMP NOT NULL,
        uses INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_invites_ws ON invites(workspace_id);
    `
  },
  {
    // 017 only found a home when the owner still had a workspace called "Personal".
    // Anyone who renamed it (or never got one) kept project-less lists, which the app
    // no longer shows. Use the oldest workspace they own, creating one if they own none.
    name: '019_rehome_remaining_orphan_lists',
    sql: `
      INSERT INTO workspaces (name, owner_id)
      SELECT 'Personal', u.id FROM users u
      WHERE EXISTS (SELECT 1 FROM lists l WHERE l.user_id = u.id AND l.project_id IS NULL)
        AND NOT EXISTS (SELECT 1 FROM workspaces w WHERE w.owner_id = u.id);

      INSERT INTO workspace_members (workspace_id, user_id, role)
      SELECT w.id, w.owner_id, 'owner' FROM workspaces w
      WHERE EXISTS (SELECT 1 FROM lists l WHERE l.user_id = w.owner_id AND l.project_id IS NULL)
        AND NOT EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = w.id AND m.user_id = w.owner_id);

      INSERT INTO projects (workspace_id, name)
      SELECT h.id, 'General'
      FROM (SELECT DISTINCT ON (owner_id) id, owner_id FROM workspaces ORDER BY owner_id, id) h
      WHERE EXISTS (SELECT 1 FROM lists l WHERE l.user_id = h.owner_id AND l.project_id IS NULL)
        AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.workspace_id = h.id AND p.name = 'General');

      -- Private, as in 017: until now only the owner and direct shares could see these.
      UPDATE lists l SET visibility = 'private', project_id = (
        SELECT p.id FROM projects p
        WHERE p.name = 'General' AND p.workspace_id = (
          SELECT w.id FROM workspaces w WHERE w.owner_id = l.user_id ORDER BY w.id LIMIT 1)
        ORDER BY p.id LIMIT 1
      ) WHERE l.project_id IS NULL AND l.user_id IS NOT NULL;
    `
  },
  {
    // Lets a client that never heard back send a new item again without making a second one.
    name: '020_item_client_key',
    sql: `
      ALTER TABLE list_items ADD COLUMN IF NOT EXISTS client_key VARCHAR(64);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_list_items_client_key ON list_items (created_by, client_key) WHERE client_key IS NOT NULL;
    `
  },
];

// Resolves to the names of migrations that failed (empty when all applied).
async function runMigrations(pool = sharedPool) {
  const failed = [];
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS migrations (
        name VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMP DEFAULT NOW()
      )
    `);

    for (const migration of migrations) {
      const result = await pool.query(
        'SELECT name FROM migrations WHERE name = $1',
        [migration.name]
      );
      if (result.rows.length === 0) {
        console.log(`Applying migration: ${migration.name}`);
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(migration.sql);
          await client.query('INSERT INTO migrations (name) VALUES ($1)', [migration.name]);
          await client.query('COMMIT');
          console.log(`✅ Migration ${migration.name} applied successfully`);
        } catch (err) {
          await client.query('ROLLBACK');
          console.error(`Failed to apply migration ${migration.name}:`, err.message);
          failed.push(migration.name);
        } finally {
          client.release();
        }
      }
    }
    console.log('All migrations checked/applied');
  } catch (error) {
    console.error('Error running migrations:', error);
    failed.push('(runner)');
  }
  return failed;
}

module.exports = { migrations, runMigrations };
