<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import type { SeatBatchPlacement } from '../../types/study-room'

const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ apply: [value: SeatBatchPlacement] }>()

const form = reactive<SeatBatchPlacement>({
  rows: 4,
  columns: 6,
  prefix: 'S',
})

const count = computed(() => form.rows * form.columns)
const valid = computed(
  () =>
    Number.isInteger(form.rows) &&
    form.rows >= 1 &&
    form.rows <= 20 &&
    Number.isInteger(form.columns) &&
    form.columns >= 1 &&
    form.columns <= 20 &&
    /^[A-Za-z0-9]{1,8}$/.test(form.prefix),
)

watch(
  open,
  (visible) => {
    if (!visible) return
    form.rows = 4
    form.columns = 6
    form.prefix = 'S'
  },
)

function apply() {
  if (!valid.value) return
  emit('apply', {
    rows: form.rows,
    columns: form.columns,
    prefix: form.prefix.trim().toUpperCase(),
  })
}
</script>

<template>
  <el-dialog
    v-model="open"
    title="框选批量排座"
    width="min(94vw, 520px)"
  >
    <p class="dialog-copy">
      设置行列后，在画布拖出一个区域。座位会均匀铺满该区域，并自动避开过道冲突。
    </p>
    <el-form label-position="top" @submit.prevent="apply">
      <div class="batch-grid">
        <el-form-item label="行数">
          <el-input-number v-model="form.rows" :min="1" :max="20" />
        </el-form-item>
        <el-form-item label="每行座位数">
          <el-input-number v-model="form.columns" :min="1" :max="20" />
        </el-form-item>
      </div>
      <el-form-item label="编号前缀">
        <el-input v-model="form.prefix" maxlength="8" />
      </el-form-item>
      <div class="batch-preview">
        <span>预计生成</span>
        <strong>{{ count }} 个座位</strong>
        <small>{{ form.prefix.toUpperCase() || 'S' }}-01 起连续编号</small>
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

.batch-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

.batch-grid :deep(.el-input-number) {
  width: 100%;
}

.batch-preview {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  padding: 13px 15px;
  border-radius: 8px;
  background: var(--surface-muted);
}

.batch-preview span,
.batch-preview small {
  color: var(--text-muted);
  font-size: 0.72rem;
}

.batch-preview strong {
  color: var(--text);
  font-size: 1rem;
}

@media (max-width: 520px) {
  .batch-grid {
    grid-template-columns: 1fr;
    gap: 0;
  }
}
</style>
