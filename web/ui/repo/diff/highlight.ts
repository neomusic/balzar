export type SpanKind = 'keyword' | 'string' | 'comment' | 'plain';

export interface HighlightSpan {
  text: string;
  kind: SpanKind;
}

interface LangSpec {
  keywords: Set<string>;
  lineComment?: string;
  blockComment?: [string, string];
  strings: string[];
}

const JS_KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'function',
  'return',
  'if',
  'else',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'break',
  'continue',
  'class',
  'extends',
  'implements',
  'interface',
  'type',
  'enum',
  'new',
  'this',
  'super',
  'import',
  'export',
  'from',
  'as',
  'async',
  'await',
  'try',
  'catch',
  'finally',
  'throw',
  'typeof',
  'instanceof',
  'in',
  'of',
  'void',
  'yield',
  'delete',
  'true',
  'false',
  'null',
  'undefined',
  'public',
  'private',
  'protected',
  'readonly',
  'static',
  'abstract',
  'namespace',
]);

const RUST_KEYWORDS = new Set([
  'fn',
  'let',
  'mut',
  'const',
  'struct',
  'enum',
  'impl',
  'trait',
  'pub',
  'use',
  'mod',
  'match',
  'if',
  'else',
  'for',
  'while',
  'loop',
  'return',
  'break',
  'continue',
  'self',
  'Self',
  'true',
  'false',
  'async',
  'await',
  'move',
  'ref',
  'dyn',
  'where',
  'as',
  'in',
  'unsafe',
  'static',
  'type',
]);

const PY_KEYWORDS = new Set([
  'def',
  'class',
  'return',
  'if',
  'elif',
  'else',
  'for',
  'while',
  'import',
  'from',
  'as',
  'try',
  'except',
  'finally',
  'with',
  'lambda',
  'yield',
  'pass',
  'break',
  'continue',
  'True',
  'False',
  'None',
  'self',
  'async',
  'await',
  'in',
  'is',
  'not',
  'and',
  'or',
]);

const GO_KEYWORDS = new Set([
  'func',
  'package',
  'import',
  'var',
  'const',
  'type',
  'struct',
  'interface',
  'return',
  'if',
  'else',
  'for',
  'range',
  'switch',
  'case',
  'break',
  'continue',
  'go',
  'chan',
  'defer',
  'select',
  'map',
  'true',
  'false',
  'nil',
]);

const JS_SPEC: LangSpec = { keywords: JS_KEYWORDS, lineComment: '//', blockComment: ['/*', '*/'], strings: ['"', "'", '`'] };

const LANGS: Record<string, LangSpec> = {
  ts: JS_SPEC,
  tsx: JS_SPEC,
  js: JS_SPEC,
  jsx: JS_SPEC,
  rs: { keywords: RUST_KEYWORDS, lineComment: '//', blockComment: ['/*', '*/'], strings: ['"'] },
  css: { keywords: new Set(), blockComment: ['/*', '*/'], strings: ['"', "'"] },
  json: { keywords: new Set(['true', 'false', 'null']), strings: ['"'] },
  html: { keywords: new Set(), blockComment: ['<!--', '-->'], strings: ['"', "'"] },
  md: { keywords: new Set(), strings: [] },
  yaml: { keywords: new Set(['true', 'false', 'null']), lineComment: '#', strings: ['"', "'"] },
  yml: { keywords: new Set(['true', 'false', 'null']), lineComment: '#', strings: ['"', "'"] },
  toml: { keywords: new Set(['true', 'false']), lineComment: '#', strings: ['"', "'"] },
  py: { keywords: PY_KEYWORDS, lineComment: '#', strings: ['"', "'"] },
  go: { keywords: GO_KEYWORDS, lineComment: '//', blockComment: ['/*', '*/'], strings: ['"', '`'] },
};

export function langForPath(path: string): string | null {
  const ext = path.split('.').pop()?.toLowerCase();
  return ext && ext in LANGS ? ext : null;
}

export function highlightLine(text: string, lang: string | null): HighlightSpan[] {
  const spec = lang ? LANGS[lang] : undefined;
  if (!spec) return text ? [{ text, kind: 'plain' }] : [];

  const spans: HighlightSpan[] = [];
  let i = 0;
  while (i < text.length) {
    if (spec.lineComment && text.startsWith(spec.lineComment, i)) {
      spans.push({ text: text.slice(i), kind: 'comment' });
      break;
    }
    if (spec.blockComment && text.startsWith(spec.blockComment[0], i)) {
      const close = text.indexOf(spec.blockComment[1], i + spec.blockComment[0].length);
      const end = close === -1 ? text.length : close + spec.blockComment[1].length;
      spans.push({ text: text.slice(i, end), kind: 'comment' });
      i = end;
      continue;
    }
    if (spec.strings.includes(text.charAt(i))) {
      const quote = text.charAt(i);
      let end = i + 1;
      while (end < text.length && text.charAt(end) !== quote) {
        end += text.charAt(end) === '\\' ? 2 : 1;
      }
      end = Math.min(end + 1, text.length);
      spans.push({ text: text.slice(i, end), kind: 'string' });
      i = end;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i))?.[0];
    if (word) {
      spans.push({ text: word, kind: spec.keywords.has(word) ? 'keyword' : 'plain' });
      i += word.length;
      continue;
    }
    let end = i + 1;
    while (end < text.length && !isSpecialStart(text, end, spec)) end++;
    spans.push({ text: text.slice(i, end), kind: 'plain' });
    i = end;
  }
  return mergeAdjacent(spans);
}

function isSpecialStart(text: string, pos: number, spec: LangSpec): boolean {
  if (spec.lineComment && text.startsWith(spec.lineComment, pos)) return true;
  if (spec.blockComment && text.startsWith(spec.blockComment[0], pos)) return true;
  if (spec.strings.includes(text.charAt(pos))) return true;
  return /[A-Za-z_]/.test(text.charAt(pos));
}

function mergeAdjacent(spans: HighlightSpan[]): HighlightSpan[] {
  const out: HighlightSpan[] = [];
  for (const span of spans) {
    const last = out[out.length - 1];
    if (last && last.kind === span.kind) last.text += span.text;
    else out.push({ ...span });
  }
  return out;
}
