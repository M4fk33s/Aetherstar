/**
 * The blur radii the game's glows are allowed to use -- three, in total.
 *
 * Why so few: a trace of a real song showed every slow frame to be the GPU
 * process compiling and linking shader programs (36-61 ms) for something painted
 * for the first time. Skia builds a program per blur it meets, and the lane,
 * the hit word, the pitch rule, the sustain spark and the lyrics together used
 * fourteen different radii (2, 3, 6, 8, 9, 10, 12, 14, 16, 18, 22, 26, 34, 44 px). Each
 * radius is a program to compile, so each is a place for the first note to
 * hitch -- and the warm-ups have to light every one of them.
 *
 * `tight`  dark legibility halos and small drop shadows: the hit word and combo,
 *          the lyrics' halo, the note pill's own shadow.
 * `glow`   the standard glow: a cleared note, the pitch rule.
 * `wide`   the one big glow: a golden note, the pitch rule locked on a note, the
 *          active lyric syllable.
 *
 * Where a glow can be a radial gradient it is one (the hit word's aura, the
 * sustain spark, the pitch tip): a gradient is a fill, not a blur, so it adds no
 * blur program at all. Everything else picks one of these three.
 *
 * The stylesheet (src/styles/gameplay-fx.css) writes the same numbers as literals
 * -- a `var()` inside a shadow would hide them from the budget test -- and
 * glowBudget.test.ts fails if either side strays from this table.
 */
export const GLOW_BLUR_PX = { tight: 4, glow: 14, wide: 32 } as const

export const ALLOWED_GAMEPLAY_BLUR_PX: readonly number[] = Object.values(GLOW_BLUR_PX)
