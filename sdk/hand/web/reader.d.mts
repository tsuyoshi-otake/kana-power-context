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
  needsReview?: boolean;
  text: string;
  vertical: boolean;
  lines: { text: string; characters: Character[] }[];
};
export type Pixels = Uint8ClampedArray | Uint8Array;
export type Reader = {
  (
    rgba: Pixels,
    width: number,
    height: number,
    onProgress?: (done: number, total: number) => void,
  ): Result;
  line(rgba: Pixels, width: number, height: number, vertical?: boolean): Result;
};
export declare function createHandwritingReader(
  read?: (path: string) => Promise<Uint8Array>,
  options?: {
    numericMarks?: boolean;
    expand?: boolean;
    recovery?: boolean;
    compare?: boolean;
    onStage?: (name: 'original' | 'refined' | 'sided' | 'evidence' | 'notation' | 'hybrid', page: Result) => void;
    refine?: boolean;
    marginLabels?: boolean;
    focus?: boolean;
    repair?: boolean;
    consensus?: boolean;
    rescore?: boolean;
    mode?: 'hybrid' | 'previous' | 'combined' | 'direct' | 'layout' | 'shared';
  },
): Promise<Reader>;
