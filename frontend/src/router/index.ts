import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { ElMessageBox } from 'element-plus'
import AuthLayout from '../layouts/AuthLayout.vue'
import DefaultLayout from '../layouts/DefaultLayout.vue'
import { authRoutes } from './modules/auth.routes'
import { feedbackRoutes } from './modules/feedback.routes'
import { installAuthGuards } from './guards'
import { reservationRoutes } from './modules/reservation.routes'
import { statisticsRoutes } from './modules/statistics.routes'
import { studyRoomRoutes } from './modules/study-room.routes'
import { userRoutes } from './modules/user.routes'
import { violationRoutes } from './modules/violation.routes'
import { systemRoutes } from './modules/system.routes'
import { designSystemRoutes } from './modules/design-system.routes'
import { studentAiRoutes } from './modules/student-ai.routes'
import { installRouteLoadRecovery } from './route-load-recovery'

export const routes: RouteRecordRaw[] = [
  {
    path: '/',
    component: AuthLayout,
    children: authRoutes,
  },
  {
    path: '/',
    component: DefaultLayout,
    children: [
      { path: '', redirect: '/home' },
      ...userRoutes,
      ...studyRoomRoutes,
      ...reservationRoutes,
      ...violationRoutes,
      ...feedbackRoutes,
      ...statisticsRoutes,
      ...systemRoutes,
      ...designSystemRoutes,
      ...studentAiRoutes,
      {
        path: '403',
        name: 'forbidden',
        component: () => import('../views/error/ForbiddenView.vue'),
        meta: {
          title: '无权访问',
          description: '当前账号没有访问该页面的权限。',
          requiresAuth: true,
        },
      },
      {
        path: ':pathMatch(.*)*',
        name: 'not-found',
        component: () => import('../views/error/NotFoundView.vue'),
        meta: {
          title: '页面不存在',
          description: '当前地址没有对应的系统页面。',
          access: 'public',
          requiresAuth: false,
        },
      },
    ],
  },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior: () => ({ top: 0 }),
})

installAuthGuards(router)
installRouteLoadRecovery(router, {
  confirm: async () => {
    try {
      await ElMessageBox.confirm(
        '页面资源加载失败。重新加载后将继续打开刚才的页面，所选日期和座位会保留。',
        '页面未能打开',
        {
          type: 'warning',
          confirmButtonText: '重新加载',
          cancelButtonText: '留在当前页',
          closeOnClickModal: false,
        },
      )
      return true
    } catch {
      return false
    }
  },
  reload: (href) => window.location.assign(href),
})

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · 校园自习室` : '校园自习室'
})

export default router
