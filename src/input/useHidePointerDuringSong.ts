import { useEffect } from 'react'
import { useSceneStore } from '../scenes/sceneStore'
import { usePauseStore } from '../stage/pause/pauseStore'

const CLASS = 'hide-pointer'

/**
 * Hides the mouse pointer from the moment a song starts (countdown included)
 * until it is over. The pause menu brings it back, so it can still be clicked.
 */
export function useHidePointerDuringSong(): void {
  const scene = useSceneStore((state) => state.current)
  const pauseMenu = usePauseStore((state) => state.phase === 'menu')
  const hide = (scene === 'session-starting' || scene === 'session-play') && !pauseMenu

  useEffect(() => {
    if (!hide) return
    document.documentElement.classList.add(CLASS)
    return () => document.documentElement.classList.remove(CLASS)
  }, [hide])
}
