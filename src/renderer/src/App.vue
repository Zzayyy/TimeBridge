<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  dstState,
  formatDuration,
  formatOffset,
  getOffsetMinutes,
  parseWallTime,
  resolveWallTime,
  toInputValue,
  zoneAbbr,
  zoneParts
} from './lib/timezone.mjs'
import DateTimePicker from './components/DateTimePicker.vue'
import iconUrl from './assets/icon.png'

const ZONES = {
  beijing: {
    id: 'Asia/Shanghai',
    label: '北京',
    title: '北京时间',
    accent: 'cyan',
    hasDST: false
  },
  eastern: {
    id: 'America/New_York',
    label: '美东',
    title: '美东时间',
    accent: 'amber',
    hasDST: true
  }
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

const sourceKey = ref('beijing')
const input = ref('')
const occurrence = ref(0)
const nowTs = ref(Date.now())
const copied = ref(false)
const copyMenuOpen = ref(false)
const copyMenuReady = ref(false)
const copyMenuStyle = ref({})
const copyWrapEl = ref(null)
const copyMenuEl = ref(null)
const cardFlash = ref(false)
let cardFlashTimer = null

// 结果卡片已是实时更新，回车/完成后闪一下边框，给出「已确认」的反馈
function flashResult() {
  if (cardFlashTimer) {
    clearTimeout(cardFlashTimer)
    cardFlashTimer = null
  }
  cardFlash.value = false
  requestAnimationFrame(() => {
    cardFlash.value = true
    cardFlashTimer = setTimeout(() => {
      cardFlash.value = false
      cardFlashTimer = null
    }, 760)
  })
}

const versions = window.api?.versions ?? null

const source = computed(() => ZONES[sourceKey.value])
const targetKey = computed(() => (sourceKey.value === 'beijing' ? 'eastern' : 'beijing'))
const target = computed(() => ZONES[targetKey.value])

function pad(value) {
  return String(value).padStart(2, '0')
}

function describe(ts, zone) {
  const p = zoneParts(ts, zone.id)
  const state = dstState(ts, zone.id)
  const rawAbbr = zoneAbbr(ts, zone.id)
  return {
    ts,
    year: p.year,
    month: p.month,
    day: p.day,
    iso: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
    dateText: `${p.year}年${p.month}月${p.day}日`,
    shortDate: `${p.month}月${p.day}日`,
    weekday: WEEKDAYS[p.weekday],
    timeText: `${pad(p.hour)}:${pad(p.minute)}`,
    secondText: pad(p.second),
    offset: state.offset,
    offsetText: formatOffset(state.offset),
    isDST: state.isDST,
    abbr: /^GMT/.test(rawAbbr) ? formatOffset(state.offset) : rawAbbr
  }
}

function stateLabel(view, zone) {
  if (!zone.hasDST) return '无夏令时'
  return view.isDST ? '夏令时' : '冬令时'
}

const wall = computed(() => parseWallTime(input.value))
const resolution = computed(() =>
  wall.value ? resolveWallTime(wall.value, source.value.id) : null
)
const instant = computed(() => {
  const result = resolution.value
  if (!result) return null
  if (result.kind === 'ambiguous') {
    return result.alternatives[Math.min(occurrence.value, result.alternatives.length - 1)]
  }
  return result.ts
})

const viewSrc = computed(() => (instant.value == null ? null : describe(instant.value, source.value)))
const viewTgt = computed(() => (instant.value == null ? null : describe(instant.value, target.value)))

function zoneMeta(view, zone) {
  if (!view) return formatOffset(getOffsetMinutes(nowTs.value, zone.id))
  const abbr = view.abbr && view.abbr !== view.offsetText ? ` ${view.abbr}` : ''
  return `${view.offsetText}${abbr}`
}

const sourceMeta = computed(() => zoneMeta(viewSrc.value, source.value))
const targetMeta = computed(() => zoneMeta(viewTgt.value, target.value))

const wallText = computed(() => {
  if (!wall.value) return ''
  return `${wall.value.month}月${wall.value.day}日 ${pad(wall.value.hour)}:${pad(wall.value.minute)}`
})

const gapText = computed(() => formatDuration(resolution.value?.shiftMinutes ?? 0))

const relativeText = computed(() => {
  const from = viewSrc.value
  const to = viewTgt.value
  if (!from || !to) return ''
  const diff = to.offset - from.offset
  const direction = diff === 0 ? '与源时区同步' : diff > 0 ? `快 ${formatDuration(diff)}` : `慢 ${formatDuration(diff)}`
  const dayDiff = Math.round(
    (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / 86400000
  )
  const dayText = dayDiff === 0 ? '' : dayDiff > 0 ? ' · 日期晚一天' : ' · 日期早一天'
  return `${target.value.label}比${source.value.label}${direction}${dayText}`
})

const nowClock = computed(() => {
  const ts = nowTs.value
  return ['beijing', 'eastern'].map((key) => {
    const zone = ZONES[key]
    const view = describe(ts, zone)
    return {
      key,
      label: zone.label,
      time: `${view.timeText}:${view.secondText}`,
      meta: `${view.shortDate} ${view.weekday} · ${view.abbr}`
    }
  })
})

function isoText(ts) {
  return new Date(ts).toISOString().slice(0, 19) + 'Z'
}

function zoneTag(view, zone) {
  const abbr = view.abbr && view.abbr !== view.offsetText ? ` ${view.abbr}` : ''
  return `${view.offsetText}${abbr} ${zone.label}`
}

const COPY_PREF_KEY = 'timebridge.copy-format'

function readPref(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}

function writePref(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* 忽略：无持久化也能正常使用 */
  }
}

const defaultFormatKey = ref(readPref(COPY_PREF_KEY, 'target'))

const copyFormats = computed(() => {
  const from = viewSrc.value
  const to = viewTgt.value
  if (!from || !to) return []
  const s = source.value
  const t = target.value
  return [
    {
      key: 'plain',
      label: '一句话',
      text: `${s.label} ${from.iso} ${from.timeText} → ${t.label} ${to.iso} ${to.timeText}`
    },
    {
      key: 'zone',
      label: '带时区与偏移',
      text: `${from.iso} ${from.timeText}（${zoneTag(from, s)}）→ ${to.iso} ${to.timeText}（${zoneTag(to, t)}）`
    },
    {
      key: 'cn',
      label: '中文年月日',
      text: `${from.dateText} ${from.weekday} ${from.timeText}（${s.title}）→ ${to.dateText} ${to.weekday} ${to.timeText}（${t.title}）`
    },
    {
      key: 'target',
      label: '只要目标时间',
      text: `${to.iso} ${to.timeText}`
    },
    {
      key: 'iso',
      label: 'ISO 8601（UTC）',
      text: isoText(to.ts)
    }
  ]
})

const defaultFormat = computed(
  () =>
    copyFormats.value.find((format) => format.key === defaultFormatKey.value) ??
    copyFormats.value.find((format) => format.key === 'target') ??
    null
)

const copyDefaultTitle = computed(() =>
  defaultFormat.value ? `复制为：${defaultFormat.value.label}` : '复制'
)

function setDefaultFormat(key) {
  defaultFormatKey.value = key
  writePref(COPY_PREF_KEY, key)
}

function setNow() {
  input.value = toInputValue(Date.now(), source.value.id)
}

function setToday(hour) {
  const p = zoneParts(Date.now(), source.value.id)
  input.value = `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(hour)}:00`
}

function swap() {
  const ts = instant.value
  const next = targetKey.value
  sourceKey.value = next
  occurrence.value = 0
  if (ts == null) setNow()
  else input.value = toInputValue(ts, ZONES[next].id)
}

function altLabel(altTs) {
  const view = describe(altTs, source.value)
  return `${view.timeText} ${view.abbr}（${view.isDST ? '夏令时' : '冬令时'}，${view.offsetText}）`
}

function fallbackCopy(text) {
  const area = document.createElement('textarea')
  area.value = text
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  document.execCommand('copy')
  document.body.removeChild(area)
}

let copiedTimer = null

async function copyAs(text) {
  if (!text) return
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text)
    else fallbackCopy(text)
  } catch {
    fallbackCopy(text)
  }
  copyMenuOpen.value = false
  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copied.value = false), 1400)
}

function copyDefault() {
  const item = defaultFormat.value
  if (item) copyAs(item.text)
  else openCopyMenu()
}

function closeCopyMenu() {
  copyMenuOpen.value = false
}

function onWindowScroll(event) {
  const target = event.target
  if (target instanceof Node && copyMenuEl.value?.contains(target)) return
  closeCopyMenu()
}

function placeCopyMenu() {
  const trigger = copyWrapEl.value?.getBoundingClientRect()
  const menu = copyMenuEl.value
  if (!trigger || !menu) return

  const gap = 8
  const margin = 12
  const topLimit = 48 // 让开窗口标题栏按钮
  const width = menu.offsetWidth || 340
  const height = menu.scrollHeight
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight

  let left = trigger.right - width
  left = Math.max(margin, Math.min(left, viewportWidth - width - margin))

  const spaceBelow = viewportHeight - trigger.bottom - gap - margin
  const spaceAbove = trigger.top - gap - topLimit

  let vertical
  if (height <= spaceBelow) {
    vertical = { top: `${Math.round(trigger.bottom + gap)}px`, bottom: 'auto' }
  } else if (height <= spaceAbove) {
    vertical = { top: 'auto', bottom: `${Math.round(viewportHeight - trigger.top + gap)}px` }
  } else if (spaceBelow >= spaceAbove) {
    vertical = { top: `${Math.round(trigger.bottom + gap)}px`, bottom: 'auto' }
  } else {
    vertical = { top: 'auto', bottom: `${Math.round(viewportHeight - trigger.top + gap)}px` }
  }

  copyMenuStyle.value = {
    left: `${Math.round(left)}px`,
    ...vertical,
    maxHeight: `${Math.round(Math.max(140, Math.max(spaceBelow, spaceAbove)))}px`
  }
}

async function openCopyMenu() {
  if (!copyFormats.value.length) return
  copyMenuReady.value = false
  copyMenuOpen.value = true
  await nextTick()
  placeCopyMenu()
  copyMenuReady.value = true
}

function toggleCopyMenu() {
  if (copyMenuOpen.value) copyMenuOpen.value = false
  else openCopyMenu()
}

function onDocumentPointerDown(event) {
  if (copyWrapEl.value && !copyWrapEl.value.contains(event.target)) copyMenuOpen.value = false
}

function onDocumentKeydown(event) {
  if (event.key === 'Escape') copyMenuOpen.value = false
}

watch(input, () => {
  occurrence.value = 0
  copied.value = false
  copyMenuOpen.value = false
})

let clockTimer = null

onMounted(() => {
  setNow()
  clockTimer = setInterval(() => (nowTs.value = Date.now()), 1000)
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onDocumentKeydown)
  window.addEventListener('resize', closeCopyMenu)
  window.addEventListener('scroll', onWindowScroll, true)
})

onBeforeUnmount(() => {
  clearInterval(clockTimer)
  clearTimeout(copiedTimer)
  clearTimeout(cardFlashTimer)
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onDocumentKeydown)
  window.removeEventListener('resize', closeCopyMenu)
  window.removeEventListener('scroll', onWindowScroll, true)
})
</script>

<template>
  <div class="shell">
    <div class="dragbar"></div>

    <header class="top">
      <div class="brand">
        <img class="mark" :src="iconUrl" alt="时区桥" />
        <div>
          <h1>时区桥 <span class="en">TimeBridge</span></h1>
          <p>北京时间 ⇄ 美东时间 · 自动识别夏令时</p>
        </div>
      </div>

      <div class="clocks">
        <div v-for="clock in nowClock" :key="clock.key" class="clock">
          <div class="clock-city">{{ clock.label }}</div>
          <div class="clock-time">{{ clock.time }}</div>
          <div class="clock-meta">{{ clock.meta }}</div>
        </div>
      </div>
    </header>

    <main class="board">
      <section class="card" :class="'accent-' + source.accent">
        <div class="card-head">
          <span class="head-left">
            <span class="tag">源时区 · {{ source.title }}</span>
            <span v-if="source.hasDST && viewSrc" class="state">{{ stateLabel(viewSrc, source) }}</span>
          </span>
          <span class="card-meta">{{ sourceMeta }}</span>
        </div>

        <div class="input-wrap">
          <input
            v-model="input"
            class="dt"
            type="text"
            placeholder="2026-11-27 09:00"
            spellcheck="false"
            autocomplete="off"
          />
          <DateTimePicker v-model="input" @confirm="flashResult" />
        </div>

        <p v-if="!wall" class="note hint-error">请输入完整的日期与时间，例如 2026-11-27 09:00。</p>

        <p v-else-if="resolution?.kind === 'gap'" class="note warn">
          {{ source.label }} {{ wallText }} 并不存在：夏令时开始，当地时间跳过了一小时。
          已顺延 {{ gapText }}，按 {{ viewSrc?.timeText }} 计算。
        </p>

        <div v-else-if="resolution?.kind === 'ambiguous'" class="note warn">
          <p>{{ source.label }} {{ wallText }} 出现了两次（夏令时结束，时钟回拨一小时），请选择其中一次：</p>
          <div class="choices">
            <label v-for="(alt, index) in resolution.alternatives" :key="alt" class="choice">
              <input v-model="occurrence" type="radio" :value="index" />
              <span>第{{ index + 1 }}次 · {{ altLabel(alt) }}</span>
            </label>
          </div>
        </div>

        <div class="chips">
          <button class="chip" @click="setNow">此刻</button>
          <button class="chip" @click="setToday(9)">今天 09:00</button>
          <button class="chip" @click="setToday(20)">今天 20:00</button>
        </div>
      </section>

      <div class="switch">
        <button class="swap" title="互换转换方向" @click="swap">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
            stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 8h13l-3.2-3.2" />
            <path d="M20 16H7l3.2 3.2" />
          </svg>
        </button>
        <span class="switch-hint">{{ source.label }} → {{ target.label }}</span>
      </div>

      <section class="card result" :class="['accent-' + target.accent, { flash: cardFlash }]">
        <div class="card-head">
          <span class="head-left">
            <span class="tag">目标 · {{ target.title }}</span>
            <span v-if="target.hasDST && viewTgt" class="state">{{ stateLabel(viewTgt, target) }}</span>
          </span>
          <span class="card-meta">{{ targetMeta }}</span>
        </div>

        <template v-if="viewTgt">
          <div class="big">
            <div class="big-date">
              {{ viewTgt.dateText }}<span class="weekday">{{ viewTgt.weekday }}</span>
            </div>
            <div class="big-time">
              {{ viewTgt.timeText }}<span class="big-sec">:{{ viewTgt.secondText }}</span>
            </div>
          </div>

          <div class="result-foot">
            <p class="relative">{{ relativeText }}</p>

            <div ref="copyWrapEl" class="copy-wrap">
              <div class="copy-group" :class="{ active: copyMenuOpen }">
                <button class="copy-main" :title="copyDefaultTitle" @click="copyDefault">
                  {{ copied ? '已复制' : '复制时间' }}
                </button>
                <button class="copy-toggle" title="选择复制格式" @click="toggleCopyMenu">
                  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor"
                    stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
              </div>

              <div
                v-if="copyMenuOpen"
                ref="copyMenuEl"
                class="copy-menu"
                :class="{ ready: copyMenuReady }"
                :style="copyMenuStyle"
              >
                <div
                  v-for="item in copyFormats"
                  :key="item.key"
                  class="copy-row"
                  :class="{ current: item.key === defaultFormatKey }"
                >
                  <button type="button" class="copy-item" @click="copyAs(item.text)">
                    <span class="copy-label">
                      {{ item.label }}
                      <span v-if="item.key === defaultFormatKey" class="copy-badge">默认</span>
                    </span>
                    <span class="copy-preview">{{ item.text }}</span>
                  </button>

                  <button
                    type="button"
                    class="copy-star"
                    :class="{ on: item.key === defaultFormatKey }"
                    :title="item.key === defaultFormatKey ? '当前默认格式' : '设为默认格式'"
                    @click.stop="setDefaultFormat(item.key)"
                  >
                    <svg viewBox="0 0 24 24" width="14" height="14" stroke-linecap="round"
                      stroke-linejoin="round">
                      <path d="M12 3.6l2.62 5.3 5.85.85-4.23 4.12 1 5.83L12 16.95l-5.24 2.75 1-5.83-4.23-4.12 5.85-.85z" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </template>
        <p v-else class="empty">等待有效的输入…</p>
      </section>
    </main>

    <footer class="foot">
      <span>换算基于 IANA 时区数据库，夏令时规则随系统自动更新</span>
      <span v-if="versions">Electron {{ versions.electron }} · Chromium {{ versions.chrome }}</span>
    </footer>
  </div>
</template>

<style scoped>
.shell {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 100%;
  max-width: 1060px;
  margin: 0 auto;
  padding: 62px 30px 22px;
  user-select: none;
}

.dragbar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 44px;
  -webkit-app-region: drag;
  z-index: 50;
}

.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
}

.brand {
  display: flex;
  align-items: center;
  gap: 14px;
}

.mark {
  display: block;
  width: 44px;
  height: 44px;
  filter: drop-shadow(0 8px 14px rgba(13, 142, 166, 0.3));
}

.brand h1 {
  margin: 0;
  font-size: 19px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.brand .en {
  margin-left: 6px;
  font-size: 12px;
  font-weight: 400;
  letter-spacing: 0.12em;
  color: var(--faint);
  text-transform: uppercase;
}

.brand p {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--muted);
}

.clocks {
  display: flex;
  gap: 10px;
}

.clock {
  min-width: 128px;
  padding: 8px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--panel);
}

.clock-city {
  font-size: 11px;
  color: var(--faint);
  letter-spacing: 0.08em;
}

.clock-time {
  font-family: 'Cascadia Mono', Consolas, 'SF Mono', monospace;
  font-size: 18px;
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
}

.clock-meta {
  font-size: 10.5px;
  color: var(--muted);
}

.board {
  display: grid;
  grid-template-columns: 1fr 84px 1fr;
  gap: 14px;
  align-items: stretch;
}

.card {
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 18px 20px;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: var(--card-bg);
  box-shadow: var(--shadow-card);
}

.card::before {
  content: '';
  position: absolute;
  inset: 0 20px auto;
  height: 2px;
  border-radius: 0 0 2px 2px;
  background: linear-gradient(90deg, transparent, var(--accent), transparent);
  opacity: 0.9;
}

.card.result::after {
  content: '';
  position: absolute;
  inset: -1px;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0;
  box-shadow: 0 0 0 2px var(--accent), 0 12px 32px -16px var(--accent);
}

.card.result.flash::after {
  animation: card-flash 0.72s ease-out;
}

@keyframes card-flash {
  0% {
    opacity: 0.9;
    transform: scale(1);
  }
  100% {
    opacity: 0;
    transform: scale(1.012);
  }
}

.accent-cyan {
  --accent: var(--cyan);
  --accent-soft: rgba(13, 142, 166, 0.12);
}

.accent-amber {
  --accent: var(--amber);
  --accent-soft: rgba(201, 122, 18, 0.13);
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 11.5px;
}

.head-left {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.tag {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: #344054;
  letter-spacing: 0.04em;
}

.tag::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 10px var(--accent);
}

.card-meta {
  color: var(--faint);
  font-variant-numeric: tabular-nums;
}

.input-wrap {
  position: relative;
  margin-top: 14px;
}

.dt {
  width: 100%;
  padding: 11px 46px 11px 13px;
  border: 1px solid var(--line-strong);
  border-radius: 12px;
  background: var(--field-bg);
  color: var(--text);
  font-size: 20px;
  font-variant-numeric: tabular-nums;
  outline: none;
  user-select: text;
  transition: border-color 0.18s, box-shadow 0.18s;
}

.dt::placeholder {
  color: #b6bfcc;
}

.dt:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
}

.chip {
  padding: 5px 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--panel);
  color: var(--muted);
  font-size: 12px;
  transition: all 0.18s;
}

.chip:hover {
  color: var(--text);
  border-color: var(--line-strong);
  background: var(--panel-strong);
}

.note {
  margin: 14px 0 0;
  font-size: 12px;
  line-height: 1.65;
  color: var(--muted);
}

.note.warn {
  padding: 10px 12px;
  border: 1px solid #f2d597;
  border-radius: 10px;
  background: #fffaf0;
  color: #8a5a00;
}

.note.hint-error {
  color: #b54708;
}

.note.warn p {
  margin: 0;
}

.choices {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 9px;
}

.choice {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--text);
  cursor: pointer;
}

.choice input {
  accent-color: var(--accent);
  cursor: pointer;
}

.switch {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 9px;
}

.swap {
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border: 1px solid var(--line-strong);
  border-radius: 50%;
  background: var(--panel-strong);
  color: var(--muted);
  transition: transform 0.3s ease, color 0.18s, border-color 0.18s;
}

.swap:hover {
  color: var(--cyan);
  border-color: var(--cyan);
  transform: rotate(180deg);
}

.swap:active {
  transform: rotate(180deg) scale(0.94);
}

.switch-hint {
  max-width: 92px;
  font-size: 10.5px;
  line-height: 1.5;
  text-align: center;
  color: var(--faint);
}

.result .big {
  margin-top: 16px;
}

.big-date {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
  color: var(--muted);
}

.weekday {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11px;
}

.state {
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--accent);
  color: #fff;
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.big-time {
  margin-top: 5px;
  font-family: 'Cascadia Mono', Consolas, 'SF Mono', monospace;
  font-size: 44px;
  font-weight: 600;
  line-height: 1.12;
  letter-spacing: 0.01em;
  font-variant-numeric: tabular-nums;
}

.big-sec {
  font-size: 22px;
  font-weight: 400;
  color: var(--faint);
}

.result-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px dashed var(--line);
}

.relative {
  margin: 0;
  font-size: 12.5px;
  color: var(--muted);
}

.copy-wrap {
  position: relative;
}

.copy-group {
  display: inline-flex;
  align-items: stretch;
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  overflow: hidden;
  transition: border-color 0.18s;
}

.copy-group:hover,
.copy-group.active {
  border-color: var(--accent);
}

.copy-main,
.copy-toggle {
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: 11.5px;
  transition: color 0.18s, background 0.18s;
}

.copy-main {
  padding: 5px 10px 5px 11px;
}

.copy-toggle {
  display: grid;
  place-items: center;
  padding: 0 7px;
  border-left: 1px solid var(--line);
}

.copy-group:hover .copy-main,
.copy-group:hover .copy-toggle,
.copy-group.active .copy-main,
.copy-group.active .copy-toggle {
  color: var(--accent);
}

.copy-toggle:hover,
.copy-group.active .copy-toggle {
  background: var(--accent-soft);
}

.copy-menu {
  position: fixed;
  z-index: 90;
  width: 340px;
  padding: 5px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 22px 44px -20px rgba(16, 24, 40, 0.3), 0 2px 6px rgba(16, 24, 40, 0.05);
  overflow-y: auto;
  overscroll-behavior: contain;
  visibility: hidden;
}

.copy-menu.ready {
  visibility: visible;
}

.copy-row {
  display: flex;
  align-items: stretch;
  border-radius: 8px;
  transition: background 0.14s;
}

.copy-row:hover {
  background: #f3f7fb;
}

.copy-item {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
  padding: 6px 4px 6px 10px;
  border: 0;
  border-radius: 8px 0 0 8px;
  background: transparent;
  text-align: left;
}

.copy-star {
  display: grid;
  place-items: center;
  align-self: center;
  flex: none;
  width: 26px;
  height: 26px;
  margin-right: 4px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #cbd5e1;
  opacity: 0;
  transition: opacity 0.15s, color 0.15s, background 0.15s;
}

.copy-row:hover .copy-star,
.copy-star.on {
  opacity: 1;
}

.copy-star.on {
  color: var(--accent);
}

.copy-star:hover {
  background: var(--accent-soft);
  color: var(--accent);
}

.copy-star svg {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
}

.copy-star.on svg {
  fill: currentColor;
}

.copy-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}

.copy-badge {
  padding: 0 6px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
}

.copy-preview {
  max-width: 100%;
  font-size: 11px;
  line-height: 1.45;
  color: var(--faint);
  font-variant-numeric: tabular-nums;
  white-space: normal;
  word-break: break-word;
}

.empty {
  margin: 26px 0 20px;
  font-size: 13px;
  color: var(--faint);
}

.foot {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: auto;
  font-size: 11px;
  color: var(--faint);
}

@media (max-width: 880px) {
  .board {
    grid-template-columns: 1fr;
  }

  .switch {
    flex-direction: row;
    gap: 12px;
  }

  .status-grid {
    grid-template-columns: 1fr;
  }
}
</style>
