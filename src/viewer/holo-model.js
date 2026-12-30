// Build route choices and search results shared by the hologram views.
// holo-content.js supplies visible places. Never fabricate an occupant or grant owner access.
import { t, number } from './words.js'

export function navigation(viewer, trail, adapter) {
  const { flight, town, state, inside, live, space } = viewer
  const routes = [],
    list = adapter.saved() ?? [],
    current = adapter.current()
  const route = (id, title, go, disabled = false) => ({ id, title, go, disabled })
  if (viewer.mine)
    routes.push(route('home', t('prefs.home'), () => document.getElementById('home').click()))
  routes.push(route('central', t('launch.cyberCentral'), () => viewer.openPlace('central')))
  routes.push(
    route('earth', t('space.earth'), () =>
      viewer.openSpace ? viewer.openSpace('earth') : viewer.arrange('earth', false),
    ),
  )
  if (viewer.openSpace) routes.push(route('web', t('holo.web'), () => viewer.openSpace('web')))
  routes.push(
    route('overview', t('prefs.overview'), () => viewer.overview()),
    route('back', t('program.back'), () => trail.back(), !trail.canBack()),
  )
  const n = inside?.n ?? state?.selected,
    p = state?.place
  const actually = live?.hereNow,
    path = actually?.place ?? ''
  const inTown = !inside && town?.inside?.(flight.pos) && !town.capitals?.inside?.(flight.pos)
  const target = n ? 'node/' + n.key + (inside ? '/' + inside.id : '') : p?.path
  const atTarget = !!inside || (!!path && path === target) || !target
  const caption =
    inside?.room.name ||
    n?.name ||
    p?.name ||
    (viewer.activeSpace &&
      viewer.activeSpace !== 'central' &&
      viewer.spaces?.title(viewer.activeSpace)) ||
    (inTown
      ? t('launch.cyberCentral')
      : space?.order === 'earth'
        ? t('space.earth')
        : t('prefs.overview'))
  const address = current?.address ?? (inTown ? 'central' : '')
  const description = n?.example
    ? t('main.example')
    : n?.doc?.attrs?.line || p?.facts?.()?.filter((x) => typeof x === 'string')[0] || ''
  const guest = actually?.anonymous || !viewer.mine || !actually?.self
  const actor = guest
    ? t('guest.guest')
    : [...viewer.real.values()].find((x) => x.id === actually.self)?.name || viewer.mine.name
  return {
    placeKnown: !!current,
    routes: adapter.routes ?? routes,
    who: adapter.who ?? t('holo.as', { v0: actor }),
    here: adapter.here ?? {
      title: atTarget ? t('holo.here') : t('holo.target'),
      name: caption,
      address: address ? 'cyber://' + address : '',
      description,
      count:
        atTarget && path && Number.isInteger(actually.count)
          ? t('holo.others', { v0: number(actually.count) })
          : t('holo.unknown'),
      fly:
        !inside && (n || current)
          ? route('fly', t('main.flyThere'), () => (n ? viewer.visit(n) : adapter.open(current)))
          : null,
    },
    save: route(
      'save',
      t('holo.save'),
      adapter.save,
      !current || list.length >= 100 || list.some((b) => b.address === current.address),
    ),
    places: list.map((b, i) => ({
      ...route('place' + i, b.name, () => adapter.open(b)),
      address: b.address,
      remove: adapter.remove ? () => adapter.remove(b) : undefined,
      number: i < 9 ? String(i + 1) : '',
    })),
    leave: inside ? route('leave', t('main.exit'), () => viewer.leave()) : null,
    settings: route(
      'settings',
      t('prefs.settings'),
      adapter.settings ?? (() => viewer.settings.open()),
    ),
  }
}
