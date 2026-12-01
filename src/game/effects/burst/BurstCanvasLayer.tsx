import { useEffect, useRef } from 'react'
import { mountBurstRenderer } from './burstRenderer'

/**
 * The one canvas every lane's hit bursts are drawn into (see burstRenderer.ts).
 *
 * Mounted once by the Stage, above the note lanes and below the countdown. It
 * takes no pointer events and costs nothing while no burst is alive. Where
 * WebGL2 is unavailable it simply never reports ready, and each lane keeps
 * drawing its own bursts with CSS.
 */
export function BurstCanvasLayer() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    return mountBurstRenderer(canvas)
  }, [])

  return (
    <canvas
      ref={canvasRef}
      data-testid="burst-canvas"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  )
}
