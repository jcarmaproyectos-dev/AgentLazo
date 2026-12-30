import { useState, type ReactNode } from "react";
import "./local-markdown.css";

function CopyButton({ code }: { code: string }) {
  const [last, setLast] = useState<{ code: string; outcome: "ok" | "error" }>();
  const [busy, setBusy] = useState(false);
  async function copy() {
    if (busy) return;
    setBusy(true);
    setLast(undefined);
    try {
      if (
        !navigator.clipboard ||
        typeof navigator.clipboard.writeText !== "function"
      )
        throw Error("Clipboard unavailable");
      await navigator.clipboard.writeText(code);
      setLast({ code, outcome: "ok" });
    } catch {
      setLast({ code, outcome: "error" });
    } finally {
      setBusy(false);
    }
  }
  const outcome = last?.code === code ? last.outcome : undefined;
  return (
    <div className="lp-copy-controls">
      <button
        type="button"
        className="lp-code-copy"
        disabled={busy}
        onClick={copy}
      >
        {busy ? "Copiando…" : outcome === "ok" ? "Copiado" : "Copiar"}
      </button>
      {outcome === "error" && <span role="status">No se pudo copiar</span>}
    </div>
  );
}
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  const tokenRe = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
  let last = 0;
  let idx = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) {
      out.push(text.slice(last, match.index));
    }
    const tok = match[0];
    const key = `${keyPrefix}-${idx++}`;
    if (tok.startsWith("`") && tok.endsWith("`")) {
      out.push(
        <code key={key} className="lp-inline-code">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("**") && tok.endsWith("**")) {
      out.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("*") && tok.endsWith("*")) {
      out.push(<em key={key}>{tok.slice(1, -1)}</em>);
    }
    last = tokenRe.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function isTableStart(lines: string[], i: number): boolean {
  if (
    !lines[i].includes("|") ||
    i + 1 >= lines.length ||
    !isTableSeparator(lines[i + 1])
  )
    return false;
  const columns = splitTableRow(lines[i]).length;
  return (
    columns >= 2 &&
    columns <= 24 &&
    splitTableRow(lines[i + 1]).length === columns
  );
}

// This is an intentionally limited Markdown subset, not raw HTML or a link renderer.
// The model's text is untrusted and always becomes literal React text children.
export function LocalMarkdown({ text }: { text: string }) {
  const lines = String(text || "")
    .replace(/\r\n/g, "\n")
    .split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block (handles unclosed blocks while streaming)
    const fence = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      const char = fence[1][0];
      const len = fence[1].length;
      const lang = fence[2].trim().split(/\s+/, 1)[0].slice(0, 40) || "text";
      const codeLines: string[] = [];
      const closed = (value: string) => {
        const trimmed = value.trim();
        return trimmed.length >= len && [...trimmed].every((c) => c === char);
      };
      i += 1;
      while (i < lines.length) {
        if (closed(lines[i])) {
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      const code = codeLines.join("\n");
      blocks.push(
        <div key={key++} className="lp-code">
          <div className="lp-code-head">
            <span>{lang}</span>
            <CopyButton code={code} />
          </div>
          <pre>
            <code>{code}</code>
          </pre>
        </div>,
      );
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Markdown table
    if (isTableStart(lines, i)) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        lines[i].includes("|") &&
        splitTableRow(lines[i]).length === headers.length &&
        !/^\s*(`{3,}|~{3,})/.test(lines[i])
      ) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const k = key++;
      blocks.push(
        <div key={k} className="lp-table-wrap">
          <table>
            <thead>
              <tr>
                {headers.map((h, ci) => (
                  <th key={ci}>{renderInline(h, `th-${k}-${ci}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {headers.map((_, ci) => (
                    <td key={ci}>
                      {renderInline(r[ci] ?? "", `td-${k}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      blocks.push(<hr key={key++} />);
      i += 1;
      continue;
    }

    // Heading h1-h4
    const hm = line.match(/^(#{1,4})\s+(.*)$/);
    if (hm) {
      const k = key++;
      const kids = renderInline(hm[2], `h-${k}`);
      if (hm[1].length === 1) blocks.push(<h1 key={k}>{kids}</h1>);
      else if (hm[1].length === 2) blocks.push(<h2 key={k}>{kids}</h2>);
      else if (hm[1].length === 3) blocks.push(<h3 key={k}>{kids}</h3>);
      else blocks.push(<h4 key={k}>{kids}</h4>);
      i += 1;
      continue;
    }

    // Blockquote
    if (line.startsWith(">")) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) {
        qLines.push(lines[i].replace(/^>\s?/, ""));
        i += 1;
      }
      const k = key++;
      blocks.push(
        <blockquote key={k}>
          {renderInline(qLines.join("\n"), `q-${k}`)}
        </blockquote>,
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i += 1;
      }
      const k = key++;
      blocks.push(
        <ul key={k}>
          {items.map((it, li) => (
            <li key={li}>{renderInline(it, `ul-${k}-${li}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i += 1;
      }
      const k = key++;
      blocks.push(
        <ol key={k}>
          {items.map((it, li) => (
            <li key={li}>{renderInline(it, `ol-${k}-${li}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(`{3,}|~{3,})/.test(lines[i]) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !lines[i].startsWith(">") &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^\s*([-*_])\1{2,}\s*$/.test(lines[i]) &&
      !isTableStart(lines, i)
    ) {
      pLines.push(lines[i]);
      i += 1;
    }
    // Unsupported or incomplete Markdown remains literal. Always make progress.
    if (!pLines.length) {
      pLines.push(lines[i]);
      i += 1;
    }
    const k = key++;
    blocks.push(
      <p key={k}>
        {pLines.map((pl, pi) => (
          <span key={pi}>
            {pi > 0 && <br />}
            {renderInline(pl, `p-${k}-${pi}`)}
          </span>
        ))}
      </p>,
    );
  }

  return <div className="lp-md">{blocks}</div>;
}
