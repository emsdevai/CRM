import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isDay,
  addDays,
  addWorkingDays,
  daysBetween,
  endOfMonth,
  endOfWeek,
  financialYearLabel,
  finishDaySlash,
  formatDaySlash,
  parseDaySlash,
  typeDaySlash,
  isLateClockIn,
  istDayStart,
  startOfFinancialYear,
  startOfMonth,
  startOfWeek,
  toISTDate,
  todayIST,
} from '../src/lib/utils/dates'

test('today is taken in India time, not server (UTC) time', () => {
  // 19:00 UTC on the 12th is already 00:30 on the 13th in India
  assert.equal(todayIST(new Date('2026-12-12T19:00:00Z')), '2026-12-13')
  assert.equal(todayIST(new Date('2026-12-12T18:29:59Z')), '2026-12-12')
  assert.equal(toISTDate('2026-03-31T18:30:00Z'), '2026-04-01')
})

test('day arithmetic crosses month and year ends', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2028-03-01', -1), '2028-02-29')
  assert.equal(daysBetween('2026-12-12', '2026-12-09'), -3)
  assert.equal(daysBetween('2026-12-12', '2026-12-12'), 0)
})

test('working days skip Sundays only', () => {
  // 2026-12-12 is a Saturday
  assert.equal(addWorkingDays('2026-12-12', 1), '2026-12-14')
  assert.equal(addWorkingDays('2026-12-12', 15), '2026-12-30')
  assert.equal(addWorkingDays('2026-12-12', 0), '2026-12-12')
})

test('weeks run Monday to Sunday', () => {
  assert.equal(startOfWeek('2026-12-12'), '2026-12-07')
  assert.equal(endOfWeek('2026-12-12'), '2026-12-13')
  assert.equal(startOfWeek('2026-12-13'), '2026-12-07') // Sunday belongs to the week that started Monday
  assert.equal(startOfWeek('2026-12-14'), '2026-12-14')
})

test('month and financial-year boundaries', () => {
  assert.equal(startOfMonth('2026-12-12'), '2026-12-01')
  assert.equal(endOfMonth('2026-12-12'), '2026-12-31')
  assert.equal(endOfMonth('2028-02-10'), '2028-02-29')
  assert.equal(financialYearLabel('2026-03-31'), '25-26')
  assert.equal(financialYearLabel('2026-04-01'), '26-27')
  assert.equal(startOfFinancialYear('2027-01-15'), '2026-04-01')
})

test('India day start as a UTC instant, and printed date format', () => {
  assert.equal(istDayStart('2026-12-12'), '2026-12-11T18:30:00.000Z')
  assert.equal(formatDaySlash('2025-05-29'), '29/05/2025')
})

test('a late clock-in is judged by India time, whatever clock the server uses', () => {
  // 04:00 UTC is 09:30 in India
  assert.equal(isLateClockIn(new Date('2026-12-24T04:00:00Z'), '09:30'), false)
  assert.equal(isLateClockIn(new Date('2026-12-24T04:01:00Z'), '09:30'), true)
  assert.equal(isLateClockIn(new Date('2026-12-24T05:30:00Z'), '09:30:00'), true)
  assert.equal(isLateClockIn(new Date('2026-12-23T18:35:00Z'), '09:30'), false) // 00:05 in India
})

test('a missing or unreadable clock-in time falls back to 09:30', () => {
  for (const setting of [null, undefined, '', 'soon']) {
    assert.equal(isLateClockIn(new Date('2026-12-24T04:00:00Z'), setting), false)
    assert.equal(isLateClockIn(new Date('2026-12-24T04:01:00Z'), setting), true)
  }
})

test('only real calendar days are accepted', () => {
  assert.equal(isDay('2028-02-29'), true)
  for (const wrong of ['2026-02-29', '2026-13-01', '26-12-2026', '2026-12-26T00:00', '', null, 5]) assert.equal(isDay(wrong), false)
})

test('a date is typed as dd/mm/yyyy', () => {
  // key by key, the slashes come by themselves
  let text = ''
  for (const key of '05012027') text = typeDaySlash(text + key, text)
  assert.equal(text, '05/01/2027')
  assert.equal(parseDaySlash(text), '2027-01-05') // 5 January, not 1 May
  text = ''
  for (const key of '5/1/2027') text = typeDaySlash(text + key, text)
  assert.equal(text, '05/01/2027')
  assert.equal(typeDaySlash('05/01', '05/01/'), '05/01') // deleting is left alone
  assert.equal(typeDaySlash('2027-01-05'), '05/01/2027') // pasted
  assert.equal(typeDaySlash('5-1-2027'), '05/01/2027')
  assert.equal(finishDaySlash('05/01/27'), '05/01/2027')
  for (const wrong of ['', '31/02/2027', '12/31/2027', '05/01/202', '05/01/0027']) assert.equal(parseDaySlash(wrong), null)
})
