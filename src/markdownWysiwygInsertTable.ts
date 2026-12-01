import { parseMarkdownWysiwygDocument } from "./markdownWysiwyg";

export const maxInsertTableColumns = 20;
export const maxInsertTableRows = 50;

type Dimensions = { columns: number; rows: number };
type WysiwygDocument = ReturnType<typeof parseMarkdownWysiwygDocument>;

export function readTableDimension(
  value: string,
  limit: number,
): number | null {
  if (!/^\d+$/.test(value)) return null;
  const number = Number(value);
  return number >= 1 && number <= limit ? number : null;
}

export function insertWysiwygTable(
  source: string,
  document: WysiwygDocument,
  index: number,
  { columns, rows }: Dimensions,
): { source: string; from: number } | null {
  const { blocks, ranges } = document;
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index > ranges.length ||
    !Number.isInteger(columns) ||
    columns < 1 ||
    columns > maxInsertTableColumns ||
    !Number.isInteger(rows) ||
    rows < 1 ||
    rows > maxInsertTableRows
  )
    return null;

  const previous = ranges[index - 1];
  const following = ranges[index];
  const offset = previous?.to ?? following?.from ?? 0;
  const gap = source.slice(previous?.to ?? 0, following?.from ?? source.length);
  if (gap.trim() !== "") return null;

  const eol = source.match(/\r\n|\n|\r/)?.[0] ?? "\n";
  const emptyRow = `| ${Array<string>(columns).fill("").join(" | ")} |`;
  const separator = `| ${Array<string>(columns).fill("---").join(" | ")} |`;
  const tableSource = [
    emptyRow,
    separator,
    ...Array<string>(rows - 1).fill(emptyRow),
  ].join(eol);
  const prefix = previous ? eol.repeat(2) : "";
  const remainder = source.slice(offset);
  const firstBreak = remainder.match(/^(?:\r\n|\r|\n)/)?.[0];
  const hasBlankLine =
    !!firstBreak &&
    /^[ \t]*(?:\r\n|\r|\n)/.test(remainder.slice(firstBreak.length));
  const suffix = following
    ? eol.repeat(hasBlankLine ? 0 : firstBreak ? 1 : 2)
    : !firstBreak && remainder
      ? eol
      : "";
  const insertion = prefix + tableSource + suffix;
  const next = source.slice(0, offset) + insertion + remainder;
  const from = offset + prefix.length;
  const parsed = parseMarkdownWysiwygDocument(next);
  const table = parsed.blocks[index];
  if (
    parsed.blocks.length !== blocks.length + 1 ||
    table?.type !== "table" ||
    table.table.from !== from ||
    table.table.rawSource !== tableSource
  )
    return null;

  for (let oldIndex = 0; oldIndex < blocks.length; oldIndex += 1) {
    const shifted = oldIndex >= index;
    const newIndex = shifted ? oldIndex + 1 : oldIndex;
    const delta = shifted ? insertion.length : 0;
    if (
      parsed.blocks[newIndex]?.type !== blocks[oldIndex].type ||
      parsed.ranges[newIndex]?.from !== ranges[oldIndex].from + delta ||
      parsed.ranges[newIndex]?.to !== ranges[oldIndex].to + delta
    )
      return null;
  }
  return { source: next, from };
}
