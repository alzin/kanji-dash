export type Furi = { t: string; r?: string };

export type Vocab = {
  w: string;
  r: string;
  m: string;
  f: Furi[];
};

export type Kanji = {
  c: string;
  m: string;
  keyword?: string;
  on: string;
  kun: string;
  rad: string;
  mn: string;
  strokes: number;
  ch: number;
  vocab: Vocab[];
};
