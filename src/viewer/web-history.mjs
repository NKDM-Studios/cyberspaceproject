// Expose historical notes and let the owner recommend an existing site.
// main.js attaches this action. Do not publish a selection without an explicit decision.
import { t } from './words.js'
export { inFront, historyOf } from './web-history-list.mjs'

export function favourite(host) {
  if (!window.viewer?.mine?.own) return null
  return {
    name: t('choice.favourite'),
    async go() {
      const line = prompt(t('choice.recommend', { v0: host }))
      if (line === null) return
      if (line.trim().length > 38) return alert(t('choice.recommend', { v0: host }))
      if (!line.trim() && !confirm(t('choice.remove'))) return
      try {
        const r = await fetch('/favourite', {
          method: 'POST',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ host, line: line.trim() }),
        })
        if (!r.ok) throw Error()
        alert(t('choice.draft'))
      } catch {
        alert(t('choice.failed'))
      }
    },
  }
}
