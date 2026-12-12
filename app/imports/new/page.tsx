import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth/guard'
import { todayInputValue } from '@/lib/services/receiptReads'
import ImportForm from './ImportForm'

export default async function NewImportPage({ searchParams }: { searchParams: Promise<{ choose?: string }> }) {
  await requirePagePermission('data:import')
  const choose = (await searchParams).choose === '1'
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 md:p-6">
      <div>
        <Link href="/imports" className="text-sm text-gray-500 hover:underline">
          ← Imports
        </Link>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Upload a file / फ़ाइल अपलोड करें</h1>
        <p className="text-sm text-gray-500">
          Nothing is saved until you check the preview and press Import.
          {choose && ' After you press Preview, you can choose which column holds what.'}
        </p>
      </div>
      <ImportForm today={todayInputValue()} choose={choose} />
    </div>
  )
}
