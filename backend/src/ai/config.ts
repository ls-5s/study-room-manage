import { ConfigurationError } from '../config/env.js';

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  perMinute: number;
  maxActiveTasks: number;
}

export function readAiConfig(env: NodeJS.ProcessEnv): AiConfig {
  const baseUrl = (env.AI_BASE_URL?.trim() || 'https://api.deepseek.com').replace(/\/+$/, '');
  try {
    const url = new URL(baseUrl);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
  } catch { throw new ConfigurationError('AI_BASE_URL'); }
  const number = (key: string, fallback: number) => {
    const raw = env[key]?.trim();
    if (!raw) return fallback;
    if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 100) throw new ConfigurationError(key);
    return Number(raw);
  };
  return { baseUrl, apiKey: env.AI_API_KEY?.trim() || '', model: env.AI_MODEL?.trim() || 'deepseek-flash',
    perMinute: number('AI_REQUESTS_PER_MINUTE', 5), maxActiveTasks: number('AI_MAX_ACTIVE_TASKS', 3) };
}
