export type ImageSource =
  | Blob
  | HTMLCanvasElement
  | OffscreenCanvas
  | ImageData
  | ImageBitmap
  | HTMLImageElement;

export interface SingleOptions {
  mode?: 'single';
  script?: 'all' | 'kana' | 'hiragana' | 'katakana';
  invert?: boolean;
  rough?: boolean;
  paper?: boolean;
  signal?: AbortSignal;
}
export interface SingleResult {
  kind: 'single';
  text: string;
  plain: string;
  candidates: string[];
  width: number;
  height: number;
}
export function recognize(source: ImageSource, options?: SingleOptions): Promise<SingleResult>;
