import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';

interface CodeBlockProps {
  code: string;
  filename?: string;
  language?: string;
  onDownload?: () => void;
  downloadLabel?: string;
  showLineNumbers?: boolean;
}

const KEYWORDS = new Set([
  'import',
  'from',
  'export',
  'const',
  'let',
  'var',
  'val',
  'async',
  'await',
  'function',
  'fun',
  'func',
  'suspend',
  'return',
  'new',
  'for',
  'of',
  'in',
  'try',
  'catch',
  'throws',
  'type',
  'interface',
  'class',
  'struct',
  'object',
  'public',
  'private',
  'static',
  'final',
  'override',
  'void',
  'using',
  'package',
  'if',
  'elif',
  'else',
  'def',
  'except',
  'raise',
  'with',
  'as',
  'pass',
  'None',
  'True',
  'False',
  'null',
  'true',
  'false',
  'CREATE',
  'TABLE',
  'INDEX',
  'SELECT',
  'INSERT',
  'UPDATE',
  'INTO',
  'VALUES',
  'WHERE',
  'PRIMARY',
  'KEY',
]);

function highlightLine(line: string, idx: number, language?: string) {
  const isHashCommentLang = language === 'python' || language === 'bash' || language === 'sh';
  if (isHashCommentLang) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith('#')) {
      return (
        <span key={idx} className="text-slate-400 italic">
          {line}
        </span>
      );
    }
  }

  const commentIndex = line.indexOf('//');
  const hasHttpBeforeComment =
    commentIndex > 0 && (line.slice(commentIndex - 5, commentIndex) === 'http:' || line.slice(commentIndex - 6, commentIndex) === 'https:');

  if (commentIndex >= 0 && !hasHttpBeforeComment) {
    const before = line.slice(0, commentIndex);
    const comment = line.slice(commentIndex);
    return (
      <span key={idx}>
        {highlightCodeSegment(before)}
        <span className="text-slate-400 italic">{comment}</span>
      </span>
    );
  }

  return <span key={idx}>{highlightCodeSegment(line)}</span>;
}

function highlightCodeSegment(segment: string) {
  const tokenRegex = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  const parts: Array<{ key: string; text: string; className?: string }> = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let counter = 0;

  while ((match = tokenRegex.exec(segment)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ key: `t-${counter++}`, text: segment.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('"') || token.startsWith("'")) {
      parts.push({ key: `s-${counter++}`, text: token, className: 'text-emerald-300' });
    } else if (KEYWORDS.has(token)) {
      parts.push({ key: `k-${counter++}`, text: token, className: 'text-amber-300 font-medium' });
    } else if (/^[A-Z][A-Za-z0-9_]*$/.test(token)) {
      parts.push({ key: `c-${counter++}`, text: token, className: 'text-sky-300' });
    } else {
      parts.push({ key: `i-${counter++}`, text: token, className: 'text-slate-100' });
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < segment.length) {
    parts.push({ key: `e-${counter++}`, text: segment.slice(lastIndex) });
  }

  return parts.map((p) => (
    <span key={p.key} className={p.className}>
      {p.text}
    </span>
  ));
}

export function CodeBlock({
  code,
  filename = 'firebase-ai.ts',
  language = 'ts',
  onDownload,
  downloadLabel = 'Descargar',
  showLineNumbers = true,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const lines = code.split('\n');

  return (
    <div className="rounded-lg border border-slate-800 bg-[#0F172A] text-slate-100 overflow-hidden">
      <div className="flex items-center justify-between gap-4 px-4 py-2.5 border-b border-slate-800 bg-slate-900/70">
        <div className="flex items-center gap-2 text-xs text-slate-400 font-mono truncate">
          <span className="text-slate-200 font-medium truncate">{filename}</span>
          <span aria-hidden="true">·</span>
          <span>{language}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onDownload && (
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{downloadLabel}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            aria-label={`Copiar código de ${filename}`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span className="text-emerald-300">Copiado</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copiar</span>
              </>
            )}
          </button>
        </div>
      </div>
      <div className="overflow-x-auto p-4 text-[13px] leading-relaxed font-mono">
        <pre className="m-0">
          <code>
            {lines.map((line, index) => (
              <div key={index} className="flex">
                {showLineNumbers && (
                  <span
                    aria-hidden="true"
                    className="select-none w-8 pr-3 text-right text-slate-500 tabular-nums shrink-0"
                  >
                    {index + 1}
                  </span>
                )}
                <span className="whitespace-pre text-slate-100">
                  {highlightLine(line, index, language)}
                </span>
              </div>
            ))}
          </code>
        </pre>
      </div>
    </div>
  );
}
