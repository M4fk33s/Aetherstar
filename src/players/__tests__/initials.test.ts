import { describe, expect, it } from 'vitest'
import { getInitials } from '../initials'

describe('getInitials', () => {
  it('takes the first letter of the first and last word', () => {
    expect(getInitials('Jane Doe')).toBe('JD')
  })

  it('takes the first two letters of a single-word name, so two people called Sam and Sofie differ', () => {
    expect(getInitials('Zephyr')).toBe('ZE')
    expect(getInitials('Sam')).toBe('SA')
    expect(getInitials('Sofie')).toBe('SO')
  })

  it('is just one letter for a one-letter name', () => {
    expect(getInitials('Q')).toBe('Q')
  })

  it('does not cut a name that starts with an emoji or an astral letter in half', () => {
    expect(getInitials('\u{1F3A4}Mic')).toBe('\u{1F3A4}M')
    expect(getInitials('\u{1D4D0}b')).toBe('\u{1D4D0}B')
  })

  it('still uses the first and last word for a name with several', () => {
    expect(getInitials('Jan van der Berg')).toBe('JB')
  })

  it('trims and collapses extra whitespace', () => {
    expect(getInitials('  jane   doe  ')).toBe('JD')
  })

  it('returns an empty string for an empty name', () => {
    expect(getInitials('')).toBe('')
  })
})
