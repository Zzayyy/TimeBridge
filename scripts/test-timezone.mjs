import assert from 'node:assert/strict'
import {
  dstState,
  getOffsetMinutes,
  nextTransition,
  parseWallTime,
  resolveWallTime,
  zoneParts
} from '../src/renderer/src/lib/timezone.mjs'

const BJ = 'Asia/Shanghai'
const NY = 'America/New_York'

function iso(ts) {
  return new Date(ts).toISOString().slice(0, 16).replace('T', ' ')
}

function wall(ts, timeZone) {
  const p = zoneParts(ts, timeZone)
  const pad = (n) => String(n).padStart(2, '0')
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`
}

function check(name, fn) {
  fn()
  console.log('  ok  ' + name)
}

// 1. 北京 2026-11-27 09:00 → 美东应为 2026-11-26 20:00（EST，UTC-5）
check('北京冬季 09:00 → 美东前一天 20:00', () => {
  const r = resolveWallTime(parseWallTime('2026-11-27T09:00'), BJ)
  assert.equal(wall(r.ts, NY), '2026-11-26 20:00')
  assert.equal(getOffsetMinutes(r.ts, NY), -300)
  assert.equal(dstState(r.ts, NY).isDST, false)
})

// 2. 北京 2026-07-15 12:00 → 美东 2026-07-15 00:00（EDT，UTC-4）
check('北京夏季 12:00 → 美东 00:00（夏令时）', () => {
  const r = resolveWallTime(parseWallTime('2026-07-15T12:00'), BJ)
  assert.equal(wall(r.ts, NY), '2026-07-15 00:00')
  assert.equal(getOffsetMinutes(r.ts, NY), -240)
  assert.equal(dstState(r.ts, NY).isDST, true)
})

// 3. 美东 02:30 在两个时区都不该被自动改成别的值（北京侧不跳变）
check('北京 02:30 正常存在', () => {
  const r = resolveWallTime(parseWallTime('2027-03-14T02:30'), BJ)
  assert.equal(r.kind, 'normal')
  assert.equal(iso(r.ts), '2027-03-13 18:30')
})

// 4. 美东夏令时开始：02:30 不存在，顺延到 03:30 EDT
check('美东 2027-03-14 02:30 不存在 → 顺延 03:30 EDT', () => {
  const r = resolveWallTime(parseWallTime('2027-03-14T02:30'), NY)
  assert.equal(r.kind, 'gap')
  assert.equal(r.shiftMinutes, 60)
  assert.equal(iso(r.ts), '2027-03-14 07:30')
  assert.equal(wall(r.ts, NY), '2027-03-14 03:30')
  assert.equal(getOffsetMinutes(r.ts, NY), -240)
})

// 5. 美东夏令时结束：01:30 出现两次
check('美东 2026-11-01 01:30 出现两次', () => {
  const r = resolveWallTime(parseWallTime('2026-11-01T01:30'), NY)
  assert.equal(r.kind, 'ambiguous')
  assert.equal(r.alternatives.length, 2)
  assert.equal(iso(r.alternatives[0]), '2026-11-01 05:30')
  assert.equal(iso(r.alternatives[1]), '2026-11-01 06:30')
  assert.equal(getOffsetMinutes(r.alternatives[0], NY), -240)
  assert.equal(getOffsetMinutes(r.alternatives[1], NY), -300)
})

// 6. 来回换算保持稳定
check('北京 ⇄ 美东 往返一致', () => {
  const forward = resolveWallTime(parseWallTime('2026-11-27T09:00'), BJ)
  const back = resolveWallTime(parseWallTime('2026-11-26T20:00'), NY)
  assert.equal(forward.ts, back.ts)
})

// 7. 下一次切换
check('美东下一次切换是 2027-03-14', () => {
  const next = nextTransition(Date.UTC(2026, 10, 27), NY)
  assert.equal(iso(next.ts), '2027-03-14 07:00')
  assert.equal(next.offsetBefore, -300)
  assert.equal(next.offsetAfter, -240)
})

check('北京没有夏令时切换', () => {
  assert.equal(nextTransition(Date.UTC(2026, 10, 27), BJ), null)
})

check('非法日期被拒绝', () => {
  assert.equal(parseWallTime('2026-02-30T10:00'), null)
  assert.equal(parseWallTime('2026-11-27'), null)
  assert.equal(parseWallTime('2026-11-27T24:00'), null)
})

console.log('\n全部通过')
