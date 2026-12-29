// Who was picked on the "Who's singing?" screen, in pick order (which is mic
// order), so a fixed group does not have to pick itself again for every song.
// Held in memory only: it lasts until the program is closed.

let remembered: readonly string[] = []

export function rememberLineup(playerIds: readonly string[]): void {
  remembered = [...playerIds]
}

export function recallLineup(): string[] {
  return [...remembered]
}

export function forgetLineup(): void {
  remembered = []
}
