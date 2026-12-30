export type Mode = 'auto' | 'hand' | 'text' | 'form' | 'single';
export type Options = {
  mode?: Mode;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  /** Page context and optional second readings. Hand keeps its internal line model. */
  context?: boolean;
  review?: boolean;
  deskew?: boolean;
  rough?: boolean;
  spacing?: number;
  threshold?: number;
  /** Single-character mode only. */
  left?: string;
  right?: string;
  invert?: boolean;
};
export type Box = { x: number; y: number; width: number; height: number };
export type Character = {
  text: string; box: Box; candidates: string[]; plain: string;
  confidence?: number; suggestion?: string;
};
export type Line = { text: string; characters: Character[] };
export type Block = { kind: string; rows: {
  text: string; box: Box; confidence: number; manual: boolean; field: boolean
}[][] };
export type Result = { width: number; height: number; text: string } & (
  | { engine: 'single'; kind: 'single'; candidates: string[]; plain: string; context: boolean }
  | { engine: 'hand' | 'text'; kind: 'text'; vertical: boolean; lines: Line[];
      needsReview?: boolean; reviewFailed?: boolean; reviewed?: number; suggestions?: number }
  | { engine: 'form'; kind: 'form'; parts: Block[]; blocks: Block[]; csv: string;
      checks: { name: string; ok: boolean; expected: number | null }[] }
);
export function recognize(source: ImageBitmapSource, options?: Options): Promise<Result>;
