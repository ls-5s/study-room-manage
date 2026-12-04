/** Pure guard shared by direct selection and AI deep links. */
export function reservationSelectionIssue(
  date: string,
  slot: { status: string; startTime: string } | null | undefined,
  seat: { status: string } | null | undefined,
  now = new Date(),
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '预约日期无效，请重新选择'
  const calendar = new Date(`${date}T00:00:00Z`)
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== date)
    return '预约日期无效，请重新选择'
  if (!slot || slot.status !== 'active') return '所选时段已失效，请重新选择'
  const start = new Date(`${date}T${slot.startTime.slice(0, 5)}:00+08:00`).getTime()
  if (!Number.isFinite(start)) return '预约日期或时段无效，请重新选择'
  if (start <= now.getTime()) return '所选时段已经开始，请重新选择'
  if (!seat) return '所选座位已失效，请重新选择'
  if (seat.status !== 'available') return '所选座位当前不可预约，请刷新或选择其他座位'
  return ''
}
