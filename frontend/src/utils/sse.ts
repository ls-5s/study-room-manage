export async function readSse(
  body: ReadableStream<Uint8Array>,
  receive: (event: string, data: unknown) => void,
  signal: AbortSignal,
) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const nl = String.fromCharCode(10)
  let buffer = ''
  const abort = () => {
    void reader.cancel().catch(() => undefined)
  }
  signal.addEventListener('abort', abort, { once: true })
  try {
    signal.throwIfAborted()
    while (true) {
      const part = await reader.read()
      signal.throwIfAborted()
      if (part.done) break
      buffer += decoder.decode(part.value, { stream: true }).split(String.fromCharCode(13)).join('')
      let end: number
      while ((end = buffer.indexOf(nl + nl)) >= 0) {
        const lines = buffer.slice(0, end).split(nl)
        buffer = buffer.slice(end + 2)
        const event =
          lines
            .find((line) => line.startsWith('event:'))
            ?.slice(6)
            .trim() || 'message'
        const data = lines
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join(nl)
        if (data) receive(event, JSON.parse(data) as unknown)
      }
      if (buffer.length > 1_000_000) throw new Error('事件数据超过长度限制')
    }
    if (buffer.trim()) throw new Error('实时连接中断，正在恢复')
  } finally {
    signal.removeEventListener('abort', abort)
    await reader.cancel().catch(() => undefined)
  }
}
