import { describe, expect, it } from 'vitest'
import { forgetLineup, recallLineup, rememberLineup } from '../lineupMemory'

describe('lineupMemory', () => {
  it('keeps the latest line-up, in pick order, as a copy', () => {
    const picked = ['p2', 'p1']
    rememberLineup(picked)
    picked.push('p3')
    expect(recallLineup()).toEqual(['p2', 'p1'])
    rememberLineup(['p3'])
    expect(recallLineup()).toEqual(['p3'])
    forgetLineup()
    expect(recallLineup()).toEqual([])
  })
})
