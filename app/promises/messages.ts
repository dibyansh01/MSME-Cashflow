// Plain module, not a server-action file: helpers here must not become callable endpoints.
import type { RecordPromiseResult } from '@/lib/services/promiseService'

/** Plain message for a refused promise. Shared with the follow-up form. */
export function promiseRefusal(r: Exclude<RecordPromiseResult, { ok: true }>): string {
  switch (r.error) {
    case 'NOT_POSITIVE':
      return 'Enter a promised amount greater than zero.'
    case 'MORE_THAN_2_DECIMALS':
      return 'Use at most 2 decimals for the amount.'
    case 'MADE_IN_FUTURE':
      return "The date the promise was made can't be in the future."
    case 'DUE_BEFORE_MADE':
      return "The promised date can't be before the day the promise was made."
    case 'CUSTOMER_NOT_FOUND':
      return 'Customer not found.'
    case 'INVOICE_NOT_THIS_CUSTOMER':
      return "That invoice isn't this customer's. Refresh the page."
    case 'ASSIGNEE_NOT_A_MEMBER':
      return 'Choose someone from your team to follow it up.'
  }
}

