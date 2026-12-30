// Keeps the visitor's language the same on the static site and in the program, including the
// notice shown before a live guest connection opens.
import { keysOf } from './prefs.js'
import { t, locale } from './words.js'
export function guestWords() {
  return {
    lang: locale,
    tour: t('town.tour'),
    failed: t('launch.the3DViewCouldnT'),
    mouse: [
      t('main.holdTheRightMouseButton', {
        v0: keysOf('forward', 'left', 'back', 'right'),
        v1: keysOf('fast'),
        v2: keysOf('up'),
        v3: keysOf('down'),
        v4: keysOf('rollLeft', 'rollRight'),
        v5: keysOf('level'),
        v6: keysOf('home'),
        v7: keysOf('overview'),
        v8: keysOf('address'),
        v9: keysOf('settings'),
      }),
    ],
    touch: [t('page.touch')],
    opening: t('guest.opening'),
    large: t('guest.large'),
    install: t('guest.install'),
    installHint: t('guest.installHint'),
    enter: t('guest.enter'),
    how: t('guest.how'),
    local: t('guest.local'),
    join: t('guest.join'),
    disconnect: t('guest.disconnect'),
    nodes: t('guest.nodes'),
    guest: t('guest.guest'),
    back: t('guest.back'),
    greet: t('guest.greet'),
    waiting: t('guest.waiting'),
    none: t('guest.none'),
    pick: t('guest.pick'),
    entering: t('guest.entering'),
    closed: t('guest.closed'),
    offline: t('guest.offline'),
    people: t('guest.people'),
    hello: t('guest.hello'),
    sent: t('guest.sent'),
    again: t('guest.again'),
    scope: t('guest.scope'),
  }
}
