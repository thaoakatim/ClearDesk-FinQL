export type TokenType =
  | 'KEYWORD'
  | 'IDENT'
  | 'STRING'
  | 'NUMBER'
  | 'BOOLEAN'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'COMMA'
  | 'EOF';

export interface Token {
  type: TokenType;
  value: string;
  position: number;
}

export class FinQLError extends Error {
  constructor(
    public readonly code:
      | 'ERR_FINQL_MUTATION_FORBIDDEN'
      | 'ERR_FINQL_SYNTAX'
      | 'ERR_FINQL_AST_REJECTED'
      | 'ERR_FINQL_EMPTY_IDENTIFIER'
      | 'ERR_FINQL_OUT_OF_TICKET_SCOPE',
    message: string,
  ) {
    super(message);
    this.name = 'FinQLError';
  }
}

const FORBIDDEN_MUTATION_KEYWORDS = new Set([
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'EXEC',
  'EXECUTE',
  'TRUNCATE',
  'CREATE',
  'REPLACE',
  'GRANT',
  'REVOKE',
  'MERGE',
  'CALL',
]);

const RESERVED_KEYWORDS = new Set([
  'FIND',
  'IDENTITY_CLUSTER',
  'MATCHING',
  'INCLUDE',
  'CHECK',
  'POLICY',
  'RECONCILE',
  'TXN',
  'ACROSS',
  'WHERE',
  'TRACE',
  'MONEY_TRAIL',
  'FROM',
  'ACCOUNT',
  'DEPTH',
  'HOPS',
  'WITHIN',
  'LAST',
  'MINUTES',
  'HOURS',
  'AUDIT',
  'ESTATE_CLAIM',
  'FOR',
  'EFFECTIVE_DATE',
  'AND',
  'OR',
  'FUZZY',
]);

export function tokenizeFinQL(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === ';') {
      throw new FinQLError(
        'ERR_FINQL_MUTATION_FORBIDDEN',
        'Multi-statement semicolon ";" is forbidden in Read-Only FinQL.',
      );
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(', position: i });
      i++;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')', position: i });
      i++;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'COMMA', value: ',', position: i });
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      if (ch === "'") {
        throw new FinQLError(
          'ERR_FINQL_SYNTAX',
          `String literals must use double quotes '"' at position ${i}.`,
        );
      }
      const start = i;
      i++;
      let str = '';
      while (i < input.length && input[i] !== '"') {
        str += input[i];
        i++;
      }
      if (i >= input.length || input[i] !== '"') {
        throw new FinQLError('ERR_FINQL_SYNTAX', `Unterminated string literal at position ${start}.`);
      }
      i++;
      tokens.push({ type: 'STRING', value: str, position: start });
      continue;
    }

    if (ch === '!' && input[i + 1] === '=') {
      tokens.push({ type: 'OP', value: '!=', position: i });
      i += 2;
      continue;
    }
    if ((ch === '>' || ch === '<') && input[i + 1] === '=') {
      tokens.push({ type: 'OP', value: `${ch}=`, position: i });
      i += 2;
      continue;
    }
    if (ch === '=' || ch === '>' || ch === '<') {
      tokens.push({ type: 'OP', value: ch, position: i });
      i++;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i < input.length && /[0-9.]/.test(input[i])) {
        i++;
      }
      const numStr = input.slice(start, i);
      if (!/^\d+(\.\d+)?$/.test(numStr)) {
        throw new FinQLError('ERR_FINQL_SYNTAX', `Invalid number literal "${numStr}" at position ${start}.`);
      }
      tokens.push({ type: 'NUMBER', value: numStr, position: start });
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < input.length && /[A-Za-z0-9_.]/.test(input[i])) {
        i++;
      }
      const word = input.slice(start, i);
      const upper = word.toUpperCase();

      if (FORBIDDEN_MUTATION_KEYWORDS.has(upper)) {
        throw new FinQLError(
          'ERR_FINQL_MUTATION_FORBIDDEN',
          `Forbidden mutation keyword "${upper}" blocked by FinQL Lexer.`,
        );
      }

      if (word === 'true' || word === 'false') {
        tokens.push({ type: 'BOOLEAN', value: word, position: start });
      } else if (RESERVED_KEYWORDS.has(upper)) {
        tokens.push({ type: 'KEYWORD', value: upper, position: start });
      } else {
        tokens.push({ type: 'IDENT', value: word, position: start });
      }
      continue;
    }

    throw new FinQLError('ERR_FINQL_SYNTAX', `Unexpected character "${ch}" at position ${i}.`);
  }

  tokens.push({ type: 'EOF', value: '', position: i });
  return tokens;
}
