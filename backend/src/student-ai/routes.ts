import { Router, type Request, type RequestHandler } from 'express';
import { requireRole } from '../middleware/authorize.js';
import { HttpError } from '../middleware/errors.js';
import { success } from '../types/api.js';
import type { StudentStore } from './contracts.js';
import type { StudentAiService } from './service.js';

const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
function id(value: unknown): string {
  if (typeof value !== 'string' || !uuidPattern.test(value))
    throw new HttpError(400, 'BAD_REQUEST', '标识格式不正确');
  return value;
}
function pagination(request: Request) {
  const number = (value: unknown, fallback: number, max: number) => {
    if (value === undefined) return fallback;
    if (
      typeof value !== 'string' ||
      !/^\d+$/.test(value) ||
      Number(value) < 1 ||
      Number(value) > max
    )
      throw new HttpError(400, 'BAD_REQUEST', '分页参数无效');
    return Number(value);
  };
  return {
    page: number(request.query.page, 1, 100_000),
    pageSize: number(request.query.pageSize, 20, 100),
  };
}
export function createStudentAiRouter(options: {
  store: StudentStore;
  service: StudentAiService;
  authenticate: RequestHandler;
  authorize: (token: string, owner: string) => Promise<void>;
}) {
  const router = Router();
  const root = '/student/ai';
  router.use(root, options.authenticate, requireRole('student'));
  const owner = (request: Request) => request.auth!.user.id;
  const authorize = (request: Request) => () =>
    options.authorize(
      request.header('authorization')?.slice('Bearer '.length) ?? '',
      owner(request),
    );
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
  router.get(
    root + '/status',
    route(() => options.service.status()),
  );
  router.get(
    root + '/rules',
    route((request) =>
      options.service.queries.execute(
        owner(request),
        { intent: 'rules' },
        {},
        new AbortController().signal,
      ),
    ),
  );
  router.post(
    root + '/conversations',
    route((request) => options.store.createConversation(owner(request))),
  );
  router.get(
    root + '/conversations',
    route((request) => {
      const { page, pageSize } = pagination(request);
      return options.store.conversations(owner(request), page, pageSize);
    }),
  );
  router.get(
    root + '/conversations/:id',
    route((request) => options.store.conversation(owner(request), id(request.params.id))),
  );
  router.get(
    root + '/conversations/:id/messages',
    route((request) => {
      const { page, pageSize } = pagination(request);
      return options.store.messages(owner(request), id(request.params.id), page, pageSize);
    }),
  );
  router.post(
    root + '/conversations/:id/messages',
    route((request) => {
      const body = request.body as Record<string, unknown> | undefined;
      if (
        !body ||
        typeof body !== 'object' ||
        Array.isArray(body) ||
        Object.keys(body).some((key) => !['content', 'requestId', 'choiceId'].includes(key))
      )
        throw new HttpError(422, 'VALIDATION_ERROR', '消息参数无效');
      if (typeof body.content !== 'string' || !body.content.trim() || body.content.length > 2000)
        throw new HttpError(422, 'VALIDATION_ERROR', '请输入不超过 2000 字的问题');
      if (
        body.choiceId !== undefined &&
        (typeof body.choiceId !== 'string' || !body.choiceId || body.choiceId.length > 160)
      )
        throw new HttpError(422, 'VALIDATION_ERROR', '选项格式不正确');
      return options.service.submit(
        owner(request),
        id(request.params.id),
        body.content,
        id(body.requestId),
        authorize(request),
        body.choiceId as string | undefined,
      );
    }),
  );
  router.get(
    root + '/tasks/:id',
    route((request) => options.store.task(owner(request), id(request.params.id))),
  );
  router.post(
    root + '/tasks/:id/cancel',
    route((request) => options.service.cancel(owner(request), id(request.params.id))),
  );
  router.delete(
    root + '/conversations/:id',
    route(async (request) => {
      await options.store.deleteConversation(owner(request), id(request.params.id));
      return { deleted: true };
    }),
  );
  router.get(root + '/tasks/:id/events', async (request, response) => {
    const taskId = id(request.params.id);
    const userId = owner(request);
    const reauthorize = authorize(request);
    await options.store.task(userId, taskId);
    await reauthorize();
    response.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    response.flushHeaders();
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
      if (response.destroyed || response.writableLength > 2_000_000) {
        close();
        return;
      }
      response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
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
          await reauthorize();
          const task = await options.store.task(userId, taskId);
          if (closed) return;
          send('task', task);
          if (!['queued', 'running'].includes(task.state)) {
            send('done', { taskId });
            close();
            return;
          }
        } while (dirty && !closed);
      } catch (error) {
        send('stream_error', {
          message: error instanceof HttpError ? error.message : '连接中断，请重试读取结果',
          retryable: !(error instanceof HttpError && [401, 403, 404].includes(error.statusCode)),
        });
        close();
      } finally {
        sending = false;
      }
    };
    const heartbeat = setInterval(() => {
      send('ping', {});
      void update();
    }, 15_000);
    heartbeat.unref();
    const lifetime = setTimeout(close, 110_000);
    lifetime.unref();
    unsubscribe = options.service.subscribe(taskId, () => {
      void update();
    });
    response.on('close', close);
    await update();
  });
  return router;
}
