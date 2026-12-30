import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as source from './index.js';
import { scrubText } from './scrub-text.js';

interface Case {
  type: string;
  name: string;
  input: string;
  output: string;
}

const { cases } = JSON.parse(
  readFileSync(new URL('../vectors/scrub-text.json', import.meta.url), 'utf8'),
) as { cases: Case[] };

const code = readFileSync(new URL('./scrub-text.ts', import.meta.url), 'utf8');

describe('scrubText', () => {
  it('is exported by the package', () => {
    expect(source.scrubText).toBe(scrubText);
  });

  it.each(cases)('$type: $name', ({ input, output }) => {
    expect(scrubText(input)).toBe(output);
  });

  it.each(cases)('gives the same text when it runs again ($type: $name)', ({ output }) => {
    expect(scrubText(output)).toBe(output);
  });

  // Numbers of people glued to each other in every order: what one pass takes out changes what is beside it.
  it('gives the same text when it runs again, in twenty thousand mixed texts', () => {
    const pieces = [
      '529.982.247-25', '11987654321', '(11) 98765-4321', '11222333000181', '12.ABC.345/01DE-35',
      '2001:db8::1', '203.0.113.9', '4111 1111 1111 1111', 'ana@exemplo.com', 'Bearer abc.def', '20261229',
      '1.5', 'a1', '::', '+351 912 345 678', '3402-2000', '?q=1', '9',
    ];
    const between = ['', ' ', ':', '.', '-', '/', ',', '(', ')', '+', '\u00a0', '\u2011', '#', '='];
    let seed = 20_261_230;
    const next = (size: number): number => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return Math.floor((seed / 2 ** 32) * size);
    };
    const changed: string[] = [];
    for (let i = 0; i < 20_000; i += 1) {
      let text = '';
      for (let j = 0; j < 5; j += 1) text += `${pieces[next(pieces.length)]}${between[next(between.length)]}`;
      const once = scrubText(text);
      if (scrubText(once) !== once) changed.push(text);
    }
    expect(changed).toEqual([]);
  });

  // Each address only shows up after the one to its right goes out: the text would need a pass for each.
  it('leaves no digit in a text made to need more passes than there are', () => {
    const once = scrubText('9.2001:db8::1'.repeat(40));
    expect(once).not.toMatch(/\d/);
    expect(scrubText(once)).toBe(once);
  });

  it('covers every type of the telemetry plan, and what has to stay', () => {
    const types = new Set(cases.map((one) => one.type));
    const planned = ['email', 'cpf', 'cnpj', 'phone', 'jwt', 'bearer', 'query', 'ipv4', 'ipv6', 'card', 'kept'];
    expect(planned.filter((type) => !types.has(type))).toEqual([]);
  });

  it('finds a number at any position of the text', () => {
    for (const around of ['', ' ', '(', '"', ':', '=', '/', 'ã', '\n', '_']) {
      expect(scrubText(`${around}529.982.247-25${around}`)).not.toMatch(/\d/);
      expect(scrubText(`${around}11987654321${around}`)).not.toMatch(/\d/);
    }
  });

  // Half a megabyte takes some milliseconds in linear time, and more than 20 seconds in quadratic
  // time (measured with `1.`, `1 `, `1-`, `+1` and `(1`): 5 seconds separates the two on a busy machine.
  it.each(['1', 'a', 'a@', 'a.', '%', '1.', '1 ', '1-', ':', 'a:', '1:', '?', '#', 'eyJ', 'http://', 'redis://', '+1', '(1', '4111 ', 'nrt_', 'Bearer '])(
    'takes linear time on hostile text: %j repeated',
    (piece) => {
      const hostile = piece.repeat(Math.ceil(524_288 / piece.length));
      const start = performance.now();
      scrubText(hostile);
      expect(performance.now() - start).toBeLessThan(5_000);
    },
  );

  it('uses no lookaround or backreference, which RE2 refuses', () => {
    expect(code).not.toMatch(/\(\?<?[=!]/);
    expect(code).not.toMatch(/\\[1-9]|\\k</);
    const repetitions = [...code.matchAll(/\{\d*,?(\d+)\}/g)].map((match) => Number(match[1]));
    expect(Math.max(...repetitions)).toBeLessThanOrEqual(1000);
  });
});
