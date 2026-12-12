// Display labels for imports (P3-T4). Plain module.
export const KIND_LABEL = {
  CUSTOMER_OUTSTANDING: 'Customer bills (receivable)',
  VENDOR_OUTSTANDING: 'Vendor bills (payable)',
  PARTY_MASTER: 'Party list',
  BANK_BALANCE_CSV: 'Bank balance',
} as const

export const STATUS_LABEL = {
  PREVIEWED: 'Preview: not saved yet',
  COMMITTED: 'Imported',
  ROLLED_BACK: 'Undone',
  DISCARDED: 'Discarded',
} as const

export const STATUS_BADGE = {
  PREVIEWED: 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-200',
  COMMITTED: 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-200',
  ROLLED_BACK: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  DISCARDED: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
} as const

export const ROW_LABEL = {
  READY: 'Ready / तैयार',
  DUPLICATE: 'Already imported',
  SKIPPED: 'Skipped',
  ERROR: 'To fix / सुधारें',
} as const

export const ROW_BADGE = {
  READY: 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-200',
  DUPLICATE: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  SKIPPED: 'bg-yellow-50 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-200',
  ERROR: 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200',
} as const
