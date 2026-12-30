// Replaces parts of a shader source. White space in the searched text is ignored, so the layout
// of the shader does not matter. A missing part is an error.
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function patch(source, changes) {
  for (const [from, to] of changes) {
    const parts = from.match(/\w+|[^\w\s]/g).map(escape)
    const pattern = new RegExp(parts.join('\\s*'))
    if (!pattern.test(source)) throw new Error('Shader part not found: ' + from.slice(0, 60))
    source = source.replace(pattern, () => to)
  }
  return source
}
