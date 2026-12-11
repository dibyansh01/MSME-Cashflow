'use client'

import { useActionState, useEffect, useRef } from 'react'
import { signOut } from 'next-auth/react'
import { changePassword, type PasswordFormState } from './actions'

const input =
  'w-full rounded-lg border border-gray-300 bg-white p-2 text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100'

export default function PasswordForm() {
  const [state, action, pending] = useActionState<PasswordFormState, FormData>(changePassword, {})
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!state.success) return
    formRef.current?.reset()
    // A password change ends every session, this one included (P1-T7c): sign in again.
    const t = setTimeout(() => signOut({ callbackUrl: '/login?changed=1' }), 1500)
    return () => clearTimeout(t)
  }, [state])

  return (
    <form
      ref={formRef}
      action={action}
      className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900"
    >
      {state.error && (
        <p role="alert" className="rounded border border-yellow-300 bg-yellow-50 p-2 text-sm text-yellow-800">
          ⚠ {state.error}
        </p>
      )}
      {state.success && (
        <p className="rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">
          ✅ Password changed. Signing you out: sign in again with the new password.
        </p>
      )}
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Current password</span>
        <input name="current" type="password" autoComplete="current-password" required className={input} />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">New password (at least 8 characters)</span>
        <input name="next" type="password" autoComplete="new-password" minLength={8} required className={input} />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">New password again</span>
        <input name="confirm" type="password" autoComplete="new-password" required className={input} />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-60"
      >
        {pending ? 'Saving…' : 'Change password'}
      </button>
    </form>
  )
}
