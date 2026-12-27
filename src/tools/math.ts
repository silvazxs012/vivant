const MAX_EXPRESSION_LENGTH = 200
const MAX_TOKENS = 200

export function isMathInput(
  input: unknown
): input is Record<string, unknown> {
  return typeof input === 'object' &&
    input !== null &&
    !Array.isArray(input) &&
    Object.keys(input).length === 1 &&
    typeof (input as Record<string, unknown>).expression === 'string' &&
    ((input as Record<string, unknown>).expression as string).length > 0 &&
    ((input as Record<string, unknown>).expression as string).length <= MAX_EXPRESSION_LENGTH
}

export function calculateExpression(expression: string): number {
  if (!expression || expression.length > MAX_EXPRESSION_LENGTH)
    throw new Error('Expressão vazia ou muito longa.')

  const tokens: string[] = []
  const pattern = /\s*(?:(\d+(?:\.\d*)?|\.\d+)|([+\-*/^()]))/gy
  let position = 0

  while (position < expression.length) {
    pattern.lastIndex = position
    const match = pattern.exec(expression)

    if (!match || match[0].length === 0)
      throw new Error('Expressão contém caracteres inválidos.')

    tokens.push(match[1] ?? match[2])
    position = pattern.lastIndex

    if (tokens.length > MAX_TOKENS)
      throw new Error('Expressão possui operações demais.')
  }

  let index = 0

  function peek(): string | undefined {
    return tokens[index]
  }

  function consume(): string {
    const token = tokens[index++]
    if (token === undefined)
      throw new Error('Expressão incompleta.')
    return token
  }

  function primary(): number {
    if (peek() === '(') {
      consume()
      const value = addition()
      if (peek() !== ')')
        throw new Error('Parênteses não correspondentes.')
      consume()
      return value
    }

    const token = consume()

    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/u.test(token))
      throw new Error('Número inválido.')

    const value = Number(token)

    if (!Number.isFinite(value))
      throw new Error('Número fora do limite.')

    return value
  }

  function power(): number {
    const base = primary()

    if (peek() === '^') {
      consume()
      const exponent = unary()

      if (Math.abs(exponent) > 1000)
        throw new Error('Expoente excede o limite permitido.')

      return checked(Math.pow(base, exponent))
    }

    return base
  }

  function unary(): number {
    if (peek() === '+') {
      consume()
      return unary()
    }

    if (peek() === '-') {
      consume()
      return checked(-unary())
    }

    return power()
  }

  function multiplication(): number {
    let value = unary()

    while (peek() === '*' || peek() === '/') {
      const operator = consume()
      const right = unary()

      if (operator === '/' && right === 0)
        throw new Error('Divisão por zero.')

      value = checked(
        operator === '*' ? value * right : value / right
      )
    }

    return value
  }

  function addition(): number {
    let value = multiplication()

    while (peek() === '+' || peek() === '-') {
      const operator = consume()
      const right = multiplication()

      value = checked(
        operator === '+' ? value + right : value - right
      )
    }

    return value
  }

  function checked(value: number): number {
    if (!Number.isFinite(value))
      throw new Error('Resultado matemático inválido ou fora do limite.')
    return value
  }

  const result = addition()

  if (index !== tokens.length)
    throw new Error('Expressão contém elementos inesperados.')

  return result
}
