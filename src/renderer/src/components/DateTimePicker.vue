<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { parseWallTime } from '../lib/timezone.mjs'

const props = defineProps({
  modelValue: { type: String, default: '' }
})

const emit = defineEmits(['update:modelValue', 'confirm'])

const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']

const rootEl = ref(null)
const popoverEl = ref(null)
const hourEl = ref(null)
const minuteEl = ref(null)

const open = ref(false)
const popStyle = ref({})

const viewYear = ref(new Date().getFullYear())
const viewMonth = ref(new Date().getMonth() + 1)

function pad(value) {
  return String(value).padStart(2, '0')
}

const selected = computed(() => parseWallTime(props.modelValue))

function nowParts() {
  const now = new Date()
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes()
  }
}

const hour = computed(() => selected.value?.hour ?? nowParts().hour)
const minute = computed(() => selected.value?.minute ?? nowParts().minute)

const hourText = ref(pad(hour.value))
const minuteText = ref(pad(minute.value))

// 最近一次生效的时/分，props 回流有一帧延迟，失焦时用它兜底
const lastGood = ref({ hour: hour.value, minute: minute.value })

function syncTimeText() {
  hourText.value = pad(hour.value)
  minuteText.value = pad(minute.value)
  lastGood.value = { hour: hour.value, minute: minute.value }
}

watch(
  () => props.modelValue,
  () => {
    const active = document.activeElement
    if (active === hourEl.value || active === minuteEl.value) return
    syncTimeText()
  }
)

function syncView() {
  const value = selected.value
  if (value) {
    viewYear.value = value.year
    viewMonth.value = value.month
  } else {
    const now = nowParts()
    viewYear.value = now.year
    viewMonth.value = now.month
  }
}

syncView()
watch(() => props.modelValue, syncView)

const cells = computed(() => {
  const year = viewYear.value
  const month = viewMonth.value
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const prevYear = month === 1 ? year - 1 : year
  const prevMonth = month === 1 ? 12 : month - 1
  const prevDays = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate()
  const nextYear = month === 12 ? year + 1 : year
  const nextMonth = month === 12 ? 1 : month + 1

  const list = []
  for (let i = lead - 1; i >= 0; i -= 1) {
    list.push({ year: prevYear, month: prevMonth, day: prevDays - i, outside: true })
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    list.push({ year, month, day, outside: false })
  }
  let extra = 1
  while (list.length % 7 !== 0) {
    list.push({ year: nextYear, month: nextMonth, day: extra, outside: true })
    extra += 1
  }
  return list.map((cell) => ({
    ...cell,
    key: `${cell.year}-${cell.month}-${cell.day}-${cell.outside ? 'o' : 'i'}`
  }))
})

function isSelected(cell) {
  const value = selected.value
  return !!value && value.year === cell.year && value.month === cell.month && value.day === cell.day
}

function isToday(cell) {
  const now = nowParts()
  return now.year === cell.year && now.month === cell.month && now.day === cell.day
}

function emitValue(year, month, day, hourValue, minuteValue) {
  emit('update:modelValue', `${year}-${pad(month)}-${pad(day)} ${pad(hourValue)}:${pad(minuteValue)}`)
}

function selectDay(cell) {
  emitValue(cell.year, cell.month, cell.day, hour.value, minute.value)
}

function applyTime(part, number) {
  const base = selected.value ?? nowParts()
  const hourValue = part === 'hour' ? number : Number(hourText.value || 0)
  const minuteValue = part === 'minute' ? number : Number(minuteText.value || 0)
  if (!Number.isFinite(hourValue) || !Number.isFinite(minuteValue)) return
  emitValue(base.year, base.month, base.day, hourValue, minuteValue)
}

function onTimeInput(part, event) {
  const max = part === 'hour' ? 23 : 59
  const firstDigitMax = part === 'hour' ? 2 : 5
  let digits = event.target.value.replace(/\D/g, '').slice(0, 2)

  // 单个数字大于首位上限时直接补零（如 9 → 09）
  if (digits.length === 1 && Number(digits) > firstDigitMax) digits = `0${digits}`

  event.target.value = digits
  if (part === 'hour') hourText.value = digits
  else minuteText.value = digits

  if (!digits || Number(digits) > max) return

  applyTime(part, Number(digits))
  lastGood.value =
    part === 'hour'
      ? { ...lastGood.value, hour: Number(digits) }
      : { ...lastGood.value, minute: Number(digits) }

  if (digits.length === 2) {
    if (part === 'hour') minuteEl.value?.focus()
    else minuteEl.value?.blur()
  }
}

// 失焦只做本地补零/回退，不再从 props 回刷（props 可能还停留在上一帧）
function onTimeBlur(part) {
  const textRef = part === 'hour' ? hourText : minuteText
  const max = part === 'hour' ? 23 : 59
  const number = Number(textRef.value)
  const fallback = part === 'hour' ? lastGood.value.hour : lastGood.value.minute
  if (textRef.value === '' || !Number.isFinite(number) || number > max) {
    textRef.value = pad(fallback)
  } else {
    textRef.value = pad(number)
  }
}

function nudge(part, delta) {
  const base = selected.value ?? nowParts()
  const hourValue = part === 'hour' ? (hour.value + delta + 24) % 24 : hour.value
  const minuteValue = part === 'minute' ? (minute.value + delta + 60) % 60 : minute.value
  emitValue(base.year, base.month, base.day, hourValue, minuteValue)
  hourText.value = pad(hourValue)
  minuteText.value = pad(minuteValue)
}

function onTimeKeydown(part, event) {
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    nudge(part, 1)
  } else if (event.key === 'ArrowDown') {
    event.preventDefault()
    nudge(part, -1)
  } else if (event.key === 'Enter') {
    event.target.blur()
  }
}

function shiftMonth(delta) {
  const total = viewYear.value * 12 + (viewMonth.value - 1) + delta
  viewYear.value = Math.floor(total / 12)
  viewMonth.value = (total % 12) + 1
}

function shiftYear(delta) {
  viewYear.value = Math.min(2999, Math.max(1900, viewYear.value + delta))
}

// 弹层始终完整落在窗口内：优先向下，其次向上，都放不下就贴底并限制高度
function place() {
  const trigger = rootEl.value?.getBoundingClientRect()
  const popover = popoverEl.value
  if (!trigger || !popover) return

  const gap = 10
  const margin = 12
  const topLimit = 52
  const width = popover.offsetWidth || 308
  const height = popover.scrollHeight
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight

  let left = trigger.right - width
  left = Math.max(margin, Math.min(left, viewportWidth - width - margin))

  let top = trigger.bottom + gap
  if (height > viewportHeight - top - margin) {
    const above = trigger.top - gap - height
    top = above >= topLimit ? above : Math.max(topLimit, viewportHeight - height - margin)
  }

  let maxHeight = null
  if (top + height > viewportHeight - margin) {
    maxHeight = Math.max(220, viewportHeight - top - margin)
  }

  popStyle.value = {
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`,
    maxHeight: maxHeight ? `${Math.round(maxHeight)}px` : null
  }
}

async function toggle() {
  if (open.value) {
    complete()
    return
  }
  syncTimeText()
  popStyle.value = {}
  open.value = true
  await nextTick()
  place()
}

// 主动确认（回车 / 完成按钮）才发 confirm，Esc 与点外部关闭不算
function complete() {
  if (!open.value) return
  open.value = false
  emit('confirm')
}

function onDocumentPointerDown(event) {
  if (rootEl.value && !rootEl.value.contains(event.target)) open.value = false
}

// 回车即「完成」。挂在 document 上是因为时分输满两位后会自动失焦，焦点会落回 body
function onKeydown(event) {
  if (event.key === 'Escape') {
    if (open.value) open.value = false
    return
  }
  if (event.key !== 'Enter' || !open.value || event.isComposing) return

  const target = event.target
  if (!target?.closest) return
  if (target.closest('.arrow') || target.closest('.done')) return

  event.preventDefault()
  const dayEl = target.closest('.day')
  if (dayEl) dayEl.click()
  complete()
}

function onResize() {
  open.value = false
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onResize)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div ref="rootEl" class="picker">
    <button
      type="button"
      class="trigger"
      :class="{ active: open }"
      title="选择日期与时间"
      @click="toggle"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
        stroke-width="1.7" stroke-linecap="round">
        <rect x="3.5" y="5" width="17" height="15.5" rx="3.5" />
        <path d="M8 3.5v3M16 3.5v3M3.5 9.5h17" />
      </svg>
    </button>

    <div v-if="open" ref="popoverEl" class="popover" :style="popStyle">
      <div class="cal-head">
        <div class="nav">
          <button type="button" class="arrow" @click="shiftYear(-1)">«</button>
          <button type="button" class="arrow" @click="shiftMonth(-1)">‹</button>
        </div>
        <div class="cal-title">{{ viewYear }}年{{ viewMonth }}月</div>
        <div class="nav">
          <button type="button" class="arrow" @click="shiftMonth(1)">›</button>
          <button type="button" class="arrow" @click="shiftYear(1)">»</button>
        </div>
      </div>

      <div class="week">
        <span v-for="label in WEEK_LABELS" :key="label">{{ label }}</span>
      </div>

      <div class="days">
        <button
          v-for="cell in cells"
          :key="cell.key"
          type="button"
          class="day"
          :class="{ outside: cell.outside, selected: isSelected(cell), today: isToday(cell) }"
          @click="selectDay(cell)"
        >
          {{ cell.day }}
        </button>
      </div>

      <div class="cal-foot">
        <div class="time-box">
          <input
            ref="hourEl"
            class="time-input"
            inputmode="numeric"
            maxlength="2"
            aria-label="小时"
            :value="hourText"
            @input="onTimeInput('hour', $event)"
            @blur="onTimeBlur('hour')"
            @focus="$event.target.select()"
            @keydown="onTimeKeydown('hour', $event)"
          />
          <span class="colon">:</span>
          <input
            ref="minuteEl"
            class="time-input"
            inputmode="numeric"
            maxlength="2"
            aria-label="分钟"
            :value="minuteText"
            @input="onTimeInput('minute', $event)"
            @blur="onTimeBlur('minute')"
            @focus="$event.target.select()"
            @keydown="onTimeKeydown('minute', $event)"
          />
        </div>
        <button type="button" class="done" title="完成（Enter）" @click="complete">完成</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.picker {
  position: absolute;
  top: 0;
  right: 8px;
  bottom: 0;
  display: flex;
  align-items: center;
}

.trigger {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #98a2b3;
  transition: background 0.16s, color 0.16s;
}

.trigger:hover,
.trigger.active {
  background: #eef2f7;
  color: var(--accent, #0d8ea6);
}

.popover {
  position: fixed;
  z-index: 80;
  width: 308px;
  padding: 14px;
  border: 1px solid #e6eaf1;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 24px 48px -20px rgba(16, 24, 40, 0.28), 0 2px 6px rgba(16, 24, 40, 0.04);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.cal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.nav {
  display: flex;
  gap: 2px;
}

.arrow {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #98a2b3;
  font-size: 15px;
  line-height: 1;
}

.arrow:hover {
  background: #eef2f7;
  color: #344054;
}

.cal-title {
  font-size: 14px;
  font-weight: 600;
  color: #101828;
}

.week,
.days {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
}

.week span {
  display: grid;
  place-items: center;
  height: 26px;
  font-size: 11.5px;
  color: #98a2b3;
}

.days {
  gap: 3px;
}

.day {
  height: 34px;
  padding: 0;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: #1d2939;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  transition: background 0.14s, color 0.14s;
}

.day:hover {
  background: #eef2f7;
}

.day.outside {
  color: #c3c9d4;
}

.day.today {
  color: var(--accent, #0d8ea6);
  font-weight: 600;
}

.day.selected,
.day.selected:hover {
  background: var(--accent, #0d8ea6);
  color: #fff;
  font-weight: 600;
}

.cal-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid #eef1f6;
}

.time-box {
  display: flex;
  align-items: center;
  gap: 5px;
}

.time-input {
  width: 46px;
  padding: 7px 4px;
  border: 1px solid #e1e6ee;
  border-radius: 9px;
  background: #f8fafc;
  color: #101828;
  font-family: inherit;
  font-size: 15px;
  font-variant-numeric: tabular-nums;
  text-align: center;
  outline: none;
  cursor: text;
  user-select: text;
  -webkit-user-select: text;
  transition: border-color 0.16s, box-shadow 0.16s, background 0.16s;
}

.time-input:focus {
  border-color: var(--accent, #0d8ea6);
  background: #fff;
  box-shadow: 0 0 0 3px var(--accent-soft, rgba(13, 142, 166, 0.12));
}

.colon {
  color: #98a2b3;
  font-size: 15px;
}

.done {
  padding: 7px 16px;
  border: 0;
  border-radius: 9px;
  background: var(--accent, #0d8ea6);
  color: #fff;
  font-size: 12.5px;
}

.done:hover {
  filter: brightness(1.06);
}
</style>
