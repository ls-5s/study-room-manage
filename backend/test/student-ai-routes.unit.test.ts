import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createStudentAiRouter } from '../src/student-ai/routes.js';
import type { StudentAiService } from '../src/student-ai/service.js';
import type { StudentStore } from '../src/student-ai/contracts.js';
import { HttpError, errorHandler } from '../src/middleware/errors.js';
import { createLogger } from '../src/lib/logger.js';

test('student routes reject admin access, cross-owner tasks and forged tool input before SSE headers', async () => {
  const id = randomUUID();
  const store = {
    task: async (owner: string) => {
      if (owner !== '1') throw new HttpError(404, 'NOT_FOUND', '任务不存在');
      return { id, state: 'completed', result: { answer: '本人结果' } };
    },
  } as unknown as StudentStore;
  const service = {
    status: () => ({ enabled: false }),
    subscribe: () => () => {},
    queries: { execute: async (owner: string) => ({ answer: '规则', owner }) },
  } as unknown as StudentAiService;
  const app = express();
  app.use(express.json());
  app.use(
    createStudentAiRouter({
      store,
      service,
      authenticate: (request, _response, next) => {
        if (!request.header('authorization'))
          return next(new HttpError(401, 'UNAUTHORIZED', '请登录'));
        request.auth = {
          sessionId: 's',
          user: {
            id: request.header('x-owner') ?? '1',
            role: request.header('x-role') === 'admin' ? 'admin' : 'student',
            username: 'unit',
            displayName: 'unit',
            status: 'active',
          },
        };
        next();
      },
      authorize: async () => {},
    }),
  );
  app.use(errorHandler(createLogger({ sink: () => {} })));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const root = `http://127.0.0.1:${address.port}/student/ai`;
  const headers = { authorization: 'Bearer test' };
  try {
    assert.equal((await fetch(root + '/status')).status, 401);
    assert.equal(
      (await fetch(root + '/status', { headers: { ...headers, 'x-role': 'admin' } })).status,
      403,
    );
    assert.equal((await fetch(root + '/rules', { headers })).status, 200);
    const forbidden = await fetch(`${root}/tasks/${id}/events`, {
      headers: { ...headers, 'x-owner': '2' },
    });
    assert.equal(forbidden.status, 404);
    assert.ok(!forbidden.headers.get('content-type')?.includes('event-stream'));
    const done = await fetch(`${root}/tasks/${id}/events`, { headers });
    const stream = await done.text();
    assert.match(stream, /event: task/);
    assert.match(stream, /本人结果/);
    assert.match(stream, /event: done/);
    const forged = await fetch(`${root}/conversations/${id}/messages`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: '查询',
        requestId: randomUUID(),
        userId: '2',
        query: { domain: 'users' },
      }),
    });
    assert.equal(forged.status, 422);
    assert.equal((await fetch(root + '/conversations?pageSize=1000', { headers })).status, 400);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
});
