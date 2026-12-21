import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-800 text-[0.82em] font-mono"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function RichText({ text, invert = false }: { text: string; invert?: boolean }) {
  if (invert) {
    return <div className="whitespace-pre-wrap leading-relaxed">{text}</div>;
  }

  // Handle fenced code blocks (e.g. ```json ... ```)
  const segments = text.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-1.5 leading-relaxed">
      {segments.map((seg, sIdx) => {
        if (seg.startsWith('```') && seg.endsWith('```')) {
          const inner = seg.slice(3, -3).replace(/^[a-z]+\n/i, '');
          return (
            <pre
              key={sIdx}
              className="bg-slate-900 text-emerald-300 text-xs p-3 rounded-xl overflow-x-auto font-mono"
            >
              {inner.trim()}
            </pre>
          );
        }

        const lines = seg.split('\n');
        return (
          <div key={sIdx} className="space-y-1">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return null;
              if (trimmed.startsWith('- ')) {
                return (
                  <div key={lIdx} className="flex items-start gap-2 pl-1">
                    <span className="mt-2 w-1.5 h-1.5 rounded-full bg-orange-500 shrink-0" />
                    <span>{renderInline(trimmed.slice(2))}</span>
                  </div>
                );
              }
              return <p key={lIdx}>{renderInline(line)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
}
