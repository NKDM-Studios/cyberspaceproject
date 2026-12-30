// The current place of this tab. It is kept in the history entry, so the address bar stays
// clean. An address with a fragment still opens its place and is then shortened.
export const placeNow = () =>
  location.hash.slice(1) || (typeof history.state?.at === 'string' ? history.state.at : '')
export function putPlace(path, replace = false) {
  const entry = path ? { at: path } : {}
  history[replace ? 'replaceState' : 'pushState'](entry, '', location.pathname + location.search)
}
export function tidyAddress() {
  if (location.hash) putPlace(placeNow(), true)
}
