import type { Register } from 'claude-code'

// /notte <compito>            usa i default (5h <= 70%, 7d <= 60%, max 8 ore, 200 turni)
// /notte --cap5 60 --cap7 50 --ore 6 --turni 100 <compito>
// /notte --tra 90 <compito>   parte da solo tra 90 minuti (il container deve restare attivo)
// /notte stop | /notte status
type Cfg = { cap5: number; cap7: number; hours: number; turns: number; delayMin: number }
const DEFAULTS: Cfg = { cap5: 70, cap7: 60, hours: 8, turns: 200, delayMin: 0 }

const CONTINUE =
  'Continua il lavoro sul compito notturno. Se hai finito, scrivi la riga "NOTTE-COMPLETATO" e un riepilogo; ' +
  'se sei bloccato, scrivi "NOTTE-BLOCCATO" e il motivo. Non chiedere conferme: scegli la via più sicura e annota le decisioni.'

const parse = (args: string): { cfg: Cfg; task: string } => {
  const cfg = { ...DEFAULTS }
  let rest = args
  const grab = (flag: string, key: keyof Cfg) => {
    const m = rest.match(new RegExp(`--${flag}\\s+(\\d+(?:\\.\\d+)?)`))
    if (m) {
      cfg[key] = Number(m[1])
      rest = rest.replace(m[0], '')
    }
  }
  grab('cap5', 'cap5')
  grab('cap7', 'cap7')
  grab('ore', 'hours')
  grab('turni', 'turns')
  grab('tra', 'delayMin')
  return { cfg, task: rest.trim() }
}

export const register: Register = (on) => {
  let active = false
  let cfg = DEFAULTS
  let startedAt = 0
  let turns = 0
  let reason = ''
  let cancelTimer: (() => void) | undefined

  const end = (why: string): string => {
    active = false
    reason = why
    return `Turno notturno terminato: ${why}`
  }

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'notte',
      description: 'Lavoro autonomo con tetto di quota: /notte [--cap5 70 --cap7 60 --ore 8 --turni 200] <compito>',
      argumentHint: '<compito> | stop | status',
    })
    return next(e)
  })

  on('command.run', { command: 'notte' }, async ($, e) => {
    const a = e.args.trim()
    if (a === 'stop') {
      cancelTimer?.()
      cancelTimer = undefined
      $.ui.status(undefined)
      $.ui.toast(end('fermato da te'))
      return { text: 'night-shift: fermato.' }
    }
    if (a === 'status' || a === '') {
      const u = await $.session.usage()
      const w = u.rateLimits.map((r) => `${r.kind} ${r.percentUsed}%`).join(', ') || 'nessun dato di quota'
      return {
        text: active
          ? `night-shift attivo: turno ${turns}/${cfg.turns}, tetti 5h≤${cfg.cap5}% 7d≤${cfg.cap7}% — ora: ${w}`
          : `night-shift spento${reason ? ` (${reason})` : ''}. Quota ora: ${w}`,
      }
    }
    const parsed = parse(a)
    if (!parsed.task) return { text: 'Indica il compito dopo /notte.' }
    const u = await $.session.usage()
    if (u.rateLimits.length === 0) {
      return { text: 'Nessuna lettura di quota disponibile (non è un abbonamento?): per sicurezza non parto.' }
    }
    cfg = parsed.cfg
    active = true
    reason = ''
    turns = 0
    const first = `${parsed.task}\n\n(${CONTINUE})`
    if (cfg.delayMin > 0) {
      // Avvio ritardato: il container cloud deve restare attivo fino ad allora.
      $.ui.status(`notte: parte tra ${cfg.delayMin} min`)
      const t = $.clock.after(cfg.delayMin * 60_000, async () => {
        startedAt = await $.clock.now()
        $.ui.status(`notte: attiva (5h≤${cfg.cap5}%, 7d≤${cfg.cap7}%)`)
        void $.prompt.submit({ text: first, asUser: true })
      })
      cancelTimer = () => t.cancel()
      return { text: `night-shift programmato tra ${cfg.delayMin} minuti: ${parsed.task}` }
    }
    startedAt = await $.clock.now()
    $.ui.status(`notte: attiva (5h≤${cfg.cap5}%, 7d≤${cfg.cap7}%)`)
    // Il compito parte come prompt normale; i turni successivi li rilancia turn.complete.
    void $.prompt.submit({ text: first, asUser: true })
    return { text: `night-shift avviato: ${parsed.task}` }
  })

  on('turn.complete', async ($, e, next) => {
    const out = await next(e)
    if (!active || e.agentId !== undefined) return out
    turns += 1

    let why = ''
    if (e.reason !== 'answer') why = `turno terminato con motivo "${e.reason}"`
    else if (/NOTTE-(COMPLETATO|BLOCCATO)/.test(out.text)) why = 'il compito ha segnalato la fine'
    else if ((await $.clock.now()) - startedAt > cfg.hours * 3_600_000) why = `superate ${cfg.hours} ore`
    else if (turns >= cfg.turns) why = `raggiunti ${cfg.turns} turni`
    else {
      const { rateLimits } = await $.session.usage()
      for (const r of rateLimits) {
        const cap = r.kind === 'five_hour' ? cfg.cap5 : r.kind === 'seven_day' ? cfg.cap7 : undefined
        if (cap !== undefined && r.percentUsed >= cap) {
          why = `quota ${r.kind} al ${r.percentUsed}% (tetto ${cap}%)`
          break
        }
      }
    }

    if (why) {
      $.ui.status(undefined)
      $.ui.toast(end(why))
      return out
    }
    $.ui.status(`notte: turno ${turns}/${cfg.turns}`)
    void $.prompt.submit({ text: CONTINUE, asUser: true })
    return out
  })
}
