import type { Register } from 'claude-code'

type Level = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
type Plan = { level: Level; want?: 'haiku' | 'opus' }

// Euristica locale: nessuna chiamata a modelli, quindi nessun token extra.
const MAX_RE = /\b(ultrathink|pensa a fondo|massimo sforzo|think (very )?hard)\b/i
const HARD_RE =
  /\b(debug|bug|refactor|rifattorizz\w*|architettur\w*|progett\w*|design|analizz\w*|analyze|security|sicurezza|migra\w*|performance|ottimizz\w*|race condition|root cause|perch[eé] .*(non|fallisce)|implementa|implement|strategia|trade-?off|confronta|valuta)\b/i
const EASY_RE =
  /^(ok|s[iì]|no|grazie|thanks|vai|continua|procedi|go|yes|y|n|fatto|perfetto|bene)\b|\b(commit|push|mostra|show|leggi|read|elenca|list|rinomina|rename|apri|open|stampa|print)\b/i

export const classify = (text: string, hasAttachments: boolean): Level => {
  const t = text.trim()
  if (MAX_RE.test(t)) return 'max'
  const hard = HARD_RE.test(t)
  if (t.length > 1500 || (hard && t.length > 400)) return 'xhigh'
  if (hard || t.length > 500 || hasAttachments) return 'high'
  if (t.length < 80 && EASY_RE.test(t)) return 'low'
  if (t.length < 40) return 'low'
  return 'medium'
}

// Il cambio modello costringe a rileggere il contesto senza cache: lo faccio solo quando conviene.
const SMALL_CTX = 30_000 // sotto questa soglia passare a Haiku costa poco
const BIG_CTX = 100_000 // sopra questa soglia non salgo di modello (si ripaga male), alzo solo l'effort

export const direction = (level: Level, ctxTokens: number, hasAttachments: boolean): 'haiku' | 'opus' | undefined => {
  if (level === 'low' && !hasAttachments && ctxTokens < SMALL_CTX) return 'haiku'
  if ((level === 'xhigh' || level === 'max') && ctxTokens < BIG_CTX) return 'opus'
  return undefined
}

// Si cambia solo se il modello della sessione è diverso da quello voluto.
export const needsSwitch = (want: 'haiku' | 'opus' | undefined, current: string): string | undefined => {
  if (want === 'haiku') return /haiku/i.test(current) ? undefined : 'haiku'
  if (want === 'opus') return /opus|fable/i.test(current) ? undefined : 'opus'
  return undefined
}

export const register: Register = (on) => {
  let enabled = true
  let routeModels = true
  let plan: Plan | undefined
  let last = ''

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'auto-effort',
      description: 'Effort e modello automatici: on | off | modelli on|off | status',
      argumentHint: '[on|off|modelli on|modelli off|status]',
    })
    return next(e)
  })

  on('command.run', { command: 'auto-effort' }, ($, e) => {
    const a = e.args.trim().toLowerCase()
    if (a === 'on') enabled = true
    if (a === 'off') {
      enabled = false
      plan = undefined
      $.ui.status(undefined)
    }
    if (a === 'modelli on') routeModels = true
    if (a === 'modelli off') routeModels = false
    return {
      text: `auto-effort: ${enabled ? 'attivo' : 'spento'}, cambio modello ${routeModels ? 'attivo' : 'spento'}${last ? ` (ultimo: ${last})` : ''}`,
    }
  })

  on('prompt.submit', async ($, e, next) => {
    plan = undefined
    if (enabled && !e.command && !e.isMeta) {
      const hasAtt = (e.attachments?.length ?? 0) > 0
      const level = classify(e.text, hasAtt)
      let want: 'haiku' | 'opus' | undefined
      if (routeModels) {
        const u = await $.session.usage()
        want = direction(level, u.context.tokens ?? 0, hasAtt)
      }
      plan = { level, want }
    }
    return next(e)
  })

  // Vale per TUTTI gli step del turno principale: così il modello non rimbalza a metà turno.
  on('turn.step', async function* ($, e, next) {
    if (!plan || e.agentId !== undefined) return yield* next(e)

    const model = routeModels ? needsSwitch(plan.want, e.model) : undefined

    const effort = e.effort !== undefined ? plan.level : undefined
    if (model || effort) {
      last = `${model ?? 'modello invariato'} · effort ${plan.level}`
      $.ui.status(last)
      return yield* next({ ...e, ...(model ? { model } : {}), ...(effort ? { effort } : {}) })
    }
    return yield* next(e)
  })

  on('turn.complete', ($, e, next) => {
    if (e.agentId === undefined) plan = undefined
    return next(e)
  })
}
