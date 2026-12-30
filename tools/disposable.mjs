// Protects a person's own node from tests that change its content.
export async function disposable(base) {
  if (!base) throw Error('Give the address of a test node')
  const world = await fetch(new URL('/world.json', base), { signal: AbortSignal.timeout(6000) })
  const folder = (await world.json()).me?.folder
  if (typeof folder !== 'string' || !folder.split(/[\\/]/).includes('_temp'))
    throw Error('This is not a test node: its data does not lie in a _temp folder')
}
