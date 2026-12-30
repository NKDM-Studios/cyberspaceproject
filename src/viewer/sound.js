// The viewer alone owns its sound. No downloads, microphone, node data or audio timers.
// Trusted world code may pass numbers when creating a mix. All paths go through one master gain.
const events = Object.freeze(['space', 'flight', 'arrival', 'touch', 'notice', 'problem', 'city'])
const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v))
const level = (v, fallback) => (Number.isFinite(v) ? clamp(v) : fallback)
const defaults = { all: 0.34, ambient: 0.68, signals: 0.74 }
function pitch(address) {
  let h = 373
  for (let i = 0; i < address.length; i++) h = (Math.imul(31, h) + address.charCodeAt(i)) >>> 0
  return 292 + (h % 3200) / 10
}

function createMix(ctx, world = {}, solo = '') {
  const node = (name, to) => {
    const n = ctx[name]()
    if (to) n.connect(to)
    return n
  }
  const gain = (to, value = 0) => {
    const n = node('createGain', to)
    n.gain.value = value
    return n
  }
  const master = gain(ctx.destination),
    bed = gain(master),
    signals = gain(master),
    surround = gain(bed)
  const hum = gain(surround),
    light = gain(surround),
    air = gain(surround),
    city = gain(surround)
  const active = new Set(),
    last = Object.create(null)
  const base = Number.isFinite(world.hum) ? clamp(world.hum, 58, 125) : 82
  const breeze = Number.isFinite(world.air) ? clamp(world.air, 350, 2400) : 1250
  let started = false,
    quiet = true,
    under = false,
    high = 0
  function ease(param, value, seconds = 0.045) {
    param.setTargetAtTime(value, ctx.currentTime, seconds)
  }
  function volume(p) {
    quiet = !p.on || p.all === 0
    if (quiet) {
      master.gain.cancelScheduledValues(ctx.currentTime)
      master.gain.setValueAtTime(0, ctx.currentTime)
      for (const source of active) source.stop(ctx.currentTime)
      active.clear()
      return
    }
    ease(master.gain, level(p.all, defaults.all), 0.008)
    ease(bed.gain, level(p.ambient, defaults.ambient))
    ease(signals.gain, level(p.signals, defaults.signals), 0.012)
  }
  function duck(value) {
    under = value
    ease(surround.gain, value ? 0.13 : 1, value ? 0.04 : 0.24)
  }
  surround.gain.value = 1
  // Two independent noise channels, reused for the air, city and the short touch.
  let noise, wind
  function start() {
    if (started) return
    started = true
    for (const ratio of [1, 1.005, 2.007]) {
      const tone = node('createOscillator', ratio > 2 ? light : hum)
      tone.frequency.value = base * ratio
      tone.start()
    }
    noise = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 2.7), ctx.sampleRate)
    let seed = 3658
    for (let i = 0; i < 2; i++) {
      const channel = noise.getChannelData(i)
      for (let j = 0; j < channel.length; j++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        channel[j] = seed / 2147483648 - 1
      }
    }
    function wash(to, cutoff, rate) {
      const f = node('createBiquadFilter', to)
      f.type = 'lowpass'
      f.Q.value = -3
      f.frequency.value = cutoff
      const s = node('createBufferSource', f)
      s.buffer = noise
      s.loop = true
      s.playbackRate.value = rate
      s.start()
      return f
    }
    wind = wash(air, 230, 1)
    wash(city, 625, 0.73)
    high = 5
  }
  let previous = -1,
    previousNear = -1,
    previousCity = -1,
    previousRoom
  function move(speed, near, room, central) {
    if (quiet) return
    start()
    const intensity = Math.round(clamp(Math.log1p(speed / 12) / 6) * 80) / 80
    const density = clamp(near / 8),
      place = room ? 0 : Math.round(clamp(central) * 40) / 40
    if ((!solo || solo === 'flight') && previous !== intensity) {
      ease(wind.frequency, 190 + breeze * intensity, 0.085)
      ease(air.gain, 0.106 * intensity, 0.12)
      previous = intensity
    }
    if ((!solo || solo === 'space') && (previousNear !== density || previousRoom !== room)) {
      ease(hum.gain, room ? 0.012 : 0.024, 0.24)
      ease(light.gain, room ? 0.002 : 0.004 + 0.019 * density, 0.32)
      previousNear = density
      previousRoom = room
    }
    if ((!solo || solo === 'city') && previousCity !== place) {
      ease(city.gain, place * 0.115, 0.32)
      previousCity = place
    }
  }
  function cue(type, address = '') {
    if (quiet || active.size >= 12 || !events.includes(type)) return false
    const time = ctx.currentTime
    const gap = type === 'touch' ? 0.04 : type === 'arrival' ? 0.12 : 0.35
    if (time - (last[type] ?? -1) < gap) return false
    last[type] = time
    start()
    function play(freq, delay, duration, amp) {
      const envelope = gain(signals),
        g = envelope.gain
      const source = node(freq ? 'createOscillator' : 'createBufferSource', envelope)
      if (freq) source.frequency.value = freq
      else source.buffer = noise
      const begin = time + delay,
        attack = freq ? 0.012 : 0.0017,
        end = begin + duration
      g.setValueAtTime(0, begin)
      g.linearRampToValueAtTime(amp, begin + attack)
      g.exponentialRampToValueAtTime(0.00001, end - 0.003)
      g.linearRampToValueAtTime(0, end)
      active.add(source)
      high = Math.max(high, active.size + 5)
      source.onended = () => {
        active.delete(source)
        source.disconnect()
        envelope.disconnect()
      }
      source.start(begin)
      source.stop(end + 0.001)
    }
    if (type === 'touch') play(0, 0, 0.026, 0.032)
    else if (type === 'arrival') {
      const hz = pitch(address)
      play(hz, 0, 0.94, 0.085)
      play(hz * 2.003, 0, 0.37, 0.017)
    } else if (type === 'notice' || type === 'problem') {
      const up = type === 'notice'
      play(up ? 392 : 514, 0, 0.25, 0.056)
      play(up ? 514 : 392, 0.105, 0.35, 0.052)
    } else return false
    return true
  }
  function fade() {
    master.gain.cancelScheduledValues(ctx.currentTime)
    master.gain.setValueAtTime(master.gain.value, ctx.currentTime)
    master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.035)
  }
  return {
    volume,
    duck,
    move,
    cue,
    fade,
    get peakVoices() {
      return high
    },
    get ducked() {
      return under
    },
  }
}

let context, mix, button, storeKey, paint, settings
let x = 0,
  y = 0,
  z = 0,
  elapsed = 0,
  known = false
let state = { ...defaults, on: false }
export function sound(event, address) {
  if (state.on && state.signals > 0 && context?.state === 'running' && !document.hidden)
    mix.cue(event, address)
}
export function motion(dt, p, count, room, central) {
  if (!state.on || context?.state !== 'running') return
  elapsed += dt
  if (known && elapsed < 0.08) return
  const d = known ? Math.sqrt((x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2) : 0
  mix.move(d / Math.max(0.001, elapsed), count, room, central)
  x = p.x
  y = p.y
  z = p.z
  elapsed = 0
  known = true
}
let video = false
function filmSound(playing) {
  video = playing
  mix?.duck(playing)
}
// Only for the consented video player. Data from a frame can attenuate the sound, never trigger
// one.
export function watchPlayer(frame, box, bar, videoPlayer = true) {
  const origin = 'https://www.youtube-nocookie.com'
  let done = false
  const previous = button?.nextSibling
  if (button) bar.prepend(button)
  function message(e) {
    if (
      e.origin !== origin ||
      e.source !== frame.contentWindow ||
      typeof e.data !== 'string' ||
      e.data.length > 32768
    )
      return
    try {
      const data = JSON.parse(e.data)
      const n = data.event === 'onStateChange' ? data.info : data.info?.playerState
      if ([0, 1, 2, 3, 5].includes(n)) filmSound(n === 1 || n === 3)
    } catch {}
  }
  function stop() {
    if (done) return
    done = true
    observer.disconnect()
    removeEventListener('message', message)
    if (videoPlayer) filmSound(false)
    if (button && bar.contains(button))
      document.body.insertBefore(button, previous?.isConnected ? previous : null)
  }
  const observer = new MutationObserver(() => {
    if (!box.isConnected) stop()
  })
  observer.observe(document.body, { childList: true })
  box.addEventListener('close', stop, { once: true })
  if (!videoPlayer) return
  addEventListener('message', message)
  frame.addEventListener('load', () => {
    if (done) return
    frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 'room' }), origin)
  })
  filmSound(true)
}
function update(gesture = false) {
  const running = state.on && state.all > 0 && !document.hidden
  if (running && gesture && !context) {
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context) return
    try {
      context = new Context({ latencyHint: 'balanced' })
      mix = createMix(context, settings.world)
      if (video) mix.duck(true)
    } catch {
      context?.close().catch(() => {})
      context = null
      return
    }
  }
  if (!context) return
  if (!running) {
    known = false
    mix.volume({ ...state, on: false })
    if (context.state !== 'closed') context.suspend().catch(() => {})
  } else {
    mix.volume(state)
    context.resume().catch(() => {})
  }
}
function change(name, value) {
  state[name] = value
  try {
    localStorage.setItem(storeKey, JSON.stringify(state))
  } catch {}
  update(true)
  paint()
}
export const audio = Object.freeze({ events, pitch, createMix, attachSound })

function attachSound({ t, keys, learning, world }) {
  button = document.querySelector('#sound-button')
  if (!button) return
  const demo = document.documentElement.hasAttribute('data-silent-demo')
  settings = { world }
  storeKey = demo ? 'cyberspace-demo-audio' : 'cyberspace-audio'
  let saved
  try {
    saved = JSON.parse(localStorage.getItem(storeKey))
  } catch {}
  state.on = typeof saved?.on === 'boolean' ? saved.on : !demo
  for (const name in defaults) state[name] = level(saved?.[name], defaults[name])
  const free = () => !Object.values(keys()).some((v) => v.includes('KeyU'))
  paint = () => {
    const label = t(state.on ? 'sound.off' : 'sound.on')
    button.setAttribute('aria-pressed', String(state.on))
    button.setAttribute('aria-label', label)
    button.title = label + (free() ? ' · U' : '')
    button.setAttribute('aria-keyshortcuts', free() ? 'U' : '')
    document.querySelector('#sound-switch')?.setAttribute('aria-checked', String(state.on))
  }
  const toggle = () => change('on', !state.on)
  button.onclick = toggle
  button.hidden = false
  const unlock = (e) => {
    if (!e.isTrusted || e.target.closest?.('#sound-button,#sound-switch')) return
    if (state.on && context?.state !== 'running') update(true)
  }
  addEventListener('pointerdown', unlock, true)
  addEventListener(
    'keydown',
    (e) => {
      if (
        e.isTrusted &&
        e.code === 'KeyU' &&
        free() &&
        !learning() &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.target.closest?.('input,textarea,select,[contenteditable=true]')
      ) {
        if (!e.repeat) toggle()
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      unlock(e)
    },
    true,
  )
  addEventListener(
    'click',
    (e) => {
      if (
        e.isTrusted &&
        e.target.closest?.('button,[role=button],[role=tab],a') &&
        !e.target.closest?.('#sound-button,#sound-switch')
      )
        sound('touch')
    },
    true,
  )
  document.addEventListener('visibilitychange', () => update())
  addEventListener('pagehide', () => {
    if (context) {
      mix.volume({ ...state, on: false })
      context.suspend().catch(() => {})
    }
  })
  addEventListener('pageshow', () => update())
  addEventListener('wordschange', paint)
  paint()
}

export function soundRows(ui, el, t) {
  const on = ui.toggle(
    t('sound.name'),
    () => state.on,
    () => change('on', !state.on),
  )
  on.id = 'sound-switch'
  function slider(name, title) {
    const out = el('output'),
      input = el('input', { type: 'range', min: 0, max: 100, step: 1, ariaLabel: title })
    input.value = Math.round(state[name] * 100)
    input.style.setProperty('--first', defaults[name])
    function refresh() {
      input.style.setProperty('--p', input.value / 100)
      out.textContent = input.value + ' %'
      input.setAttribute('aria-valuetext', out.textContent)
    }
    input.oninput = () => {
      change(name, +input.value / 100)
      refresh()
    }
    refresh()
    return el('label', { className: 'range' }, el('span', { textContent: title }), out, input)
  }
  return [
    on,
    slider('all', t('sound.all')),
    slider('ambient', t('sound.ambient')),
    slider('signals', t('sound.signals')),
  ]
}
