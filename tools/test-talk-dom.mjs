// Pass testLinks.toString() to the CDP context of a running viewer. It builds only detached
// elements and follows no link, even on failure.
export async function testLinks() {
  const { messageText } = await import(new URL('talk.js', document.baseURI).href)
  const inert = [
    '<b>bold</b>',
    '<button>send</button>',
    '<a>name</a>',
    '<img alt="photo">',
    '</p><main>new</main>',
    '<iframe></iframe>',
    '<svg><title>diagram</title></svg>',
    '<style>p{color:red}</style>',
    '<node name="no"/>',
    '<go to="#test"/>',
    '<script>0</script>',
    '&lt;a&gt;',
    '[label](https://sample.invalid/)',
    'click=https://sample.invalid/',
    'http://sample.invalid/',
    'ftp://sample.invalid/path',
    'mailto:info@sample.invalid',
    'javascript:void(0)',
    'data:text/plain,sample',
    'file:///example',
    'cyber://sample',
    '//sample.invalid/',
    '/talk',
    'blob:https://sample.invalid/',
    'https:',
    'https://',
    'https:///sample.invalid/',
    'https://#empty',
    'https://name@sample.invalid/',
    'https://name:pass@sample.invalid/',
    'https://sample.invalid:99999/',
    'https://sample.invalid\\path',
    'https://sample.invalid/<title>',
    'https://sample.invalid/"quoted"',
    'https://sample.invalid/\u202ebidi',
    'https://sample.invalid/\u200bhidden',
    '\u2066https://sample.invalid/\u2069',
    'https://sample.invalid/\u0000',
    'POST /talk {"action":"chat"}',
    'ask the assistant to show the draft',
  ]
  const checked = (ok, where) => {
    if (!ok) throw Error('talk DOM: ' + where)
  }
  for (const [i, value] of inert.entries()) {
    const node = messageText(value)
    checked(node.nodeName === 'P' && node.childElementCount === 0, 'active content ' + i)
    checked(
      node.textContent === value.replace(/[\u0000\u200b\u202e\u2066\u2069]/g, '\ufffd'),
      'wrong literal ' + i,
    )
  }
  const visible = [
    ['https://sample.invalid', 'https://sample.invalid/'],
    ['HTTPS://SAMPLE.INVALID:443/a/../b', 'https://sample.invalid/b'],
    ['https://sample.invalid:8080/a?a=1&b=2#x', 'https://sample.invalid:8080/a?a=1&b=2#x'],
    ['https://bücher.invalid/straße', 'https://xn--bcher-kva.invalid/stra%C3%9Fe'],
  ]
  for (const [value, expected] of visible) {
    const node = messageText('A ' + value + ' B')
    const link = node.querySelector('[role=link]')
    checked(
      node.childElementCount === 1 && link?.nodeName === 'BUTTON' && link.type === 'button',
      'unexpected element',
    )
    checked(
      link.dir === 'ltr' &&
        link.textContent === expected &&
        node.textContent === 'A ' + expected + ' B',
      'hidden destination',
    )
    checked(!node.querySelector('[src],[href],[style],[onclick]'), 'automatic navigation')
  }
  return { rejected: inert.length, explicitLinks: visible.length }
}
