import { beforeEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useStore } from '../../lib/store'
import { TooltipProvider } from '../../ui'
import { ChecklistView } from '../views/ChecklistView'
import { WorkView } from '../views/WorkView'
import { describeRule } from '../pages/AutomationsPage'
import { Login } from '../auth/Auth'

const list = (o) => ({ id: 9, name: 'List', kind: 'tasks', workspace_id: 1, project_id: 1, visibility: 'workspace', owner_id: 1, can_edit: true, shares: [], field_defs: [], archived_done: 0, ...o })
const item = (id, text, o) => ({ id, list_id: 9, text, notes: '', status: 'To do', completed: false, priority: 0, estimate: null, position: id, parent_id: null, assignee_id: null, start_date: null, due_date: null, tags: [], blocked_by: [], fields: {}, comment_count: 0, attachment_count: 0, ...o })
const show = (ui) => render(<MemoryRouter><TooltipProvider>{ui}</TooltipProvider></MemoryRouter>)

beforeEach(() => {
  localStorage.clear()
  globalThis.fetch = vi.fn(() => Promise.resolve(new Response('{}', { status: 200 })))
  useStore.setState({ wsId: 1, role: 'owner', user: { id: 1, email: 'a@x.test', name: 'Ana' }, members: [{ user_id: 1, name: 'Ana', email: 'a@x.test', role: 'owner' }], projects: [], tags: [], views: [], online: [], lists: { 9: list() }, items: {}, prefs: {}, outbox: [], toasts: [], selection: new Set(), panelId: null })
})

test('a checklist ticks with one tap and groups shopping by aisle', () => {
  useStore.setState({ items: Object.fromEntries(['Milk', 'Eggs', 'Bananas', 'Bread'].map((t, i) => [i + 1, item(i + 1, t)])) })
  show(<ChecklistView list={list({ kind: 'checklist' })} canEdit />)
  expect(within(screen.getByRole('region', { name: /Dairy/ })).getByText('Eggs')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Done: Milk' }))
  expect(useStore.getState().items[1].completed).toBe(true)
  expect(screen.getByText('1 of 4')).toBeInTheDocument()
})

test('someone who can only view gets no way to add or tick', () => {
  useStore.setState({ items: { 1: item(1, 'Milk') } })
  show(<ChecklistView list={list({ kind: 'checklist', can_edit: false })} canEdit={false} />)
  expect(screen.queryByPlaceholderText(/Add/)).toBeNull()
  expect(screen.getByRole('checkbox', { name: 'Done: Milk' })).toBeDisabled()
})

test('the same items show as a list and as a board, and the choice is remembered', () => {
  useStore.setState({ items: { 1: item(1, 'Draft'), 2: item(2, 'Ship', { status: 'Doing' }), 3: item(3, 'Old', { status: 'Done', completed: true }) } })
  show(<WorkView scopeKey="list-9" listIds={[9]} listId={9} canEdit fieldList={list()} />)
  expect(screen.getByText('Draft')).toBeInTheDocument()
  expect(screen.queryByText('Old')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Board' }))
  expect(within(screen.getByRole('region', { name: 'Doing' })).getByText('Ship')).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Done' })).getByText('Old')).toBeInTheDocument()
  expect(useStore.getState().prefs['list-9'].view).toBe('board')
})

test('automations read as a sentence', () => {
  const n = { person: () => 'Ana', list: () => 'Backlog', tag: () => 'bug' }
  expect(describeRule({ trigger: { type: 'status_changed', to: 'In review' }, actions: [{ type: 'assign', value: 1 }, { type: 'set_due', value: 2 }, { type: 'set_priority', value: 3 }] }, n))
    .toEqual({ when: 'status changes to In review', then: 'assign Ana, set it due in 2 days and set priority to High' })
})

test('signing in shows the server’s message when it fails', async () => {
  fetch.mockReturnValue(Promise.resolve(new Response('{"error":"Invalid email or password"}', { status: 401 })))
  show(<Login />)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@x.test' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'nope' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password')
})
