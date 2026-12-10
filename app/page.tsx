import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/authOptions'
import { homePathFor } from '@/lib/auth/permissions'

/** Sends each signed-in user to the first page their role may open. */
export default async function Home() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.organizationId) redirect('/login')
  redirect(homePathFor(session.user.role))
}
