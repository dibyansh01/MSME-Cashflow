'use client'

import { useActionState, useEffect, useRef } from 'react'
import { ROLES, type Role } from '@/lib/auth/permissions'
import {
  addTeamMember,
  changeTeamRole,
  removeTeamMember,
  type TeamFormState,
} from './actions'

const ROLE_LABELS: Record<Role, string> = {
  OWNER: 'Owner / मालिक',
  ACCOUNTS: 'Accounts / लेखा',
  SALES: 'Sales / बिक्री',
  COLLECTOR: 'Collector / वसूली',
  VIEWER: 'Viewer (read-only) / केवल देखें',
}

const field =
  'w-full rounded-lg border border-gray-300 bg-white p-2 text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100'

function Notice({ state }: { state: TeamFormState }) {
  if (state.error)
    return (
      <p role="alert" className="text-xs text-yellow-800 dark:text-yellow-300">
        ⚠ {state.error}
      </p>
    )
  if (state.success && state.message)
    return <p className="text-xs text-green-700 dark:text-green-400">✅ {state.message}</p>
  return null
}

export function MemberRow(props: {
  userId: string
  name: string
  email: string
  added: string
  role: Role
  isSelf: boolean
}) {
  const [roleState, roleAction, rolePending] = useActionState<TeamFormState, FormData>(changeTeamRole, {})
  const [removeState, removeAction, removePending] = useActionState<TeamFormState, FormData>(
    removeTeamMember,
    {}
  )
  return (
    <tr className="align-top">
      <td className="p-3 font-medium">
        {props.name}
        {props.isSelf && <span className="ml-1 text-xs text-gray-500">(you)</span>}
      </td>
      <td className="p-3 text-gray-600 dark:text-gray-400">{props.email}</td>
      <td className="p-3 text-gray-600 dark:text-gray-400">{props.added}</td>
      <td className="p-3">
        <form action={roleAction} className="flex items-center gap-2">
          <input type="hidden" name="userId" value={props.userId} />
          <select name="role" defaultValue={props.role} className={field} aria-label={`Role for ${props.name}`}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={rolePending}
            className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-medium hover:bg-gray-50 disabled:opacity-60 dark:border-gray-700 dark:hover:bg-gray-800"
          >
            Save
          </button>
        </form>
        <Notice state={roleState} />
      </td>
      <td className="p-3">
        {!props.isSelf && (
          <form
            action={removeAction}
            onSubmit={(e) => {
              if (!confirm(`Remove ${props.name}? They lose access within 5 minutes.`)) e.preventDefault()
            }}
          >
            <input type="hidden" name="userId" value={props.userId} />
            <button
              type="submit"
              disabled={removePending}
              className="rounded-lg px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-60 dark:hover:bg-red-950"
            >
              Remove
            </button>
          </form>
        )}
        <Notice state={removeState} />
      </td>
    </tr>
  )
}

export function AddMemberForm() {
  const [state, action, pending] = useActionState<TeamFormState, FormData>(addTeamMember, {})
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (state.success) formRef.current?.reset()
  }, [state])

  return (
    <form
      ref={formRef}
      action={action}
      className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900"
    >
      <h2 className="text-lg font-semibold">Add a person / व्यक्ति जोड़ें</h2>
      <Notice state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Name</span>
          <input name="name" required maxLength={100} className={field} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Email (used to sign in)</span>
          <input name="email" type="email" required className={field} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Role</span>
          <select name="role" defaultValue="VIEWER" className={field}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Temporary password (8+ characters)</span>
          <input name="password" type="text" autoComplete="off" minLength={8} required className={field} />
        </label>
      </div>
      <p className="text-xs text-gray-600 dark:text-gray-400">
        Share the email and temporary password with them yourself (e.g. on WhatsApp). They should
        change it after signing in: Settings → Change password.
      </p>
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-60"
      >
        {pending ? 'Adding…' : 'Add person'}
      </button>
    </form>
  )
}
