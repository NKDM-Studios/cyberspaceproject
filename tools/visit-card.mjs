// Helper for integration tests: discovers a public card, then deliberately visits only that
// address. Listing the whole space must never download node contents.
export async function visitCard(port, card, test = () => true) {
  if (card?.own) return test(card) ? card : null
  if (!card || !/^[0-9a-z-]{19}$/.test(card.address)) return null
  const response = await fetch('http://127.0.0.1:' + port + '/description/' + card.address, {
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) return null
  const visited = {
    ...card,
    text: await response.text(),
    fileBytes: JSON.parse(response.headers.get('x-file-bytes') || '{}'),
  }
  return test(visited) ? visited : null
}
