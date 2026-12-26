// 极简安全数学表达式解析器（递归下降，零 eval / 零 new Function）。

type Token =
  | { kind: 'num'; value: number }
  | { kind: 'id'; value: string }
  | { kind: 'op'; value: string }
  | { kind: 'lp' }
  | { kind: 'rp' }
  | { kind: 'comma' }

const FUNCS: Record<string, (v: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
}

const CONSTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < source.length) {
    const ch = source[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (/[0-9.]/.test(ch)) {
      let j = i
      while (j < source.length && /[0-9.]/.test(source[j])) j++
      const raw = source.slice(i, j)
      const value = Number(raw)
      if (!Number.isFinite(value)) throw new Error(`无效数字：${raw}`)
      tokens.push({ kind: 'num', value })
      i = j
      continue
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i
      while (j < source.length && /[a-zA-Z0-9_]/.test(source[j])) j++
      tokens.push({ kind: 'id', value: source.slice(i, j) })
      i = j
      continue
    }
    if (ch === '(') { tokens.push({ kind: 'lp' }); i++; continue }
    if (ch === ')') { tokens.push({ kind: 'rp' }); i++; continue }
    if (ch === ',') { tokens.push({ kind: 'comma' }); i++; continue }
    if ('+-*/^'.includes(ch)) { tokens.push({ kind: 'op', value: ch }); i++; continue }
    throw new Error(`不支持的字符：${ch}`)
  }
  return tokens
}

export type CompiledExpr = (vars: Record<string, number>) => number

export function compileMathExpr(source: string): { fn?: CompiledExpr; error?: string } {
  const trimmed = source.trim()
  if (!trimmed) return { error: '表达式为空' }
  let tokens: Token[]
  try {
    tokens = tokenize(trimmed)
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }

  let pos = 0
  const peek = (): Token | undefined => tokens[pos]
  const consume = (): Token => tokens[pos++]

  const parseExpr = (): CompiledExpr => {
    let left = parseTerm()
    while (peek()?.kind === 'op' && ((peek() as { value: string }).value === '+' || (peek() as { value: string }).value === '-')) {
      const op = (consume() as { value: string }).value
      const right = parseTerm()
      const l = left
      left = op === '+' ? (v) => l(v) + right(v) : (v) => l(v) - right(v)
    }
    return left
  }

  const parseTerm = (): CompiledExpr => {
    let left = parseUnary()
    while (peek()?.kind === 'op' && ((peek() as { value: string }).value === '*' || (peek() as { value: string }).value === '/')) {
      const op = (consume() as { value: string }).value
      const right = parseUnary()
      const l = left
      left = op === '*' ? (v) => l(v) * right(v) : (v) => l(v) / right(v)
    }
    return left
  }

  const parseUnary = (): CompiledExpr => {
    const t = peek()
    if (t?.kind === 'op' && (t.value === '+' || t.value === '-')) {
      consume()
      const inner = parseUnary()
      return t.value === '-' ? (v) => -inner(v) : inner
    }
    return parsePower()
  }

  const parsePower = (): CompiledExpr => {
    const base = parsePrimary()
    const t = peek()
    if (t?.kind === 'op' && t.value === '^') {
      consume()
      const exp = parseUnary()
      return (v) => Math.pow(base(v), exp(v))
    }
    return base
  }

  const parsePrimary = (): CompiledExpr => {
    const t = peek()
    if (!t) throw new Error('表达式不完整')
    if (t.kind === 'num') {
      consume()
      return () => t.value
    }
    if (t.kind === 'lp') {
      consume()
      const inner = parseExpr()
      if (peek()?.kind !== 'rp') throw new Error('缺少右括号 )')
      consume()
      return inner
    }
    if (t.kind === 'id') {
      consume()
      if (peek()?.kind === 'lp') {
        const fn = FUNCS[t.value]
        if (!fn) throw new Error(`未知函数：${t.value}`)
        consume()
        const arg = parseExpr()
        if (peek()?.kind !== 'rp') throw new Error(`函数 ${t.value} 缺少右括号 )`)
        consume()
        return (v) => fn(arg(v))
      }
      if (Object.prototype.hasOwnProperty.call(CONSTS, t.value)) {
        const c = CONSTS[t.value]
        return () => c
      }
      const key = t.value
      return (v) => (Object.prototype.hasOwnProperty.call(v, key) ? v[key] : Number.NaN)
    }
    throw new Error('表达式语法有误')
  }

  try {
    const fn = parseExpr()
    if (pos < tokens.length) {
      return { error: '存在多余符号，请检查括号或运算符' }
    }
    return { fn }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}
