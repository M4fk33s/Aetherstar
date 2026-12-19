// What the medley's start screen says under "Medley": the filters it was drawn with.
import type { TFunction } from '../../i18n'
import type { MedleyPlan } from '../types'

/** "English, German \u00b7 \u201clove\u201d \u00b7 9 songs x 20 s"; "All songs \u00b7 ..." when nothing narrowed the library. */
export function medleyFilterSummary(plan: Pick<MedleyPlan, 'songs' | 'seconds' | 'query' | 'languages'>, t: TFunction): string {
  const parts: string[] = []
  if (plan.languages && plan.languages.length > 0) parts.push(plan.languages.join(', '))
  if (plan.query) parts.push(`\u201c${plan.query}\u201d`)
  if (parts.length === 0) parts.push(t('medley.start.allSongs'))
  parts.push(t('medley.start.length', { count: plan.songs.length, seconds: plan.seconds }))
  return parts.join(' \u00b7 ')
}
