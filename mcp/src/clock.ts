// Relógio de São Paulo para a lógica do app.
// O app.js usa a hora LOCAL do aparelho (getHours, getDate...). No servidor o fuso costuma ser UTC,
// então a lógica recebe esta classe no lugar de Date: os métodos "locais" devolvem a hora de São Paulo.
// O Brasil não tem horário de verão desde 2019: São Paulo é UTC-3 fixo.
const SP_OFFSET_MS = -3 * 60 * 60 * 1000;

export type NowFn = () => number;

export function makeSaoPauloDate(now: NowFn) {
  return class SaoPauloDate {
    // `wall` guarda a hora de parede de São Paulo nos campos UTC de um Date real
    wall: Date;

    constructor(...args: unknown[]) {
      if (args.length === 0) this.wall = new Date(now() + SP_OFFSET_MS);
      else if (args.length === 1) {
        const a = args[0];
        this.wall = a instanceof SaoPauloDate ? new Date(a.wall.getTime()) : new Date(Number(a) + SP_OFFSET_MS);
      } else this.wall = new Date(Date.UTC(...(args as [number, number, number])));
    }

    static UTC = Date.UTC;
    static now(): number { return now(); }

    getFullYear() { return this.wall.getUTCFullYear(); }
    getMonth() { return this.wall.getUTCMonth(); }
    getDate() { return this.wall.getUTCDate(); }
    getDay() { return this.wall.getUTCDay(); }
    getHours() { return this.wall.getUTCHours(); }
    getMinutes() { return this.wall.getUTCMinutes(); }
    setDate(n: number) { return this.wall.setUTCDate(n); }
    setMinutes(n: number) { return this.wall.setUTCMinutes(n); }
    // instante real (para comparar datas entre si, todas no mesmo relógio)
    getTime() { return this.wall.getTime() - SP_OFFSET_MS; }
    valueOf() { return this.getTime(); }
    toISOString() { return new Date(this.getTime()).toISOString(); }
    toLocaleDateString(locale?: string, opts?: Intl.DateTimeFormatOptions) {
      return this.wall.toLocaleDateString(locale, { ...opts, timeZone: 'UTC' });
    }
    toLocaleTimeString(locale?: string, opts?: Intl.DateTimeFormatOptions) {
      return this.wall.toLocaleTimeString(locale, { ...opts, timeZone: 'UTC' });
    }
    toLocaleString(locale?: string, opts?: Intl.DateTimeFormatOptions) {
      return this.wall.toLocaleString(locale, { ...opts, timeZone: 'UTC' });
    }
  };
}
