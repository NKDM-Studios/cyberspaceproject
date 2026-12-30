// Loads a second implementation of the meeting point, so that it passes the same checks.
// POINT_ADAPTER is the path of a module that exports localPoint.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function adapterPoint() {
  const file = process.env.POINT_ADAPTER
  if (!file) throw Error('POINT_ADAPTER is not set')
  return (await import(pathToFileURL(resolve(file)))).localPoint
}
