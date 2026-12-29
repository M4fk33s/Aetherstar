import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Panel } from '../design/primitives/GlassPanel'
import { springTransition } from '../design/tokens'
import { useT } from '../i18n'
import type { BindNotice } from './useMicBinding'

interface MicBindNoticeProps {
  notice: BindNotice | null
}

/**
 * The short message in the middle of the screen once a microphone has been
 * linked (or none was heard): which player now uses which microphone, and who
 * lost theirs to it. It takes no input and goes away by itself, so nobody has
 * to dismiss it with a microphone in one hand.
 */
export function MicBindNotice({ notice }: MicBindNoticeProps) {
  const t = useT()
  const reduceMotion = useReducedMotion()

  return (
    <div
      className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center p-6"
      data-testid="mic-bind-notice-layer"
    >
      <AnimatePresence>
        {notice && (
          <motion.div
            key={notice.id}
            role="status"
            aria-live="polite"
            data-testid="mic-bind-notice"
            data-kind={notice.kind}
            initial={reduceMotion ? false : { opacity: 0, scale: 0.92, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -8 }}
            transition={springTransition('panelEnter', Boolean(reduceMotion))}
          >
            <Panel variant="glass" className="max-w-[32rem] px-8 py-6 text-center">
              {notice.kind === 'linked' ? (
                <>
                  <p className="text-2xl font-bold text-[var(--ae-text-primary)]">
                    {t('assign.bind.linked', {
                      player: t('assign.player', { number: notice.playerNumber }),
                      mic: notice.micName,
                    })}
                  </p>
                  {notice.lostPlayers.length > 0 && (
                    <p className="mt-2 text-base font-semibold text-[var(--ae-text-secondary)]">
                      {t('assign.bind.cleared', {
                        players: notice.lostPlayers.map((number) => t('assign.player', { number })).join(', '),
                      })}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p className="text-2xl font-bold text-[var(--ae-text-primary)]">{t(notice.tap ? 'assign.bind.noneTap' : 'assign.bind.none')}</p>
                  <p className="mt-2 text-base font-semibold text-[var(--ae-text-secondary)]">
                    {notice.tap
                      ? t('assign.bind.noneTapHint')
                      : t('assign.bind.noneHint', { seconds: String(notice.holdSeconds) })}
                  </p>
                </>
              )}
            </Panel>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
