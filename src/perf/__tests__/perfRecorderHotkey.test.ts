import { describe, expect, it } from 'vitest'
import { isRecorderHotkey } from '../PerfRecorderHost'

const key = (overrides: Partial<Parameters<typeof isRecorderHotkey>[0]>) => ({
  ctrlKey: true,
  shiftKey: true,
  altKey: false,
  metaKey: false,
  key: 'F9',
  ...overrides,
})

describe('isRecorderHotkey', () => {
  it('is Ctrl+Shift+F9', () => {
    expect(isRecorderHotkey(key({}))).toBe(true)
  })

  it('is not F9 on its own, or with only one modifier', () => {
    expect(isRecorderHotkey(key({ ctrlKey: false, shiftKey: false }))).toBe(false)
    expect(isRecorderHotkey(key({ shiftKey: false }))).toBe(false)
    expect(isRecorderHotkey(key({ ctrlKey: false }))).toBe(false)
  })

  it('is not that chord with another modifier held, or another key', () => {
    expect(isRecorderHotkey(key({ altKey: true }))).toBe(false)
    expect(isRecorderHotkey(key({ metaKey: true }))).toBe(false)
    expect(isRecorderHotkey(key({ key: 'F8' }))).toBe(false)
  })
})
