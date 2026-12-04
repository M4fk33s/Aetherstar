/**
 * What a player's avatar shows before they have a photo.
 *
 * "Jane Doe" -> "JD" (first and last word); "Zephyr" -> "ZE" (the first two
 * letters); "Q" -> "Q"; "" -> "". Two letters even for a single name: one
 * letter is the same for every Sam, Sofie and Sven in the room, and on the
 * Player Selection screen that is the only thing telling the badges apart.
 *
 * Counted in characters, not UTF-16 units, so a name that starts with an emoji
 * or an astral-plane letter is not cut in half.
 */
export function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ''
  if (words.length === 1) return Array.from(words[0]).slice(0, 2).join('').toUpperCase()
  return (Array.from(words[0])[0] + Array.from(words[words.length - 1])[0]).toUpperCase()
}
