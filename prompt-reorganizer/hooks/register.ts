import type { Register } from 'claude-code'

const SYSTEM =
  'Riscrivi il prompt dell\'utente in modo ordinato con sezioni brevi: Obiettivo, Contesto, Vincoli (ometti le sezioni vuote). ' +
  'Mantieni la lingua originale e tutto il significato, non aggiungere richieste nuove né risposte. Rispondi solo con il prompt riscritto.'

export const register: Register = on => {
  on('prompt.submit', async ($, e, next) => {
    const t = e.text.trim()
    if (e.command || e.isMeta || t.length < 60 || t.startsWith('/')) return next(e)
    try {
      const r = await $.model.complete({ model: 'haiku', system: SYSTEM, prompt: t, effort: 'low' })
      if (r.isAnswered && r.text.trim()) return next({ ...e, text: r.text.trim() })
    } catch {}
    return next(e)
  })
}
