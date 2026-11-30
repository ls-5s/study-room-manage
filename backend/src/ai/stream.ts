const newline = String.fromCharCode(10);
export async function* sseData(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) {
        buffer += decoder.decode();
        break;
      }
      bytes += part.value.byteLength;
      if (bytes > 1_000_000) throw new Error('模型响应超过长度限制');
      buffer += decoder
        .decode(part.value, { stream: true })
        .split(String.fromCharCode(13))
        .join('');
      let end: number;
      while ((end = buffer.indexOf(newline + newline)) >= 0) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const data = frame
          .split(newline)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join(newline);
        if (data) yield data;
      }
    }
    if (buffer.trim()) throw new Error('模型事件流不完整');
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

// Read only finished statement objects, never expose raw function arguments.
export function completedStatements(input: string, field: string): unknown[] {
  const key = input.indexOf('"' + field + '"');
  if (key < 0) return [];
  const start = input.indexOf('[', key + field.length + 2);
  if (start < 0) return [];
  const output: unknown[] = [];
  let depth = 0;
  let quoted = false;
  let escaped = false;
  let begin = -1;
  for (let index = start + 1; index < input.length; index++) {
    const char = input[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char?.charCodeAt(0) === 92) escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === '{') {
      if (depth++ === 0) begin = index;
    } else if (char === '}') {
      if (--depth === 0 && begin >= 0) {
        try {
          output.push(JSON.parse(input.slice(begin, index + 1)));
        } catch {
          return output;
        }
      }
    } else if (char === ']' && depth === 0) break;
  }
  return output;
}
