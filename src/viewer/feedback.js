// Collect an optional view and message for the local feedback form.
// The program panel opens it. Send only what the owner explicitly agrees to share.
import { t, locale, date } from './words.js'
import { feedbackWords } from './feedback-words.js'
import { imageInfo, cleanImage } from './glb.mjs'

const maxPicture = 2_000_000
const element = (tag, text = '', options = {}) =>
  Object.assign(document.createElement(tag), { textContent: text }, options)
const button = (text, onclick) =>
  element('button', text, { type: 'button', className: 'line', onclick })
function field(title, input) {
  const label = element('label', title)
  label.append(input)
  return label
}

// Draw the actual world or room immediately before copying its pixels.
// No desktop capture, page chrome, hidden panel, third-party script or URL.
export async function captureView(viewer = window.viewer) {
  const { stage, inside, stats } = viewer
  const scene = inside?.room?.scene ?? stage.scene
  if (stats?.level === 2) stage.renderer.render(scene, stage.camera)
  else stage.render(scene)
  const source = stage.renderer.domElement
  const ratio = Math.min(1, 1920 / Math.max(source.width, source.height))
  const copy = document.createElement('canvas')
  copy.width = Math.max(1, Math.round(source.width * ratio))
  copy.height = Math.max(1, Math.round(source.height * ratio))
  copy.getContext('2d', { alpha: false }).drawImage(source, 0, 0, copy.width, copy.height)
  for (const quality of [0.91, 0.78, 0.62, 0.48]) {
    const blob = await new Promise((resolve) => copy.toBlob(resolve, 'image/jpeg', quality))
    if (blob?.size && blob.size <= maxPicture) return blob
  }
  throw Error('size')
}

async function sanitize(file) {
  if (!file?.size || file.size > maxPicture || !['image/png', 'image/jpeg'].includes(file.type))
    throw Error('picture')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const ext = imageInfo(bytes, maxPicture).type
  if ((file.type === 'image/png' ? 'png' : 'jpg') !== ext) throw Error('type')
  return new Blob([cleanImage(bytes, maxPicture)], { type: file.type })
}
export async function mountFeedback(container) {
  // This GET reads local configuration only. No receiver is contacted.
  const words = feedbackWords(locale)
  let address = '',
    refreshTimer
  try {
    const r = await fetch('/feedback', { cache: 'no-store', credentials: 'omit' })
    if (!r.ok) return
    const config = await r.json()
    if (!config.queue) return
    address = config.address
  } catch {
    return
  }
  const root = element('section', '', { className: 'feedback' })
  const form = element('form', '', { hidden: true, autocomplete: 'off' })
  const outbox = element('section', '', { hidden: true, className: 'feedback-box' })
  const review = element('section', '', { hidden: true, className: 'feedback-box' })
  const open = button(t('talk.feedback'), () => {
    form.hidden = !form.hidden
    open.setAttribute('aria-expanded', String(!form.hidden))
    if (!form.hidden) topic.focus()
  })
  open.id = 'feedback'
  open.setAttribute('aria-expanded', 'false')
  form.onsubmit = (e) => e.preventDefault()
  const topic = element('select', '', { name: 'topic' })
  for (const [value, name] of [
    ['bug', t('talk.bug')],
    ['idea', t('talk.idea')],
    ['request', words.request],
    ['translation', t('talk.translation')],
    ['other', t('talk.other')],
  ])
    topic.add(new Option(name, value))
  const message = element('textarea', '', {
    name: 'text',
    required: true,
    maxLength: 8000,
    rows: 4,
    dir: 'auto',
  })
  const count = element('small')
  const email = element('input', '', { name: 'email', type: 'email', maxLength: 254, dir: 'ltr' })
  const honey = element('input', '', {
    name: 'website',
    type: 'text',
    tabIndex: -1,
    autocomplete: 'off',
    hidden: true,
  })
  const file = element('input', '', { type: 'file', accept: 'image/png,image/jpeg', hidden: true })
  const status = element('p', '', { role: 'status' })
  const picture = element('figure', '', { hidden: true })
  const preview = element('img', '', { alt: t('talk.preview') })
  const receiver = element('p', address ? t('talk.recipient') + ' ' : words.offline)
  if (address) receiver.append(element('bdi', address, { dir: 'ltr' }))
  // The feedback service already accepts "other". The prefix is sent visibly in the text.
  const wireText = () =>
    ((topic.value === 'request' ? '[request] ' : '') + message.value).replace(/\r?\n/g, '\r\n')
  let busy = false,
    loading = false,
    selected,
    serial = 0
  function update() {
    const length = Array.from(wireText()).length
    count.textContent = length + ' / 4000'
    send.disabled =
      busy ||
      loading ||
      !message.value.trim() ||
      length > 4000 ||
      !email.validity.valid ||
      !!honey.value
    for (const control of [topic, email, message, file, add, take, remove, cancel, open])
      control.disabled = busy
    for (const control of root.querySelectorAll('.feedback-box button')) control.disabled = busy
    open.disabled = busy || !review.hidden
  }
  function clearPicture() {
    serial++
    selected = undefined
    loading = false
    preview.removeAttribute('src')
    picture.hidden = true
    file.value = ''
  }
  async function attach(make) {
    clearPicture()
    const turn = serial
    loading = true
    status.textContent = ''
    update()
    try {
      const image = await sanitize(await make())
      const url = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = reject
        reader.readAsDataURL(image)
      })
      if (turn !== serial) return
      preview.src = url
      await preview.decode()
      if (turn !== serial) return
      selected = image
      picture.hidden = false
    } catch {
      if (turn === serial) status.textContent = t('talk.pictureLimit')
    } finally {
      if (turn === serial) {
        loading = false
        update()
      }
    }
  }
  file.onchange = () => {
    const chosen = file.files[0]
    if (chosen) attach(() => chosen)
  }
  const add = button(t('talk.addPicture'), () => file.click())
  const take = button(t('talk.capture'), () => attach(() => captureView()))
  const remove = button(t('talk.removeImage'), () => {
    clearPicture()
    update()
  })
  const cancel = button(t('talk.cancel'), () => {
    clearPicture()
    form.reset()
    status.textContent = ''
    form.hidden = true
    open.setAttribute('aria-expanded', 'false')
    open.focus()
    update()
  })
  const send = button(t('talk.preview'), async () => {
    if (send.disabled || busy || loading || !form.reportValidity() || form.hidden) return
    const data = new FormData()
    data.set('source', 'app')
    data.set('topic', topic.value === 'request' ? 'other' : topic.value)
    data.set('text', wireText())
    data.set('website', honey.value)
    if (email.value) data.set('email', email.value)
    if (selected)
      data.set('picture', selected, selected.type === 'image/png' ? 'view.png' : 'view.jpg')
    await action(async () => show(await call('preview', { body: data }), data))
  })
  send.className = 'main'
  const images = element('div'),
    actions = element('div')
  images.append(take, add, file)
  picture.append(element('figcaption', t('talk.preview')), preview, remove)
  actions.append(send, cancel)
  form.append(
    field(t('talk.topic'), topic),
    field(t('talk.message'), message),
    count,
    field(t('talk.emailOptional'), email),
    honey,
    images,
    element('small', t('talk.pictureLimit')),
    picture,
    receiver,
    actions,
  )
  form.oninput = update
  async function call(op, { id, body, ticket, target, once } = {}) {
    const headers = { 'X-Cyberspace-Feedback': op }
    if (ticket) headers['X-Cyberspace-Preview'] = ticket
    if (target) headers['X-Cyberspace-Recipient'] = target
    if (once) headers['X-Cyberspace-Retry'] = 'once'
    const response = await fetch('/feedback/' + op + (id ? '/' + id : ''), {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      headers,
      body,
      signal: AbortSignal.timeout(21000),
    })
    const result = await response.json()
    if (!response.ok && !(op === 'deliver' && result.state)) throw response.status
    return result
  }
  async function action(run) {
    if (busy) return
    busy = true
    update()
    status.textContent = '…'
    try {
      await run()
      if (status.textContent === '…') status.textContent = ''
    } catch (error) {
      status.textContent =
        error === 507
          ? words.full
          : [413, 415].includes(error)
            ? t('talk.pictureLimit')
            : t('talk.couldnTSend')
    } finally {
      busy = false
      update()
    }
  }
  const topics = {
    bug: t('talk.bug'),
    idea: t('talk.idea'),
    other: t('talk.other'),
    translation: t('talk.translation'),
  }
  const stateLabel = (row) =>
    row.state === 'retry' && row.recipient !== address ? words.waiting : words[row.state]
  async function refresh() {
    clearTimeout(refreshTimer)
    const result = await call('list')
    address = result.address
    outbox.replaceChildren(element('strong', words.queue + ' · ' + result.rows.length))
    for (const row of result.rows) {
      const label =
        (row.request ? words.request : topics[row.topic]) +
        ' · ' +
        date(row.time, { dateStyle: 'short', timeStyle: 'short' }) +
        ' · ' +
        stateLabel(row)
      const entry = button(label, () =>
        action(async () => show(await call('open', { id: row.id }))),
      )
      outbox.append(entry)
    }
    outbox.hidden = !result.rows.length
    if (result.rows.some((row) => row.state === 'retry' && row.recipient === address)) {
      refreshTimer = setTimeout(() => {
        if (root.isConnected) refresh().catch(() => {})
      }, 10000)
    } else if (status.textContent === words.retry) status.textContent = ''
  }
  function show(item, body) {
    const editing = !form.hidden
    const exit = () => {
      review.hidden = true
      review.replaceChildren()
      form.hidden = !editing
      open.setAttribute('aria-expanded', String(editing))
      update()
    }
    const data = item.payload
    form.hidden = true
    review.hidden = false
    review.replaceChildren(element('strong', t('talk.preview')))
    function detail(title, value, dir = 'ltr') {
      const line = element('p', title + ' ')
      line.append(element('bdi', value, { dir }))
      review.append(line)
    }
    if (item.state) review.append(element('p', stateLabel(item)))
    if (item.address) detail(t('talk.recipient'), item.address)
    else review.append(element('p', words.offline))
    const kind =
      data.topic === 'other' && data.text.startsWith('[request] ')
        ? words.request
        : topics[data.topic]
    detail(t('talk.topic') + ' · ' + kind, 'topic=' + data.topic)
    detail('source', data.source)
    detail('website', '""')
    if (data.email) detail(t('talk.emailOptional'), data.email)
    review.append(element('pre', data.text, { dir: 'auto' }))
    if (data.picture) {
      const p = data.picture,
        figure = element('figure')
      figure.append(
        element('figcaption', p.name + ' · ' + p.type),
        element('img', '', {
          src: 'data:' + p.type + ';base64,' + p.bytes,
          alt: t('talk.preview'),
        }),
      )
      review.append(figure)
    }
    const once = element('input', '', { type: 'checkbox', checked: false })
    review.append(element('small', words.technical))
    if (item.address) review.append(field(words.consent, once))
    if (item.address || body) {
      const apply = button(item.address ? t('talk.send') : words.store, () =>
        action(async () => {
          let { id, ticket } = item
          const consent = once.checked
          if (body) {
            const stored = await call('store', { ticket, body })
            id = stored.id
            ticket = stored.ticket
            clearPicture()
            form.reset()
          }
          exit()
          try {
            if (item.address) {
              const result = await call('deliver', {
                id,
                ticket,
                target: item.address,
                once: consent,
              })
              status.textContent =
                result.state === 'sent'
                  ? t('talk.messageSent')
                  : result.state === 'waiting'
                    ? t('talk.recipientUnreachable') + ' ' + words.waiting
                    : words[result.state]
            } else status.textContent = words.waiting
          } finally {
            await refresh()
          }
        }),
      )
      apply.className = 'main'
      review.append(apply)
    }
    if (item.id)
      review.append(
        button(t('talk.deleteMessage'), () =>
          action(async () => {
            if (!confirm(words.remove)) return
            await call('delete', { id: item.id, ticket: item.ticket })
            exit()
            await refresh()
          }),
        ),
      )
    review.append(
      button(t('talk.cancel'), () => {
        exit()
        open.focus()
      }),
    )
    review.scrollIntoView({ block: 'nearest' })
  }
  root.append(open, review, status, outbox, form)
  container.append(root)
  update()
  await refresh().catch(() => {
    status.textContent = t('talk.couldnTSend')
  })
  return () => {
    clearTimeout(refreshTimer)
    clearPicture()
    root.remove()
  }
}
