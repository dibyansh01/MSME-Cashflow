import { requirePagePermission } from '@/lib/auth/guard'
import PasswordForm from './PasswordForm'

export default async function ChangePasswordPage() {
  const auth = await requirePagePermission('account:password')
  const mustChange = auth.session.user.mustChangePassword === true
  return (
    <div className="mx-auto max-w-md space-y-4 p-4 md:p-6">
      <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
        Change password / पासवर्ड बदलें
      </h1>
      {mustChange && (
        <p role="status" className="rounded border border-orange-300 bg-orange-50 p-3 text-sm text-orange-900 dark:border-orange-700 dark:bg-orange-950 dark:text-orange-100">
          You signed in with a temporary password. Choose your own password to continue. Enter the
          temporary password as the current password. / आगे बढ़ने के लिए अपना पासवर्ड चुनें।
        </p>
      )}
      <PasswordForm />
    </div>
  )
}
