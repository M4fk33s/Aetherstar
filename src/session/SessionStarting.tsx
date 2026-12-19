// `starting` phase scene: wraps SongStartTransition with the session store,
// advancing to `play` only once the zoom + 3-2-1 countdown has finished.
import { useEffect } from "react"
import { SongStartTransition } from "./SongStartTransition"
import { useSessionStore } from "./sessionStore"
import { prefetchChart } from "../stage/chart/useChartLoader"
import { prefetchAudio } from "../stage/media/prefetchMedia"
import { toAppMediaUrl } from "../stage/media/resolveMediaPath"
import { toLibraryMediaUrl } from "../library/mediaUrl"
import { useT } from "../i18n"
import { medleyFilterSummary } from "./medley/medleyStartText"

/** The cover as a URL the sandboxed renderer can load (the same mapping the Song Selector uses, so it is already decoded). */
function coverUrlFor(thumbnailPath: string | null | undefined): string | undefined {
  return thumbnailPath ? toLibraryMediaUrl(thumbnailPath) : undefined
}

export function SessionStarting() {
  const selectedSong = useSessionStore((state) => state.selectedSong)
  const beginSong = useSessionStore((state) => state.beginSong)
  const medleyPlan = useSessionStore((state) => (state.mode === 'medley' ? state.medleyPlan : null))
  const t = useT()

  // Warm the chart and audio during the countdown, so the song starts without a hitch.
  // A medley warms its first song.
  const firstSong = medleyPlan ? medleyPlan.songs[0] : selectedSong
  useEffect(() => {
    prefetchChart(firstSong?.path)
    if (firstSong?.mp3Path) {
      void prefetchAudio(toAppMediaUrl(firstSong.mp3Path))
    }
  }, [firstSong])

  // A medley has no one song to name: it is "Medley", with what it was drawn from beneath.
  if (medleyPlan) {
    return (
      <SongStartTransition
        songTitle={t('medley.start.title')}
        subtitle={medleyFilterSummary(medleyPlan, t)}
        onComplete={beginSong}
      />
    )
  }

  return (
    <SongStartTransition
      songTitle={selectedSong?.title}
      artist={selectedSong?.artist}
      coverUrl={coverUrlFor(selectedSong?.thumbnailPath)}
      onComplete={beginSong}
    />
  )
}
