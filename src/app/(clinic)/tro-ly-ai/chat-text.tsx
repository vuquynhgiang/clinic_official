import { Fragment, type ReactNode } from "react";

/** Phần in đậm, in nghiêng, mã trong một dòng; mọi thứ khác giữ nguyên chữ. */
const INLINE = /(\*\*(?!\s)[^*]+?(?<!\s)\*\*|`[^`\n]+`|\*(?!\s)[^*\n]+?(?<!\s)\*)/g;

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, index) => {
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.length > 2 && part.startsWith("*") && part.endsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>;
    return <Fragment key={index}>{part}</Fragment>;
  });
}

type Block = { kind: "p"; lines: string[] } | { kind: "ul"; items: string[] } | { kind: "ol"; items: string[] } | { kind: "h"; text: string };

function parse(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const last = blocks[blocks.length - 1];
    if (!line.trim()) { blocks.push({ kind: "p", lines: [] }); continue; }
    if (heading) { blocks.push({ kind: "h", text: heading[1] }); continue; }
    if (bullet || numbered) {
      const kind: "ul" | "ol" = bullet ? "ul" : "ol";
      const item = (bullet ?? numbered)![1];
      if (last && last.kind === kind) last.items.push(item); else blocks.push(kind === "ul" ? { kind: "ul", items: [item] } : { kind: "ol", items: [item] });
      continue;
    }
    if (last && last.kind === "p" && last.lines.length > 0) last.lines.push(line); else blocks.push({ kind: "p", lines: [line] });
  }
  return blocks.filter((block) => block.kind !== "p" || block.lines.length > 0);
}

/** Hiển thị lời Trợ lý AI: **đậm**, *nghiêng*, `mã`, danh sách gạch đầu dòng/đánh số và tiêu đề # thành định dạng thật thay vì ký hiệu. Dựng bằng phần tử React nên không chèn HTML thô. */
export function ChatText({ text }: { text: string }) {
  return (
    <div className="assistant-md">
      {parse(text).map((block, index) => {
        if (block.kind === "h") return <p key={index} style={{ margin: "6px 0 2px", fontWeight: 600 }}>{inline(block.text)}</p>;
        if (block.kind === "ul") return <ul key={index} style={{ margin: "4px 0", paddingLeft: 20 }}>{block.items.map((item, i) => <li key={i}>{inline(item)}</li>)}</ul>;
        if (block.kind === "ol") return <ol key={index} style={{ margin: "4px 0", paddingLeft: 20 }}>{block.items.map((item, i) => <li key={i}>{inline(item)}</li>)}</ol>;
        return <p key={index} style={{ margin: "4px 0" }}>{block.lines.map((line, i) => <Fragment key={i}>{i > 0 ? <br /> : null}{inline(line)}</Fragment>)}</p>;
      })}
    </div>
  );
}
