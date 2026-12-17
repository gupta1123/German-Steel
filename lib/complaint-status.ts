export function cancellationBlock(status: string) {
  switch (status) {
    case 'OPEN':
    case 'IN_PROGRESS':
      return null;
    case 'COMPLETED':
      return 'Completed complaints cannot be cancelled.';
    case 'CANCELLED':
      return 'This complaint is already cancelled.';
    default:
      return 'Cancellation is unavailable for this status.';
  }
}
