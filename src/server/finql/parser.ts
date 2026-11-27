import { FinQLError, tokenizeFinQL, type Token } from './lexer';

export interface FlatPredicate {
  identifier: string;
  op: '=' | '!=' | '>' | '>=' | '<' | '<=';
  value: string | number | boolean;
}

export type FinQLAst =
  | {
      kind: 'IDENTITY_CLUSTER';
      matchPredicates: Array<{
        field: 'national_id' | 'phone' | 'full_name' | 'cif_id';
        op: 'FUZZY' | '=';
        value: string;
      }>;
      combinator: 'OR' | 'AND';
      includeFields: string[];
      policyId?: string;
    }
  | {
      kind: 'RECONCILE_TXN';
      transactionId: string;
      across: Array<'CORE_LEDGER' | 'NAPAS_SWITCH' | 'MERCHANT_ACK'>;
      where: FlatPredicate[];
    }
  | {
      kind: 'TRACE_MONEY_TRAIL';
      sourceAccountId: string;
      depthHops: number;
      withinMinutes: number;
      where: FlatPredicate[];
    }
  | {
      kind: 'VERIFY_MERCHANT_KYB';
      merchantId: string;
      crossCheck: Array<'OWNER_CCCD' | 'TAX_REGISTRY' | 'STOREFRONT_VISION' | 'DEVICE_CLUSTER'>;
      flagIf: FlatPredicate[];
    };

class ParserCursor {
  private idx = 0;
  constructor(private readonly tokens: Token[]) {}

  peek(): Token {
    return this.tokens[this.idx] ?? this.tokens[this.tokens.length - 1];
  }

  consume(): Token {
    const tok = this.peek();
    this.idx++;
    return tok;
  }

  expectKeyword(kw: string): void {
    const tok = this.peek();
    if (tok.type !== 'KEYWORD' || tok.value !== kw) {
      throw new FinQLError('ERR_FINQL_SYNTAX', `Expected keyword "${kw}", got "${tok.value || 'EOF'}".`);
    }
    this.consume();
  }

  expectType(type: Token['type']): Token {
    const tok = this.peek();
    if (tok.type !== type) {
      throw new FinQLError('ERR_FINQL_SYNTAX', `Expected ${type}, got ${tok.type} ("${tok.value}").`);
    }
    return this.consume();
  }

  matchKeyword(kw: string): boolean {
    const tok = this.peek();
    if (tok.type === 'KEYWORD' && tok.value === kw) {
      this.consume();
      return true;
    }
    return false;
  }

  expectEof(): void {
    const tok = this.peek();
    if (tok.type !== 'EOF') {
      throw new FinQLError('ERR_FINQL_SYNTAX', `Unexpected trailing token "${tok.value}" at position ${tok.position}.`);
    }
  }
}

function parseFlatConditionExpr(cursor: ParserCursor): FlatPredicate[] {
  const predicates: FlatPredicate[] = [];

  const parsePredicate = (): FlatPredicate => {
    const tok = cursor.peek();
    if (tok.type === 'LPAREN' || tok.type === 'RPAREN') {
      throw new FinQLError(
        'ERR_FINQL_SYNTAX',
        'Nested parentheses in WHERE/FLAG IF are not supported in Release 1.0 flat FinQL.',
      );
    }
    const ident = cursor.expectType('IDENT').value;
    const opTok = cursor.expectType('OP').value as FlatPredicate['op'];
    const valTok = cursor.peek();
    let value: string | number | boolean;
    if (valTok.type === 'STRING') {
      value = cursor.consume().value;
    } else if (valTok.type === 'NUMBER') {
      value = Number(cursor.consume().value);
    } else if (valTok.type === 'BOOLEAN') {
      value = cursor.consume().value === 'true';
    } else {
      throw new FinQLError('ERR_FINQL_SYNTAX', `Expected literal value after "${opTok}", got "${valTok.value}".`);
    }
    return { identifier: ident, op: opTok, value };
  };

  predicates.push(parsePredicate());
  while (cursor.matchKeyword('AND')) {
    predicates.push(parsePredicate());
  }

  if (cursor.peek().type === 'KEYWORD' && cursor.peek().value === 'OR') {
    throw new FinQLError(
      'ERR_FINQL_SYNTAX',
      'Flat ConditionExpr only supports AND predicates in Release 1.0.',
    );
  }

  return predicates;
}

function parseIdentityQuery(cursor: ParserCursor): FinQLAst {
  cursor.expectKeyword('FIND');
  cursor.expectKeyword('IDENTITY_CLUSTER');
  cursor.expectKeyword('MATCHING');
  cursor.expectType('LPAREN');

  const matchPredicates: Array<{
    field: 'national_id' | 'phone' | 'full_name' | 'cif_id';
    op: 'FUZZY' | '=';
    value: string;
  }> = [];

  const parseMatchPred = () => {
    const fieldTok = cursor.expectType('IDENT').value as 'national_id' | 'phone' | 'full_name' | 'cif_id';
    if (!['national_id', 'phone', 'full_name', 'cif_id'].includes(fieldTok)) {
      throw new FinQLError('ERR_FINQL_SYNTAX', `Unsupported MATCHING field "${fieldTok}".`);
    }
    let op: 'FUZZY' | '=';
    if (cursor.matchKeyword('FUZZY')) {
      op = 'FUZZY';
    } else {
      const opTok = cursor.expectType('OP');
      if (opTok.value !== '=') {
        throw new FinQLError('ERR_FINQL_SYNTAX', `Expected "=" or "FUZZY", got "${opTok.value}".`);
      }
      op = '=';
    }
    const val = cursor.expectType('STRING').value;
    matchPredicates.push({ field: fieldTok, op, value: val });
  };

  parseMatchPred();
  let combinator: 'OR' | 'AND' = 'OR';
  while (cursor.peek().type === 'KEYWORD' && (cursor.peek().value === 'OR' || cursor.peek().value === 'AND')) {
    combinator = cursor.consume().value as 'OR' | 'AND';
    parseMatchPred();
  }
  cursor.expectType('RPAREN');

  const includeFields: string[] = [];
  if (cursor.matchKeyword('INCLUDE')) {
    cursor.expectType('LPAREN');
    includeFields.push(cursor.expectType('IDENT').value);
    while (cursor.peek().type === 'COMMA') {
      cursor.consume();
      includeFields.push(cursor.expectType('IDENT').value);
    }
    cursor.expectType('RPAREN');
  }

  let policyId: string | undefined;
  if (cursor.matchKeyword('CHECK')) {
    cursor.expectKeyword('POLICY');
    policyId = cursor.expectType('STRING').value;
  }

  cursor.expectEof();
  return { kind: 'IDENTITY_CLUSTER', matchPredicates, combinator, includeFields, policyId };
}

function parseReconcileQuery(cursor: ParserCursor): FinQLAst {
  cursor.expectKeyword('RECONCILE');
  cursor.expectKeyword('TXN');
  const transactionId = cursor.expectType('STRING').value;
  cursor.expectKeyword('ACROSS');
  cursor.expectType('LPAREN');

  const across: Array<'CORE_LEDGER' | 'NAPAS_SWITCH' | 'MERCHANT_ACK'> = [];
  const parseSys = () => {
    const sys = cursor.expectType('IDENT').value as 'CORE_LEDGER' | 'NAPAS_SWITCH' | 'MERCHANT_ACK';
    if (!['CORE_LEDGER', 'NAPAS_SWITCH', 'MERCHANT_ACK'].includes(sys)) {
      throw new FinQLError('ERR_FINQL_SYNTAX', `Unknown system "${sys}" in ACROSS list.`);
    }
    across.push(sys);
  };
  parseSys();
  while (cursor.peek().type === 'COMMA') {
    cursor.consume();
    parseSys();
  }
  cursor.expectType('RPAREN');

  const where = cursor.matchKeyword('WHERE') ? parseFlatConditionExpr(cursor) : [];
  cursor.expectEof();
  return { kind: 'RECONCILE_TXN', transactionId, across, where };
}

function parseTraceTrailQuery(cursor: ParserCursor): FinQLAst {
  cursor.expectKeyword('TRACE');
  cursor.expectKeyword('MONEY_TRAIL');
  cursor.expectKeyword('FROM');
  cursor.expectKeyword('ACCOUNT');
  const sourceAccountId = cursor.expectType('STRING').value;
  cursor.expectKeyword('DEPTH');
  const depthHops = Number(cursor.expectType('NUMBER').value);
  cursor.expectKeyword('HOPS');
  cursor.expectKeyword('WITHIN');
  cursor.expectKeyword('LAST');
  const rawDur = Number(cursor.expectType('NUMBER').value);
  const unit = cursor.matchKeyword('HOURS') ? 'HOURS' : (cursor.expectKeyword('MINUTES'), 'MINUTES');
  const withinMinutes = unit === 'HOURS' ? rawDur * 60 : rawDur;

  const where = cursor.matchKeyword('WHERE') ? parseFlatConditionExpr(cursor) : [];
  cursor.expectEof();
  return { kind: 'TRACE_MONEY_TRAIL', sourceAccountId, depthHops, withinMinutes, where };
}

function parseVerifyKybQuery(cursor: ParserCursor): FinQLAst {
  cursor.expectKeyword('VERIFY');
  cursor.expectKeyword('MERCHANT_KYB');
  const merchantId = cursor.expectType('STRING').value;
  cursor.expectKeyword('CROSS_CHECK');
  cursor.expectType('LPAREN');

  const crossCheck: Array<'OWNER_CCCD' | 'TAX_REGISTRY' | 'STOREFRONT_VISION' | 'DEVICE_CLUSTER'> = [];
  const parseSrc = () => {
    const src = cursor.expectType('IDENT').value as
      | 'OWNER_CCCD'
      | 'TAX_REGISTRY'
      | 'STOREFRONT_VISION'
      | 'DEVICE_CLUSTER';
    if (!['OWNER_CCCD', 'TAX_REGISTRY', 'STOREFRONT_VISION', 'DEVICE_CLUSTER'].includes(src)) {
      throw new FinQLError('ERR_FINQL_SYNTAX', `Unknown KYB source "${src}".`);
    }
    crossCheck.push(src);
  };
  parseSrc();
  while (cursor.peek().type === 'COMMA') {
    cursor.consume();
    parseSrc();
  }
  cursor.expectType('RPAREN');

  let flagIf: FlatPredicate[] = [];
  if (cursor.matchKeyword('FLAG')) {
    cursor.expectKeyword('IF');
    flagIf = parseFlatConditionExpr(cursor);
  }
  cursor.expectEof();
  return { kind: 'VERIFY_MERCHANT_KYB', merchantId, crossCheck, flagIf };
}

export function parseFinQL(query: string): FinQLAst {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new FinQLError('ERR_FINQL_SYNTAX', 'FinQL query cannot be empty.');
  }
  const tokens = tokenizeFinQL(trimmed);
  const cursor = new ParserCursor(tokens);
  const first = cursor.peek();

  if (first.type !== 'KEYWORD') {
    throw new FinQLError(
      'ERR_FINQL_AST_REJECTED',
      `Only Read-Only FinQL verbs (FIND, RECONCILE, TRACE, VERIFY) are allowed; got "${first.value}".`,
    );
  }

  switch (first.value) {
    case 'FIND':
      return parseIdentityQuery(cursor);
    case 'RECONCILE':
      return parseReconcileQuery(cursor);
    case 'TRACE':
      return parseTraceTrailQuery(cursor);
    case 'VERIFY':
      return parseVerifyKybQuery(cursor);
    default:
      throw new FinQLError(
        'ERR_FINQL_AST_REJECTED',
        `Unsupported leading keyword "${first.value}".`,
      );
  }
}
