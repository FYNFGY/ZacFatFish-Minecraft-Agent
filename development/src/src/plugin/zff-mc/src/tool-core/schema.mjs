/**
 * ZFF MC / tool-core/schema.mjs —— 一个最小、纯 JSON Schema 的 zod 兼容构造器。
 *
 * 工具实现（tools.mjs）原本用 zod 写 schema；为了让 CLI / 插件在没有 zod 的进程里
 * 复用同一份注册代码，这里提供与那 130 个 schema 用到的 API 完全同形的 recorder：
 *
 *   z.number().int().min(1).max(600).optional()
 *   z.array(z.string().max(256)).max(5).optional()
 *   z.enum([...]).optional() / z.union([...]) / z.tuple([...]) / z.record(z.any())
 *
 * 产出的对象就是 tools/list 里那种 JSON Schema，可直接给宿主工具注册 / CLI
 * `tool schema` 输出。旧 旧 adapter仍然传真正的 zod，因此它对外的 schema 与以前一致。
 */

class JsonSchema {
  constructor (json) {
    this._json = json || {}
    this._optional = false
  }

  _set (key, value) {
    this._json[key] = value
    return this
  }

  optional () {
    this._optional = true
    return this
  }

  int () {
    this._json.type = 'integer'
    return this
  }

  min (n) {
    if (this._json.type === 'array') this._json.minItems = n
    else if (this._json.type === 'string') this._json.minLength = n
    else this._json.minimum = n
    return this
  }

  max (n) {
    if (this._json.type === 'array') this._json.maxItems = n
    else if (this._json.type === 'string') this._json.maxLength = n
    else this._json.maximum = n
    return this
  }

  length (n) {
    if (this._json.type === 'array') {
      this._json.minItems = n
      this._json.maxItems = n
    } else if (this._json.type === 'string') {
      this._json.minLength = n
      this._json.maxLength = n
    } else {
      this._json.minimum = n
      this._json.maximum = n
    }
    return this
  }

  url () {
    this._json.format = 'uri'
    return this
  }
}

const asJson = (node) => (node instanceof JsonSchema ? node._json : node && node._json ? node._json : node)

const buildShape = (shape) => {
  const properties = {}
  const required = []
  for (const [key, node] of Object.entries(shape || {})) {
    const js = asJson(node) || {}
    properties[key] = js
    if (!(node instanceof JsonSchema) || node._optional !== true) required.push(key)
  }
  return required.length ? { properties, required } : { properties }
}

/** The `z` object handed to registerTools() by CLI/plugin code. */
export const JsonSchemaBuilder = {
  number: () => new JsonSchema({ type: 'number' }),
  string: () => new JsonSchema({ type: 'string' }),
  boolean: () => new JsonSchema({ type: 'boolean' }),
  any: () => new JsonSchema({}),
  enum: (values) => new JsonSchema({ type: 'string', enum: [...values] }),
  literal: (value) => new JsonSchema({ const: value, type: value === null ? 'null' : typeof value }),
  array: (item) => new JsonSchema({ type: 'array', items: asJson(item) || {} }),
  object: (shape) => new JsonSchema({ type: 'object', ...buildShape(shape) }),
  record: (value) => new JsonSchema({ type: 'object', additionalProperties: asJson(value) || true }),
  union: (items) => new JsonSchema({ anyOf: (items || []).map((x) => asJson(x)) }),
  tuple: (items) => new JsonSchema({
    type: 'array',
    prefixItems: (items || []).map((x) => asJson(x)),
    minItems: (items || []).length,
    maxItems: (items || []).length,
  }),
}

/**
 * Turn the per-tool `schema` produced by registerTools() into one object JSON Schema.
 * @param {Record<string, any>|undefined} shape
 */
export function shapeToJsonSchema (shape) {
  const built = buildShape(shape || {})
  return { type: 'object', properties: built.properties || {}, ...(built.required ? { required: built.required } : {}) }
}

/**
 * Minimal JSON Schema validation for CLI arguments (the 旧 adapter uses zod; this keeps
 * `zff-mc tool call` close to the old server instead of silently forwarding wrong types).
 * Returns human-readable violations; empty array = valid.
 */
export function validateJsonSchemaArgs (schema, args) {
  const out = []
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {}
  if (args !== undefined && args !== null && (typeof args !== 'object' || Array.isArray(args))) out.push('args must be an object')
  for (const key of schema?.required ?? []) {
    if (a[key] === undefined || a[key] === null) out.push(`missing required "${key}"`)
  }
  const typeOk = (prop, v) => {
    if (prop.type === 'string') return typeof v === 'string'
    if (prop.type === 'number') return typeof v === 'number' && Number.isFinite(v)
    if (prop.type === 'integer') return Number.isInteger(v)
    if (prop.type === 'boolean') return typeof v === 'boolean'
    if (prop.type === 'array') return Array.isArray(v)
    if (prop.type === 'object') return v && typeof v === 'object' && !Array.isArray(v)
    if (prop.type === 'null') return v === null
    return true
  }
  for (const [key, prop] of Object.entries(schema?.properties ?? {})) {
    const v = a[key]
    if (v === undefined || v === null) continue
    if (prop.anyOf) {
      const ok = prop.anyOf.some((p) => typeOk(p, v))
      if (!ok) out.push(`"${key}" has the wrong type`)
      continue
    }
    if (!typeOk(prop, v)) {
      out.push(`"${key}" must be ${prop.type || 'the right type'}`)
      continue
    }
    if (Array.isArray(prop.enum) && !prop.enum.includes(v)) out.push(`"${key}" must be one of ${JSON.stringify(prop.enum)}`)
    if (prop.type === 'integer' || prop.type === 'number') {
      if (prop.minimum !== undefined && v < prop.minimum) out.push(`"${key}" must be >= ${prop.minimum}`)
      if (prop.maximum !== undefined && v > prop.maximum) out.push(`"${key}" must be <= ${prop.maximum}`)
    }
    if (typeof v === 'string') {
      if (prop.minLength !== undefined && v.length < prop.minLength) out.push(`"${key}" is too short`)
      if (prop.maxLength !== undefined && v.length > prop.maxLength) out.push(`"${key}" is too long`)
    }
    if (Array.isArray(v)) {
      if (prop.minItems !== undefined && v.length < prop.minItems) out.push(`"${key}" needs at least ${prop.minItems} item(s)`)
      if (prop.maxItems !== undefined && v.length > prop.maxItems) out.push(`"${key}" allows at most ${prop.maxItems} item(s)`)
    }
  }
  return out
}

