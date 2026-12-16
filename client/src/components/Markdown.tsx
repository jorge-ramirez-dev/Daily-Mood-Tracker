import { memo, type ReactNode } from "react";
import { parseMarkdown, type TBlock, type TInline } from "../utils/markdown";

// Draws parsed Markdown with React elements only: reply text is never
// inserted as HTML, so a reply cannot inject markup or scripts.

const renderInline = (nodes: TInline[]): ReactNode[] =>
  nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return node.text;
      case "br":
        return <br key={index} />;
      case "code":
        return <code key={index}>{node.text}</code>;
      case "strong":
        return <strong key={index}>{renderInline(node.children)}</strong>;
      case "em":
        return <em key={index}>{renderInline(node.children)}</em>;
      case "del":
        return <del key={index}>{renderInline(node.children)}</del>;
      case "link":
        return (
          <a key={index} href={node.href} target="_blank" rel="noopener noreferrer">
            {renderInline(node.children)}
          </a>
        );
    }
  });

const renderBlocks = (blocks: TBlock[]): ReactNode[] =>
  blocks.map((block, index) => {
    switch (block.type) {
      case "heading": {
        // The chat bubble is small: h1–h6 are drawn as three sizes.
        const Tag = `h${Math.min(6, block.level + 2)}` as "h3" | "h4" | "h5" | "h6";
        return (
          <Tag key={index} className={`md__heading md__heading--${Math.min(block.level, 4)}`}>
            {renderInline(block.children)}
          </Tag>
        );
      }
      case "paragraph":
        return <p key={index}>{renderInline(block.children)}</p>;
      case "hr":
        return <hr key={index} />;
      case "code":
        return (
          <pre key={index}>
            <code>{block.text}</code>
          </pre>
        );
      case "quote":
        return <blockquote key={index}>{renderBlocks(block.blocks)}</blockquote>;
      case "list": {
        const items = block.items.map((item, itemIndex) => {
          // A one-paragraph item sits on the bullet's line, with no <p> gap.
          const [first, ...rest] = item;
          return (
            <li key={itemIndex}>
              {first?.type === "paragraph" ? renderInline(first.children) : first ? renderBlocks([first]) : null}
              {renderBlocks(rest)}
            </li>
          );
        });
        return block.ordered ? (
          <ol key={index} start={block.start}>
            {items}
          </ol>
        ) : (
          <ul key={index}>{items}</ul>
        );
      }
      case "table":
        return (
          <div key={index} className="md__table">
            <table>
              <thead>
                <tr>
                  {block.head.map((cell, column) => (
                    <th key={column} style={{ textAlign: block.align[column] ?? undefined }}>
                      {renderInline(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {row.map((cell, column) => (
                      <td key={column} style={{ textAlign: block.align[column] ?? undefined }}>
                        {renderInline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });

type TProps = { source: string; children?: ReactNode };

export const Markdown = memo(({ source, children }: TProps) => (
  <div className="md">
    {renderBlocks(parseMarkdown(source))}
    {children}
  </div>
));
Markdown.displayName = "Markdown";
