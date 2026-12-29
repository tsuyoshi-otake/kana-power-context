/** Input pixels stay in the browser. File extends Blob. */
export type ImageSource =
  | Blob
  | HTMLCanvasElement
  | OffscreenCanvas
  | ImageData
  | ImageBitmap
  | HTMLImageElement;

export interface Options {
  /** Retry ambiguous handwritten glyphs in single and horizontal text modes. Ignored for forms. */
  rough?: boolean;
  signal?: AbortSignal;
}
export interface SingleOptions extends Options {
  mode: 'single';
  /** Up to four surrounding characters on either side are used. */
  left?: string;
  right?: string;
  invert?: boolean;
}
export interface PageOptions extends Options {
  /** Auto selects horizontal text or a ruled form. */
  mode?: 'auto' | 'text' | 'form';
  /** Progress in characters or fields. */
  onProgress?: (completed: number, total: number) => void;
  /** Horizontal text settings. */
  context?: boolean;
  deskew?: boolean;
  /** 0.65–1.4, default 1. */
  spacing?: number;
  /** integer 1–254, default 25. */
  threshold?: number;
}
export type RecognizeOptions = SingleOptions | PageOptions;
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Result {
  text: string;
  /** Dimensions after orientation and resizing. All boxes use these pixels. */
  width: number;
  height: number;
}
export interface SingleResult extends Result {
  kind: 'single';
  candidates: string[];
  plain: string;
}
export interface Character {
  text: string;
  box: Box;
  candidates: string[];
  plain: string;
}
export interface TextResult extends Result {
  kind: 'text';
  lines: { text: string; characters: Character[] }[];
}
export interface Cell {
  text: string;
  box: Box;
  /** Heuristic review score. Not a calibrated probability. */
  confidence: number;
  manual: boolean;
  field: boolean;
}
export interface FormResult extends Result {
  kind: 'form';
  csv: string;
  blocks: { kind: 'line' | 'table'; rows: Cell[][] }[];
  checks: { name: string; ok: boolean; expected: number | null }[];
}
export type RecognitionResult = SingleResult | TextResult | FormResult;
export function recognize(source: ImageSource, options: SingleOptions): Promise<SingleResult>;
export function recognize(
  source: ImageSource,
  options: PageOptions & { mode: 'text' },
): Promise<TextResult>;
export function recognize(
  source: ImageSource,
  options: PageOptions & { mode: 'form' },
): Promise<FormResult>;
export function recognize(
  source: ImageSource,
  options?: PageOptions,
): Promise<TextResult | FormResult>;
export function recognize(
  source: ImageSource,
  options: RecognizeOptions,
): Promise<RecognitionResult>;
