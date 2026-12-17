/**
 * Rack label 95 × 45 mm — the designer's four directions (NBS_Rack_Labels_95x45mm.pdf), rebuilt as
 * live SVG templates so every SAP item fills in automatically.
 *
 *  A  التباين حسب الوحدة   carton = filled block, dozen = half filled, piece = outline
 *  B  رموز التعبئة          box / 12 dots / bottle icon
 *  C  الوحدة بسطر واحد      black only, centred, unit + pieces on one line
 *  D  العدد البارز          big pieces number, barcode on a tinted strip
 *
 * All coordinates are millimetres taken from the designer's file; font sizes are in points as in the
 * file. Every design has a «long» variant (designer's «long» page) used when the model name or the
 * description does not fit on one line. Text is measured with the real fonts (canvas) before
 * placing, so nothing overflows.
 */
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import '@fontsource/ibm-plex-mono/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import '@fontsource/alexandria/800.css';
import '@fontsource-variable/noto-sans-arabic/wdth.css';
import { Fragment } from 'react';

/** A–D: the designer's directions. P: plain QR + clear product photo (earlier suggestion «ج»). */
export type RackDesign = 'A' | 'B' | 'C' | 'D' | 'P';

export interface RackData {
  code: string;
  model: string;
  desc: string;
  /** SAP unit name: كارتون / درزن / قطعه */
  unit: string;
  /** Printed unit word: كارتون / درزن / قطعة */
  unitLabel: string;
  pcs: number | null;
  barcode: string;
}

export const RACK_DESIGNS: Array<{ id: RackDesign; title: string; note: string }> = [
  { id: 'A', title: 'أ — التباين حسب الوحدة', note: 'كارتون = مستطيل ممتلئ، درزن = نصف ممتلئ، قطعة = إطار فقط. الوحدة واضحة حتى بالطباعة الأبيض والأسود.' },
  { id: 'B', title: 'ب — رموز التعبئة', note: 'أيقونة لكل وحدة: صندوق للكارتون، 12 نقطة للدرزن، قنينة للقطعة.' },
  { id: 'C', title: 'ج — الوحدة بسطر واحد', note: 'أسود فقط، كل النص في المنتصف. الأبسط والأرخص في الطباعة.' },
  { id: 'D', title: 'د — العدد البارز', note: 'عدد القطع كبير وواضح، والباركود المكتوب على شريط فاتح.' },
];

const PLEX = 'IBM Plex Sans Arabic';
const MONO = 'IBM Plex Mono';
const BARLOW = 'Barlow Condensed';
const ALEX = 'Alexandria';
const NOTO = 'Noto Sans Arabic Variable';

const INK = '#111517';
const DEEP = '#15383A';
const TEAL = '#3B686A';
const GREY = '#798385';
const ACCENT = '#00A99E';
const MIST = '#DFEAE9';
const WHITE = '#FFFFFF';

const X0 = 45;
const X1 = 92.7;
const CX = (X0 + X1) / 2;
const COL = X1 - X0;
const PT = 25.4 / 72; // 1 pt in mm

interface Font {
  family: string;
  weight: number;
  pt: number;
  /** Noto Sans Arabic at 80% width (design C). */
  narrow?: boolean;
}
const F = (family: string, weight: number, pt: number, narrow = false): Font => ({ family, weight, pt, narrow });

interface Run {
  text: string;
  font?: Partial<Font>;
  fill?: string;
}

/* ------------------------------------------------------------------ fonts & measuring */

export async function loadRackFonts(): Promise<void> {
  const sample = 'كارتون درزن قطعة الباركود S-0123456789/';
  const specs = [
    `500 12pt "${PLEX}"`,
    `600 12pt "${PLEX}"`,
    `700 12pt "${PLEX}"`,
    `600 12pt "${MONO}"`,
    `700 12pt "${BARLOW}"`,
    `800 12pt "${BARLOW}"`,
    `800 12pt "${ALEX}"`,
    `750 12pt "${NOTO}"`,
  ];
  await Promise.all(specs.map((s) => document.fonts.load(s, sample).catch(() => [])));
}

let ctx: CanvasRenderingContext2D | null = null;

/** Width of a text in millimetres with the real font. */
export function widthMm(text: string, f: Font): number {
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return text.length * f.pt * PT * 0.55;
  ctx.font = `${f.weight} ${f.pt}pt "${f.family}"`;
  // 80% width is drawn; measure at 87.5% so the estimate is never too small.
  (ctx as CanvasRenderingContext2D & { fontStretch: string }).fontStretch = f.narrow ? 'semi-condensed' : 'normal';
  return (ctx.measureText(text).width * 25.4) / 96;
}

const runsWidth = (runs: Run[], base: Font): number => runs.reduce((s, r) => s + widthMm(r.text, { ...base, ...r.font }), 0);

/** Wrap a description into at most `lines` lines, shrinking the font down to `minPt` if needed. */
function wrap(text: string, f: Font, maxW: number, lines: number, minPt: number): { lines: string[]; pt: number } {
  const words = text.split(/\s+/).filter(Boolean);
  let last: string[] = [];
  for (let pt = f.pt; pt >= minPt - 0.001; pt -= 0.25) {
    const ff = { ...f, pt };
    const out: string[] = [];
    let cur = '';
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (!cur || widthMm(t, ff) <= maxW) cur = t;
      else {
        out.push(cur);
        cur = w;
      }
    }
    if (cur) out.push(cur);
    last = out;
    if (out.length <= lines && out.every((l) => widthMm(l, ff) <= maxW)) return { lines: out, pt };
  }
  // Still too long at the smallest size: keep `lines` lines (the last one is squeezed to fit).
  const head = last.slice(0, lines - 1);
  return { lines: [...head, last.slice(lines - 1).join(' ')], pt: minPt };
}

const numOf = (d: RackData): string | null => (d.pcs && d.pcs > 1 ? String(d.pcs) : null);
const hasArabic = (s: string): boolean => /[؀-ۿ]/.test(s);
const isPiece = (d: RackData): boolean => d.unit === 'قطعه' || d.unitLabel === 'قطعة';
const isDozen = (d: RackData): boolean => d.unit === 'درزن';

/** Digits in bold, as in the designer's descriptions («زجاج ملون **50** مل»). */
const digitRuns = (text: string): Run[] =>
  text
    .split(/(\d+)/)
    .filter(Boolean)
    .map((t) => (/^\d+$/.test(t) ? { text: t, font: { weight: 700 } } : { text: t }));

/** «S-578 بطل معطر جو 500مل»: the model number bold, the rest normal. */
function modelRuns(model: string): Run[] {
  const m = /^([A-Za-z0-9./-]+)(\s+.+)$/.exec(model);
  return m ? [{ text: m[1]!, font: { weight: 700 } }, { text: m[2]! }] : [{ text: model }];
}

interface Plan {
  long: boolean;
  rowScale: number;
  codeW: number;
  modelW: number;
  descPt: number;
}

/** Normal layout if «code | model» fits on one row and the description on one line; else the long layout. */
function plan(d: RackData, codeF: Font, modelF: Font, descF: Font, gap: number): Plan {
  const codeW = widthMm(d.code, codeF);
  const modelW = widthMm(d.model, modelF);
  const descW = d.desc ? widthMm(d.desc, descF) : 0;
  const rowScale = Math.min(1, (COL - 0.6 - gap) / (codeW + modelW));
  const descScale = descW > COL - 0.4 ? (COL - 0.4) / descW : 1;
  const long = hasArabic(d.model) || rowScale < 0.86 || descScale < 0.84;
  return { long, rowScale, codeW: codeW * rowScale, modelW: modelW * rowScale, descPt: descF.pt * descScale };
}

/* ------------------------------------------------------------------ text element */

type Align = 'right' | 'left' | 'center';

function Txt(props: {
  x: number;
  y: number;
  font: Font;
  align: Align;
  rtl?: boolean;
  fill?: string;
  maxW?: number;
  text?: string;
  runs?: Run[];
}) {
  const { x, y, font, align, rtl = true, fill = INK, maxW } = props;
  const runs = props.runs ?? [{ text: props.text ?? '' }];
  const anchor = align === 'center' ? 'middle' : (align === 'right') === rtl ? 'start' : 'end';
  const w = maxW ? runsWidth(runs, font) : 0;
  const squeeze = maxW && w > maxW ? { textLength: maxW, lengthAdjust: 'spacingAndGlyphs' } : {};
  return (
    <text
      x={x}
      y={y}
      direction={rtl ? 'rtl' : 'ltr'}
      textAnchor={anchor}
      fontFamily={`'${font.family}'`}
      fontWeight={font.weight}
      fontSize={font.pt * PT}
      fill={fill}
      style={font.narrow ? { fontStretch: '80%' } : undefined}
      {...squeeze}
    >
      {runs.map((r, i) =>
        r.font || r.fill ? (
          <tspan
            key={i}
            fontFamily={r.font?.family ? `'${r.font.family}'` : undefined}
            fontWeight={r.font?.weight}
            fontSize={r.font?.pt ? r.font.pt * PT : undefined}
            fill={r.fill}
          >
            {r.text}
          </tspan>
        ) : (
          <Fragment key={i}>{r.text}</Fragment>
        ),
      )}
    </text>
  );
}

const HLine = ({ x1, x2, y, color, w }: { x1: number; x2: number; y: number; color: string; w: number }) =>
  x2 - x1 > 1 ? <line x1={x1} x2={x2} y1={y} y2={y} stroke={color} strokeWidth={w} /> : null;

/** Description lines (1 or 2), right aligned or centred. */
function DescLines(props: { d: RackData; font: Font; x: number; ys: [number, number]; single: number; align: Align; fill?: string }) {
  const { d, font, x, ys, single, align, fill } = props;
  if (!d.desc) return null;
  const w = wrap(d.desc, font, COL - 0.5, 2, 8.5);
  const at = w.lines.length === 1 ? [single] : ys;
  return (
    <>
      {w.lines.map((l, i) => (
        <Txt key={i} x={x} y={at[i]!} font={{ ...font, pt: w.pt }} align={align} fill={fill} runs={digitRuns(l)} maxW={COL - 0.5} />
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ A — التباين حسب الوحدة */

function DesignA({ d }: { d: RackData }) {
  const num = numOf(d);
  const big = Boolean(num && num.length >= 4);
  const numF = big ? F(BARLOW, 700, 21.3) : F(PLEX, 700, 23.8);
  const q = F(PLEX, 600, 12.8);
  let unit;
  if (isPiece(d) || (!num && isDozen(d))) {
    unit = (
      <>
        <rect x={45.31} y={2.61} width={47.08} height={13.48} fill="none" stroke={DEEP} strokeWidth={0.62} />
        <Txt x={CX} y={13.6} font={F(PLEX, 700, 30.1)} align="center" text={d.unitLabel} maxW={44} />
      </>
    );
  } else if (isDozen(d)) {
    unit = (
      <>
        <rect x={45.29} y={2.59} width={47.12} height={13.52} fill="none" stroke={DEEP} strokeWidth={0.58} />
        <rect x={63.85} y={2.3} width={28.85} height={14.1} fill={DEEP} />
        <Txt x={78.28} y={10.8} font={F(PLEX, 700, 29.25)} align="center" fill={WHITE} text={d.unitLabel} maxW={26} />
        <Txt x={54.45} y={big ? 9.5 : 10.0} font={big ? numF : F(PLEX, 700, 24.5)} align="center" rtl={false} text={num!} maxW={16.5} />
        <Txt x={54.4} y={14.7} font={q} align="center" text="قطعة" />
      </>
    );
  } else {
    unit = (
      <>
        <rect x={45} y={2.3} width={47.7} height={14.1} fill={DEEP} />
        {num ? (
          <>
            <Txt x={89.1} y={11.7} font={F(PLEX, 700, 26.5)} align="right" fill={WHITE} text={d.unitLabel} maxW={24} />
            <circle cx={63.85} cy={9.35} r={0.75} fill={WHITE} />
            <Txt x={54.35} y={big ? 9.5 : 9.8} font={numF} align="center" rtl={false} fill={WHITE} text={num} maxW={16.5} />
            <Txt x={54.4} y={14.7} font={q} align="center" fill={WHITE} text="قطعة" />
          </>
        ) : (
          <Txt x={CX} y={13.4} font={F(PLEX, 700, 29)} align="center" fill={WHITE} text={d.unitLabel} maxW={44} />
        )}
      </>
    );
  }

  const p = plan(d, F(PLEX, 700, 18.4), F(PLEX, 600, 18.1), F(PLEX, 600, 15.6), 5);
  let item;
  if (!p.long) {
    const mid = (45.3 + p.modelW + 92.4 - p.codeW) / 2;
    item = (
      <>
        <Txt x={92.4} y={24.1} font={F(PLEX, 700, 18.4 * p.rowScale)} align="right" rtl={false} text={d.code} />
        <Txt x={45.3} y={24.1} font={F(PLEX, 600, 18.1 * p.rowScale)} align="left" rtl={false} fill={TEAL} text={d.model} />
        <line x1={mid} x2={mid} y1={19.83} y2={23.83} stroke={GREY} strokeWidth={0.25} />
        {d.desc && <Txt x={92.4} y={31.5} font={F(PLEX, 600, p.descPt)} align="right" runs={digitRuns(d.desc)} maxW={COL - 0.3} />}
      </>
    );
  } else {
    const codeF = F(PLEX, 700, 14.5);
    item = (
      <>
        <Txt x={92.3} y={21.5} font={codeF} align="right" rtl={false} text={d.code} />
        <HLine x1={45.55} x2={92.3 - widthMm(d.code, codeF) - 2.4} y={19.68} color={GREY} w={0.2} />
        <Txt x={92.3} y={25.2} font={F(PLEX, 600, 11.2)} align="right" fill={TEAL} runs={modelRuns(d.model)} maxW={COL - 0.6} />
        <DescLines d={d} font={F(PLEX, 500, 11.25)} x={92.4} ys={[30.4, 35.0]} single={31.8} align="right" />
      </>
    );
  }

  return (
    <>
      {unit}
      {item}
      <line x1={45} x2={92.7} y1={36.97} y2={36.97} stroke={INK} strokeWidth={0.255} />
      <Txt x={92.4} y={41.3} font={F(PLEX, 500, 10.95)} align="right" text="الباركود:" />
      <Txt x={45.2} y={41.7} font={F(MONO, 600, 11.5)} align="left" rtl={false} text={d.barcode} maxW={33} />
    </>
  );
}

/* ------------------------------------------------------------------ B — رموز التعبئة */

function IconB({ d }: { d: RackData }) {
  if (isPiece(d)) {
    return (
      <g>
        <rect x={50.95} y={3.05} width={5.8} height={2.6} rx={0.35} fill={INK} />
        <rect x={52} y={6.26} width={3.7} height={1.62} fill={INK} />
        <rect x={48.8} y={7.3} width={10.1} height={10.8} rx={1.52} fill={INK} />
        <rect x={49.87} y={8.37} width={7.96} height={8.57} rx={0.57} fill={WHITE} />
        <rect x={50.7} y={11.2} width={6.3} height={4.9} rx={0.18} fill={TEAL} />
        <rect x={51.78} y={12.95} width={4.14} height={1.32} fill={WHITE} />
      </g>
    );
  }
  if (isDozen(d)) {
    return (
      <g>
        {[47.85, 51.85, 55.85, 59.85].flatMap((cx) =>
          [6.4, 10.5, 14.6].map((cy) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={1.565} fill={cy > 14 ? TEAL : INK} />),
        )}
      </g>
    );
  }
  return (
    <g strokeLinejoin="round">
      <path d="M53.85 3.15L60.83 6.46L53.85 9.77L46.87 6.46Z" fill={INK} />
      <path d="M46.6 7.25L53.45 10.5L53.45 17.8L46.6 14.52Z" fill={INK} />
      <path d="M54.25 10.5L61.1 7.25L61.1 14.52L54.25 17.8Z" fill={INK} />
      <path d="M49.39 5.02L51.25 4.13L58.55 7.61L56.65 8.52Z" fill={WHITE} />
      <path d="M56.65 9.36L58.55 8.46L58.55 11.26L56.65 12.16Z" fill={ACCENT} />
      <path d="M47.66 11.75L50.75 13.23L50.75 14.02L47.66 12.53Z" fill={WHITE} />
      <path d="M47.66 13.2L49.15 13.9L49.15 14.67L47.66 13.96Z" fill={WHITE} />
    </g>
  );
}

function DesignB({ d }: { d: RackData }) {
  const num = numOf(d);
  const big = Boolean(num && num.length >= 4);
  const unit = num ? (
    <>
      <Txt x={92.6} y={isDozen(d) ? 8.9 : 9.6} font={F(PLEX, 700, isDozen(d) ? 28.8 : 26.4)} align="right" text={d.unitLabel} maxW={29} />
      <Txt
        x={92.9}
        y={17.4}
        font={F(PLEX, 600, 15.65)}
        align="right"
        runs={[{ text: num, font: big ? { family: BARLOW, weight: 700, pt: 19.15 } : { weight: 700, pt: 18.2 } }, { text: ' قطعة' }]}
        maxW={29}
      />
    </>
  ) : (
    <Txt x={92.9} y={15.4} font={F(PLEX, 700, 34.1)} align="right" text={d.unitLabel} maxW={29} />
  );

  const p = plan(d, F(PLEX, 700, 16.35), F(PLEX, 600, 16.05), F(PLEX, 600, 15.2), 5);
  let item;
  if (!p.long) {
    item = (
      <>
        {d.desc && <Txt x={92.9} y={26.0} font={F(PLEX, 600, p.descPt)} align="right" runs={digitRuns(d.desc)} maxW={COL - 0.2} />}
        <Txt x={92.9} y={34.6} font={F(PLEX, 700, 16.35 * p.rowScale)} align="right" rtl={false} text={d.code} />
        <Txt x={44.8} y={34.6} font={F(PLEX, 600, 16.05 * p.rowScale)} align="left" rtl={false} fill={TEAL} text={d.model} />
        <HLine x1={44.8 + p.modelW + 1.6} x2={92.9 - p.codeW - 1.6} y={32.59} color={INK} w={0.24} />
        <line x1={45} x2={92.7} y1={36.93} y2={36.93} stroke={GREY} strokeWidth={0.23} />
      </>
    );
  } else {
    const codeF = F(PLEX, 700, 13.35);
    item = (
      <>
        <DescLines d={d} font={F(PLEX, 500, 11)} x={92.9} ys={[23.6, 28.0]} single={25.6} align="right" />
        <HLine x1={45} x2={92.9 - widthMm(d.code, codeF) - 2.4} y={31.67} color={GREY} w={0.2} />
        <Txt x={92.9} y={33.3} font={codeF} align="right" rtl={false} text={d.code} />
        <Txt x={92.8} y={36.8} font={F(PLEX, 600, 10.4)} align="right" fill={TEAL} runs={modelRuns(d.model)} maxW={COL - 0.2} />
      </>
    );
  }

  const labelF = F(PLEX, 500, 10.4);
  const labelW = widthMm('الباركود:', labelF);
  return (
    <>
      <IconB d={d} />
      {unit}
      <line x1={45} x2={92.7} y1={19.44} y2={19.44} stroke={INK} strokeWidth={0.48} />
      {item}
      <Txt x={93.0} y={41.8} font={labelF} align="right" text="الباركود:" />
      <Txt x={93.0 - labelW - 1.4} y={41.8} font={F(MONO, 600, 10.95)} align="right" rtl={false} text={d.barcode} maxW={93.0 - labelW - 1.4 - 45} />
    </>
  );
}

/* ------------------------------------------------------------------ C — الوحدة بسطر واحد */

function DesignC({ d }: { d: RackData }) {
  const K = '#000000';
  const num = numOf(d);
  let unit;
  if (num) {
    const uF = F(NOTO, 750, 20.45, true);
    const nF = F(BARLOW, 700, 22.55);
    const qF = F(NOTO, 750, 16.15, true);
    const wU = widthMm(d.unitLabel, uF);
    const wN = widthMm(num, nF);
    const wQ = widthMm('قطعة', qF);
    const fixed = 2 * 0.67 + 3 * 1.2;
    const s = Math.max(0.55, Math.min(1.17, (46.5 - fixed) / (wU + wN + wQ)));
    const right = CX + (s * (wU + wN + wQ) + fixed) / 2;
    const dot = right - s * wU - 1.2 - 0.67;
    const numRight = dot - 0.67 - 1.2;
    unit = (
      <>
        <Txt x={right} y={9.9} font={{ ...uF, pt: uF.pt * s }} align="right" fill={K} text={d.unitLabel} />
        <circle cx={dot} cy={7.83} r={0.67} fill={K} />
        <Txt x={numRight} y={10.7} font={{ ...nF, pt: nF.pt * s }} align="right" rtl={false} fill={K} text={num} />
        <Txt x={numRight - s * wN - 1.2} y={10.5} font={{ ...qF, pt: qF.pt * s }} align="right" fill={K} text="قطعة" />
      </>
    );
  } else {
    unit = <Txt x={CX} y={12.3} font={F(NOTO, 750, 29.7, true)} align="center" fill={K} text={d.unitLabel} maxW={46} />;
  }

  const p = plan(d, F(PLEX, 700, 18.15), F(PLEX, 600, 17.85), F(PLEX, 600, 16), 5);
  let item;
  if (!p.long) {
    const mid = (45.7 + p.modelW + 92.0 - p.codeW) / 2;
    item = (
      <>
        <Txt x={92.0} y={22.8} font={F(PLEX, 700, 18.15 * p.rowScale)} align="right" rtl={false} fill={K} text={d.code} />
        <Txt x={45.7} y={22.8} font={F(PLEX, 600, 17.85 * p.rowScale)} align="left" rtl={false} fill={K} text={d.model} />
        <line x1={mid} x2={mid} y1={18.56} y2={22.56} stroke={GREY} strokeWidth={0.25} />
        {d.desc && <Txt x={CX} y={30.9} font={F(PLEX, 600, p.descPt)} align="center" fill={K} runs={digitRuns(d.desc)} maxW={COL - 0.3} />}
      </>
    );
  } else {
    item = (
      <>
        <Txt x={CX} y={19.7} font={F(PLEX, 700, 15.75)} align="center" rtl={false} fill={K} text={d.code} />
        <Txt x={CX} y={24.0} font={F(PLEX, 600, 11.55)} align="center" fill={K} runs={modelRuns(d.model)} maxW={COL - 0.2} />
        <DescLines d={d} font={F(PLEX, 500, 11.9)} x={CX} ys={[29.9, 34.7]} single={31.6} align="center" fill={K} />
      </>
    );
  }

  const labelF = F(PLEX, 500, 10.7);
  const valF = F(MONO, 600, 11.25);
  const lw = widthMm('الباركود:', labelF);
  const vw = Math.min(widthMm(d.barcode, valF), COL - lw - 2);
  const gRight = CX + (lw + 1.2 + vw) / 2;
  return (
    <>
      {unit}
      <line x1={45} x2={92.7} y1={14.17} y2={14.17} stroke={K} strokeWidth={0.38} />
      {item}
      <line x1={45} x2={92.7} y1={36.98} y2={36.98} stroke={K} strokeWidth={0.22} />
      <Txt x={gRight} y={41.3} font={labelF} align="right" fill={K} text="الباركود:" />
      <Txt x={gRight - lw - 1.2} y={41.3} font={valF} align="right" rtl={false} fill={K} text={d.barcode} maxW={COL - lw - 2} />
    </>
  );
}

/* ------------------------------------------------------------------ D — العدد البارز */

function DesignD({ d }: { d: RackData }) {
  const num = numOf(d);
  const p = plan(d, F(PLEX, 700, 15.85), F(PLEX, 600, 15.55), F(PLEX, 600, 15.6), 5);
  const L = p.long;

  let top;
  if (!L) {
    top = (
      <>
        <Txt x={92.9} y={6.9} font={F(PLEX, 700, 15.85 * p.rowScale)} align="right" rtl={false} text={d.code} />
        <Txt x={44.8} y={6.8} font={F(PLEX, 600, 15.55 * p.rowScale)} align="left" rtl={false} text={d.model} />
        <HLine x1={44.8 + p.modelW + 1.6} x2={92.9 - p.codeW - 1.6} y={4.93} color={INK} w={0.24} />
        <line x1={45} x2={92.7} y1={8.97} y2={8.97} stroke={INK} strokeWidth={0.32} />
      </>
    );
  } else {
    const codeF = F(PLEX, 700, 14.15);
    top = (
      <>
        <Txt x={92.9} y={6.0} font={codeF} align="right" rtl={false} text={d.code} />
        <HLine x1={45} x2={92.9 - widthMm(d.code, codeF) - 2.4} y={4.3} color={GREY} w={0.2} />
        <Txt x={92.9} y={10.0} font={F(PLEX, 600, 11.15)} align="right" runs={modelRuns(d.model)} maxW={COL - 0.2} />
        <line x1={45} x2={92.7} y1={12.04} y2={12.04} stroke={INK} strokeWidth={0.32} />
      </>
    );
  }

  const lineY = L ? 25.84 : 24.62;
  let unit;
  if (num) {
    const wordF = F(ALEX, 800, isDozen(d) ? 24.75 : L ? 19.12 : 20.84);
    const wordW = Math.min(widthMm(d.unitLabel, wordF), 26);
    const zoneR = 93.1 - wordW - 2.5;
    const zoneW = zoneR - 45.5;
    const nF = F(BARLOW, 800, L ? 28.58 : 34.96);
    const nW = widthMm(num, nF);
    const nPt = nW > zoneW ? Math.max(18, (nF.pt * zoneW) / nW) : nF.pt;
    const ncx = (45.5 + zoneR) / 2;
    unit = (
      <>
        <Txt x={93.1} y={L ? 21.1 : 19.1} font={wordF} align="right" text={d.unitLabel} maxW={26} />
        <Txt x={ncx} y={L ? 20.4 : 19.0} font={{ ...nF, pt: nPt }} align="center" rtl={false} fill={DEEP} text={num} maxW={zoneW} />
        <Txt x={ncx} y={L ? 24.7 : 23.4} font={F(PLEX, 600, 11.85)} align="center" text="قطعة" />
      </>
    );
  } else {
    unit = <Txt x={CX} y={L ? 22.6 : 21.6} font={F(ALEX, 800, 31)} align="center" text={d.unitLabel} maxW={46} />;
  }

  const labelF = F(PLEX, 600, 10.45);
  const labelW = widthMm('الباركود:', labelF);
  return (
    <>
      {top}
      {unit}
      <line x1={45} x2={92.7} y1={lineY} y2={lineY} stroke={INK} strokeWidth={0.32} />
      <line x1={82.7} x2={92.7} y1={lineY} y2={lineY} stroke={ACCENT} strokeWidth={0.85} />
      {L ? (
        <DescLines d={d} font={F(PLEX, 500, 11.1)} x={92.9} ys={[30.0, 34.5]} single={31.8} align="right" />
      ) : (
        d.desc && <Txt x={92.9} y={31.7} font={F(PLEX, 600, p.descPt)} align="right" runs={digitRuns(d.desc)} maxW={COL - 0.2} />
      )}
      <rect x={45} y={36.72} width={47.7} height={5.98} fill={MIST} />
      <Txt x={91.6} y={40.7} font={labelF} align="right" text="الباركود:" />
      <Txt x={46.1} y={41.0} font={F(MONO, 600, 11)} align="left" rtl={false} text={d.barcode} maxW={91.6 - labelW - 2 - 46.1} />
    </>
  );
}

/* ------------------------------------------------------------------ P — plain QR + clear photo */

function DesignP({ d, photo }: { d: RackData; photo?: string | null }) {
  const num = numOf(d);
  const R = 92.4;
  const photoX = 41.8;
  const photoW = 21;
  const L = photo ? photoX + photoW + 2 : 42.5;
  const W = R - L;
  const unitF = F(PLEX, 700, 14);
  const codeF = F(PLEX, 700, 11.5);
  const codeW = Math.min(widthMm(d.code, codeF), W);
  const modelF = F(PLEX, 600, 9);
  const inlineModel = !hasArabic(d.model) && codeW + 1.5 + widthMm(d.model, modelF) <= W;
  const yCode = num ? 22.6 : 17.2;
  const yDesc = inlineModel ? yCode + 5.2 : yCode + 9.2;
  const maxLines = Math.max(1, Math.floor((37.6 - yDesc) / 4.2) + 1);
  const desc = d.desc ? wrap(d.desc, F(PLEX, 500, 9.5), W, maxLines, 7.5) : { lines: [] as string[], pt: 9.5 };
  const labelF = F(PLEX, 500, 8.6);
  const labelW = widthMm('الباركود:', labelF);
  return (
    <>
      {photo && <image href={photo} x={photoX} y={2} width={photoW} height={41} preserveAspectRatio="xMidYMid slice" />}
      <Txt x={R} y={9.6} font={unitF} align="right" text={num ? `${d.unitLabel} ${num}` : d.unitLabel} maxW={W} />
      {num && <Txt x={R} y={15.6} font={unitF} align="right" text="قطعة" />}
      <Txt x={R} y={yCode} font={codeF} align="right" rtl={false} text={d.code} maxW={W} />
      {inlineModel ? (
        <Txt x={R - codeW - 1.5} y={yCode} font={modelF} align="right" rtl={false} fill={TEAL} text={d.model} />
      ) : (
        <Txt x={R} y={yCode + 4.4} font={F(PLEX, 600, 8.5)} align="right" fill={TEAL} runs={modelRuns(d.model)} maxW={W} />
      )}
      {desc.lines.map((l, i) => (
        <Txt key={i} x={R} y={yDesc + i * 4.2} font={F(PLEX, 500, desc.pt)} align="right" fill="#333" runs={digitRuns(l)} maxW={W} />
      ))}
      <Txt x={R} y={41.6} font={labelF} align="right" fill="#555" text="الباركود:" />
      <Txt x={R - labelW - 1} y={41.6} font={F(MONO, 600, 8.6)} align="right" rtl={false} fill="#555" text={d.barcode} maxW={W - labelW - 1} />
    </>
  );
}

/* ------------------------------------------------------------------ label */

export function RackLabel({ design, d, qrUrl, photo }: { design: RackDesign; d: RackData; qrUrl?: string; photo?: string | null }) {
  // Design P uses a slightly smaller plain QR, centred in the label height.
  const q = design === 'P' ? { x: 2.5, y: 4, s: 37 } : { x: 2.5, y: 2.5, s: 40 };
  return (
    <svg className="rack" xmlns="http://www.w3.org/2000/svg" width="95mm" height="45mm" viewBox="0 0 95 45">
      <rect width={95} height={45} fill={WHITE} />
      {qrUrl ? (
        <image href={qrUrl} x={q.x} y={q.y} width={q.s} height={q.s} preserveAspectRatio="xMidYMid meet" />
      ) : (
        <rect x={q.x} y={q.y} width={q.s} height={q.s} fill="#EEF1F5" />
      )}
      {design === 'A' ? (
        <DesignA d={d} />
      ) : design === 'B' ? (
        <DesignB d={d} />
      ) : design === 'C' ? (
        <DesignC d={d} />
      ) : design === 'D' ? (
        <DesignD d={d} />
      ) : (
        <DesignP d={d} photo={photo} />
      )}
    </svg>
  );
}
