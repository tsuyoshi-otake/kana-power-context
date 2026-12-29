export type ImageSource =
  | Blob
  | HTMLCanvasElement
  | OffscreenCanvas
  | ImageData
  | ImageBitmap
  | HTMLImageElement;

export interface SingleOptions {
  mode?: 'single';
  invert?: boolean;
  rough?: boolean;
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
