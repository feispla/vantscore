import { parseMarkdownBlocks, tokenizeInlineMarkdown } from '../utils/markdown';

interface MarkdownViewProps {
  content: string;
  dark?: boolean;
}

function renderInline(text: string, dark: boolean) {
  return tokenizeInlineMarkdown(text).map((token, idx) => {
    if (token.type === 'bold') {
      return (
        <strong
          key={idx}
          className={dark ? 'font-semibold text-zinc-50' : 'font-semibold text-slate-900'}
        >
          {token.value}
        </strong>
      );
    }
    if (token.type === 'italic') {
      return (
        <em key={idx} className={dark ? 'italic text-zinc-200' : 'italic text-slate-800'}>
          {token.value}
        </em>
      );
    }
    if (token.type === 'code') {
      return (
        <code
          key={idx}
          className={
            dark
              ? 'px-1.5 py-0.5 text-[12.5px] font-mono bg-zinc-800 text-red-300 rounded border border-zinc-700/80'
              : 'px-1.5 py-0.5 text-[12.5px] font-mono bg-slate-100 text-slate-800 rounded'
          }
        >
          {token.value}
        </code>
      );
    }
    return <span key={idx}>{token.value}</span>;
  });
}

export function MarkdownView({ content, dark = false }: MarkdownViewProps) {
  const blocks = parseMarkdownBlocks(content);
  const bodyTone = dark ? 'text-zinc-300' : 'text-slate-700';
  const headingTone = dark ? 'text-zinc-50' : 'text-slate-900';

  return (
    <div className={`space-y-3 text-[14.5px] leading-relaxed ${bodyTone}`}>
      {blocks.map((block, index) => {
        if (block.type === 'heading') {
          if (block.level === 1) {
            return (
              <h3 key={index} className={`text-base font-semibold pt-1 ${headingTone}`}>
                {renderInline(block.text, dark)}
              </h3>
            );
          }
          return (
            <h4 key={index} className={`text-[15px] font-semibold pt-1 ${headingTone}`}>
              {renderInline(block.text, dark)}
            </h4>
          );
        }

        if (block.type === 'code') {
          return (
            <pre
              key={index}
              className={
                dark
                  ? 'rounded-md bg-[#09090B] border border-zinc-800 text-zinc-100 p-3.5 text-xs font-mono overflow-x-auto'
                  : 'rounded-md bg-[#0F172A] text-slate-100 p-3.5 text-xs font-mono overflow-x-auto'
              }
            >
              <code>{block.content}</code>
            </pre>
          );
        }

        if (block.type === 'list') {
          const ListTag = block.ordered ? 'ol' : 'ul';
          return (
            <ListTag
              key={index}
              className={`space-y-1.5 pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'}`}
            >
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx} className={bodyTone}>
                  {renderInline(item, dark)}
                </li>
              ))}
            </ListTag>
          );
        }

        return (
          <p key={index} className={bodyTone}>
            {renderInline(block.text, dark)}
          </p>
        );
      })}
    </div>
  );
}
