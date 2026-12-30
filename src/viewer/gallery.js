// Imports a local folder or a selection of images. Paths and original image bytes stay in the
// browser. The owner sees every caption and optional door before importing.
import { el } from './assist.js'
import { t as word } from './words.js'
import { LIMIT, survey, write } from './lang.mjs'
import { fit, allowance, doorTo, labelOf } from './gallery-plan.mjs'

const button = (textContent, onclick) => el('button', { type: 'button', textContent, onclick })
const picture = /\.(jpg|jpeg|png|webp)$/i
const input = () =>
  el('input', { type: 'file', multiple: true, accept: '.png,.jpg,.jpeg,.webp', hidden: true })

async function shrink(file, count) {
  if (file.size > 36_000_000 || file.size < 20) throw Error('image')
  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer())
  const type =
    head[0] === 255 && head[1] === 216
      ? 'jpeg'
      : head[0] === 137 && head[1] === 80 && head[2] === 78 && head[3] === 71
        ? 'png'
        : String.fromCharCode(...head.slice(0, 4), ...head.slice(8, 12)) === 'RIFFWEBP'
          ? 'webp'
          : null
  if (!type) throw Error('image')
  // PNG stores its exact dimensions in the first chunk. Implausible sizes are rejected before the
  // browser decoder gets the file.
  if (type === 'png') {
    const view = new DataView(head.buffer)
    fit(view.getUint32(16), view.getUint32(20), count)
  }
  const image = await createImageBitmap(file.slice(0, file.size, 'image/' + type), {
    imageOrientation: 'from-image',
  })
  const canvas = document.createElement('canvas')
  try {
    let [width, height] = fit(image.width, image.height, count)
    for (const quality of [0.91, 0.79, 0.69, 0.65, 0.6]) {
      canvas.width = width
      canvas.height = height
      const g = canvas.getContext('2d')
      g.imageSmoothingQuality = 'high'
      g.drawImage(image, 0, 0, width, height)
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/webp', quality))
      if (blob?.size && blob.size <= allowance(count).bytes) {
        const bytes = new Uint8Array(await blob.arrayBuffer())
        let value = ''
        for (let i = 0; i < bytes.length; i += 16000)
          value += String.fromCharCode(...bytes.subarray(i, i + 16000))
        return btoa(value)
      }
      width = Math.max(1, Math.floor(width * 0.78))
      height = Math.max(1, Math.floor(height * 0.78))
    }
    throw Error('image')
  } finally {
    image.close()
    canvas.width = canvas.height = 1
  }
}

export function galleryPicker(design, from) {
  const box = el('details', { id: 'picture-room' })
  const status = el('p', { className: 'note', role: 'status' })
  const files = input(),
    folder = input(),
    fields = el('fieldset', {}),
    list = el('div', {})
  folder.setAttribute('webkitdirectory', '')
  const title = el('input', {
    type: 'text',
    value: word('gallery.defaultName'),
    maxLength: 40,
    ariaLabel: word('gallery.name'),
  })
  const choose = el('div', { className: 'add' })
  if ('webkitdirectory' in folder)
    choose.append(button(word('gallery.folder'), () => folder.click()))
  choose.append(button(word('gallery.files'), () => files.click()))
  const submit = button(word('gallery.create'), build)
  submit.id = 'make-picture-room'
  const controls = el('div', { className: 'add' }, submit)
  const details = el(
    'div',
    { hidden: true },
    el('label', {}, word('gallery.name'), title),
    list,
    controls,
  )
  const queue = []
  let skipped = 0
  function report() {
    details.hidden = queue.length === 0
    status.textContent = word('gallery.selected', { v0: queue.length, v1: skipped })
  }
  function select(e) {
    const picked = [...e.target.files]
    e.target.value = ''
    const available = Math.max(0, LIMIT.files - survey(design.doc).files.size)
    const pictures = picked
      .filter((f) => picture.test(f.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    queue.length = 0
    list.replaceChildren()
    skipped = picked.length - Math.min(available, pictures.length)
    for (const [i, file] of pictures.slice(0, available).entries()) {
      const label = el('input', {
        type: 'text',
        maxLength: 40,
        value: labelOf(file.name, i),
        ariaLabel: word('gallery.caption') + ' ' + (i + 1),
      })
      const href = el('input', {
        type: 'url',
        dir: 'ltr',
        placeholder: 'https://',
        maxLength: 300,
        ariaLabel: word('gallery.link') + ' ' + (i + 1),
      })
      label.style.maxWidth = href.style.maxWidth = '100%'
      const row = { label, href, file }
      queue.push(row)
      const remove = button('×', () => {
        queue.splice(queue.indexOf(row), 1)
        skipped++
        item.remove()
        report()
      })
      remove.setAttribute('aria-label', word('gallery.remove') + ' ' + label.value)
      const item = el(
        'details',
        {},
        el('summary', { textContent: label.value }),
        el('label', {}, word('gallery.caption'), label),
        el('label', {}, word('gallery.link'), href),
        remove,
      )
      label.oninput = () => {
        item.firstChild.textContent = label.value
      }
      row.item = item
      list.append(item)
    }
    report()
  }
  files.onchange = folder.onchange = select
  async function build() {
    if (!queue.length || fields.disabled) return
    if (!title.value.trim()) {
      title.focus()
      return
    }
    const base = write(design.doc),
      images = []
    for (const row of queue) {
      try {
        row.to = doorTo(row.href.value.trim())
      } catch {
        row.item.open = true
        row.href.focus()
        status.textContent = word('gallery.badLink')
        return
      }
      if (!row.label.value.trim()) {
        row.item.open = true
        row.label.focus()
        return
      }
    }
    fields.disabled = true
    const unchanged = () =>
      box.isConnected && design.active && !design.timer && write(design.doc) === base
    try {
      for (const row of queue) {
        if (!unchanged()) throw Error('conflict')
        status.textContent = word('gallery.preparing', { v0: images.length + 1, v1: queue.length })
        try {
          images.push({
            label: row.label.value.trim(),
            href: row.to,
            data: await shrink(row.file, queue.length),
          })
        } catch {
          row.item.open = true
          status.textContent = word('gallery.failedFile', { v0: row.label.value })
          return
        }
      }
      if (!unchanged()) throw Error('conflict')
      const response = await fetch('gallery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base, title: title.value.trim(), images, from }),
        redirect: 'error',
      })
      if (response.status === 409) throw Error('conflict')
      if (!response.ok) throw Error('failed')
      const data = await response.json()
      if (unchanged()) design.receive({ text: data.text, dirty: true })
      design.on.say(word('gallery.done', { v0: data.count }))
    } catch (error) {
      status.textContent = word(
        error.message === 'conflict' ? 'gallery.conflict' : 'gallery.failed',
      )
    } finally {
      fields.disabled = false
    }
  }
  box.style.overflowWrap = 'anywhere'
  title.style.maxWidth = '100%'
  fields.style.cssText = 'min-inline-size:0;border:0;padding:0;margin:0'
  fields.append(choose, folder, files, details)
  box.append(
    el('summary', { textContent: word('gallery.title') }),
    el('p', { className: 'note', textContent: word('gallery.info') }),
    fields,
    status,
  )
  return box
}
