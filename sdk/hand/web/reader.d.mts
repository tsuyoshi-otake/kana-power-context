export type Box = { x: number; y: number; width: number; height: number };
export type Character = {
  text: string;
  box: Box;
  candidates: string[];
  confidence: number;
  plain: string;
};
export type Result = {
  kind: 'text';
  text: string;
  vertical: boolean;
  lines: { text: string; characters: Character[] }[];
};
export declare function createHandwritingReader(
  read?: (path: string) => Promise<Uint8Array>,
): Promise<
  (
    rgba: Uint8ClampedArray | Uint8Array,
    width: number,
    height: number,
    onProgress?: (done: number, total: number) => void,
  ) => Result
>;
