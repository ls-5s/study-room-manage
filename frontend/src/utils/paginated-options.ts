/** Load every page before exposing options, so a failed later page cannot look complete. */
export async function loadPaginatedOptions<T extends { id: string }>(
  fetchPage: (page: number, pageSize: number) => Promise<{ items: T[]; total: number }>,
): Promise<T[]> {
  const pageSize = 100
  const options = new Map<string, T>()
  for (let page = 1; ; page += 1) {
    const result = await fetchPage(page, pageSize)
    for (const item of result.items) options.set(item.id, item)
    if (result.items.length === 0 || page * pageSize >= result.total) break
  }
  return [...options.values()]
}
