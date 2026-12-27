import { useMemo } from 'react'
import { CircleCheckBig, Plus } from 'lucide-react'
import { openDialog, useStore } from '../../lib/store'
import { activeListIds, useCanWrite } from '../../lib/hooks'
import { Button, Empty, Page, Segmented } from '../../ui'
import { setPref } from '../../lib/store'
import { WorkView } from '../views/WorkView'
import { useItemParam } from './ListPage'

// Everything assigned to me, or (one click away) everything in the workspace.
export function MyTasksPage() {
  useItemParam()
  const { user, lists, projects, members } = useStore()
  const all = useStore((s) => s.prefs.mine?.all)
  const write = useCanWrite()
  const ids = useMemo(() => activeListIds({ lists, projects }), [lists, projects])
  return (
    <Page wide title={all ? 'All tasks' : 'My tasks'} actions={<>{members.length > 1 && <Segmented label="Whose" value={all ? 'all' : 'mine'} onChange={(v) => setPref('mine', { all: v === 'all' })} options={[{ value: 'mine', label: 'Mine' }, { value: 'all', label: 'Everyone' }]} />}{write && <Button variant="primary" icon={Plus} onClick={() => openDialog('quick-add', { defaults: all ? {} : { assignee_id: user.id } })}>Add task</Button>}</>}>
      <WorkView key={all ? 'all' : 'mine'} scopeKey={all ? 'everyone' : 'my-tasks'} listIds={ids} canEdit={write} showList lockAssignee={all ? undefined : user.id} initial={{ view: 'list', group: 'due', sort: 'due' }}
        empty={<Empty icon={CircleCheckBig} title="You are clear">Nothing is assigned to you. When someone gives you something, it lands here.</Empty>} />
    </Page>
  )
}
