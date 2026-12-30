// Screen and XR share route actions and the owner's existing bookmarks.
// Reading this model never initiates a request.
import { t } from './words.js'
import { navigation as compose } from './holo-model.js'
import { saved, saveBookmark, removeBookmark, currentBookmark, openBookmark } from './memory.js'

export function savedHints(query) {
  const match = query.replace(/^cyber:\/\//, '').toLowerCase()
  if (!match) return []
  return (saved('bookmarks') ?? [])
    .filter((b) => b.name.toLowerCase().includes(match) || b.address.includes(match))
    .slice(0, 5)
    .map((b) => ({
      name: b.name,
      key: b.address,
      color: '#b3eef3',
      note: t('holo.places'),
      place: () => openBookmark(b),
    }))
}

export function navigation(viewer, trail) {
  return compose(viewer, trail, {
    saved: () => saved('bookmarks'),
    current: currentBookmark,
    save: saveBookmark,
    remove: removeBookmark,
    open: openBookmark,
  })
}
