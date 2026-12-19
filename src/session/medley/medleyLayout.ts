// How much of the "Who's singing?" screen the medley's two side panels take.
import { SCENE_DESIGN_UNIT_MAX_PX, SCENE_DESIGN_UNIT_MIN_PX } from './medleyUnits'

/** Design units (1080p pixels): the filters on the left, the ranking on the right. */
export const MEDLEY_SETUP_WIDTH_UNITS = 400
export const MEDLEY_SCOREBOARD_WIDTH_UNITS = 360
/** The gaps between the panels and the roster, in the same units. */
const MEDLEY_PANEL_GAPS_UNITS = 48

/** The width the two panels and their gaps take, in px, so the roster grid is sized for what is left. */
export function medleyPanelsWidthPx(viewportWidth: number, viewportHeight: number): number {
  const unit = Math.min(SCENE_DESIGN_UNIT_MAX_PX, Math.max(SCENE_DESIGN_UNIT_MIN_PX, Math.min(viewportWidth / 1920, viewportHeight / 1080)))
  return Math.round((MEDLEY_SETUP_WIDTH_UNITS + MEDLEY_SCOREBOARD_WIDTH_UNITS + MEDLEY_PANEL_GAPS_UNITS) * unit)
}
