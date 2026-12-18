import type { Frac } from './frac';

/**
 * Editable chart model. Positions are exact fractions of a measure (whole note).
 * One comma in simai advances 1/{div} measure, so every chart written in simai
 * maps onto exact positions. Times in seconds come from `TimingMap`.
 */

/** A simai duration bracket. */
export interface Dur {
  /** `[div:num]` → num/div measures. */
  div?: number;
  num?: number;
  /** `[#sec]`, `[bpm#sec]`, `[wait##sec]` → seconds. */
  sec?: number;
  /** custom BPM: `[bpm#div:num]`, `[bpm#sec]`, `[wait##bpm#div:num]`. */
  bpm?: number;
  /** slide wait in seconds: `[wait##…]`. */
  wait?: number;
}

export type SlideShape =
  | '-' | '>' | '<' | '^' | 'v' | 'V' | 'p' | 'q' | 'pp' | 'qq' | 's' | 'z' | 'w'
  /** raw MajdataPlay slide code such as `1P3K5` (kept as text). */
  | 'code';

export interface SlideSegment {
  shape: SlideShape;
  /** target keys: one for most shapes, [turn, end] for V. */
  keys: number[];
  /** for shape 'code': the code after the start key. */
  code?: string;
  /** duration bracket written after this segment, if any. */
  dur?: Dur;
}

export interface SlidePath {
  segments: SlideSegment[];
  break: boolean;
  mine: boolean;
}

export type HeadKind = 'star' | 'tap' | 'none' | 'sudden';

export interface TapNote {
  kind: 'tap';
  key: number;
  break: boolean;
  ex: boolean;
  mine: boolean;
  /** number of `$` marks: 1 = star-shaped tap, 2 = star that rotates. */
  star: number;
}
export interface HoldNote {
  kind: 'hold';
  key: number;
  /** undefined: `1h` without a bracket (zero length). */
  dur?: Dur;
  break: boolean;
  ex: boolean;
  mine: boolean;
}
export interface TouchNote {
  kind: 'touch';
  /** A1–A8, B1–B8, C, D1–D8, E1–E8 */
  sensor: string;
  firework: boolean;
  break: boolean;
  ex: boolean;
  mine: boolean;
}
export interface TouchHoldNote {
  kind: 'touchHold';
  sensor: string;
  dur?: Dur;
  firework: boolean;
  break: boolean;
  ex: boolean;
  mine: boolean;
}
export interface SlideNote {
  kind: 'slide';
  key: number;
  /** star head (default), `@` tap head, `?` no head, `!` no head and the star appears at once */
  head: HeadKind;
  headBreak: boolean;
  headEx: boolean;
  headMine: boolean;
  /** `$` count on the head */
  headStar: number;
  /** several paths share one head with `*` */
  paths: SlidePath[];
}

export type Note = TapNote | HoldNote | TouchNote | TouchHoldNote | SlideNote;

/** Notes written in one timing point (between two commas). */
export interface NoteGroup {
  id: number;
  pos: Frac;
  /** pseudo-each index (`` ` `` separated parts), 0 for the first part. */
  sub: number;
  notes: Note[];
  /** source range in the chart text, if parsed from text. */
  src?: [number, number];
}

export type TimingKind = 'bpm' | 'hs' | 'sv';
export interface TimingEvent {
  pos: Frac;
  kind: TimingKind;
  value: number;
  /** exact value for BPM (decimal input) */
  exact?: Frac;
}

export interface Chart {
  /** BPM / HS / SV changes sorted by position. */
  events: TimingEvent[];
  groups: NoteGroup[];
  /** position of the `E` end marker, if written. */
  end?: Frac;
  /** comma divisor changes as written (kept for serialisation hints). */
  divs?: { pos: Frac; div: number }[];
}

export interface Difficulty {
  /** 1 Easy … 5 Re:Master, 6 Original/Utage, 7 */
  index: number;
  level: string;
  designer: string;
  /** chart text as written (`&inote_N`) */
  text: string;
}

export interface MaiData {
  /** every `&key=value` in file order (including inote_N) */
  fields: [string, string][];
  title: string;
  artist: string;
  /** audio offset in seconds (`&first`) */
  first: number;
  difficulties: Difficulty[];
}

export const DIFFICULTY_NAMES = ['', 'Easy', 'Basic', 'Advanced', 'Expert', 'Master', 'Re:Master', 'Original'];
export const DIFFICULTY_COLORS = ['', '#6fe163', '#69c36d', '#f8df3a', '#ff828e', '#c27ff4', '#e5ddea', '#ff6ffd'];
