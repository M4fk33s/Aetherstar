import { useCaptureLevel } from '../audio/vu/useCaptureLevel'
import { ringExtraPxFor } from './micRing'

interface MicLevelRingProps {
  /** The picked player's mic: its device, or null for a mic with no input configured. */
  deviceId: string | null
  channelIndex: number
  /** The rim's colour (the mic's own). */
  color: string
  /** Corner radius of the box this fills: the rim's inner edge. */
  radius: number
  /** How thick the rim gets at full level, in px. */
  maxExtraPx: number
  reducedMotion: boolean
}

/**
 * The rim, thickening with the singer's voice.
 *
 * An overlay that fills the rim's inside edge and draws an inset band of the
 * rim's colour, so it reads as the rim itself growing inwards over the
 * avatar's edge. Drawn this way rather than by changing the rim's border width
 * because it moves nothing: the badge's footprint, the avatar's size and the
 * grid's gutters (assignLayout) are exactly what they were, and a loud note
 * costs one repaint of one small box.
 *
 * It owns the level subscription for the same reason SlotLevelMeter does: a
 * live capture pushes a level many times a second, and subscribed from the
 * badge or the screen, every one would re-render the whole grid.
 */
export function MicLevelRing({ deviceId, channelIndex, color, radius, maxExtraPx, reducedMotion }: MicLevelRingProps) {
  const rms = useCaptureLevel(deviceId, channelIndex)
  const extra = ringExtraPxFor(rms, maxExtraPx)

  return (
    <span
      aria-hidden="true"
      data-testid="mic-level-ring"
      data-extra-px={extra}
      style={{
        position: 'absolute',
        inset: 0,
        borderRadius: radius,
        pointerEvents: 'none',
        boxShadow: `inset 0 0 0 ${extra}px ${color}`,
        // Short, so it follows the voice instead of lagging it; none under
        // reduced motion, where it simply steps (the level is information,
        // not decoration, so it is not removed).
        transition: reducedMotion ? 'none' : 'box-shadow 80ms linear',
      }}
    />
  )
}
