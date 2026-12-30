// Supply the language variants used by the feedback form.
// feedback.js reads these strings. Keep user comments and screenshots out of the catalogue.
import { t, languages, localized, locale } from './words.js'

function labels() {
  return {
    request: t('feedback.request'),
    queue: t('feedback.queue'),
    offline: t('feedback.offline'),
    store: t('feedback.store'),
    consent: t('feedback.consent'),
    waiting: t('feedback.waiting'),
    retry: t('feedback.retry'),
    uncertain: t('feedback.uncertain'),
    rejected: t('feedback.rejected'),
    full: t('feedback.full'),
    remove: t('feedback.remove'),
    technical: t('feedback.technical'),
  }
}

// Browser requests use the active dictionary. Node clients can also request a
// language explicitly, without keeping a second copy of the translated strings.
const cache = new Map()
if (typeof document === 'undefined') {
  for (const code of languages) cache.set(code, await localized(code, labels))
}
export function feedbackWords(code = locale) {
  return cache.size ? { ...(cache.get(code) ?? cache.get('en')) } : labels()
}
