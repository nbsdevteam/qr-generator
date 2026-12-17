/**
 * Rack labels (#/labels): prints a QR code for every item/unit in a manifest onto A4 sheets.
 *
 * Each code is drawn with this app's own image mode (the built-in «Image Halftone» style)
 * using the item's photo, then put through the same camera-simulation scan check as the
 * designer. A code that does not pass is repaired with the designer's auto-fix
 * (optimizeDesign); if it still does not pass, a plain code is printed instead, so every
 * printed label scans.
 *
 * Label designs: the designer's four 95 × 45 mm directions (RackLabel.tsx), 12 per A4
 * (2 × 6, butted, hairline cut lines), plus a small square QR-only label.
 *
 * Data: public/labels/glass_labels.json (+ photos in public/labels/img/). Both are produced
 * outside this repo from SAP (read-only) and are not committed.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_DESIGN, mergeDeep } from '../../lib/defaults';
import { loadImage } from '../../lib/image';
import { BUILT_IN_TEMPLATES } from '../../lib/presets';
import { optimizeDesign } from '../../lib/qr/optimize';
import { renderOffscreen, type RenderJob } from '../../lib/qr/render';
import { scanJob } from '../../lib/qr/scan';
import type { QrDesign } from '../../types/design';
import { RACK_DESIGNS, RackLabel, loadRackFonts, type RackData, type RackDesign } from './RackLabel';

interface LabelItem {
  code: string;
  name: string;
  foreign: string;
  unit: string;
  unitLabel: string;
  /** Exact text inside the QR (the SAP barcode of this item + unit). */
  payload: string;
  /** Pieces in one of this unit. */
  pcs: number | null;
  photo: string | null;
}

interface Manifest {
  generated: string;
  source: string;
  labels: LabelItem[];
}

/** ok = image code passed as is; fixed = passed after auto-fix; plain = no photo / image failed. */
type Verdict = 'ok' | 'fixed' | 'plain' | 'fail';
/** img = QR drawn over the item photo; plain = black QR (design P shows the photo beside it). */
type Mode = 'img' | 'plain';
/** mix = test sheet: per item, A + B + D + P for every unit. */
type Layout = RackDesign | 'compare' | 'square' | 'mix';
type Entry = { l: LabelItem; design: RackDesign | 'square' };

interface Rendered {
  url: string;
  verdict: Verdict;
}

interface Settings {
  layout: Layout;
  qrMm: number;
  gapMm: number;
  marginMm: number;
  text: boolean;
  cutLines: boolean;
}

const MANIFEST_URL = 'labels/glass_labels.json';
const SETTINGS_KEY = 'qra.labels.settings.v3';
const RENDER_PX = 560; // 40 mm at 300 dpi needs ~472 px
const TEXT_MM = 12;
const PAGE = { w: 210, h: 297 };
const RACK = { w: 95, h: 45 };
const DEFAULT_SETTINGS: Settings = { layout: 'compare', qrMm: 40, gapMm: 0, marginMm: 8, text: true, cutLines: true };

const halftone = BUILT_IN_TEMPLATES.find((t) => t.id === 'image-halftone')?.design ?? DEFAULT_DESIGN;
/** The app's «Image Halftone» style; the photo is placed behind the dots. */
const IMAGE_DESIGN: QrDesign = mergeDeep(halftone, { background: { fit: 'cover' }, exportSize: RENDER_PX });
/** Fallback when there is no photo or the photo version will not scan. */
const PLAIN_DESIGN: QrDesign = mergeDeep(DEFAULT_DESIGN, {
  ecc: 'Q',
  dots: { shape: 'rounded', scale: 0.92 },
  finders: { frameShape: 'rounded', eyeShape: 'rounded' },
  quietZone: 2,
  exportSize: RENDER_PX,
});

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function toUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(URL.createObjectURL(b)) : reject(new Error('render failed'))), 'image/jpeg', 0.93);
  });
}

async function renderLabel(l: LabelItem, mode: Mode): Promise<Rendered> {
  if (mode === 'img' && l.photo) {
    try {
      const img = await loadImage(l.photo);
      const design: QrDesign = { ...IMAGE_DESIGN, background: { ...IMAGE_DESIGN.background, src: l.photo } };
      const job: RenderJob = { design, payload: l.payload, assets: { background: img, logo: null } };
      const res = await optimizeDesign(job);
      if (res.ok) {
        const url = await toUrl(renderOffscreen({ ...job, design: res.design }, RENDER_PX));
        return { url, verdict: res.changes.length ? 'fixed' : 'ok' };
      }
    } catch {
      /* missing photo or render error: fall back to a plain code */
    }
  }
  const job: RenderJob = { design: PLAIN_DESIGN, payload: l.payload, assets: { background: null, logo: null } };
  const scan = await scanJob(job);
  const url = await toUrl(renderOffscreen(job, RENDER_PX));
  return { url, verdict: scan.ok ? 'plain' : 'fail' };
}

const keyOf = (l: LabelItem): string => `${l.code}|${l.unit}|${l.payload}`;
const rkey = (l: LabelItem, m: Mode): string => `${keyOf(l)}|${m}`;
const modeOf = (design: RackDesign | 'square'): Mode => (design === 'P' ? 'plain' : 'img');
const modesFor = (layout: Layout): Mode[] =>
  layout === 'mix' ? ['img', 'plain'] : layout === 'compare' ? ['img'] : [modeOf(layout)];
const UNIT_ORDER = ['كارتون', 'درزن', 'قطعه'];
const MIX_PAIRS: Array<[RackDesign, RackDesign]> = [
  ['A', 'B'],
  ['D', 'P'],
];
const LAYOUTS: Layout[] = ['compare', 'mix', 'A', 'B', 'C', 'D', 'P', 'square'];

/** #/labels?codes=S00004,S00056&layout=mix&auto=1 (used for unattended PDF export). */
function hashParams(): URLSearchParams {
  const h = window.location.hash;
  const i = h.indexOf('?');
  return new URLSearchParams(i >= 0 ? h.slice(i + 1) : '');
}
const toRack = (l: LabelItem): RackData => ({
  code: l.code,
  model: l.name.replace(/\s+/g, ' ').trim(),
  desc: l.foreign.replace(/\s+/g, ' ').trim(),
  unit: l.unit,
  unitLabel: l.unitLabel,
  pcs: l.pcs,
  barcode: l.payload,
});

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

export function LabelsApp() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const [settings, setSettings] = useState<Settings>(() => {
    const s = loadSettings();
    const lay = hashParams().get('layout') as Layout | null;
    return lay && LAYOUTS.includes(lay) ? { ...s, layout: lay } : s;
  });
  const [unit, setUnit] = useState('all');
  const [query, setQuery] = useState(() => (hashParams().get('codes') ?? '').replace(/,/g, ' '));
  const [autoRun, setAutoRun] = useState(() => hashParams().get('auto') === '1');
  const [rendered, setRendered] = useState<Map<string, Rendered>>(new Map());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const stopRef = useRef(false);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
    document.title = 'ملصقات QR للرفوف';
    void loadRackFonts().then(() => setFontsReady(true));
    fetch(MANIFEST_URL, { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setManifest)
      .catch((e: unknown) => setError(`تعذر تحميل قائمة الملصقات: ${(e as Error).message}`));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, [settings]);

  const layout = settings.layout;
  const units = useMemo(() => Array.from(new Set((manifest?.labels ?? []).map((l) => l.unitLabel))), [manifest]);

  const selected = useMemo(() => {
    const q = query.trim().toLowerCase();
    const codes = q.split(/[\s,،]+/).filter(Boolean);
    return (manifest?.labels ?? []).filter((l) => {
      if (unit !== 'all' && l.unitLabel !== unit) return false;
      if (!codes.length) return true;
      const hay = `${l.code} ${l.name} ${l.foreign}`.toLowerCase();
      return codes.some((c) => hay.includes(c));
    });
  }, [manifest, unit, query]);

  const geom = useMemo(() => {
    const square = layout === 'square';
    const labelW = square ? settings.qrMm + 2 : RACK.w;
    const labelH = square ? settings.qrMm + 2 + (settings.text ? TEXT_MM : 0) : RACK.h;
    const usableW = PAGE.w - 2 * settings.marginMm;
    const usableH = PAGE.h - 2 * settings.marginMm;
    const cols = Math.max(1, Math.floor((usableW + settings.gapMm) / (labelW + settings.gapMm)));
    const rows = Math.max(1, Math.floor((usableH + settings.gapMm) / (labelH + settings.gapMm)));
    return { labelW, labelH, cols, rows, perPage: cols * rows };
  }, [settings, layout]);

  const modes = modesFor(layout);
  const isReady = (l: LabelItem): boolean => modes.every((m) => rendered.has(rkey(l, m)));
  const ready = selected.filter(isReady);

  let entries: Entry[] = [];
  if (layout === 'mix') {
    // Per item: right column A then D, left column B then P; one row per unit.
    const byCode = new Map<string, LabelItem[]>();
    for (const l of ready) byCode.set(l.code, [...(byCode.get(l.code) ?? []), l]);
    for (const ls of byCode.values()) {
      ls.sort((a, b) => UNIT_ORDER.indexOf(a.unit) - UNIT_ORDER.indexOf(b.unit));
      for (const [d1, d2] of MIX_PAIRS) for (const l of ls) entries.push({ l, design: d1 }, { l, design: d2 });
    }
  } else if (layout !== 'compare') {
    entries = ready.map((l) => ({ l, design: layout }));
  }
  const pages = chunk(entries, geom.perPage);

  const counts: Record<Verdict, number> = { ok: 0, fixed: 0, plain: 0, fail: 0 };
  for (const l of selected) {
    const r = rendered.get(rkey(l, modes[0]!));
    if (r) counts[r.verdict] += 1;
  }
  const failed = selected.filter((l) => modes.some((m) => rendered.get(rkey(l, m))?.verdict === 'fail'));

  async function generate(): Promise<void> {
    stopRef.current = false;
    const todo: Array<[LabelItem, Mode]> = [];
    for (const l of selected) for (const m of modes) if (!rendered.has(rkey(l, m))) todo.push([l, m]);
    setProgress({ done: 0, total: todo.length });
    for (let i = 0; i < todo.length; i += 1) {
      if (stopRef.current) break;
      const [l, m] = todo[i]!;
      const r = await renderLabel(l, m);
      setRendered((map) => new Map(map).set(rkey(l, m), r));
      setProgress({ done: i + 1, total: todo.length });
      await new Promise<void>((res) => window.setTimeout(res, 0));
    }
    setProgress(null);
  }

  useEffect(() => {
    if (!autoRun || !manifest || !fontsReady || progress) return;
    setAutoRun(false);
    void generate().then(() => {
      window.setTimeout(() => {
        document.body.dataset.labelsReady = '1';
      }, 500);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun, manifest, fontsReady]);

  const set = (patch: Partial<Settings>): void => setSettings((s) => ({ ...s, ...patch }));

  function squareLabel(l: LabelItem) {
    const url = rendered.get(rkey(l, 'img'))?.url;
    return (
      <div className="label" key={keyOf(l)}>
        {url && <img src={url} alt={l.payload} />}
        {settings.text && (
          <div className="txt">
            <div className="unit">{l.pcs && l.pcs > 1 ? `${l.unitLabel} · ${l.pcs} قطعة` : l.unitLabel}</div>
            <div className="name">
              <bdi className="code">{l.code}</bdi> · <bdi>{l.name}</bdi>
            </div>
            {l.foreign && <div className="desc">{l.foreign}</div>}
          </div>
        )}
      </div>
    );
  }

  const rack = (l: LabelItem, design: RackDesign) => (
    <div className="rack-cell" key={`${keyOf(l)}|${design}`}>
      <RackLabel design={design} d={toRack(l)} qrUrl={rendered.get(rkey(l, modeOf(design)))?.url} photo={l.photo} />
    </div>
  );

  const cmpLabels = ready.slice(0, 6);

  return (
    <div dir="rtl" className="labels-root">
      <style>{css(settings, geom)}</style>

      <div className="no-print panel">
        <h1>ملصقات QR للرفوف</h1>
        {error && <p className="err">{error}</p>}
        {manifest && (
          <p className="muted">
            {manifest.labels.length} ملصق في القائمة · المصدر: {manifest.source} · {manifest.generated}
          </p>
        )}

        <div className="row">
          <label className="grow">
            التصميم
            <select value={layout} onChange={(e) => set({ layout: e.target.value as Layout })}>
              <option value="compare">مقارنة تصاميم المصمم (أ، ب، ج، د) بالحجم الحقيقي</option>
              {RACK_DESIGNS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
              <option value="P">الرمز العادي + صورة واضحة (من الاقتراحات السابقة)</option>
              <option value="mix">صفحة تجربة: أ + ب + د + الرمز العادي مع الصورة</option>
              <option value="square">مربع صغير: الرمز فقط + نص تحته</option>
            </select>
          </label>
        </div>

        <div className="row">
          {layout === 'square' && (
            <>
              <label>
                حجم QR (مم)
                <input type="number" min={20} max={120} value={settings.qrMm} onChange={(e) => set({ qrMm: Number(e.target.value) || 40 })} />
              </label>
              <label className="chk">
                <input type="checkbox" checked={settings.text} onChange={(e) => set({ text: e.target.checked })} /> النص تحت الرمز
              </label>
            </>
          )}
          <label>
            المسافة بين الملصقات (مم)
            <input type="number" min={0} max={20} value={settings.gapMm} onChange={(e) => set({ gapMm: Number(e.target.value) })} />
          </label>
          <label>
            أقل هامش للورقة (مم)
            <input type="number" min={0} max={25} value={settings.marginMm} onChange={(e) => set({ marginMm: Number(e.target.value) })} />
          </label>
          <label className="chk">
            <input type="checkbox" checked={settings.cutLines} onChange={(e) => set({ cutLines: e.target.checked })} /> خطوط القص
          </label>
        </div>
        <p className="muted">
          الملصق {geom.labelW} × {geom.labelH} مم · {geom.cols} × {geom.rows} = <b>{geom.perPage} في ورقة A4</b>
        </p>

        <div className="row">
          <label>
            الوحدة
            <select value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="all">الكل</option>
              {units.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </label>
          <label className="grow">
            بحث (رمز أو اسم، أو عدة رموز مفصولة بمسافة)
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="S00056 S01555 …" />
          </label>
        </div>

        <div className="row">
          <button type="button" className="primary" disabled={!manifest || Boolean(progress)} onClick={() => void generate()}>
            إنشاء الرموز ({selected.length - ready.length} متبقٍ من {selected.length})
          </button>
          {progress && (
            <button type="button" onClick={() => (stopRef.current = true)}>
              إيقاف
            </button>
          )}
          <button type="button" disabled={!pages.length || Boolean(progress) || !fontsReady} onClick={() => window.print()}>
            طباعة / حفظ PDF ({pages.length} ورقة)
          </button>
        </div>

        {progress && (
          <p className="muted">
            جارٍ الإنشاء والفحص… {progress.done} / {progress.total}
          </p>
        )}
        <p className="muted">
          بالصورة: {counts.ok} · بالصورة بعد تحسين تلقائي: {counts.fixed} · بدون صورة: {counts.plain}
          {counts.fail > 0 && <b className="err"> · لم ينجح الفحص: {counts.fail}</b>}
        </p>
        {failed.length > 0 && <p className="err">لم ينجح الفحص: {failed.map((l) => `${l.code} ${l.unitLabel}`).join('، ')}</p>}
        <p className="muted">
          كل رمز يُفحص بمحاكاة كاميرا الهاتف قبل وضعه في الورقة. عند الطباعة اختر «الحجم الفعلي / 100%» وليس «ملاءمة الصفحة».
        </p>
      </div>

      {fontsReady && layout === 'compare' && cmpLabels.length > 0 && (
        <div className="cmp-wrap">
          {RACK_DESIGNS.map((d) => (
            <section className="cmp" key={d.id}>
              <h2>{d.title}</h2>
              <p className="muted">{d.note}</p>
              <div className="cmp-grid">{cmpLabels.map((l) => rack(l, d.id))}</div>
            </section>
          ))}
        </div>
      )}

      {fontsReady &&
        pages.map((page, pi) => (
          <section className={`sheet ${layout === 'square' ? 'squares' : 'racks'}`} key={pi}>
            {page.map((e) => (e.design === 'square' ? squareLabel(e.l) : rack(e.l, e.design)))}
          </section>
        ))}
    </div>
  );
}

function css(s: Settings, g: { labelW: number; labelH: number; cols: number }): string {
  const cut = s.cutLines ? 'outline: 0.1mm solid #a9a9a9; outline-offset: -0.05mm;' : '';
  return `
  @page { size: A4 portrait; margin: 0; }
  .labels-root { background: #e9ecf1; min-height: 100vh; padding: 16px 0 40px; color: #111;
    font-family: "IBM Plex Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif; }
  .panel { max-width: 860px; margin: 0 auto 16px; background: #fff; border-radius: 12px; padding: 16px 20px;
    box-shadow: 0 1px 2px rgba(0,0,0,.06), 0 8px 24px -12px rgba(0,0,0,.2); }
  .panel h1 { font-size: 20px; margin: 0 0 6px; }
  .panel .row { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; margin: 10px 0; }
  .panel label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: #44526e; }
  .panel label.chk { flex-direction: row; align-items: center; gap: 6px; }
  .panel label.grow { flex: 1; min-width: 220px; }
  .panel input, .panel select { border: 1px solid #c6d1e2; border-radius: 8px; padding: 6px 8px; font: inherit; color: #111; background: #fff; }
  .panel input[type=number] { width: 90px; }
  .panel button { border: 1px solid #c6d1e2; background: #f6f8fc; border-radius: 8px; padding: 8px 14px; font: inherit; cursor: pointer; }
  .panel button.primary { background: #1f5fe0; border-color: #1f5fe0; color: #fff; }
  .panel button:disabled { opacity: .5; cursor: not-allowed; }
  .muted { color: #6f7c96; font-size: 13px; margin: 4px 0; }
  .err { color: #c22a3a; }

  .cmp-wrap { width: ${PAGE.w}mm; margin: 0 auto; }
  .cmp { background: #fff; margin: 0 0 12px; padding: 5mm 6mm 6mm; box-shadow: 0 2px 10px rgba(0,0,0,.15); }
  .cmp h2 { font-size: 16px; margin: 0 0 2px; }
  .cmp-grid { display: grid; grid-template-columns: repeat(2, ${RACK.w}mm); gap: 0; justify-content: center; margin-top: 3mm; }

  .sheet { width: ${PAGE.w}mm; height: ${PAGE.h}mm; box-sizing: border-box; padding: ${s.marginMm}mm; margin: 0 auto 12px;
    background: #fff; display: grid; grid-template-columns: repeat(${g.cols}, ${g.labelW}mm);
    grid-auto-rows: ${g.labelH}mm; gap: ${s.gapMm}mm; justify-content: center; align-content: center;
    box-shadow: 0 2px 10px rgba(0,0,0,.15); overflow: hidden; }

  .rack-cell { width: ${RACK.w}mm; height: ${RACK.h}mm; ${cut} }
  .rack-cell svg { display: block; width: ${RACK.w}mm; height: ${RACK.h}mm; }

  .label { box-sizing: border-box; padding: 1mm; display: flex; flex-direction: column; align-items: center;
    ${s.cutLines ? 'outline: 0.2mm dashed #b9c0cc; outline-offset: 0;' : ''} overflow: hidden; }
  .label img { width: ${s.qrMm}mm; height: ${s.qrMm}mm; display: block; }
  .txt { width: 100%; text-align: center; line-height: 1.15; margin-top: 0.6mm; }
  .unit { font-size: 3.4mm; font-weight: 800; }
  .name { font-size: 2.7mm; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .label .code { font-family: Consolas, "Courier New", monospace; }
  .label .desc { font-size: 2.4mm; color: #333; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  @media print {
    .no-print { display: none !important; }
    .labels-root { background: #fff; padding: 0; min-height: 0; }
    .cmp-wrap { display: none; }
    .sheet { margin: 0; box-shadow: none; break-after: page; page-break-after: always; }
    .sheet:last-child { break-after: auto; page-break-after: auto; }
    .rack-cell, .rack-cell svg, .label, .label img { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }`;
}
