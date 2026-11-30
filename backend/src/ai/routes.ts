import { Router, type Request, type RequestHandler } from 'express';
import { HttpError } from '../middleware/errors.js';
import { success } from '../types/api.js';
import type { AiOperationsService } from './service.js';
import type { AiStore } from './store.js';
import type { AiEvidence } from './contracts.js';

const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
function id(value: unknown): string {
  if (typeof value !== 'string' || !uuidPattern.test(value))
    throw new HttpError(400, 'BAD_REQUEST', '标识格式不正确');
  return value;
}
function text(value: unknown, maximum: number, optional = false): string {
  if (
    optional &&
    (value === undefined || (typeof value === 'string' && value.length <= maximum && !value.trim()))
  )
    return '';
  if (typeof value !== 'string' || !value.trim() || value.length > maximum)
    throw new HttpError(422, 'VALIDATION_ERROR', '文本缺失或超过长度限制');
  return value.trim();
}
function pagination(request: Request) {
  const number = (value: unknown, fallback: number, maximum: number) => {
    if (value === undefined) return fallback;
    if (
      typeof value !== 'string' ||
      !/^\d+$/.test(value) ||
      Number(value) < 1 ||
      Number(value) > maximum
    )
      throw new HttpError(400, 'BAD_REQUEST', '分页参数无效');
    return Number(value);
  };
  return {
    page: number(request.query.page, 1, 100_000),
    pageSize: number(request.query.pageSize, 20, 100),
  };
}
export function publicEvidence(item: AiEvidence): AiEvidence {
  return { ...item, rows: item.rows.slice(0, 20) };
}

export function createAiRouter(options: {
  service: AiOperationsService;
  store: AiStore;
  authenticate: RequestHandler;
  requireAdmin: RequestHandler;
  authorize: (token: string) => Promise<void>;
}) {
  const router = Router();
  const { service, store } = options;
  router.use('/admin/ai', options.authenticate, options.requireAdmin);
  const route =
    (handler: (request: Request) => Promise<unknown> | unknown): RequestHandler =>
    async (request, response) => {
      try {
        response.json(success(await handler(request), '操作成功'));
      } catch (error) {
        if (error instanceof HttpError && error.statusCode === 429)
          response.set('Retry-After', '60');
        throw error;
      }
    };
  const owner = (request: Request) => request.auth!.user.id;
  router.get(
    '/admin/ai/status',
    route(() => service.status()),
  );
  router.post(
    '/admin/ai/conversations',
    route((request) => store.createConversation(owner(request))),
  );
  router.get(
    '/admin/ai/conversations',
    route((request) => {
      const { page, pageSize } = pagination(request);
      return store.conversations(
        owner(request),
        page,
        pageSize,
        text(request.query.search, 120, true),
      );
    }),
  );
  router.get(
    '/admin/ai/conversations/:id',
    route((request) => store.conversation(owner(request), id(request.params.id))),
  );
  router.get(
    '/admin/ai/conversations/:id/messages',
    route((request) => {
      const { page, pageSize } = pagination(request);
      return store.messages(owner(request), id(request.params.id), page, pageSize);
    }),
  );
  router.post(
    '/admin/ai/conversations/:id/messages',
    route(async (request) => {
      const body = request.body as Record<string, unknown> | undefined;
      const token = request.header('authorization')!.slice('Bearer '.length);
      return service.submit(
        owner(request),
        id(request.params.id),
        text(body?.content, 2000),
        id(body?.requestId),
        () => options.authorize(token),
      );
    }),
  );
  router.get(
    '/admin/ai/tasks/:id',
    route(async (request) => {
      const task = await store.task(owner(request), id(request.params.id));
      return {
        ...task,
        result: { ...task.result, evidence: task.result.evidence.map(publicEvidence) },
      };
    }),
  );
  router.get('/admin/ai/tasks/:id/events', async (request, response) => {
    const taskId = id(request.params.id);
    const userId = owner(request);
    const token = request.header('authorization')!.slice('Bearer '.length);
    // Check ownership before committing the streaming response headers.
    await store.task(userId, taskId);
    response.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    response.flushHeaders();
    const nl = String.fromCharCode(10);
    let closed = false;
    let sending = false;
    let dirty = false;
    let unsubscribe = () => {};
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      clearTimeout(lifetime);
      unsubscribe();
      response.end();
    };
    const send = (event: string, data: unknown) => {
      if (closed) return;
      // write(false) still accepts the frame. Ending here used to truncate the
      // terminal task/done frames whenever a report exceeded the socket buffer.
      if (response.destroyed || response.writableLength > 2_000_000) {
        close();
        return;
      }
      response.write('event: ' + event + nl + 'data: ' + JSON.stringify(data) + nl + nl);
    };
    const update = async () => {
      if (closed) return;
      if (sending) {
        dirty = true;
        return;
      }
      sending = true;
      try {
        do {
          dirty = false;
          await options.authorize(token);
          const task = await store.task(userId, taskId);
          if (closed) return;
          if (task.state === 'completed' && task.reportId) {
            const report = await store.report(userId, task.reportId);
            send('report', { ...report, evidence: report.evidence.map(publicEvidence) });
          }
          send('task', {
            ...task,
            result: { ...task.result, evidence: task.result.evidence.map(publicEvidence) },
          });
          if (task.state !== 'queued' && task.state !== 'running') {
            send('done', { taskId });
            close();
            return;
          }
        } while (dirty && !closed);
      } catch (error) {
        send('stream_error', {
          message: error instanceof HttpError ? error.message : '连接已中断，请重新连接',
          retryable: !(error instanceof HttpError && [401, 403, 404].includes(error.statusCode)),
        });
        close();
      } finally {
        sending = false;
      }
    };
    unsubscribe = service.subscribe(taskId, (draft) => {
      if (draft !== undefined) send('draft', { text: draft });
      else void update();
    });
    response.on('close', close);
    const heartbeat = setInterval(() => {
      send('ping', {});
      void update();
    }, 15_000);
    heartbeat.unref();
    const lifetime = setTimeout(close, 110_000);
    lifetime.unref();
    send('draft', { text: service.draft(taskId) });
    await update();
  });
  router.post(
    '/admin/ai/tasks/:id/cancel',
    route((request) => service.cancel(owner(request), id(request.params.id))),
  );
  router.get(
    '/admin/ai/reports/:id',
    route(async (request) => {
      const report = await store.report(owner(request), id(request.params.id));
      return { ...report, evidence: report.evidence.map(publicEvidence) };
    }),
  );
  router.get(
    '/admin/ai/reports/:id/evidence/:evidenceId',
    route(async (request) => {
      const report = await store.report(owner(request), id(request.params.id));
      const item = report.evidence.find((item) => item.id === request.params.evidenceId);
      if (!item) throw new HttpError(404, 'NOT_FOUND', '证据不存在');
      const { page, pageSize } = pagination(request);
      return {
        ...item,
        rows: item.rows.slice((page - 1) * pageSize, page * pageSize),
        total: item.rows.length,
        matchedTotal: item.total,
        page,
        pageSize,
      };
    }),
  );
  router.delete(
    '/admin/ai/conversations/:id',
    route(async (request) => {
      await store.deleteConversation(owner(request), id(request.params.id));
      return { deleted: true };
    }),
  );
  router.delete(
    '/admin/ai/reports/:id',
    route(async (request) => {
      await store.deleteReport(owner(request), id(request.params.id));
      return { deleted: true };
    }),
  );
  return router;
}
