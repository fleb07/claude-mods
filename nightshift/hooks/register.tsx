import type { Register } from 'claude-code'

// Nightshift è passivo: non fa nulla finché non scrivi /nightshift.
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'nightshift',
      description: 'Pianifica un lavoro notturno una tantum: /nightshift <compito> [alle HH:MM]',
    })
    return next(e)
  })

  on('command.run', { command: 'nightshift' }, async ($, e) => {
    const task = e.args.trim()
    if (!task) {
      return { text: 'Uso: /nightshift <compito> [alle HH:MM]. Nulla è stato pianificato.' }
    }
    return {
      text: `Nightshift: pianifico "${task}" per stanotte.`,
      context: [
        `L'utente ha chiesto un lavoro notturno una tantum con /nightshift. Compito: "${task}". ` +
          `Pianificalo con create_trigger come task one-shot (run_once_at, mai cron ricorrente) ` +
          `con create_new_session_on_fire=true, per stanotte alle 02:00 (fuso dell'utente) salvo ora indicata nel compito. ` +
          `Il prompt del task deve essere autonomo e completo, dire che è un lavoro una tantum e di non creare altre pianificazioni. ` +
          `Conferma in una riga ora e data. Non pianificare nulla di ricorrente.`,
      ],
    }
  })
}
