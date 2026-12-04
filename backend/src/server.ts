import { createApp } from './app.js';
import { ConfigurationError, loadRuntimeConfig } from './config/env.js';
import { createDatabase } from './config/database.js';
import { createLogger } from './lib/logger.js';
import type { ServerJob } from './types/jobs.js';

let logger = createLogger();
// Longest time to wait for in-flight requests and the database pool to settle on shutdown.
const SHUTDOWN_TIMEOUT_MS = 9_000;

try {
  const config = loadRuntimeConfig();
  logger = createLogger({ level: config.logLevel });
  const database = createDatabase(config.database);
  const app = createApp({
    database,
    auth: config.auth,
    corsOrigins: config.corsOrigins,
    logger,
    nodeEnv: config.nodeEnv,
    trustProxy: config.trustProxy,
    jobsEnabled: config.jobsEnabled,
    ai: config.ai,
  });

  const server = app.listen(config.port, config.host);
  const jobs = config.jobsEnabled ? ((app.locals.jobs as ServerJob[] | undefined) ?? []) : [];
  let stopping = false;

  async function close(exitCode: number) {
    if (stopping) return;
    stopping = true;
    logger.info('server.stopping');

    const forcedExit = setTimeout(() => {
      logger.error('server.shutdown_timeout');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS + 1_000);
    forcedExit.unref();

    try {
      const jobResults = await Promise.allSettled([
        ...jobs.map((job) => job.stop()),
        app.locals.aiOperations.stop(),
        app.locals.studentAi.stop(),
      ]);
      const failedJobs = jobResults.filter((result) => result.status === 'rejected').length;
      if (failedJobs > 0) {
        logger.warn('server.jobs_stop_failed', { failedJobs });
      }
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections();
      });
      await database.close();
      clearTimeout(forcedExit);
      process.exitCode = exitCode;
    } catch {
      logger.error('server.shutdown_failed');
      server.closeAllConnections();
      process.exit(1);
    }
  }

  server.once('listening', () => {
    logger.info('server.started', { host: config.host, port: config.port });
    for (const job of jobs) job.start();
    app.locals.aiOperations.start();
    app.locals.studentAi.start();
    // Listening errors are handled above; a later error should go to the default handler
    // instead of silently shutting the server down.
    server.off('error', onListenError);
  });

  function onListenError(error: NodeJS.ErrnoException) {
    logger.error(error.code === 'EADDRINUSE' ? 'server.port_in_use' : 'server.listen_failed', {
      port: config.port,
    });
    void close(1);
  }

  server.once('error', onListenError);

  process.once('SIGINT', () => void close(0));
  process.once('SIGTERM', () => void close(0));
} catch (error) {
  if (error instanceof ConfigurationError) {
    // ConfigurationError only contains the variable name, never its value.
    logger.error('server.configuration_invalid', { message: error.message });
  } else {
    logger.error('server.startup_failed');
  }
  process.exitCode = 1;
}
