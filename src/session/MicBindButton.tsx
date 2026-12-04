import { motion } from 'framer-motion'
import { springTransition } from '../design/tokens'

interface MicBindButtonProps {
  /** What it says: "Player 2 \u{1F3A4}", or the listening prompt while it listens. */
  label: string
  /** Read out in full by a screen reader; the label alone is too terse. */
  ariaLabel: string
  /** The mic's own colour. */
  color: string
  height: number
  fontSize: number
  /** Listening for a steady note right now. */
  listening: boolean
  /** The mic has an input behind it. Without one the button is hollow, so "no microphone" is visible, not just absent. */
  bound: boolean
  reducedMotion: boolean
  onClick: () => void
}

/**
 * The picked singer's "Player N" label, as a button: press it and sing a steady
 * note into the microphone you want to use, and the app links that microphone
 * to this player (see useMicBinding).
 *
 * Full width and as tall as a comfortable press target, because it is pressed
 * from a couch with a pad or a thumb. Filled when the mic has an input, hollow
 * and dashed when it has none, pulsing while it listens.
 */
export function MicBindButton({ label, ariaLabel, color, height, fontSize, listening, bound, reducedMotion, onClick }: MicBindButtonProps) {
  const filled = bound || listening
  return (
    <motion.button
      type="button"
      data-testid="mic-number-badge"
      data-listening={listening}
      data-bound={bound}
      aria-label={ariaLabel}
      aria-busy={listening || undefined}
      onClick={onClick}
      initial={reducedMotion ? false : { opacity: 0, scale: 0.7, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      whileTap={reducedMotion ? undefined : { scale: 0.96 }}
      transition={springTransition('tvOS', reducedMotion)}
      className={listening && !reducedMotion ? 'animate-pulse' : undefined}
      style={{
        width: '100%',
        minHeight: height,
        padding: `0 ${Math.round(fontSize * 0.8)}px`,
        borderRadius: 999,
        border: filled ? 'none' : `2px dashed ${color}`,
        background: filled ? color : 'transparent',
        color: filled ? '#08080b' : color,
        fontSize,
        fontWeight: 800,
        lineHeight: 1,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        cursor: 'pointer',
      }}
    >
      {label}
    </motion.button>
  )
}
