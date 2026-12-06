/**
 * Minimal OpenAI-compatible decision brain for the human debugger.
 * The model returns one JSON action at a time; tool execution stays in the client.
 */
function extractJson (text) {
  const s = String(text || '').trim()
  try { return JSON.parse(s) } catch { /* fenced */ }
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (m) { try { return JSON.parse(m[1]) } catch { /* ignore */ } }
  const i = s.indexOf('{')
  const j = s.lastIndexOf('}')
  if (i >= 0 && j > i) { try { return JSON.parse(s.slice(i, j + 1)) } catch { /* ignore */ } }
  return null
}

export class LlmBrain {
  constructor ({ baseUrl, apiKey, model, timeoutMs = 120_000 } = {}) {
    this.baseUrl = String(baseUrl || '').replace(/\/+$/, '')
    this.apiKey = apiKey || ''
    this.model = model || 'gpt-4o-mini'
    this.timeoutMs = timeoutMs
  }

  configured () {
    return Boolean(this.baseUrl && this.model)
  }

  async decide ({ goal, observation, tools = [], history = [] }) {
    if (!this.configured()) {
      const e = new Error('llm_not_configured')
      e.code = 'llm_not_configured'
      throw e
    }
    const system = [
      'You are the decision brain of a Minecraft AI player.',
      'Return ONE JSON object only, no prose.',
      'Choose one tool call: {"tool":"tool_name","args":{...}}.',
      'When the goal is complete: {"finish":true,"text":"short summary"}.',
      'Prefer the observation package; do not invent coordinates.',
      'Available tools: ' + tools.map((t) => t.name).join(', '),
    ].join('\n')
    const messages = [
      { role: 'system', content: system },
      { role: 'user', content: JSON.stringify({ goal, observation, history: history.slice(-8) }) },
    ]
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), this.timeoutMs)
    timer.unref?.()
    try {
      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({ model: this.model, messages, temperature: 0.2 }),
        signal: ac.signal,
      })
      const text = await res.text()
      let json = null
      try { json = text ? JSON.parse(text) : null } catch { /* text */ }
      if (!res.ok) throw new Error(json?.error?.message || `llm_http_${res.status}`)
      const content = json?.choices?.[0]?.message?.content || ''
      const action = extractJson(content)
      if (!action || typeof action !== 'object') {
        const e = new Error('llm_bad_json')
        e.code = 'llm_bad_json'
        e.raw = content
        throw e
      }
      return { action, raw: content }
    } finally {
      clearTimeout(timer)
    }
  }
}

export function brainFromEnv (env = process.env) {
  return new LlmBrain({
    baseUrl: env.ZFF_LLM_BASE,
    apiKey: env.ZFF_LLM_KEY,
    model: env.ZFF_LLM_MODEL,
  })
}
