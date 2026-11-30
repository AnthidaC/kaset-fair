declare module 'potrace' {
  export interface PotraceOptions {
    turnPolicy?: string;
    turdSize?: number;
    alphaMax?: number;
    optCurve?: boolean;
    optTolerance?: number;
    threshold?: number;
    blackOnWhite?: boolean;
    color?: string;
    background?: string;
  }

  export function trace(
    file: string | Buffer,
    options: PotraceOptions | ((err: Error | null, svg: string) => void),
    cb?: (err: Error | null, svg: string) => void,
  ): void;
}
