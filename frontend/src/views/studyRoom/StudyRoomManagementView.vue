<script setup lang="ts">
import { Clock, Edit, Grid, Plus, RefreshRight, Search, Tickets } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { onMounted, reactive, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import {
  createRoomTimeSlot,
  createStudyRoom,
  getAdminStudyRoom,
  getAdminStudyRooms,
  updateRoomTimeSlot,
  updateStudyRoom,
} from '../../api/admin-room'
import RoomEditorDialog from '../../components/study-room/RoomEditorDialog.vue'
import TimeSlotDialog from '../../components/study-room/TimeSlotDialog.vue'
import type {
  AdminRoomListQuery,
  AdminStudyRoomDetail,
  AdminStudyRoomSummary,
  RoomInput,
  RoomUpdateInput,
  TimeSlot,
  TimeSlotInput,
  TimeSlotUpdateInput,
} from '../../types/study-room'
import { roomStatusLabels, roomStatusTagType, slotStatusLabels } from '../../utils/study-room'
import { RequestError } from '../../utils/request'

const router = useRouter()
const filters = reactive<AdminRoomListQuery>({
  keyword: '',
  status: '',
  page: 1,
  pageSize: 9,
})
const rooms = shallowRef<AdminStudyRoomSummary[]>([])
const total = shallowRef(0)
const loading = shallowRef(false)
const error = shallowRef('')
const editorOpen = shallowRef(false)
const editingRoom = shallowRef<AdminStudyRoomSummary | null>(null)
const roomPending = shallowRef(false)
const roomErrors = reactive<Record<string, string>>({})

const slotDrawerOpen = shallowRef(false)
const slotRoom = shallowRef<AdminStudyRoomDetail | null>(null)
const slotLoading = shallowRef(false)
const slotError = shallowRef('')
const slotDialogOpen = shallowRef(false)
const editingSlot = shallowRef<TimeSlot | null>(null)
const slotPending = shallowRef(false)
const slotErrors = reactive<Record<string, string>>({})

function clearErrors(target: Record<string, string>) {
  Object.keys(target).forEach((key) => delete target[key])
}

function assignErrors(target: Record<string, string>, cause: unknown) {
  clearErrors(target)
  if (cause instanceof RequestError) Object.assign(target, cause.fields)
}

async function loadRooms() {
  loading.value = true
  error.value = ''
  try {
    const result = await getAdminStudyRooms(filters)
    rooms.value = result.items
    total.value = result.total
  } catch (cause) {
    rooms.value = []
    total.value = 0
    error.value = cause instanceof RequestError ? cause.message : '自习室列表加载失败'
  } finally {
    loading.value = false
  }
}

function search() {
  filters.page = 1
  void loadRooms()
}

function reset() {
  filters.keyword = ''
  filters.status = ''
  filters.page = 1
  void loadRooms()
}

function openCreate() {
  editingRoom.value = null
  clearErrors(roomErrors)
  editorOpen.value = true
}

function openEdit(room: AdminStudyRoomSummary) {
  editingRoom.value = room
  clearErrors(roomErrors)
  editorOpen.value = true
}

async function saveRoom(input: RoomInput | RoomUpdateInput) {
  roomPending.value = true
  clearErrors(roomErrors)
  try {
    if (editingRoom.value) {
      const result = await updateStudyRoom(editingRoom.value.id, input as RoomUpdateInput)
      ElMessage.success(result.autoClosed ? '已保存，房间因资源变化自动关闭' : '自习室已更新')
    } else {
      await createStudyRoom(input as RoomInput)
      ElMessage.success('自习室已创建，请继续配置平面布局')
    }
    editorOpen.value = false
    await loadRooms()
  } catch (cause) {
    assignErrors(roomErrors, cause)
    ElMessage.error(cause instanceof RequestError ? cause.message : '保存失败')
  } finally {
    roomPending.value = false
  }
}

async function loadSlotRoom(roomId: string) {
  slotLoading.value = true
  slotError.value = ''
  try {
    slotRoom.value = await getAdminStudyRoom(roomId)
  } catch (cause) {
    slotError.value = cause instanceof RequestError ? cause.message : '开放时段加载失败'
  } finally {
    slotLoading.value = false
  }
}

function openSlots(room: AdminStudyRoomSummary) {
  slotRoom.value = null
  slotDrawerOpen.value = true
  void loadSlotRoom(room.id)
}

function openCreateSlot() {
  editingSlot.value = null
  clearErrors(slotErrors)
  slotDialogOpen.value = true
}

function openEditSlot(slot: TimeSlot) {
  editingSlot.value = slot
  clearErrors(slotErrors)
  slotDialogOpen.value = true
}

async function saveSlot(input: TimeSlotInput | TimeSlotUpdateInput) {
  if (!slotRoom.value) return
  slotPending.value = true
  clearErrors(slotErrors)
  try {
    const result = editingSlot.value
      ? await updateRoomTimeSlot(editingSlot.value.id, input as TimeSlotUpdateInput)
      : await createRoomTimeSlot(slotRoom.value.id, input as TimeSlotInput)
    slotRoom.value = result.room
    ElMessage.success(editingSlot.value ? '开放时段已更新' : '开放时段已新增，次日生效')
    slotDialogOpen.value = false
    await loadRooms()
  } catch (cause) {
    assignErrors(slotErrors, cause)
    ElMessage.error(cause instanceof RequestError ? cause.message : '时段保存失败')
  } finally {
    slotPending.value = false
  }
}

function openLayout(room: AdminStudyRoomSummary) {
  void router.push(`/admin/study-rooms/${room.id}/layout`)
}

onMounted(() => {
  void loadRooms()
})
</script>

<template>
  <section class="rooms-admin-page page-shell" aria-labelledby="rooms-admin-title">
    <header class="resources-header">
      <div>
        <h1 id="rooms-admin-title">自习室资源</h1>
        <p>维护房间开放信息，并直接绘制座位、墙体、门窗与文字标识。</p>
      </div>
      <el-button type="primary" :icon="Plus" @click="openCreate">新增自习室</el-button>
    </header>

    <div class="resource-toolbar">
      <div class="resource-total">
        <strong>{{ total }}</strong>
        <span>个空间</span>
      </div>
      <el-form class="filters" :model="filters" @submit.prevent="search">
        <el-input
          v-model="filters.keyword"
          clearable
          :prefix-icon="Search"
          placeholder="搜索名称或位置"
          aria-label="搜索名称或位置"
        />
        <select v-model="filters.status" class="native-filter-select" aria-label="房间状态筛选">
          <option value="">全部状态</option>
          <option value="open">开放</option>
          <option value="closed">关闭</option>
          <option value="disabled">停用</option>
        </select>
        <el-button native-type="submit" type="primary" :icon="Search">查询</el-button>
        <el-button :icon="RefreshRight" aria-label="重置筛选" @click="reset" />
      </el-form>
    </div>

    <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon>
      <template #default>
        <el-button link type="primary" @click="loadRooms">重新加载</el-button>
      </template>
    </el-alert>

    <div v-loading="loading" class="room-grid">
      <article v-for="room in rooms" :key="room.id" class="room-card">
        <button
          type="button"
          class="room-preview"
          :aria-label="`打开 ${room.name} 的座位布局`"
          @click="openLayout(room)"
        >
          <span class="preview-placeholder" aria-hidden="true">
            <span class="mini-room">
              <i v-for="index in 9" :key="index" />
            </span>
            <small>内置平面布局</small>
          </span>
          <el-tag
            class="room-status"
            :type="roomStatusTagType(room.status)"
            effect="dark"
            size="small"
          >
            {{ roomStatusLabels[room.status] }}
          </el-tag>
          <span class="layout-link">
            打开布局
            <el-icon><Grid /></el-icon>
          </span>
        </button>

        <div class="room-body">
          <div class="room-title-row">
            <div>
              <h2>{{ room.name }}</h2>
              <p>{{ room.location }}</p>
            </div>
            <el-button
              circle
              :icon="Edit"
              aria-label="编辑基本信息"
              title="编辑基本信息"
              @click="openEdit(room)"
            />
          </div>

          <dl class="room-facts">
            <div>
              <dt>可用座位</dt>
              <dd>
                {{ room.bookableSeatCount }}<span>/ {{ room.seatCount }}</span>
              </dd>
            </div>
            <div>
              <dt>开放时段</dt>
              <dd>{{ room.timeSlotCount }}</dd>
            </div>
            <div>
              <dt>布局</dt>
              <dd>{{ room.seatCount > 0 ? '已配置' : '待配置' }}</dd>
            </div>
          </dl>

          <div class="room-card-actions">
            <el-button type="primary" @click="openLayout(room)">
              {{ room.seatCount > 0 ? '继续配置布局' : '创建平面布局' }}
            </el-button>
            <el-button :icon="Clock" @click="openSlots(room)">开放时段</el-button>
            <el-button :icon="Tickets" :disabled="!room.seatCount" @click="openLayout(room)">
              座位管理
            </el-button>
          </div>
        </div>
      </article>

      <button v-if="!loading" type="button" class="new-room-card" @click="openCreate">
        <span
          ><el-icon><Plus /></el-icon
        ></span>
        <strong>新增自习室</strong>
        <small>创建后直接添加座位和门窗</small>
      </button>
    </div>

    <el-empty
      v-if="!loading && rooms.length === 0 && !error"
      :image-size="88"
      description="暂无符合条件的自习室"
    >
      <el-button type="primary" :icon="Plus" @click="openCreate">新增自习室</el-button>
    </el-empty>

    <div v-if="total > filters.pageSize" class="pagination-row">
      <el-pagination
        v-model:current-page="filters.page"
        :page-size="filters.pageSize"
        :total="total"
        layout="total, prev, pager, next"
        @current-change="loadRooms"
      />
    </div>

    <RoomEditorDialog
      v-model="editorOpen"
      :room="editingRoom"
      :pending="roomPending"
      :errors="roomErrors"
      @submit="saveRoom"
    />

    <el-drawer
      v-model="slotDrawerOpen"
      :title="slotRoom ? `${slotRoom.name} · 开放时段` : '开放时段'"
      size="min(96vw, 640px)"
    >
      <el-alert v-if="slotError" type="error" :title="slotError" :closable="false" show-icon />
      <div v-loading="slotLoading" class="slot-drawer-content">
        <template v-if="slotRoom">
          <div class="drawer-toolbar">
            <p>新增或重新启用的时段从下一个上海业务日生效。</p>
            <el-button type="primary" :icon="Plus" @click="openCreateSlot">新增时段</el-button>
          </div>
          <div v-if="slotRoom.timeSlots.length" class="slot-list">
            <article v-for="slot in slotRoom.timeSlots" :key="slot.id" class="slot-row">
              <div>
                <strong>{{ slot.label }}</strong>
                <span>{{ slot.startTime }}–{{ slot.endTime }}</span>
              </div>
              <div class="slot-row-meta">
                <el-tag
                  size="small"
                  :type="slot.status === 'active' ? 'success' : 'info'"
                  effect="plain"
                >
                  {{ slotStatusLabels[slot.status] }}
                </el-tag>
                <small>生效 {{ slot.bookableFrom }}</small>
                <el-button link type="primary" @click="openEditSlot(slot)">编辑</el-button>
              </div>
            </article>
          </div>
          <el-empty v-else :image-size="72" description="尚未配置开放时段" />
        </template>
      </div>
    </el-drawer>

    <TimeSlotDialog
      v-model="slotDialogOpen"
      :time-slot="editingSlot"
      :pending="slotPending"
      :errors="slotErrors"
      @submit="saveSlot"
    />
  </section>
</template>

<style scoped>
.rooms-admin-page {
  display: grid;
  gap: 22px;
}

.resources-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  padding: 8px 0 2px;
}

.resources-header h1 {
  margin: 0;
  font-size: clamp(2rem, 4vw, 3.2rem);
  font-weight: 600;
  letter-spacing: -0.04em;
  line-height: 1.05;
}

.resources-header p {
  margin: 12px 0 0;
  color: var(--text-secondary);
  font-size: 0.92rem;
}

.resource-toolbar {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 13px 16px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: color-mix(in srgb, var(--surface) 82%, transparent);
}

.resource-total {
  display: flex;
  align-items: baseline;
  gap: 5px;
  flex-shrink: 0;
}

.resource-total strong {
  font-size: 1.2rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.resource-total span {
  color: var(--text-muted);
  font-size: 0.72rem;
}

.filters {
  display: grid;
  width: min(680px, 100%);
  margin-left: auto;
  grid-template-columns: minmax(190px, 1fr) 140px auto 38px;
  gap: 8px;
}

.native-filter-select {
  width: 100%;
  height: 32px;
  padding: 0 34px 0 11px;
  border: 1px solid var(--control-border);
  border-radius: var(--el-border-radius-base);
  color: var(--text);
  background: var(--surface-raised);
}

.room-grid {
  display: grid;
  min-height: 240px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}

.room-card {
  display: grid;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface-raised);
  box-shadow: 0 12px 34px rgb(0 0 0 / 6%);
  transition:
    transform 240ms var(--ease-out),
    box-shadow 240ms var(--ease-out);
}

.room-card:hover {
  box-shadow: 0 18px 44px rgb(0 0 0 / 10%);
  transform: translateY(-2px);
}

.room-preview {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 1.9;
  overflow: hidden;
  padding: 0;
  border: 0;
  color: inherit;
  background: #eef0ef;
  cursor: pointer;
}

.preview-placeholder {
  display: grid;
  height: 100%;
  place-items: center;
  align-content: center;
  gap: 9px;
  color: var(--text-muted);
  background:
    linear-gradient(var(--border) 1px, transparent 1px),
    linear-gradient(90deg, var(--border) 1px, transparent 1px), #f3f4f3;
  background-size: 24px 24px;
}

.mini-room {
  position: relative;
  display: grid;
  width: 112px;
  height: 58px;
  grid-template-columns: repeat(3, 1fr);
  gap: 7px 9px;
  place-items: center;
  padding: 9px 13px;
  border: 2px solid #aeb5b7;
  border-radius: 5px;
  background: rgb(255 255 255 / 62%);
}

.mini-room::before {
  position: absolute;
  right: 17px;
  bottom: -2px;
  width: 15px;
  height: 2px;
  background: #8d9699;
  content: '';
}

.mini-room i {
  width: 11px;
  height: 6px;
  border: 1px solid #bdc4c5;
  border-radius: 2px;
  background: #e6e9e8;
}

.preview-placeholder small {
  font-size: 0.72rem;
}

.room-status {
  position: absolute;
  top: 12px;
  left: 12px;
}

.layout-link {
  position: absolute;
  right: 12px;
  bottom: 12px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border: 1px solid rgb(255 255 255 / 30%);
  border-radius: 8px;
  color: white;
  background: rgb(17 24 28 / 82%);
  backdrop-filter: blur(12px);
  font-size: 0.72rem;
}

.room-body {
  display: grid;
  gap: 17px;
  padding: 17px;
}

.room-title-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.room-title-row h2 {
  margin: 0;
  overflow: hidden;
  font-size: 1.02rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.room-title-row p {
  margin: 5px 0 0;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 0.72rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.room-facts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin: 0;
  padding: 12px 0;
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
}

.room-facts div {
  display: grid;
  gap: 5px;
  min-width: 0;
}

.room-facts div + div {
  padding-left: 12px;
  border-left: 1px solid var(--border);
}

.room-facts dt {
  color: var(--text-muted);
  font-size: 0.67rem;
}

.room-facts dd {
  margin: 0;
  color: var(--text);
  font-size: 0.86rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.room-facts dd span {
  color: var(--text-muted);
  font-size: 0.68rem;
  font-weight: 400;
}

.room-card-actions {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
}

.room-card-actions .el-button + .el-button {
  margin-left: 0;
}

.new-room-card {
  display: grid;
  min-height: 280px;
  place-content: center;
  gap: 8px;
  border: 1px dashed var(--border-strong);
  border-radius: 14px;
  color: var(--text-muted);
  background: color-mix(in srgb, var(--surface) 52%, transparent);
  cursor: pointer;
  text-align: center;
  transition:
    border-color 200ms,
    background-color 200ms;
}

.new-room-card:hover {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--surface-raised) 84%, transparent);
}

.new-room-card span {
  display: grid;
  width: 46px;
  height: 46px;
  margin: 0 auto 4px;
  place-items: center;
  border: 1px solid var(--border);
  border-radius: 12px;
  color: var(--accent);
  background: var(--surface-raised);
  font-size: 20px;
}

.new-room-card strong {
  color: var(--text);
  font-size: 0.86rem;
}

.new-room-card small {
  font-size: 0.7rem;
}

.pagination-row {
  display: flex;
  justify-content: flex-end;
}

.slot-drawer-content {
  min-height: 220px;
}

.drawer-toolbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 18px;
}

.drawer-toolbar p {
  margin: 0;
  color: var(--text-muted);
  font-size: 0.75rem;
  line-height: 1.6;
}

.slot-list {
  display: grid;
  gap: 10px;
}

.slot-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 16px;
  border: 1px solid var(--border);
  border-radius: 8px;
}

.slot-row > div:first-child,
.slot-row-meta {
  display: grid;
  gap: 5px;
}

.slot-row strong {
  color: var(--text);
}

.slot-row span,
.slot-row small {
  color: var(--text-muted);
  font-size: 0.75rem;
}

.slot-row-meta {
  justify-items: end;
}

@media (max-width: 1180px) {
  .room-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 800px) {
  .resources-header,
  .resource-toolbar,
  .drawer-toolbar,
  .slot-row {
    align-items: stretch;
    flex-direction: column;
  }

  .filters {
    width: 100%;
    margin-left: 0;
    grid-template-columns: minmax(0, 1fr) auto 38px;
  }

  .filters > .el-input {
    grid-column: 1 / -1;
  }

  .filters .el-button + .el-button {
    margin-left: 0;
  }

  .room-grid {
    grid-template-columns: 1fr;
  }

  .slot-row-meta {
    justify-items: start;
  }
}

@media (max-width: 520px) {
  .filters {
    grid-template-columns: minmax(0, 1fr) 38px;
  }

  .native-filter-select {
    grid-column: 1 / -1;
  }

  .room-card-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }

  .room-card-actions .el-button:first-child {
    grid-column: 1 / -1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .room-card {
    transition: none;
  }
}
</style>
