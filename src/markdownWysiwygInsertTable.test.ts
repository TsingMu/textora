import { describe, expect, it } from "vitest";
import { parseMarkdownWysiwygDocument } from "./markdownWysiwyg";
import {
  insertWysiwygTable,
  readTableDimension,
} from "./markdownWysiwygInsertTable";

const defaultTable = "|  |  |  |\n| --- | --- | --- |\n|  |  |  |";
const insert = (source: string, index: number, columns = 3, rows = 2) =>
  insertWysiwygTable(source, parseMarkdownWysiwygDocument(source), index, {
    columns,
    rows,
  });

describe("inserting Markdown tables", () => {
  it("handles empty, start, end and interior positions without replacing any text", () => {
    expect(insert("", 0)?.source).toBe(defaultTable);
    expect(insert(" \t", 0)?.source).toBe(`${defaultTable}\n \t`);
    const source = "\n# Title  \n\nTail\n";
    expect(insert(source, 0)?.source).toBe(
      `\n${defaultTable}\n\n# Title  \n\nTail\n`,
    );
    expect(insert(source, 1)?.source).toBe(
      `\n# Title  \n\n${defaultTable}\n\nTail\n`,
    );
    expect(insert(source, 2)?.source).toBe(
      `\n# Title  \n\nTail\n\n${defaultTable}\n`,
    );
    expect(insert("Tail", 1)?.source).toBe(`Tail\n\n${defaultTable}`);
  });

  it("keeps an adjacent table and old CRLF gaps byte for byte", () => {
    const previous = "| One |\r\n| --- |\r\n| a |";
    const gap = "\r\n  \r\n\r\n";
    const after = "## Tail  \r\n";
    const result = insert(previous + gap + after, 1, 4, 3);
    const inserted =
      "|  |  |  |  |\r\n| --- | --- | --- | --- |\r\n|  |  |  |  |\r\n|  |  |  |  |";
    expect(result).toEqual({
      source: previous + "\r\n\r\n" + inserted + gap + after,
      from: previous.length + 4,
    });
    expect(insert("# A\r\n# B", 1)?.source).toBe(
      `# A\r\n\r\n${defaultTable.replace(/\n/g, "\r\n")}\r\n\r\n# B`,
    );
  });

  it("rejects a boundary swallowed by an unclosed fence and invalid dimensions", () => {
    expect(insert("```js\ncode\n", 1)).toBeNull();
    expect(insert("", 1)).toBeNull();
    expect(insert("", 0, 21)).toBeNull();
    expect(insert("", 0, 1, 51)).toBeNull();
    expect(insert("", 0, 1, 1)?.source).toBe("|  |\n| --- |");
    for (const value of ["", "0", "-2", "1.5", "2e1", "21"]) {
      expect(readTableDimension(value, 20)).toBeNull();
    }
  });
});
