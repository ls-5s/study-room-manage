<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import type { TableGroupPlacement } from '../../types/study-room'

const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ apply: [value: TableGroupPlacement] }>()

const form = reactive<TableGroupPlacement>({
  orientation: 'horizontal',
  seatsPerSide: 3,
  prefix: 'T',
})

const seatCount = computed(() => form.seatsPerSide * 2)
const valid = computed(
  () =>
    Number.isInteger(form.seatsPerSide) &&
    form.seatsPerSide >= 1 &&
    form.seatsPerSide <= 6 &&
    /^[A-Za-z0-9]{1,8}$/.test(form.prefix),
)

watch(open, (visible) => {
  if (!visible) return
  form.orientation = 'horizontal'
  form.seatsPerSide = 3
  form.prefix = 'T'
})

function apply() {
  if (!valid.value) return
  emit('apply', {
    orientation: form.orientation,
    seatsPerSide: form.seatsPerSide,
    prefix: form.prefix.trim().toUpperCase(),
  })
}
</script>

<template>
  <el-dialog v-model="open" title="框选阅览桌组" width="min(94vw, 560px)">
    <p class="dialog-copy">
      设置桌子方向和每侧座位数，然后在画布拖出桌组范围。桌子和椅子会一次生成，之后可分别调整。
    </p>
    <el-form label-position="top" @submit.prevent="apply">
      <el-form-item label="桌子方向">
        <el-radio-group v-model="form.orientation">
          <el-radio-button value="horizontal">横向长桌</el-radio-button>
          <el-radio-button value="vertical">纵向长桌</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <div class="group-grid">
        <el-form-item label="每侧座位数">
          <el-input-number v-model="form.seatsPerSide" :min="1" :max="6" />
        </el-form-item>
        <el-form-item label="编号前缀">
          <el-input v-model="form.prefix" maxlength="8" />
        </el-form-item>
      </div>
      <div class="group-preview">
        <span>本次生成</span>
        <strong>1 张桌子 + {{ seatCount }} 个座位</strong>
        <small>{{ form.prefix.toUpperCase() || 'T' }}-01 起连续编号</small>
      </div>
    </el-form>
    <template #footer>
      <el-button @click="open = false">取消</el-button>
      <el-button type="primary" :disabled="!valid" @click="apply">开始框选</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.dialog-copy {
  margin: 0 0 18px;
  color: var(--text-secondary);
  font-size: 0.82rem;
  line-height: 1.7;
}

.group-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

.group-grid :deep(.el-input-number) {
  width: 100%;
}

.group-preview {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  padding: 13px 15px;
  border-radius: 8px;
  background: var(--surface-muted);
}

.group-preview span,
.group-preview small {
  color: var(--text-muted);
  font-size: 0.72rem;
}

.group-preview strong {
  color: var(--text);
  font-size: 1rem;
}

@media (max-width: 520px) {
  .group-grid {
    grid-template-columns: 1fr;
    gap: 0;
  }
}
</style>
