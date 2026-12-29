// One video element, loaded and put on its start position before the stage that
// shows it exists (the medley's next song). The stage adopts the element itself,
// so what was buffered and decoded is not loaded again.
//
// There is only ever one waiting: preparing another releases the one before.

interface Prepared {
  url: string
  element: HTMLVideoElement
}

let waiting: Prepared | null = null

/** Stops a video and lets go of its buffers and decoder. */
export function releaseVideo(element: HTMLVideoElement): void {
  try {
    element.pause()
    element.removeAttribute('src')
    element.load()
  } catch {
    // An element that cannot be reset is still dropped below.
  }
  element.remove()
}

export function disposePreparedVideo(): void {
  if (!waiting) return
  const { element } = waiting
  waiting = null
  releaseVideo(element)
}

/** Starts loading `url`, to be shown from `startSec` of the video. */
export function prepareVideo(url: string, startSec: number): void {
  if (waiting?.url === url) return
  disposePreparedVideo()
  const element = document.createElement('video')
  // Never a sound source: see StageMedia's attachVideo.
  element.setAttribute('muted', '')
  element.defaultMuted = true
  element.muted = true
  element.volume = 0
  element.playsInline = true
  element.preload = 'auto'
  if (startSec > 0) {
    element.addEventListener(
      'loadedmetadata',
      () => {
        // Past its end there is nothing to seek to; the stage's clock loop handles that.
        if (!(startSec >= element.duration)) element.currentTime = startSec
      },
      { once: true },
    )
  }
  element.src = url
  waiting = { url, element }
}

/** The element waiting for `url`, if it loaded without trouble. It stays waiting until claimed. */
export function peekPreparedVideo(url: string): HTMLVideoElement | null {
  return waiting?.url === url && !waiting.element.error ? waiting.element : null
}

/** The caller now owns the element, and releases it. */
export function claimPreparedVideo(element: HTMLVideoElement): void {
  if (waiting?.element === element) waiting = null
}
