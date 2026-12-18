/**
 * AST counts for scripts/metrics.ts (oxc-parser ESTree; comments never
 * reach the counters, import/export specifiers are excluded).
 *
 * Magic-number method: a numeric literal outside src/config is
 * "legitimate" when it is 0/1/-1, a computed member index, an enum
 * member initializer, a parameter default, or the direct initializer of
 * a const declaration / const object-or-array literal entry (a named
 * constant definition). Everything else is "magic". Strings: const
 * initializers are "named"; the rest are counted and the most repeated
 * values reported (duplicated magic strings).
 */
import { parseSync } from 'oxc-parser';

export interface AstCounts {
  numericTotal: number;
  numericInConfig: number;
  numericLegitimate: number;
  numericMagic: number;
  topMagicNumbers: readonly (readonly [string, number])[];
  stringTotal: number;
  stringNamed: number;
  stringOther: number;
  topRepeatedStrings: readonly (readonly [string, number])[];
  classes: number;
  constructors: number;
  publicMutableFields: number;
  readonlyFields: number;
  privateFields: number;
  parameterProperties: number;
  twoPhaseMethods: number;
  vagueIdentifiers: number;
  topVagueIdentifiers: readonly (readonly [string, number])[];
  crypticIdentifiers: number;
  topCrypticIdentifiers: readonly (readonly [string, number])[];
}

type Node = { readonly type: string } & Readonly<Record<string, unknown>>;

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string';
}

function child(node: Node, key: string): Node | null {
  const value = node[key];
  return isNode(value) ? value : null;
}

function text(node: Node, key: string): string | null {
  const value = node[key];
  return typeof value === 'string' ? value : null;
}

const VAGUE = new Set([
  'data',
  'manager',
  'helper',
  'util',
  'utils',
  'handle',
  'handler',
  'process',
  'processor',
  'info',
  'thing',
  'stuff',
  'obj',
  'value',
  'item',
  'temp',
  'tmp',
  'misc',
  'common',
  'general',
]);
const VAGUE_SUFFIX = /(Manager|Helper|Util|Utils|Handler|Processor|Info)$/;
const CRYPTIC = new Set([
  'ctx',
  'cfg',
  'mgr',
  'svc',
  'impl',
  'opts',
  'val',
  'ret',
  'res',
  'err',
  'msg',
  'btn',
  'el',
  'fn',
  'cb',
  'acc',
  'cur',
  'num',
  'str',
  'arr',
  'len',
  'idx',
  'pos',
  'dir',
  'dst',
  'buf',
]);
const TWO_PHASE = new Set(['init', 'initialize', 'start', 'setup', 'boot', 'begin']);

function top(map: Map<string, number>, limit: number): readonly (readonly [string, number])[] {
  // oxlint-disable-next-line unicorn/no-array-sort -- fresh array; lib is ES2022 (no toSorted)
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}

function bump(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

/** Literal directly defines a named constant (const X = 42 / {a: 42} / [42]). */
function isNamedConstant(chain: readonly Node[]): boolean {
  // chain[0] is the literal, then each ancestor up to the root.
  let i = 0;
  for (;;) {
    const node = chain[i];
    const parent = chain[i + 1];
    if (node === undefined || parent === undefined) return false;
    if (parent.type === 'VariableDeclarator' && child(parent, 'init') === node) {
      const declaration = chain[i + 2];
      return declaration !== undefined && text(declaration, 'kind') === 'const';
    }
    if (
      (parent.type === 'Property' && child(parent, 'value') === node) ||
      parent.type === 'ArrayExpression' ||
      parent.type === 'UnaryExpression' ||
      parent.type === 'TSAsExpression' ||
      parent.type === 'TSSatisfiesExpression'
    ) {
      i += 1;
      continue;
    }
    return false;
  }
}

function isLegitimateNumber(chain: readonly Node[], value: number): boolean {
  if (value === 0 || value === 1 || value === -1) return true;
  const parent = chain[1];
  if (parent === undefined) return false;
  if (parent.type === 'MemberExpression' && parent['computed'] === true) return true;
  if (parent.type === 'TSEnumMember') return true;
  if (parent.type === 'AssignmentPattern') return true;
  if (parent.type === 'TSLiteralType') return true;
  return isNamedConstant(chain);
}

export function measureAst(files: readonly string[], read: (path: string) => string): AstCounts {
  const magicNumbers = new Map<string, number>();
  const strings = new Map<string, number>();
  const vague = new Map<string, number>();
  const cryptic = new Map<string, number>();
  const counts = {
    numericTotal: 0,
    numericInConfig: 0,
    numericLegitimate: 0,
    numericMagic: 0,
    stringTotal: 0,
    stringNamed: 0,
    stringOther: 0,
    classes: 0,
    constructors: 0,
    publicMutableFields: 0,
    readonlyFields: 0,
    privateFields: 0,
    parameterProperties: 0,
    twoPhaseMethods: 0,
    vagueIdentifiers: 0,
    crypticIdentifiers: 0,
  };

  for (const file of files) {
    const inConfig = file.includes('src/config/');
    const parsed = parseSync(file, read(file));
    if (!isNode(parsed.program)) continue;

    const visit = (node: Node, chain: readonly Node[]): void => {
      const here: readonly Node[] = [node, ...chain];
      if (node.type === 'Literal' && typeof node['value'] === 'number') {
        const parent = chain[0];
        const negative = parent !== undefined && parent.type === 'UnaryExpression' && text(parent, 'operator') === '-';
        const value = negative ? -node['value'] : node['value'];
        counts.numericTotal += 1;
        if (inConfig) counts.numericInConfig += 1;
        else if (isLegitimateNumber(here, value)) counts.numericLegitimate += 1;
        else {
          counts.numericMagic += 1;
          bump(magicNumbers, String(value));
        }
      } else if (node.type === 'Literal' && typeof node['value'] === 'string') {
        const parent = chain[0];
        const isSpecifier =
          parent !== undefined &&
          (parent.type === 'ImportDeclaration' ||
            parent.type === 'ExportNamedDeclaration' ||
            parent.type === 'ExportAllDeclaration') &&
          child(parent, 'source') === node;
        if (!isSpecifier && parent?.type !== 'TSLiteralType') {
          counts.stringTotal += 1;
          if (isNamedConstant(here)) counts.stringNamed += 1;
          else {
            counts.stringOther += 1;
            if (node['value'].length >= 2) bump(strings, node['value']);
          }
        }
      } else if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
        counts.classes += 1;
      } else if (node.type === 'MethodDefinition') {
        if (text(node, 'kind') === 'constructor') counts.constructors += 1;
        const key = child(node, 'key');
        const name = key === null ? null : text(key, 'name');
        if (name !== null && TWO_PHASE.has(name)) counts.twoPhaseMethods += 1;
      } else if (node.type === 'PropertyDefinition') {
        const key = child(node, 'key');
        if (text(node, 'accessibility') === 'private' || key?.type === 'PrivateIdentifier') {
          counts.privateFields += 1;
        } else if (node['readonly'] === true) counts.readonlyFields += 1;
        else counts.publicMutableFields += 1;
      } else if (node.type === 'TSParameterProperty') {
        counts.parameterProperties += 1;
      } else if (node.type === 'Identifier') {
        const name = text(node, 'name');
        if (name !== null) {
          if (VAGUE.has(name.toLowerCase()) || VAGUE_SUFFIX.test(name)) {
            counts.vagueIdentifiers += 1;
            bump(vague, name);
          }
          if (CRYPTIC.has(name)) {
            counts.crypticIdentifiers += 1;
            bump(cryptic, name);
          }
        }
      }
      for (const value of Object.values(node)) {
        if (isNode(value)) visit(value, here);
        else if (Array.isArray(value)) {
          for (const item of value) if (isNode(item)) visit(item, here);
        }
      }
    };
    visit(parsed.program, []);
  }

  return {
    ...counts,
    topMagicNumbers: top(magicNumbers, 15),
    topRepeatedStrings: top(strings, 15).filter(([, n]) => n >= 3),
    topVagueIdentifiers: top(vague, 15),
    topCrypticIdentifiers: top(cryptic, 15),
  };
}
