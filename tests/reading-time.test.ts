import { expect, it } from 'vitest'
import { dayKey, streak, timeSlices, weekOf } from '../src/reading-time'
it('splits active reading at local midnight and keeps dates in the correct week', () => {
  const start = new Date(2026, 11, 31, 23, 59, 58).getTime()
  expect(timeSlices(start, start + 7000)).toEqual([
    ['2026-12-31', 2000],
    ['2027-01-01', 5000],
  ])
  expect(weekOf(new Date(2027, 0, 3)).map(dayKey)).toEqual([
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
  ])
})
it('streak includes yesterday if reading today has not started yet', () => {
  const log = { '2027-01-02': { a: 20 }, '2027-01-03': { a: 55, b: 40 } }
  expect(streak(log, new Date(2027, 0, 3))).toBe(2)
  expect(streak(log, new Date(2027, 0, 4))).toBe(2)
  expect(streak(log, new Date(2027, 0, 5))).toBe(0)
})
