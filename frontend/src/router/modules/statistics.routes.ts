import type { RouteRecordRaw } from 'vue-router'

export const statisticsRoutes: RouteRecordRaw[] = [
  {
    path: 'admin/ai-operations',
    name: 'admin-ai-operations',
    component: () => import('../../views/ai/AiOperationsView.vue'),
    meta: {
      title: 'AI 运营分析',
      description: '用自然语言查询运营数据，查看分析报告与证据。',
      access: 'admin',
      requiresAuth: true,
      requiresAdmin: true,
      navGroup: 'admin',
      navLabel: 'AI 运营分析',
    },
  },
  {
    path: 'admin/dashboard',
    name: 'admin-dashboard',
    component: () => import('../../views/statistics/DashboardView.vue'),
    meta: {
      title: '管理仪表盘',
      description: '汇总今日预约、签到、失约和座位利用情况。',
      access: 'admin',
      requiresAuth: true,
      requiresAdmin: true,
      navGroup: 'admin',
      navLabel: '管理仪表盘',
    },
  },
  {
    path: 'admin/reports',
    name: 'admin-reports',
    component: () => import('../../views/statistics/ReportsView.vue'),
    meta: {
      title: '统计报表',
      description: '按日期、自习室和时段分析趋势，并导出筛选后的报表。',
      access: 'admin',
      requiresAuth: true,
      requiresAdmin: true,
      navGroup: 'admin',
      navLabel: '统计报表',
    },
  },
]
