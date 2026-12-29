import { afterEach, describe, expect, it, vi } from 'vitest'
import { claimPreparedVideo, disposePreparedVideo, peekPreparedVideo, prepareVideo } from '../videoPreload'

vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})

afterEach(() => disposePreparedVideo())

describe('videoPreload', () => {
  it('keeps one muted element per url until it is claimed', () => {
    prepareVideo('a.mp4', 0)
    const element = peekPreparedVideo('a.mp4')!
    expect(element.muted).toBe(true)
    prepareVideo('a.mp4', 0)
    expect(peekPreparedVideo('a.mp4')).toBe(element)
    claimPreparedVideo(element)
    expect(peekPreparedVideo('a.mp4')).toBeNull()
  })

  it('releases the previous one when another is prepared, and on dispose', () => {
    prepareVideo('a.mp4', 0)
    const first = peekPreparedVideo('a.mp4')!
    prepareVideo('b.mp4', 0)
    expect(first.getAttribute('src')).toBeNull()
    const second = peekPreparedVideo('b.mp4')!
    disposePreparedVideo()
    expect(second.getAttribute('src')).toBeNull()
    expect(peekPreparedVideo('b.mp4')).toBeNull()
  })
})
