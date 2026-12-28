// Plain module, not a server-action file: helpers here must not become callable endpoints.
import type { CommitmentKind } from '@/lib/services/cashService'
import type { Frequency } from '@/lib/domain/cashflow/commitments'

export const KIND_LABEL: Record<CommitmentKind, string> = {
  SALARY: 'Salary / वेतन',
  RENT: 'Rent / किराया',
  EMI: 'Loan EMI / किस्त',
  GST: 'GST payment',
  TDS: 'TDS payment',
  OTHER: 'Other',
}

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  ONCE: 'Once',
  WEEKLY: 'Every week',
  MONTHLY: 'Every month',
  QUARTERLY: 'Every 3 months',
  YEARLY: 'Every year',
}

export const COMMITMENT_ERROR: Record<string, string> = {
  ENDS_BEFORE_START: 'The end date can’t be before the first due date.',
  AMOUNT_NOT_POSITIVE: 'Enter an amount more than zero.',
  LABEL_REQUIRED: 'Give it a name, like “Factory rent”.',
  LABEL_TOO_LONG: 'Keep the name under 100 characters.',
  NOT_FOUND: 'This commitment was not found. Reload the page.',
}
