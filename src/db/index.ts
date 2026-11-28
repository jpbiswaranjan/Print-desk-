import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const TRANSIENT_PG_CODES = new Set([
  '57P01', // admin_shutdown (terminating connection due to administrator command)
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08000', // connection_exception
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08003', // connection_does_not_exist
  '08006', // connection_failure
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
]);

export function isTransientPgError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { code?: unknown; message?: unknown; cause?: unknown };
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const message = typeof candidate.message === 'string' ? candidate.message : '';

  if (code && TRANSIENT_PG_CODES.has(code)) {
    return true;
  }

  if (
    message.includes('terminating connection due to administrator command') ||
    message.includes('Connection terminated unexpectedly') ||
    message.includes('Client has encountered a connection error') ||
    message.includes('ECONNRESET')
  ) {
    return true;
  }

  if (candidate.cause && candidate.cause !== err) {
    return isTransientPgError(candidate.cause);
  }

  return false;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const nextPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 15000,
      allowExitOnIdle: true,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });

    // Cloud SQL scale-to-zero and managed maintenance periodically recycle idle
    // PostgreSQL connections (e.g. code 57P01). pg.Pool automatically evicts the
    // closed idle client and creates a new connection on the next query.
    nextPool.on('error', (err) => {
      if (isTransientPgError(err)) {
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      console.warn('Idle SQL pool client recycled after error:', message);
    });

    // Automatically retry promise-based pool.query calls once if a stale idle
    // connection was recycled by PostgreSQL just as the query started.
    const originalQuery = nextPool.query.bind(nextPool) as (...args: unknown[]) => unknown;
    nextPool.query = ((...args: unknown[]) => {
      const hasCallback = typeof args[args.length - 1] === 'function';
      if (hasCallback) {
        return originalQuery(...args);
      }

      const result = originalQuery(...args);
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        return (result as Promise<unknown>).catch(async (err: unknown) => {
          if (!isTransientPgError(err)) {
            throw err;
          }
          await new Promise((resolve) => setTimeout(resolve, 200));
          return originalQuery(...args);
        });
      }
      return result;
    }) as Pool['query'];

    global._postgresPool = nextPool;
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });
