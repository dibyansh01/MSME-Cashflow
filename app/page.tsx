import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/authOptions'
import { homePathFor } from '@/lib/auth/permissions'
import { CHANGE_PASSWORD_PATH } from '@/lib/auth/guard'

/** Sends each signed-in user to the first page their role may open. */
export default async function Home() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.organizationId) redirect('/login')
  // P1-T7c: a temporary password only opens Change password.
  if (session.user.mustChangePassword) redirect(CHANGE_PASSWORD_PATH)
  redirect(homePathFor(session.user.role))
}
