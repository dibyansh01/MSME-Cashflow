// Plain module, not a server-action file: helpers here must not become callable endpoints.
import { formatINR } from '@/lib/money'
import type { CommitResult, RollbackResult } from '@/lib/services/importService'

export function commitMessage(r: CommitResult): string {
  if (r.ok) {
    const parties = r.newParties ? `, ${r.newParties} new part${r.newParties === 1 ? 'y' : 'ies'}` : ''
    return `Imported ${r.created} bill${r.created === 1 ? '' : 's'} (${formatINR(r.total)})${parties}.`
  }
  switch (r.error) {
    case 'NOT_FOUND':
      return 'Import not found.'
    case 'NOT_PREVIEWED':
      return 'This import was already committed or discarded.'
    case 'NOTHING_TO_IMPORT':
      return 'Nothing left to import: every bill in this file is already in the app.'
    case 'CONFLICT':
      return 'Some of these bills were imported by someone else just now. Upload the file again to see what is left.'
  }
}

export function rollbackMessage(r: RollbackResult): string {
  if (r.ok) return `Undone: ${r.deletedBills} bill${r.deletedBills === 1 ? '' : 's'} and ${r.deletedParties} new part${r.deletedParties === 1 ? 'y' : 'ies'} removed.`
  switch (r.error) {
    case 'NOT_FOUND':
      return 'Import not found.'
    case 'NOT_COMMITTED':
      return 'Only a committed import can be undone.'
    case 'IN_USE':
      return `Can't undo: ${r.detail} already recorded against these bills. Remove those first, or keep the import.`
  }
}
