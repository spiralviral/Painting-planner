declare module 'spectral.js' {
  export class Color {
    sRGB: [number, number, number];
    lRGB: [number, number, number];
    R: number[];
    XYZ: [number, number, number];
    readonly OKLab: [number, number, number];
    readonly OKLCh: [number, number, number];
    readonly KS: number[];
    readonly luminance: number;
    tintingStrength: number;
    constructor(value: string | number[]);
    inGamut(options?: { epsilon?: number }): boolean;
    toGamut(options?: { method?: 'clip' | 'map' }): Color;
    toString(options?: { format?: 'hex' | 'rgb'; method?: 'clip' | 'map' }): string;
  }

  export function mix(...colors: Array<[Color, number]>): Color;
  export function palette(color1: Color, color2: Color, size: number): Color[];
  export function gradient(
    t: number,
    ...stops: Array<[Color, number]>
  ): Color;
}
