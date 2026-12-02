/**
 * 纯日期/时区工具，全部基于 IANA 时区数据库（通过 Intl 实现），
 * 因此夏令时（DST）切换由系统时区数据库自动决定，无需手写规则。
 */

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const partsFormatterCache = new Map()
const nameFormatterCache = new Map()
const monthTransitionCache = new Map()

function partsFormatter(timeZone) {
  let formatter = partsFormatterCache.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
    partsFormatterCache.set(timeZone, formatter)
  }
  return formatter
}

function nameFormatter(timeZone) {
  let formatter = nameFormatterCache.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
    nameFormatterCache.set(timeZone, formatter)
  }
  return formatter
}

function pad(value) {
  return String(value).padStart(2, '0')
}

/**
 * 某一瞬间在指定时区的“挂钟时间”。
 */
export function zoneParts(ts, timeZone) {
  const raw = partsFormatter(timeZone).formatToParts(new Date(ts))
  const fields = {}
  for (const part of raw) {
    if (part.type !== 'literal') fields[part.type] = Number(part.value)
  }
  const weekday = new Date(Date.UTC(fields.year, fields.month - 1, fields.day)).getUTCDay()
  return {
    year: fields.year,
    month: fields.month,
    day: fields.day,
    hour: fields.hour,
    minute: fields.minute,
    second: fields.second,
    weekday
  }
}

/**
 * 指定瞬间在该时区的 UTC 偏移（分钟，东为正）。夏令时已由 ICU 处理。
 */
export function getOffsetMinutes(ts, timeZone) {
  const p = zoneParts(ts, timeZone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return Math.round((asUtc - Math.floor(ts / 1000) * 1000) / MINUTE)
}

export function formatOffset(minutes) {
  const sign = minutes >= 0 ? '+' : '-'
  const total = Math.abs(minutes)
  const hours = Math.floor(total / 60)
  const rest = total % 60
  return `UTC${sign}${hours}${rest ? ':' + pad(rest) : ''}`
}

/**
 * 时区缩写，例如 EST / EDT；没有常用缩写时返回 GMT+8 之类的形式。
 */
export function zoneAbbr(ts, timeZone) {
  const part = nameFormatter(timeZone)
    .formatToParts(new Date(ts))
    .find((item) => item.type === 'timeZoneName')
  return part ? part.value : ''
}

/**
 * 判断某一瞬间是否处于夏令时。
 * 做法：取当年 1 月和 7 月偏移中较小者为标准偏移，实际偏移大于它即为夏令时。
 */
export function dstState(ts, timeZone) {
  const year = zoneParts(ts, timeZone).year
  const january = getOffsetMinutes(Date.UTC(year, 0, 1), timeZone)
  const july = getOffsetMinutes(Date.UTC(year, 6, 1), timeZone)
  const standardOffset = Math.min(january, july)
  const offset = getOffsetMinutes(ts, timeZone)
  return {
    offset,
    standardOffset,
    isDST: offset > standardOffset,
    delta: offset - standardOffset
  }
}

/**
 * 把“某时区的挂钟时间”解析成绝对瞬间。
 * - normal：唯一解
 * - ambiguous：夏令时结束，该时刻出现两次（alternatives 升序，第一个是较早的瞬间）
 * - gap：夏令时开始，该时刻不存在，按切换前的偏移解释并顺延
 */
export function resolveWallTime(wall, timeZone) {
  const { year, month, day, hour, minute, second = 0 } = wall
  const naive = Date.UTC(year, month - 1, day, hour, minute, second)

  const offsets = new Set()
  for (const shiftDays of [-3, -1, 0, 1, 3]) {
    offsets.add(getOffsetMinutes(naive + shiftDays * DAY, timeZone))
  }

  const matches = []
  for (const offset of offsets) {
    const ts = naive - offset * MINUTE
    if (getOffsetMinutes(ts, timeZone) === offset && !matches.includes(ts)) {
      matches.push(ts)
    }
  }
  matches.sort((a, b) => a - b)

  if (matches.length === 1) {
    return { kind: 'normal', ts: matches[0], alternatives: matches, shiftMinutes: 0 }
  }
  if (matches.length > 1) {
    return { kind: 'ambiguous', ts: matches[0], alternatives: matches, shiftMinutes: 0 }
  }

  const offsetBefore = getOffsetMinutes(naive - 2 * DAY, timeZone)
  const offsetAfter = getOffsetMinutes(naive + 2 * DAY, timeZone)
  return {
    kind: 'gap',
    ts: naive - offsetBefore * MINUTE,
    alternatives: [naive - offsetBefore * MINUTE],
    shiftMinutes: offsetAfter - offsetBefore
  }
}

/**
 * 从 fromTs 开始，在 (fromTs, limitTs] 内寻找第一次偏移变化。
 */
function scanTransition(fromTs, timeZone, limitTs) {
  const step = 6 * HOUR
  let previous = fromTs
  let previousOffset = getOffsetMinutes(fromTs, timeZone)

  for (let ts = fromTs + step; ts <= limitTs; ts += step) {
    const offset = getOffsetMinutes(ts, timeZone)
    if (offset !== previousOffset) {
      let lo = previous
      let hi = ts
      while (hi - lo > MINUTE) {
        const mid = lo + Math.floor((hi - lo) / MINUTE / 2) * MINUTE
        if (mid <= lo) break
        if (getOffsetMinutes(mid, timeZone) === previousOffset) lo = mid
        else hi = mid
      }
      return { ts: hi, offsetBefore: previousOffset, offsetAfter: offset }
    }
    previous = ts
    previousOffset = offset
  }
  return null
}

function transitionsForYear(timeZone, year) {
  const key = `${timeZone}|${year}`
  const cached = monthTransitionCache.get(key)
  if (cached) return cached

  const list = []
  const limit = Date.UTC(year + 1, 0, 1)
  let cursor = Date.UTC(year, 0, 1)
  for (;;) {
    const found = scanTransition(cursor, timeZone, limit)
    if (!found) break
    list.push(found)
    cursor = found.ts + MINUTE
  }
  monthTransitionCache.set(key, list)
  return list
}

/**
 * 该瞬间之后的下一次时区偏移切换（夏令时开始/结束）。
 */
export function nextTransition(ts, timeZone) {
  const year = zoneParts(ts, timeZone).year
  const candidates = [
    ...transitionsForYear(timeZone, year),
    ...transitionsForYear(timeZone, year + 1)
  ]
  return candidates.find((item) => item.ts > ts) || null
}

/**
 * 解析 "YYYY-MM-DDTHH:mm(:ss)"，返回挂钟时间对象；非法输入返回 null。
 */
export function parseWallTime(text) {
  const matched = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    String(text || '').trim()
  )
  if (!matched) return null

  const [, year, month, day, hour, minute, second] = matched
  const wall = {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(hour),
    minute: Number(minute),
    second: second ? Number(second) : 0
  }

  const check = new Date(Date.UTC(wall.year, wall.month - 1, wall.day))
  if (
    check.getUTCFullYear() !== wall.year ||
    check.getUTCMonth() !== wall.month - 1 ||
    check.getUTCDate() !== wall.day
  ) {
    return null
  }
  if (wall.hour > 23 || wall.minute > 59 || wall.second > 59) return null
  return wall
}

/**
 * 绝对瞬间 → 输入框显示的挂钟时间字符串（按目标时区）。
 */
export function toInputValue(ts, timeZone) {
  const p = zoneParts(ts, timeZone)
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`
}

export function formatDuration(minutes) {
  const total = Math.abs(minutes)
  const hours = Math.floor(total / 60)
  const rest = total % 60
  return [hours ? `${hours} 小时` : '', rest ? `${rest} 分钟` : ''].filter(Boolean).join(' ') || '0 分钟'
}
