// The winner's crown: an image file (resultsAssets.ts) so the artwork can be
// replaced without touching code. The box is fixed because the landing is
// aimed at it; a replacement of another shape is fitted, not stretched.
import { motion } from 'framer-motion'
import { du } from '../../scenes/designUnits'
import { easing } from '../../design/tokens'
import { CROWN_BOX_UNITS, CROWN_IMAGE_URL } from '../resultsAssets'
import { BEAT_DURATIONS } from '../resultsChoreography'

function CrownImage() {
  return (
    <img
      src={CROWN_IMAGE_URL}
      alt=""
      aria-hidden="true"
      data-testid="results-crown-image"
      style={{
        width: du(CROWN_BOX_UNITS.width),
        height: du(CROWN_BOX_UNITS.height),
        // Tailwind's preflight gives every img `max-width: 100%`. The crown is absolutely positioned at 50% of
        // whatever it lands on, so its box is only as wide as half of that: over a wide badge that is still
        // more than the crown, over a narrow thing (the medley's initials) it shrank the crown to a third.
        maxWidth: 'none',
        objectFit: 'contain',
        display: 'block',
      }}
    />
  )
}

/** Where the crown's top edge sits relative to what it is placed on, in design units: over a badge, it overlaps the head. */
export const CROWN_TOP_UNITS = -46

/**
 * Falls onto the badge on the crown beat; under reduced motion it is simply there. Positioned against the
 * nearest `relative` ancestor; `topUnits` moves it up or down for something that is not a badge (the medley's initials).
 */
export function Crown({ reduceMotion, topUnits = CROWN_TOP_UNITS }: { reduceMotion: boolean; topUnits?: number }) {
  const position = 'pointer-events-none absolute left-1/2 z-10 -translate-x-1/2'
  if (reduceMotion) {
    return (
      <div data-testid="results-crown" aria-hidden className={position} style={{ top: du(topUnits) }}>
        <CrownImage />
      </div>
    )
  }
  return (
    <motion.div
      data-testid="results-crown"
      aria-hidden
      className={position}
      style={{ top: du(topUnits) }}
      initial={{ y: -170, opacity: 0, rotate: -22, scale: 0.85 }}
      animate={{ y: 0, opacity: 1, rotate: 0, scale: 1 }}
      // `emphasized`: almost all of the fall in the first ~120ms, then a settle -- a landing.
      transition={{ duration: BEAT_DURATIONS.crownFlightMs / 1000, ease: easing.emphasized }}
    >
      <CrownImage />
    </motion.div>
  )
}
