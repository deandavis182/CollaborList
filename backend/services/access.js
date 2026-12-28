'use strict';
/**
 * The one place that decides who can see and change what.
 *
 *   list owner, workspace owner/admin  → full control
 *   workspace member                   → edit   (lists visible to the workspace)
 *   workspace guest                    → view + comment
 *   direct share 'edit' / 'view'       → edit / view, regardless of workspace
 *   private list                       → owner and direct shares only
 */
const { HttpError } = require('../lib/http');

// SQL predicate: can the user bound at `userParam` see the list aliased `l`?
function canViewListSql(userParam, l = 'l') {
  return `(${l}.user_id = ${userParam}
    OR EXISTS (SELECT 1 FROM list_shares acs WHERE acs.list_id = ${l}.id AND acs.user_id = ${userParam})
    OR (${l}.visibility = 'workspace' AND EXISTS (
      SELECT 1 FROM projects acp JOIN workspace_members acm ON acm.workspace_id = acp.workspace_id
      WHERE acp.id = ${l}.project_id AND acm.user_id = ${userParam})))`;
}

// Same, for changing the list's items. Mirrors `canEdit` in flags().
function canEditListSql(userParam, l = 'l') {
  return `(${l}.user_id = ${userParam}
    OR EXISTS (SELECT 1 FROM list_shares ace WHERE ace.list_id = ${l}.id AND ace.user_id = ${userParam} AND ace.permission = 'edit')
    OR (${l}.visibility = 'workspace' AND EXISTS (
      SELECT 1 FROM projects aep JOIN workspace_members aem ON aem.workspace_id = aep.workspace_id
      WHERE aep.id = ${l}.project_id AND aem.user_id = ${userParam} AND aem.role IN ('owner','admin','member'))))`;
}

const ROLE_JOINS = (listAlias, userParam) => `
  LEFT JOIN list_shares ls ON ls.list_id = ${listAlias}.id AND ls.user_id = ${userParam}
  LEFT JOIN projects p ON p.id = ${listAlias}.project_id
  LEFT JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = ${userParam}`;

// Turn an access row into flags. Rows carry owner_id, permission, visibility, ws_role.
function flags(row, userId) {
  const owner = Number(row.owner_id) === Number(userId);
  const wsRole = row.visibility === 'private' ? null : row.ws_role;
  const isOwner = owner || wsRole === 'owner' || wsRole === 'admin';
  const canEdit = isOwner || wsRole === 'member' || row.permission === 'edit';
  const canView = canEdit || Boolean(wsRole) || row.permission != null;
  const canComment = canEdit || wsRole === 'guest';
  return { isOwner, canEdit, canView, canComment };
}

const NONE = { found: false, listId: null, isOwner: false, canView: false, canEdit: false, canComment: false };

async function getListAccess(pool, listId, userId) {
  const r = await pool.query(
    `SELECT l.user_id AS owner_id, ls.permission, l.visibility, wm.role AS ws_role,
            l.project_id, p.workspace_id
     FROM lists l ${ROLE_JOINS('l', '$2')}
     WHERE l.id = $1`,
    [listId, userId]
  );
  if (!r.rows.length) return { ...NONE };
  const row = r.rows[0];
  return {
    found: true, listId: Number(listId), projectId: row.project_id, workspaceId: row.workspace_id,
    visibility: row.visibility, ...flags(row, userId),
  };
}

// An item in Trash is treated as not there, unless `trashed` asks for it (restoring).
async function getItemAccess(pool, itemId, userId, { trashed = false } = {}) {
  const r = await pool.query(
    `SELECT l.user_id AS owner_id, ls.permission, li.list_id, l.visibility, wm.role AS ws_role,
            l.project_id, p.workspace_id
     FROM list_items li JOIN lists l ON l.id = li.list_id ${ROLE_JOINS('l', '$2')}
     WHERE li.id = $1${trashed ? '' : ' AND li.deleted_at IS NULL'}`,
    [itemId, userId]
  );
  if (!r.rows.length) return { ...NONE };
  const row = r.rows[0];
  return {
    found: true, listId: row.list_id, projectId: row.project_id, workspaceId: row.workspace_id,
    visibility: row.visibility, ...flags(row, userId),
  };
}

// Throwing variants for route handlers. `need` is 'canView' | 'canComment' | 'canEdit' | 'isOwner'.
// Things you cannot see are 404 so ids cannot be probed.
async function requireList(pool, listId, userId, need = 'canView') {
  const a = await getListAccess(pool, listId, userId);
  if (!a.found || !a.canView) throw new HttpError(404, 'List not found');
  if (!a[need]) throw new HttpError(403, 'You do not have permission to change this list');
  return a;
}
async function requireItem(pool, itemId, userId, need = 'canView', opts) {
  const a = await getItemAccess(pool, itemId, userId, opts);
  if (!a.found || !a.canView) throw new HttpError(404, 'Item not found');
  if (!a[need]) throw new HttpError(403, 'You do not have permission to change this item');
  return a;
}

// Everyone who can see a list. Used for assignee checks and targeted notifications.
async function listAudience(pool, listId) {
  const r = await pool.query(
    `SELECT u.id FROM users u, lists l WHERE l.id = $1 AND ${canViewListSql('u.id')}`,
    [listId]
  );
  return r.rows.map((x) => x.id);
}

async function canViewItem(pool, itemId, userId) {
  const r = await pool.query(
    `SELECT 1 FROM list_items li JOIN lists l ON l.id = li.list_id WHERE li.id = $1 AND ${canViewListSql('$2')}`,
    [itemId, userId]
  );
  return r.rows.length > 0;
}

module.exports = { canViewListSql, canEditListSql, getListAccess, getItemAccess, requireList, requireItem, listAudience, canViewItem };
