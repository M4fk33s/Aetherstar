import { tokens } from '../../design/tokens'
import { RasterWarmUp } from './RasterWarmUp'

/**
 * Runs the raster warm-up when the app starts, not when the first song does.
 *
 * What a restart showed: play a song, restart it from the pause menu, and the same
 * stretch has a worst frame of 17 ms instead of 50+ -- start the program again and the
 * stalls are back. The GPU process keeps every shader program it has built for as long
 * as it lives, so what a song paints for the first time is paid once per *launch*, and
 * Chromium's on-disk shader cache cannot make that cost go away (it covers what ANGLE
 * translates, not the programs Skia builds nor the driver's own work; see
 * docs/performance-measurement.md, "After a restart"). So the cost has to land where
 * nobody is playing: the boot and menu screens.
 *
 * `RasterWarmUp` already claims itself once per launch (the first instance that
 * mounts), so the one the lanes carry becomes a no-op once this has run -- and still
 * covers a song started before this has finished. Programs are not tied to a lane or a
 * colour, so a neutral accent does as well as a singer's.
 *
 * It paints at 1 % opacity, one state per ~130 ms, and renders nothing before its
 * first step (1.5 s after mount) or after its last.
 */
export function AppRasterWarmUp() {
  return <RasterWarmUp accentColor={tokens.accent.cyan} />
}
