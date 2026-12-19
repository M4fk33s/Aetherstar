// The `session-results` scene: a song's results, or -- after a medley -- the medley's.
import { SessionResults } from '../SessionResults'
import { useSessionStore } from '../sessionStore'
import { MedleyResults } from './MedleyResults'

export function SessionResultsEntry() {
  const isMedley = useSessionStore((state) => state.mode === 'medley')
  return isMedley ? <MedleyResults /> : <SessionResults />
}
