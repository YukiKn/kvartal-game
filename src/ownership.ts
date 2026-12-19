export function ownerInitials(name: string) {
  const words = name.trim().split(/\s+/u).filter(Boolean)
  const letters = words.length > 1
    ? [Array.from(words[0])[0], Array.from(words.at(-1)!)[0]]
    : Array.from(words[0] ?? '?').slice(0, 2)
  return letters.join('').toLocaleUpperCase('uk')
}
