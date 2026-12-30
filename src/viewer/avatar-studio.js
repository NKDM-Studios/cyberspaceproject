// Prepare avatar pictures and preview requests for the studio.
// The live viewer and studio page call this code. Never publish a preview.
import * as T from 'three'
import * as figures from './models.js'
import { t } from './words.js'

export async function avatarPictures(stage, { text, glb }) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(60, 1, 0.05, 500)
  const { renderer } = stage
  const mesh = glb
    ? await figures.buildGlbAvatar(Uint8Array.from(atob(glb), (c) => c.charCodeAt(0)))
    : figures.buildAvatar(text)
  scene.background = new T.Color(0x102335)
  scene.add(mesh)
  const size = renderer.getSize(new T.Vector2()),
    ratio = renderer.getPixelRatio()
  const images = []
  try {
    renderer.setPixelRatio(1)
    renderer.setSize(640, 640, false)
    for (const distance of [3, 30, 300]) {
      camera.position.set(0.13, 0.08, 1).normalize().multiplyScalar(distance)
      camera.lookAt(0, 0, 0)
      renderer.render(scene, camera)
      images.push(renderer.domElement.toDataURL('image/jpeg', 0.94).split(',')[1])
    }
    return { images }
  } finally {
    renderer.setPixelRatio(ratio)
    renderer.setSize(size.x, size.y, false)
    if (figures.disposeAvatar) figures.disposeAvatar(mesh)
    else {
      mesh.material.dispose()
      mesh.geometry.dispose()
    }
  }
}

export async function previewOffer(notice) {
  let offer
  try {
    const reply = await fetch('/avatar-offer', {
      mode: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
    })
    if (reply.ok) offer = await reply.json()
  } catch {
    return
  }
  if (!offer || offer.hash !== notice.hash || offer.expires < Date.now()) return
  const { id, name, hash, images } = offer
  const make = (tag, textContent, props) =>
    Object.assign(document.createElement(tag), { textContent }, props)
  document.getElementById('avatar-dialog')?.remove()
  const dialog = make('dialog', '', { id: 'avatar-dialog', className: 'panel' })
  Object.assign(dialog.style, {
    maxWidth: 'min(90vw,780px)',
    maxHeight: '85dvh',
    overflow: 'auto',
    margin: 'auto',
    padding: '1rem',
    color: 'inherit',
  })
  const pictures = make('div', '')
  Object.assign(pictures.style, {
    display: 'grid',
    gridTemplateColumns: '3fr 1fr 1fr',
    gap: '.4rem',
    alignItems: 'center',
  })
  for (const [i, image] of images.entries()) {
    const item = make('div', ''),
      distance = [3, 30, 300][i]
    const img = make('img', '', {
      src: 'data:image/jpeg;base64,' + image,
      alt: name + ' · ' + distance,
    })
    img.style.width = '100%'
    item.append(img, make('div', String(distance)))
    pictures.append(item)
  }
  const cancel = make('button', t('main.close'), {
    type: 'button',
    autofocus: true,
    className: 'line',
    onclick: () => dialog.close(),
  })
  const allow = make('button', t('avatar.use'), {
    type: 'button',
    id: 'avatar-use',
    className: 'line',
  })
  allow.onclick = async () => {
    allow.disabled = true
    try {
      const { wardrobe } = await import('./wardrobe.js')
      await wardrobe({ action: 'activate', id, hash })
      dialog.close()
    } catch {
      dialog.append(make('p', t('avatar.failed'), { role: 'status' }))
    }
  }
  dialog.append(make('h2', name), pictures, make('p', t('avatar.notice')), cancel, allow)
  dialog.onclose = () => dialog.remove()
  document.body.append(dialog)
  dialog.showModal()
}
