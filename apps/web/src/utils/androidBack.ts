type AndroidBackHandler = () => boolean;

const handlers: AndroidBackHandler[] = [];

/**
 * Registers a LIFO Android hardware/virtual Back button handler for page-level sub-views
 * (e.g., Settings sub-sections, Expense form view, Stock detail view).
 * Return `true` if the back action was consumed.
 */
export function registerBackHandler(handler: AndroidBackHandler): () => void {
  handlers.push(handler);
  return () => {
    const idx = handlers.lastIndexOf(handler);
    if (idx !== -1) {
      handlers.splice(idx, 1);
    }
  };
}

/**
 * Executes registered handlers from most-recent to oldest, stopping at the first
 * handler that consumes the back press.
 */
export function runRegisteredBackHandlers(): boolean {
  for (let i = handlers.length - 1; i >= 0; i -= 1) {
    try {
      if (handlers[i]()) {
        return true;
      }
    } catch {
      // Ignore failing handler and continue unwinding
    }
  }
  return false;
}
