import type { Register } from 'claude-code'

type Level = 'low' | 'medium' | 'high'
const HARD = /(debug|bug|errore|error|architett|refactor|riscriv|progett|design|sicurezza|security|performance|ottimizz|migra|implement|perch[eé] non)/i

function pick(text: string): Level {
  const t = text.trim()
  if (t.length > 600 || HARD.test(t)) return 'high'
  if (t.length < 80) return 'low'
  return 'medium'
}

export const register: Register = on => {
  let level: Level | undefined
  on('prompt.submit', async ($, e, next) => {
    if (!e.command && !e.isMeta) level = pick(e.text)
    return next(e)
  })
  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined || !level || e.effort === undefined) return yield* next(e)
    return yield* next({ ...e, effort: level })
  })
}
