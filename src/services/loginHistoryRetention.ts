import prisma from '../lib/prisma';

export const LOGIN_HISTORY_RETENTION_DAYS = 30;
export const LOGIN_HISTORY_RETENTION_MS = LOGIN_HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
export const LOGIN_HISTORY_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

export function loginHistoryRetentionCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - LOGIN_HISTORY_RETENTION_MS);
}

/** Remove only login-event rows strictly older than the rolling 30-day cutoff. */
export async function cleanupExpiredLoginHistory(now: Date = new Date()): Promise<number> {
  const cutoff = loginHistoryRetentionCutoff(now);
  const result = await prisma.loginEvent.deleteMany({
    where: { loggedInAt: { lt: cutoff } },
  });
  return result.count;
}

type RetentionSchedulerOptions = {
  cleanup?: () => Promise<number>;
  setIntervalFn?: (callback: () => void, delay: number) => ReturnType<typeof setInterval>;
  logger?: Pick<Console, 'error' | 'info'>;
};

/** Run once immediately, then every 24h; failures are logged and never escape. */
export function startLoginHistoryRetention(options: RetentionSchedulerOptions = {}): () => void {
  const cleanup = options.cleanup ?? cleanupExpiredLoginHistory;
  const schedule = options.setIntervalFn ?? setInterval;
  const logger = options.logger ?? console;
  let running = false;

  const run = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      const deleted = await cleanup();
      logger.info(`Admin login-history retention removed ${deleted} expired event(s)`);
    } catch (error) {
      logger.error('Admin login-history retention cleanup failed', error);
    } finally {
      running = false;
    }
  };

  void run();
  const timer = schedule(() => { void run(); }, LOGIN_HISTORY_CLEANUP_INTERVAL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
