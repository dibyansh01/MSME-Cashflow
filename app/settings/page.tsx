import Link from 'next/link'
import { KeyRound, Users } from 'lucide-react'
import { requirePagePermission } from '@/lib/auth/guard'
import { can } from '@/lib/auth/permissions'

/** Settings hub: every role can change their password; the Owner also manages the team. */
export default async function SettingsPage() {
  const { role } = await requirePagePermission('account:password')
  const items = [
    can(role, 'team:manage') && {
      href: '/settings/team',
      icon: Users,
      title: 'Team / टीम',
      text: 'Add people, change their role, remove access.',
    },
    {
      href: '/settings/password',
      icon: KeyRound,
      title: 'Change password / पासवर्ड बदलें',
      text: 'Set a new password for your own sign-in.',
    },
  ].filter(Boolean) as { href: string; icon: typeof Users; title: string; text: string }[]

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Settings</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {items.map(({ href, icon: Icon, title, text }) => (
          <Link
            key={href}
            href={href}
            className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-orange-400 dark:border-gray-800 dark:bg-gray-900"
          >
            <Icon className="mb-3 h-6 w-6 text-orange-500" aria-hidden />
            <div className="font-medium text-gray-900 dark:text-gray-100">{title}</div>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{text}</p>
          </Link>
        ))}
      </div>
    </div>
  )
}
