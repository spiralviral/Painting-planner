declare module 'culori' {
  export interface Oklab {
    mode: 'oklab';
    l: number;
    a: number;
    b: number;
    alpha?: number;
  }

  export interface Rgb {
    mode: 'rgb';
    r: number;
    g: number;
    b: number;
    alpha?: number;
  }

  export type ColorInput = string | Oklab | Rgb | { mode: string; [key: string]: unknown };

  export function converter(mode: 'oklab'): (color: ColorInput) => Oklab | undefined;
  export function converter(mode: 'rgb'): (color: ColorInput) => Rgb | undefined;
  export function differenceEuclidean(
    mode?: string
  ): (a: ColorInput, b: ColorInput) => number;
  export function formatHex(color: ColorInput): string | undefined;
  export function parse(color: string): ColorInput | undefined;
}
