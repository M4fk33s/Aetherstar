import { useEffect, useRef } from 'react'
import { isDirectionalInput } from './navMode'

/** What Enter should do for this target; null leaves the key to its usual meaning. */
type EnterResolver = (target: Element | null, keyboardFocus: boolean) => (() => void) | null

/**
 * Lets a screen claim Enter for its start action. `keyboardFocus` says whether
 * focus was moved there with the keys or the pad: a button the player steered to
 * should keep its own Enter, one that merely kept focus after a click should not.
 */
export function useEnterToStart(resolve: EnterResolver): void {
  const resolveRef = useRef(resolve)
  resolveRef.current = resolve

  useEffect(() => {
    let tabbed = false

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') tabbed = true
      if (event.key !== 'Enter') return
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      // A dialog or menu on top owns the keys.
      if (document.querySelector('[data-focus-scope]')) return

      const target = event.target instanceof Element ? event.target : null
      const action = resolveRef.current(target, tabbed || isDirectionalInput())
      if (!action) return
      // Stops the focused button from also firing, and the shell from handling it.
      event.preventDefault()
      // A held Enter must not carry on into the next screen.
      if (!event.repeat) action()
    }
    const handlePointerDown = () => {
      tabbed = false
    }

    // Capture phase: ahead of the shell's own keyboard navigation.
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('pointerdown', handlePointerDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [])
}
