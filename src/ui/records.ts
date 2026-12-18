// Local Blacklist standings. Replace a run's previous entry on every successful extraction.
import { contracts } from '../core/config.ts'

type Entry = { seed: number; score: number; jobs: number }
const key = (difficulty: string) => 'nightwalk.blacklist.' + difficulty
const memory = new Map<string, Entry[]>()

function valid(entry: Entry) {
  return (
    !!entry &&
    Number.isSafeInteger(entry.seed) &&
    entry.seed >= 0 &&
    Number.isSafeInteger(entry.score) &&
    entry.score > 0 &&
    Number.isSafeInteger(entry.jobs) &&
    entry.jobs > 0
  )
}

/** Highest first, scoped to the selected starting difficulty. Storage may be unavailable. */
export function standings(difficulty: string) {
  const pending = memory.get(difficulty)
  if (pending) return pending
  try {
    const saved = JSON.parse(localStorage.getItem(key(difficulty)) ?? '[]')
    if (Array.isArray(saved))
      return (saved as Entry[]).filter(valid).slice(0, contracts.leaderboard_size)
  } catch {
    /* Private browsing can disable storage. */
  }
  return []
}

/** Bank a personal record once per run seed. Equal scores prefer the longer streak. */
export function bank(difficulty: string, entry: Entry) {
  const prior = standings(difficulty)
  const best = prior[0]?.score ?? 0
  const rows = prior.filter((row) => row.seed !== entry.seed)
  if (valid(entry)) rows.push(entry)
  rows.sort((a, b) => b.score - a.score || b.jobs - a.jobs)
  rows.length = Math.min(rows.length, contracts.leaderboard_size)
  try {
    localStorage.setItem(key(difficulty), JSON.stringify(rows))
    memory.delete(difficulty)
  } catch {
    memory.set(difficulty, rows)
  }
  return { best: rows[0]?.score ?? 0, record: entry.score > best }
}

const openingKey = 'nightwalk.lastOpening'
let recentSite = ''

/** Avoid repeating the opening district across runs, including a browser reload. */
export function lastOpening() {
  try {
    return localStorage.getItem(openingKey) ?? recentSite
  } catch {
    return recentSite
  }
}

/** Retain the first deployment even when the player exits before scoring. */
export function rememberOpening(name: string) {
  recentSite = name
  try {
    localStorage.setItem(openingKey, name)
  } catch {
    // The in-memory choice survives a return to the menu.
  }
}
