import { requirePagePermission } from '@/lib/auth/guard'
import PasswordForm from './PasswordForm'

export default async function ChangePasswordPage() {
  await requirePagePermission('account:password')
  return (
    <div className="mx-auto max-w-md space-y-4 p-4 md:p-6">
      <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
        Change password / पासवर्ड बदलें
      </h1>
      <PasswordForm />
    </div>
  )
}
