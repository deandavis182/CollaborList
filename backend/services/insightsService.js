'use strict';
const { canViewListSql } = require('./access');

// Numbers behind the Insights page. Always limited to lists the viewer can open.
async function insights(pool, { workspaceId, userId, days = 30, tz = 'UTC', projectId = null, listId = null }) {
  const base = `
    WITH scope AS (
      SELECT li.*,
        (li.created_at AT TIME ZONE 'UTC' AT TIME ZONE $3) AS created_l,
        (li.completed_at AT TIME ZONE 'UTC' AT TIME ZONE $3) AS completed_l
      FROM list_items li JOIN lists l ON l.id = li.list_id JOIN projects p ON p.id = l.project_id
      WHERE p.workspace_id = $1 AND li.deleted_at IS NULL AND NOT l.archived AND NOT COALESCE(p.archived, FALSE)
        AND ($4::int IS NULL OR p.id = $4) AND ($5::int IS NULL OR l.id = $5) AND ${canViewListSql('$2')}
    ), t AS (SELECT (NOW() AT TIME ZONE $3)::date AS today)`;
  const p = [workspaceId, userId, tz, projectId, listId];
  const q = (sql, extra = []) => pool.query(`${base} ${sql}`, [...p, ...extra]).then((r) => r.rows);

  const [series, totals, status, priority, people, heat, projects, aging] = await Promise.all([
    q(`SELECT to_char(d, 'YYYY-MM-DD') AS day,
         (SELECT COUNT(*)::int FROM scope WHERE created_l::date = d::date) AS created,
         (SELECT COUNT(*)::int FROM scope WHERE completed AND completed_l::date = d::date) AS completed,
         (SELECT COUNT(*)::int FROM scope WHERE created_l::date <= d::date AND (NOT completed OR completed_l::date > d::date)) AS open
       FROM t, generate_series(t.today - ($6::int - 1), t.today, interval '1 day') d ORDER BY d`, [days]),
    q(`SELECT
         COUNT(*) FILTER (WHERE completed AND completed_l::date > t.today - $6::int)::int AS completed,
         COUNT(*) FILTER (WHERE completed AND completed_l::date <= t.today - $6::int AND completed_l::date > t.today - 2 * $6::int)::int AS completed_prev,
         COUNT(*) FILTER (WHERE created_l::date > t.today - $6::int)::int AS created,
         COUNT(*) FILTER (WHERE created_l::date <= t.today - $6::int AND created_l::date > t.today - 2 * $6::int)::int AS created_prev,
         COUNT(*) FILTER (WHERE NOT completed)::int AS open,
         COUNT(*) FILTER (WHERE NOT completed AND due_date::date < t.today)::int AS overdue,
         COUNT(*) FILTER (WHERE completed AND due_date IS NOT NULL AND completed_l::date > t.today - $6::int)::int AS due_done,
         COUNT(*) FILTER (WHERE completed AND due_date IS NOT NULL AND completed_l::date > t.today - $6::int AND completed_l::date <= due_date::date)::int AS due_on_time,
         (EXTRACT(EPOCH FROM percentile_cont(0.5) WITHIN GROUP (ORDER BY completed_at - created_at)
           FILTER (WHERE completed AND completed_l::date > t.today - $6::int)) / 86400)::float AS cycle_days,
         (EXTRACT(EPOCH FROM percentile_cont(0.5) WITHIN GROUP (ORDER BY completed_at - created_at)
           FILTER (WHERE completed AND completed_l::date <= t.today - $6::int AND completed_l::date > t.today - 2 * $6::int)) / 86400)::float AS cycle_days_prev
       FROM scope, t GROUP BY t.today`, [days]),
    q(`SELECT COALESCE(status, 'To do') AS status, COUNT(*)::int AS count FROM scope WHERE NOT completed GROUP BY 1`),
    q('SELECT priority, COUNT(*)::int AS count FROM scope WHERE NOT completed GROUP BY 1'),
    q(`SELECT u AS user_id,
         COUNT(*) FILTER (WHERE NOT completed AND assignee_id = u)::int AS open,
         COUNT(*) FILTER (WHERE NOT completed AND assignee_id = u AND due_date::date < t.today)::int AS overdue,
         COUNT(*) FILTER (WHERE completed AND completed_by = u AND completed_l::date > t.today - $6::int)::int AS completed
       FROM scope CROSS JOIN t CROSS JOIN LATERAL (SELECT DISTINCT x FROM unnest(ARRAY[assignee_id, completed_by]) x WHERE x IS NOT NULL) v(u)
       GROUP BY u`, [days]),
    q(`SELECT EXTRACT(ISODOW FROM completed_l)::int AS dow, EXTRACT(HOUR FROM completed_l)::int AS hour, COUNT(*)::int AS count
       FROM scope, t WHERE completed AND completed_l::date > t.today - $6::int GROUP BY 1, 2`, [days]),
    q(`SELECT l.project_id, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE s.completed)::int AS done,
         COUNT(*) FILTER (WHERE NOT s.completed AND s.due_date::date < t.today)::int AS overdue
       FROM scope s JOIN lists l ON l.id = s.list_id CROSS JOIN t GROUP BY 1`),
    q(`SELECT CASE WHEN age < 7 THEN 0 WHEN age < 30 THEN 1 WHEN age < 90 THEN 2 ELSE 3 END AS bucket, COUNT(*)::int AS count
       FROM (SELECT t.today - created_l::date AS age FROM scope, t WHERE NOT completed) x GROUP BY 1`),
  ]);
  const empty = { completed: 0, completed_prev: 0, created: 0, created_prev: 0, open: 0, overdue: 0, due_done: 0, due_on_time: 0, cycle_days: null, cycle_days_prev: null };
  return { days, series, totals: totals[0] || empty, status, priority, people, heat, projects, aging };
}

module.exports = { insights };
