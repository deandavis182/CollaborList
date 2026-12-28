'use strict';
const fs = require('fs');
const path = require('path');
const { UPLOAD_DIR } = require('../lib/uploads');
const { runOverdueSweep } = require('../services/automationService');
const inbox = require('../services/inbox');
const { canViewListSql } = require('../services/access');

const TRASH_DAYS = 30;

// In-app "due" notifications. Independent of push, which has its own reminder job.
async function runDueNotices(pool, bus) {
  const r = await pool.query(
    `SELECT li.id, li.assignee_id, p.workspace_id, (li.due_date::date < CURRENT_DATE) AS overdue
     FROM list_items li JOIN lists l ON l.id = li.list_id JOIN projects p ON p.id = l.project_id
     WHERE li.assignee_id IS NOT NULL AND NOT li.completed AND li.deleted_at IS NULL AND NOT l.archived
       AND ${canViewListSql('li.assignee_id')}
       AND li.due_date::date BETWEEN CURRENT_DATE - 7 AND CURRENT_DATE
       AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.item_id = li.id AND n.user_id = li.assignee_id
                       AND n.kind = CASE WHEN li.due_date::date < CURRENT_DATE THEN 'overdue' ELSE 'due' END
                       AND n.created_at >= li.due_date::date)
     LIMIT 500`);
  for (const row of r.rows) {
    await inbox.notify(pool, bus, { userId: row.assignee_id, workspaceId: row.workspace_id, itemId: row.id, kind: row.overdue ? 'overdue' : 'due' });
  }
  return r.rows.length;
}

async function emptyTrash(pool) {
  const expired = `deleted_at < NOW() - interval '${TRASH_DAYS} days'`;
  const files = await pool.query(`SELECT a.storage_key FROM attachments a JOIN list_items li ON li.id = a.item_id WHERE li.${expired}`);
  const r = await pool.query(`DELETE FROM list_items WHERE ${expired}`);
  for (const f of files.rows) {
    await fs.promises.unlink(path.join(UPLOAD_DIR, f.storage_key)).catch((e) => console.error('trash file cleanup failed (non-fatal):', e.message));
  }
  await pool.query("DELETE FROM notifications WHERE created_at < NOW() - interval '90 days'");
  await pool.query('DELETE FROM day_plans WHERE plan_date < CURRENT_DATE - 30');
  return r.rowCount;
}

async function sweep(pool, bus) {
  for (const [name, job] of [['overdue automations', runOverdueSweep], ['due notices', runDueNotices], ['trash', emptyTrash]]) {
    try { await job(pool, bus); } catch (e) { console.error(`housekeeping: ${name} failed (non-fatal):`, e); }
  }
}

function startHousekeeping(pool, bus, intervalMs = 15 * 60 * 1000) {
  const timer = setInterval(() => sweep(pool, bus), intervalMs);
  timer.unref();
  sweep(pool, bus);
  return () => clearInterval(timer);
}

module.exports = { sweep, runDueNotices, emptyTrash, startHousekeeping };
