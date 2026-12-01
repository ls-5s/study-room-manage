import type { AiFact, AiQuery } from '../../types/ai'

export const aiDomainLabels: Record<string, string> = {
  users: '用户',
  rooms: '自习室',
  seats: '座位',
  slots: '时段',
  availability: '可用座位',
  reservations: '预约',
  violations: '违约',
  feedback: '反馈',
  statistics: '运营统计',
  system: '系统状态',
  settings: '系统设置',
  audit: '用户审计',
}
const fieldLabels: Record<string, string> = {
  id: '记录 ID',
  userId: '用户 ID',
  userLabel: '姓名',
  accountStatus: '账号状态',
  restrictionActive: '预约限制中',
  roomId: '自习室 ID',
  seatId: '座位 ID',
  slotId: '时段 ID',
  reservationId: '预约 ID',
  operatorId: '操作人 ID',
  groupKey: '分组',
  groupLabel: '分组名称',
  date: '日期',
  day: '日期',
  room: '自习室',
  slot: '时段',
  user: '用户',
  seat: '座位',
  dateFrom: '开始日期',
  dateTo: '结束日期',
  keyword: '关键词',
  status: '状态',
  role: '角色',
  type: '类型',
  checkInState: '签到状态',
  mode: '查询方式',
  domain: '查询模块',
  count: '数量',
  name: '名称',
  roomName: '自习室名称',
  distinctUsers: '去重用户数',
  distinctRooms: '覆盖自习室数',
  groupCount: '分组数',
  previewRows: '预览行数',
  rank: '排名',
  availableCount: '正常座位数',
  bookableCount: '可预约座位数',
  reservedCount: '预约占用座位数',
  maintenanceCount: '维修座位数',
  disabledCount: '停用座位数',
  total: '匹配总数',
  totalCount: '总数',
  reservationCount: '预约场次',
  checkedInCount: '已签到场次',
  settledReservationCount: '已结算预约场次',
  cancelledCount: '取消场次',
  outageCancelledCount: '故障取消场次',
  noShowCount: '失约场次',
  completedCount: '完成场次',
  pendingCount: '待处理工单数',
  processingCount: '处理中工单数',
  resolvedCount: '已解决工单数',
  rejectedCount: '已驳回工单数',
  resolvedRate: '反馈解决率',
  description: '问题描述',
  result: '处理结果',
  signInRate: '签到率',
  noShowRate: '失约率',
  utilizationRate: '座位利用率',
  availabilityRate: '可预约座位占比',
  usedSeatMinutes: '已使用座位分钟数',
  availableSeatMinutes: '可用座位分钟数',
  hasSettledData: '有已结算数据',
  hasUtilizationData: '有容量数据',
  previous: '上一期数值',
  delta: '较上一期差额',
  percentagePoints: '较上一期变化（百分点）',
  percentageChange: '较上一期变化率',
  previousDateFrom: '上一期开始日期',
  previousDateTo: '上一期结束日期',
  availableDates: '可用日期',
  missingDates: '缺失快照日期',
  pendingDates: '待结算日期',
  createdAt: '创建时间',
  updatedAt: '更新时间',
  occurredAt: '发生时间',
  processedAt: '处理时间',
  closedAt: '关闭时间',
  startAt: '开始时间',
  endAt: '结束时间',
  startTime: '开始时间',
  endTime: '结束时间',
  bookableFrom: '开始可预约日期',
  restrictionUntil: '限制截止时间',
  violationCount: '违约次数',
  seatNo: '座位编号',
  row: '行号',
  column: '列号',
  gridRows: '座位行数',
  gridColumns: '座位列数',
  action: '操作',
  before: '变更前',
  after: '变更后',
  reason: '原因',
}
export function aiFieldLabel(key: string, label = key): string {
  return (
    fieldLabels[key] ??
    (label !== key ? label : key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' '))
  )
}
const valueLabels: Record<string, string> = {
  active: '正常',
  inactive: '停用',
  disabled: '已禁用',
  suspended: '已停用',
  student: '学生',
  admin: '管理员',
  super_admin: '超级管理员',
  open: '开放',
  closed: '关闭',
  maintenance: '维护中',
  available: '可用',
  reserved: '已预约',
  checked_in: '已签到',
  not_checked_in: '未签到',
  completed: '已完成',
  cancelled: '已取消',
  no_show: '失约',
  processing: '处理中',
  resolved: '已解决',
  rejected: '已驳回',
  revoked: '已撤销',
  valid: '有效',
  room: '自习室',
  seat: '座位',
  slot: '时段',
  day: '日期',
  user: '用户',
  equipment: '设备问题',
  occupied_seat: '占座问题',
  environment: '环境问题',
  suggestion: '建议',
  other: '其他',
}
function readableValue(key: string, value: unknown, domain?: string): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value) &&
    Number.isFinite(Date.parse(value))
  )
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(value))
  if (
    typeof value === 'string' &&
    ['status', 'accountStatus', 'role', 'type', 'checkInState', 'groupKey'].includes(key)
  ) {
    if (value === 'active' && domain === 'violations' && key !== 'accountStatus') return '有效'
    if (value === 'pending') return domain === 'reservations' ? '待签到' : '待处理'
    return valueLabels[value] ?? value
  }
  return String(value)
}
export function isAiRate(key?: string): boolean {
  return Boolean(key && /Rate$/.test(key))
}
function number(value: number): string {
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value)
}
export function formatAiCell(
  key: string,
  value: unknown,
  metric?: string,
  domain?: string,
): string {
  if (
    value === null ||
    value === undefined ||
    (typeof value === 'number' && !Number.isFinite(value))
  )
    return '暂无数据'
  if (typeof value === 'number') {
    if (isAiRate(key) || (key === 'previous' && isAiRate(metric))) return `${number(value * 100)}%`
    if (key === 'percentagePoints' || (key === 'delta' && isAiRate(metric)))
      return `${number(key === 'delta' ? value * 100 : value)} 个百分点`
    if (key === 'percentageChange') return `${number(value)}%`
    return number(value)
  }
  return readableValue(key, value, domain)
}
export function formatAiFact(fact: AiFact, metric?: string): string {
  if (fact.value === null || (typeof fact.value === 'number' && !Number.isFinite(fact.value)))
    return '暂无数据'
  if (typeof fact.value === 'number') {
    if (fact.unit === 'ratio')
      return `${number(fact.value * 100)}${/(?:^|_)delta$/.test(fact.key) ? ' 个百分点' : '%'}`
    if (fact.unit === 'percent' || fact.unit === '%') return `${number(fact.value)}%`
    if (fact.unit === 'percentagePoints') return `${number(fact.value)} 个百分点`
  }
  const formatted = formatAiCell(fact.key, fact.value, metric)
  return fact.unit && !['ratio', 'percent', '%', 'percentagePoints'].includes(fact.unit)
    ? `${formatted} ${fact.unit}`
    : formatted
}
export function describeAiQuery(query: AiQuery): { label: string; value: string }[] {
  const conditions = [
    { label: '查询模块', value: aiDomainLabels[query.domain] ?? query.domain },
    { label: '查询方式', value: query.mode === 'aggregate' ? '汇总统计' : '明细列表' },
    ...Object.entries(query.filters)
      .filter(([, value]) => value !== undefined && value !== '')
      .map(([key, value]) => ({
        label: aiFieldLabel(key),
        value: readableValue(key, value, query.domain),
      })),
  ]
  if (!query.filters.dateFrom && !query.filters.dateTo)
    conditions.push({ label: '日期范围', value: '未限定日期（以证据截止时间为准）' })
  if (query.groupBy) conditions.push({ label: '分组方式', value: aiFieldLabel(query.groupBy) })
  if (query.metric) conditions.push({ label: '统计指标', value: aiFieldLabel(query.metric) })
  if (query.order)
    conditions.push({ label: '排序', value: query.order === 'asc' ? '升序' : '降序' })
  if (query.limit !== undefined) conditions.push({ label: '查询上限', value: `${query.limit} 条` })
  if (query.comparePrevious) conditions.push({ label: '比较方式', value: '与上一期比较' })
  if (query.inheritContext) conditions.push({ label: '会话条件', value: '沿用上一轮查询条件' })
  if (query.usePreviousUsers)
    conditions.push({ label: '用户范围', value: '沿用上一批用户的完整筛选条件' })
  return conditions
}
