import Link from 'next/link'
import { ShieldAlert } from 'lucide-react'

/** Shown when a signed-in user opens a page their role doesn't allow (lib/auth/guard.ts). */
export default function NoAccessPage() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="max-w-md rounded-xl border border-gray-200 bg-white p-8 text-center shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <ShieldAlert className="mx-auto mb-4 h-10 w-10 text-orange-500" aria-hidden />
        <h1 className="mb-2 text-xl font-semibold text-gray-900 dark:text-gray-100">
          You don&apos;t have access to this page
        </h1>
        <p className="mb-6 text-sm text-gray-600 dark:text-gray-400">
          Your role doesn&apos;t include this section. Ask your company&apos;s owner if you need
          access.
        </p>
        <Link
          href="/"
          className="inline-block rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600"
        >
          Go to my home page
        </Link>
      </div>
    </div>
  )
}
