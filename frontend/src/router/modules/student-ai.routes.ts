import type { RouteRecordRaw } from 'vue-router'

export const studentAiRoutes: RouteRecordRaw[] = [
  {
    path: 'ai-assistant',
    name: 'student-ai-assistant',
    component: () => import('../../views/ai/StudentAiAssistantView.vue'),
    meta: {
      title: 'AI 自习助手',
      description: '查询可用座位、个人预约与签到规则。',
      access: 'student',
      requiresAuth: true,
      navGroup: 'student',
      navLabel: 'AI 自习助手',
      activeNav: '/ai-assistant',
    },
  },
]
