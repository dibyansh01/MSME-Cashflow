import { requirePagePermission } from '@/lib/auth/guard'
import { listTeam } from '@/lib/db/users'
import { formatDateTimeIST } from '@/lib/utils/date'
import { AddMemberForm, MemberRow } from './TeamForms'

export default async function TeamPage() {
  const auth = await requirePagePermission('team:manage')
  const team = await listTeam(auth.orgId)

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Team / टीम</h1>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Role changes and removals apply within 5 minutes. What each role can do:
          docs/user-guide/roles.md. Every change is recorded in the Audit Log.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-600 dark:bg-gray-800 dark:text-gray-300">
            <tr>
              <th className="p-3">Name</th>
              <th className="p-3">Email</th>
              <th className="p-3">Added</th>
              <th className="p-3">Role</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {team.map((m) => (
              <MemberRow
                key={m.userId}
                userId={m.userId}
                name={m.user.name}
                email={m.user.email}
                added={formatDateTimeIST(m.createdAt)}
                role={m.role}
                isSelf={m.userId === auth.session.user.id}
              />
            ))}
          </tbody>
        </table>
      </div>

      <AddMemberForm />
    </div>
  )
}
