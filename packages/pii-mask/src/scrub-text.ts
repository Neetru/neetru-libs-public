/**
 * Takes personal data and secrets out of free text: error messages, stacks and log lines.
 *
 * It runs on the device and again on the server, so three things are part of the contract:
 *  - running it twice gives the same text: it repeats until nothing else changes, because taking one
 *    number out may show that the one next to it was an address (no placeholder has a digit or
 *    matches a pattern);
 *  - it takes linear time on hostile text (every repetition is bounded or consumes what it reads);
 *  - every pattern is valid RE2, without lookaround, so the Go port can use the same ones.
 *
 * `vectors/scrub-text.json` is the shared proof. It looks for the shape: a name or an address
 * written in a sentence is not found. Scrub BEFORE truncating, or half an e-mail gets through.
 */

const SPACE = ' \\t\\r\\n';

const BEARER = new RegExp(`\\b(Bearer)[${SPACE}]+[A-Za-z0-9._~+/=-]+`, 'gi');
/** User and password in base64, which has a capital, a digit or a `=`: `basic authentication` does not. */
const BASIC = new RegExp(`\\b(Basic)[${SPACE}]+([A-Za-z0-9+/_-]{4,}={0,2})`, 'gi');
const SECRET_KEY = /(n(?:rt|pk)_|[sr]k_(?:live|test)_|whsec_|APP_USR-)[A-Za-z0-9_-]{4,}/gi;
/** Base64 of `{"`: a JWT, whole or cut in the middle, and any other JSON sent as a token. */
const JSON_TOKEN = /eyJ[A-Za-z0-9_.+/=-]{7,}/g;
/** The password of a database or of a mail server often has raw `/` and `?`, so this one goes up to the last `@`. */
const SERVER_LOGIN = new RegExp(
  `((?:postgres(?:ql)?|mysql|mariadb|rediss?|mongodb(?:\\+srv)?|amqps?|smtps?|imaps?|s?ftps?)://)[^${SPACE}"<>\`]{0,500}@`,
  'gi',
);
/** A page can have an `@` in its path. */
const PAGE_LOGIN = new RegExp(`(https?://)[^${SPACE}"<>\`/?#]{0,300}@`, 'gi');
const QUERY = new RegExp(`\\?[^${SPACE}"<>\`]+`, 'g');
const FRAGMENT = new RegExp(`#[^${SPACE}"<>\`?#=]{0,200}=[^${SPACE}"<>\`]*`, 'g');
/** What comes after a query and is not part of it: the position in the file and the punctuation. */
const AFTER_QUERY = /(?::\d{1,7}:\d{1,7})?[)'\].,;:]*$/;

const EMAIL =
  /[\p{L}\p{M}\p{N}._%+-]{1,64}(?:@|%40)((?:[\p{L}\p{M}\p{N}-]{1,63}\.){1,8}\p{L}[\p{L}\p{M}\p{N}-]{1,62})/gu;
/** `render@main.jsbundle:1:20` is a stack frame and `icon@2x.png` is an image. */
const SCRIPT_FILE = /\.(?:[cm]?js|jsx|tsx?|bundle|jsbundle|hbc)$/i;
const IMAGE_DENSITY = /^[1-4]x\.(?:png|jpe?g|webp|gif)$/i;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi;

const COLON_RUN = /[0-9A-Fa-f:]{2,}/g;
const WORD = /[0-9A-Za-z]+/g;
/** A number copied from a page, a PDF or the contacts comes with these. Each one is a single character. */
const SPECIAL_SPACE = /[\u00a0\u2007\u202f]/g;
const SPECIAL_DASH = /[\u2010-\u2015\u2212]/g;
const CNPJ_WITH_LETTERS = /[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}[-\u2010-\u2015\u2212]\d{2}/gi;
/** The access key of an invoice whose issuer has a CNPJ with letters. */
const INVOICE_KEY = /^\d{6}[0-9A-Z]{12}\d{26}$/i;

const IPV4 = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/;

/** Numbers written with some punctuation, even if not all of it. The order matters: the first that fits wins. */
const PUNCTUATED: ReadonlyArray<readonly [RegExp, string]> = [
  [/^\d{4}[ .-]\d{4}[ .-]\d{4}[ .-]\d{1,7}/, '[card]'],
  [/^3\d{3}[ .-]\d{6}[ .-]\d{5}/, '[card]'],
  [/^\d{2}[. ]?\d{3}[. ]?\d{3}[ /]?\d{4}[ -]?\d{2}/, '[cnpj]'],
  [/^\d{3}[. ]?\d{3}[. ]?\d{3}(?: - |[ .-])?\d{2}/, '[cpf]'],
  [/^\d{3}-\d{3}-\d{3}-\d{2}/, '[cpf]'],
  [/^(?:00)?55[ .-]?\(?0?[1-9][1-9]\)?[ .-]?(?:9[ .-]?)?\d{4}[ .-]?\d{4}/, '[phone]'],
  [/^0?[1-9][1-9]\)?[ .-]{0,2}(?:9[ .-]?)?\d{4}[ .-]\d{4}/, '[phone]'],
  [/^0?[1-9][1-9](?:\)[ .-]?|[ .-])(?:9[ .-]?)?\d{4}[ .-]?\d{4}/, '[phone]'],
  [/^0?[1-9][1-9]\)?(?: - | )9\d{4} - \d{4}/, '[phone]'],
];
/** Without the area code. `3000-4000ms` is a measure, so a letter right after it does not fit. */
const LOCAL_PHONE = /^(?:9\d{4}[ .-]\d{4}|[2-5]\d{3}-\d{4})/;
const INTERNATIONAL_PHONE = /^\+\d(?:[ ().-]{0,3}\d){7,14}/;
const YEARS = /^(?:19|20)\d{2}-(?:19|20)\d{2}$/;
const TIMESTAMP = /^20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?:[01]\d|2[0-3])[0-5]\d[0-5]\d$/;
const DECIMAL = /^\d+\.\d+$/;
/** `11.987654321`: a measure almost never stops at 8 or 9 decimals, and a phone always does. */
const PHONE_WITH_ONE_DOT = /^[1-9][1-9]\.(?:9\d{8}|[2-5]\d{7})$/;
const NUMBER_START = /[+\d]/g;

const isDigit = (char: string): boolean => char >= '0' && char <= '9' && char.length === 1;
const isLetter = (char: string): boolean => /^[A-Za-z]$/.test(char);
const isAlphanumeric = (char: string): boolean => isDigit(char) || isLetter(char);

/** None of 400 thousand mixed texts needed more than two; the ceiling keeps the time linear on a hostile one. */
const MAX_PASSES = 4;
const DIGITS = /\d+/g;

export function scrubText(text: string): string {
  let current = text;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const next = scrubOnce(current);
    if (next === current) return current;
    current = next;
  }
  // Fail-closed: whoever wrote a text that never settles does not choose what is left in it.
  return current.replace(DIGITS, '[number]');
}

function scrubOnce(text: string): string {
  const withoutSecrets = text
    .replace(BEARER, '$1 [redacted]')
    .replace(BASIC, (match, word: string, value: string) => (/[A-Z0-9=]/.test(value) ? `${word} [redacted]` : match))
    .replace(SECRET_KEY, '$1[redacted]')
    .replace(JSON_TOKEN, '[jwt]')
    .replace(SERVER_LOGIN, '$1[credentials]@')
    .replace(PAGE_LOGIN, '$1[credentials]@')
    .replace(QUERY, scrubQuery)
    .replace(FRAGMENT, (match) => `#[query]${afterQuery(match)}`)
    .replace(EMAIL, (match, domain: string, offset: number, whole: string) =>
      isFileName(domain, whole.slice(offset + match.length, offset + match.length + 2)) ? match : '[email]',
    );

  // A UUID is an id of ours and never a document, even when it only has digits.
  let out = '';
  let from = 0;
  for (const match of withoutSecrets.matchAll(UUID)) {
    out += scrubNumbers(withoutSecrets.slice(from, match.index)) + match[0];
    from = (match.index ?? 0) + match[0].length;
  }
  return out + scrubNumbers(withoutSecrets.slice(from));
}

function scrubQuery(match: string): string {
  // `a?.b` is code, and the name of what was undefined is the whole point of the message.
  if (match[1] === '.') return match;
  if (match.includes('=') || /^\?[A-Za-z0-9_-]{20,}/.test(match)) return `?[query]${afterQuery(match)}`;
  return match;
}

function afterQuery(match: string): string {
  return AFTER_QUERY.exec(match)?.[0] ?? '';
}

function isFileName(domain: string, next: string): boolean {
  return IMAGE_DENSITY.test(domain) || (SCRIPT_FILE.test(domain) && /^:\d$/.test(next));
}

function scrubNumbers(text: string): string {
  return scrubDigits(
    text
      .replace(COLON_RUN, scrubIpv6)
      .replace(CNPJ_WITH_LETTERS, '[cnpj]')
      .replace(WORD, scrubWordWithLetters),
  );
}

/** `run` has only hexadecimal digits and `:`, and may carry the `:` of the sentence around it. */
function scrubIpv6(run: string, offset: number, whole: string): string {
  const start = run.startsWith(':') && !run.startsWith('::') ? 1 : 0;
  const end = run.endsWith(':') && !run.endsWith('::') ? run.length - 1 : run.length;
  const address = run.slice(start, end);
  const previous = start === 1 ? '' : (whole[offset - 1] ?? '');
  const next = end < run.length ? '' : whole.slice(offset + run.length, offset + run.length + 2);
  // `::ffff:203.0.113.9`: what matters there is the IPv4, which goes out with the numbers.
  if (/[A-Za-z0-9_]/.test(previous) || /^(?:[A-Za-z0-9_]|\.\d)/.test(next) || !isIpv6(address)) return run;
  return `${run.slice(0, start)}[ip]${run.slice(end)}`;
}

function isIpv6(address: string): boolean {
  // `Face::add` is a method: an address in use always has a digit.
  if (!/\d/.test(address)) return false;
  const halves = address.split('::');
  if (halves.length > 2) return false;
  const groups = halves.flatMap((half) => (half === '' ? [] : half.split(':')));
  if (groups.some((group) => group.length === 0 || group.length > 4)) return false;
  return halves.length === 2 ? groups.length <= 7 : groups.length === 8;
}

function scrubWordWithLetters(word: string): string {
  if (!/[A-Za-z]/.test(word)) return word;
  if (word.length === 14 && hasCnpjCheckDigits(word)) return '[cnpj]';
  return INVOICE_KEY.test(word) ? '[number]' : word;
}

/** Reads each run of digits once, from its first digit, and decides what the number is. */
function scrubDigits(original: string): string {
  // Character by character, so that a position here is the same one in the text that goes out.
  const text = original.replace(SPECIAL_SPACE, ' ').replace(SPECIAL_DASH, '-');
  const out: string[] = [];
  let copied = 0;
  // What went out is already a placeholder to whoever comes next: a chain of numbers goes out in one pass.
  const before = (index: number): string => (index < copied ? ']' : (text[index] ?? ''));
  NUMBER_START.lastIndex = 0;
  for (let start = NUMBER_START.exec(text); start; start = NUMBER_START.exec(text)) {
    const at = start.index;
    const number = start[0] === '+' ? internationalPhone(text, at) : numberAt(text, at, before);
    if (number.replacement !== null) {
      // `(11) 98765-4321`: the opening bracket goes out with the number.
      const opened = before(at - 1) === '(' && text.slice(at, number.end).includes(')');
      out.push(original.slice(copied, opened ? at - 1 : at), number.replacement);
      copied = number.end;
    }
    NUMBER_START.lastIndex = number.end;
  }
  out.push(original.slice(copied));
  return out.join('');
}

interface FoundNumber {
  /** `null` when it is not personal and stays as it came. */
  replacement: string | null;
  end: number;
}

function internationalPhone(text: string, at: number): FoundNumber {
  const found = INTERNATIONAL_PHONE.exec(text.slice(at, at + 60))?.[0];
  const justThePlus = { replacement: null, end: at + 1 };
  if (found === undefined) return justThePlus;
  if (!isDigit(text[at + found.length] ?? '')) return { replacement: '[phone]', end: at + found.length };
  // It ran into the next number of the sentence: give that one back.
  const phone = found.replace(/[ ().-]+\d+$/, '');
  return phone.length < found.length && phone.replace(/\D/g, '').length >= 8
    ? { replacement: '[phone]', end: at + phone.length }
    : justThePlus;
}

/** The character at a position before the number, in the text as it goes out. Empty before the first one. */
type Before = (index: number) => string;

function numberAt(text: string, at: number, before: Before): FoundNumber {
  const run = readDigits(text, at);
  const runEnd = at + run.length;

  // The decimals of `1532.3000000000002`, or the middle of a version with many parts.
  const isFraction = before(at - 1) === '.' && isDigit(before(at - 2));

  const window = text.slice(at, at + 40);
  const ip = isFraction ? undefined : IPV4.exec(window)?.[0];
  if (ip !== undefined && isIpv4(ip, text, at, before)) return { replacement: '[ip]', end: at + ip.length };

  const starts = startsWord(at, before);
  if (starts) {
    for (const [pattern, replacement] of PUNCTUATED) {
      const found = pattern.exec(window)?.[0];
      if (found === undefined || found.length <= run.length) continue;
      if (DECIMAL.test(found) && !PHONE_WITH_ONE_DOT.test(found)) continue;
      const end = at + found.length;
      if (!isDigit(text[end] ?? '') && !isDateAndTime(found)) return { replacement, end };
    }
    const local = LOCAL_PHONE.exec(window)?.[0];
    if (local !== undefined && !YEARS.test(local) && !isAlphanumeric(text[at + local.length] ?? '')) {
      return { replacement: '[phone]', end: at + local.length };
    }
  }

  if (isFraction) return { replacement: null, end: runEnd };
  const isWholeWord = starts && endsWord(text, runEnd);
  return { replacement: isWholeWord ? standaloneNumber(run) : numberInsideWord(run), end: runEnd };
}

function readDigits(text: string, at: number): string {
  let end = at;
  while (end < text.length && isDigit(text[end] as string)) end += 1;
  return text.slice(at, end);
}

/** Nothing before the number, or only a label glued to it, as in `cpf52998224725`. */
function startsWord(at: number, before: Before): boolean {
  let start = at - 1;
  while (at - start <= 20 && isLetter(before(start))) start -= 1;
  return !isAlphanumeric(before(start));
}

/** Nothing after the number, or only a unit or a word glued to it. */
function endsWord(text: string, end: number): boolean {
  let after = end;
  while (after - end < 20 && isLetter(text[after] ?? '')) after += 1;
  return !isAlphanumeric(text[after] ?? '');
}

/** `20261229 104905` has the size of a CNPJ. */
function isDateAndTime(found: string): boolean {
  const digits = found.replace(/\D/g, '');
  return TIMESTAMP.test(digits) && !hasCnpjCheckDigits(digits);
}

function isIpv4(ip: string, text: string, at: number, before: Before): boolean {
  const parts = ip.split('.');
  if (parts.some((part) => Number(part) > 255)) return false;
  // `Chrome/131.0.0.0` is a browser version, and no computer has an address that ends like that.
  if (parts.slice(1).every((part) => part === '0')) return false;
  const previous = before(at - 1);
  const end = at + ip.length;
  const goesOn = isDigit(text[end] ?? '') || (text[end] === '.' && isDigit(text[end + 1] ?? ''));
  return !goesOn && previous !== 'v' && previous !== 'V';
}

/** Fail-closed: 11 digits alone always go out. Only the label depends on what they look like. */
function standaloneNumber(digits: string): string | null {
  if (digits.length >= 20) return '[number]';
  if (digits.length === 14) return isDateAndTime(digits) ? null : '[cnpj]';
  if (digits.length === 11) return isMobile(digits) && !hasCpfCheckDigits(digits) ? '[phone]' : '[cpf]';
  if (isBrazilianPhone(digits)) return '[phone]';
  return isCard(digits) ? '[card]' : null;
}

/** Inside a hash or an id, only a number with valid check digits is a document. */
function numberInsideWord(digits: string): string | null {
  if (digits.length === 11 && hasCpfCheckDigits(digits)) return '[cpf]';
  if (digits.length === 14 && hasCnpjCheckDigits(digits)) return '[cnpj]';
  return null;
}

const isMobile = (digits: string): boolean => /^[1-9][1-9]9\d{8}$/.test(digits);
const isBrazilianPhone = (digits: string): boolean =>
  /^(?:0|(?:00)?550?)?[1-9][1-9](?:9\d{8}|[2-5]\d{7})$/.test(digits);

/** A time in milliseconds has 13 digits and starts with 1, or with 2 from 2033 on; no card of 13 does. */
function isCard(digits: string): boolean {
  if (digits.length < 13 || !/^[2-6]/.test(digits) || /^2\d{12}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const digit = Number(digits[digits.length - 1 - i]);
    const doubled = i % 2 === 1 ? digit * 2 : digit;
    sum += doubled > 9 ? doubled - 9 : doubled;
  }
  return sum % 10 === 0;
}

function hasCpfCheckDigits(digits: string): boolean {
  const check = (length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i += 1) sum += Number(digits[i]) * (length + 1 - i);
    return ((sum * 10) % 11) % 10;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

/** Works for both formats: a letter is worth its ASCII code minus 48. */
function hasCnpjCheckDigits(value: string): boolean {
  const cnpj = value.toUpperCase();
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj)) return false;
  const check = (length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i += 1) sum += (cnpj.charCodeAt(i) - 48) * (((length - 1 - i) % 8) + 2);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === Number(cnpj[12]) && check(13) === Number(cnpj[13]);
}
