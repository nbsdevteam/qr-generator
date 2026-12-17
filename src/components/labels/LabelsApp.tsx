/**
 * Rack labels (#/labels): prints a QR code for every item/unit in a manifest onto A4 sheets.
 *
 * Each code is drawn with this app's own image mode (the built-in «Image Halftone» style)
 * using the item's photo, then put through the same camera-simulation scan check as the
 * designer. A code that does not pass is repaired with the designer's auto-fix
 * (optimizeDesign); if it still does not pass, a plain code is printed instead, so every
 * printed label scans.
 *
 * Several label designs are offered for a fixed label size (default 95 × 45 mm, the space on
 * the rack); «مقارنة التصاميم» shows them side by side at real size.
 *
 * Data: public/labels/glass_labels.json (+ photos in public/labels/img/). Both are produced
 * outside this repo from SAP (read-only) and are not committed.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { DEFAULT_DESIGN, mergeDeep } from '../../lib/defaults';
import { loadImage } from '../../lib/image';
import { BUILT_IN_TEMPLATES } from '../../lib/presets';
import { optimizeDesign } from '../../lib/qr/optimize';
import { renderOffscreen, type RenderJob } from '../../lib/qr/render';
import { scanJob } from '../../lib/qr/scan';
import type { QrDesign } from '../../types/design';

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

/** A unit of a printable item that has no usable barcode yet (shown as a placeholder). */
interface PendingUnit {
  code: string;
  unit: string;
  unitLabel: string;
  pcs: number | null;
  reason: 'missing' | 'shared';
  barcode: string;
}

interface Manifest {
  generated: string;
  source: string;
  labels: LabelItem[];
  pending?: PendingUnit[];
}

/** ok = image code passed as is; fixed = passed after auto-fix; plain = no photo / plain style. */
type Verdict = 'ok' | 'fixed' | 'plain' | 'fail';
type Mode = 'img' | 'plain';
type Design = 'strip' | 'band' | 'photo' | 'item' | 'square';
type Layout = Design | 'compare';

interface Rendered {
  url: string;
  verdict: Verdict;
}

interface Settings {
  layout: Layout;
  labelW: number;
  labelH: number;
  qrMm: number;
  gapMm: number;
  marginMm: number;
  text: boolean;
  cutLines: boolean;
}

interface ItemGroup {
  code: string;
  name: string;
  foreign: string;
  cells: Array<{ unit: string; label?: LabelItem; pending?: PendingUnit }>;
}

const MANIFEST_URL = 'labels/glass_labels.json';
const SETTINGS_KEY = 'qra.labels.settings.v2';
const RENDER_PX = 560; // 41 mm at 300 dpi needs ~485 px
const TEXT_MM = 12;
const PAGE = { w: 210, h: 297 };
const UNIT_ORDER = ['كارتون', 'درزن', 'قطعه'];
const UNIT_COLOR: Record<string, string> = { 'كارتون': '#1f4fa8', 'درزن': '#c26a00', 'قطعه': '#178a4c' };
const DEFAULT_SETTINGS: Settings = {
  layout: 'compare',
  labelW: 95,
  labelH: 45,
  qrMm: 40,
  gapMm: 2,
  marginMm: 8,
  text: true,
  cutLines: true,
};

const DESIGNS: Array<{ id: Design; title: string; note: string }> = [
  { id: 'strip', title: 'أ — رمز بصورة الصنف + المعلومات', note: 'الرمز بصورة القنينة، وبجانبه الوحدة وعدد القطع والرمز والوصف والباركود مكتوباً.' },
  { id: 'band', title: 'ب — مثل (أ) مع لون لكل وحدة', note: 'أزرق = كارتون، برتقالي = درزن، أخضر = قطعة. يعرف العامل الوحدة من بعيد قبل أن يمسح.' },
  { id: 'photo', title: 'ج — رمز عادي + صورة واضحة للصنف', note: 'الصورة منفصلة وواضحة، والرمز أسود عادي — أسرع وأضمن قراءةً، لكن الرمز نفسه بلا صورة.' },
  { id: 'item', title: 'د — ملصق واحد لكل صنف (كل الوحدات)', note: 'ثلاثة رموز أصغر في ملصق واحد. يوفّر مكان الرف؛ الوحدة الناقصة تظهر كمربع فارغ وتحتاج إعادة طباعة الملصق كله لاحقاً.' },
];

const halftone = BUILT_IN_TEMPLATES.find((t) => t.id === 'image-halftone')?.design ?? DEFAULT_DESIGN;
/** The app's «Image Halftone» style; the photo is placed behind the dots. */
const IMAGE_DESIGN: QrDesign = mergeDeep(halftone, { background: { fit: 'cover' }, exportSize: RENDER_PX });
/** Plain style: no photo, or the photo version will not scan, or design (ج). */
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
const modeOf = (d: Design): Mode => (d === 'photo' ? 'plain' : 'img');
const modesFor = (layout: Layout): Mode[] => (layout === 'compare' ? ['img', 'plain'] : [modeOf(layout)]);
const unitText = (unitLabel: string, pcs: number | null): string => (pcs && pcs > 1 ? `${unitLabel} · ${pcs} قطعة` : unitLabel);
const colorVar = (unit: string): CSSProperties => ({ '--c': UNIT_COLOR[unit] ?? '#444' }) as CSSProperties;

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

export function LabelsApp() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [unit, setUnit] = useState('all');
  const [query, setQuery] = useState('');
  const [rendered, setRendered] = useState<Map<string, Rendered>>(new Map());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const stopRef = useRef(false);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
    document.title = 'ملصقات QR للرفوف';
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

  const units = useMemo(() => Array.from(new Set((manifest?.labels ?? []).map((l) => l.unitLabel))), [manifest]);
  const layout = settings.layout;
  const isItem = layout === 'item';

  const selected = useMemo(() => {
    const q = query.trim().toLowerCase();
    const codes = q.split(/[\s,،]+/).filter(Boolean);
    return (manifest?.labels ?? []).filter((l) => {
      if (!isItem && layout !== 'compare' && unit !== 'all' && l.unitLabel !== unit) return false;
      if (!codes.length) return true;
      const hay = `${l.code} ${l.name} ${l.foreign}`.toLowerCase();
      return codes.some((c) => hay.includes(c));
    });
  }, [manifest, unit, query, isItem, layout]);

  /** Items with all their units (printable ones + placeholders), in the order they appear. */
  const groups = useMemo<ItemGroup[]>(() => {
    const byCode = new Map<string, ItemGroup>();
    for (const l of selected) {
      if (!byCode.has(l.code)) byCode.set(l.code, { code: l.code, name: l.name, foreign: l.foreign, cells: [] });
      byCode.get(l.code)!.cells.push({ unit: l.unit, label: l });
    }
    for (const p of manifest?.pending ?? []) {
      const g = byCode.get(p.code);
      if (g && !g.cells.some((c) => c.unit === p.unit)) g.cells.push({ unit: p.unit, pending: p });
    }
    for (const g of byCode.values()) g.cells.sort((a, b) => UNIT_ORDER.indexOf(a.unit) - UNIT_ORDER.indexOf(b.unit));
    return Array.from(byCode.values());
  }, [selected, manifest]);

  const geom = useMemo(() => {
    const square = layout === 'square';
    const labelW = square ? settings.qrMm + 2 : settings.labelW;
    const labelH = square ? settings.qrMm + 2 + (settings.text ? TEXT_MM : 0) : settings.labelH;
    const usableW = PAGE.w - 2 * settings.marginMm;
    const usableH = PAGE.h - 2 * settings.marginMm;
    const cols = Math.max(1, Math.floor((usableW + settings.gapMm) / (labelW + settings.gapMm)));
    const rows = Math.max(1, Math.floor((usableH + settings.gapMm) / (labelH + settings.gapMm)));
    return { labelW, labelH, cols, rows, perPage: cols * rows };
  }, [settings, layout]);

  const modes = modesFor(layout);
  const isReady = (l: LabelItem): boolean => modes.every((m) => rendered.has(rkey(l, m)));
  const readyLabels = selected.filter(isReady);
  const readyGroups = groups.filter((g) => g.cells.every((c) => !c.label || isReady(c.label)));
  const remaining = selected.length - readyLabels.length;

  const pages: Array<ItemGroup[] | LabelItem[]> =
    layout === 'compare' ? [] : isItem ? chunk(readyGroups, geom.perPage) : chunk(readyLabels, geom.perPage);

  const counts: Record<Verdict, number> = { ok: 0, fixed: 0, plain: 0, fail: 0 };
  for (const l of selected) {
    const r = rendered.get(rkey(l, modes[0]!));
    if (r) counts[r.verdict] += 1;
  }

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

  const set = (patch: Partial<Settings>): void => setSettings((s) => ({ ...s, ...patch }));
  const failed = selected.filter((l) => modes.some((m) => rendered.get(rkey(l, m))?.verdict === 'fail'));
  const urlOf = (l: LabelItem, m: Mode): string | undefined => rendered.get(rkey(l, m))?.url;

  function strip(l: LabelItem, design: 'strip' | 'band' | 'photo') {
    const url = urlOf(l, modeOf(design));
    return (
      <div className={`lbl ${design}`} style={colorVar(l.unit)} key={keyOf(l)}>
        <div className="info">
          <div className="u">
            <span className="pill">{l.unitLabel}</span>
            {l.pcs && l.pcs > 1 ? <span className="pcs"> {l.pcs} قطعة</span> : null}
          </div>
          <div className="code">
            <bdi>{l.code}</bdi> <span className="model"><bdi>{l.name}</bdi></span>
          </div>
          {l.foreign && <div className="desc">{l.foreign}</div>}
          <div className="bc">
            الباركود: <bdi dir="ltr">{l.payload}</bdi>
          </div>
        </div>
        {design === 'photo' && l.photo && <img className="photo" src={l.photo} alt="" />}
        {url && <img className="qr" src={url} alt={l.payload} />}
      </div>
    );
  }

  function itemLabel(g: ItemGroup) {
    return (
      <div className="lbl item" key={g.code}>
        <div className="hd">
          <bdi className="code">{g.code}</bdi>
          <span className="model">
            <bdi>{g.name}</bdi>
          </span>
          <span className="desc">{g.foreign}</span>
        </div>
        <div className="cells">
          {g.cells.map((c) => {
            const url = c.label ? urlOf(c.label, 'img') : undefined;
            const pcs = c.label?.pcs ?? c.pending?.pcs ?? null;
            const ul = c.label?.unitLabel ?? c.pending?.unitLabel ?? c.unit;
            return (
              <div className="cell" key={c.unit} style={colorVar(c.unit)}>
                {url ? (
                  <img className="qr" src={url} alt={c.label?.payload} />
                ) : (
                  <div className="ph">
                    {c.pending?.reason === 'shared' ? 'باركود مشترك' : 'باركود ناقص'}
                    <br />
                    يُطبع لاحقاً
                  </div>
                )}
                <div className="cap">{unitText(ul, pcs)}</div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  function squareLabel(l: LabelItem) {
    const url = urlOf(l, 'img');
    return (
      <div className="label" key={keyOf(l)}>
        {url && <img src={url} alt={l.payload} />}
        {settings.text && (
          <div className="txt">
            <div className="unit">{unitText(l.unitLabel, l.pcs)}</div>
            <div className="name">
              <bdi className="code">{l.code}</bdi> · <bdi>{l.name}</bdi>
            </div>
            {l.foreign && <div className="desc">{l.foreign}</div>}
          </div>
        )}
      </div>
    );
  }

  const cmpLabels = readyLabels.slice(0, 6);
  const cmpGroups = readyGroups.slice(0, 4);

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
              <option value="compare">مقارنة التصاميم (أ، ب، ج، د) بالحجم الحقيقي</option>
              {DESIGNS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
              <option value="square">مربع صغير: الرمز فقط + نص تحته</option>
            </select>
          </label>
        </div>

        <div className="row">
          {layout === 'square' ? (
            <>
              <label>
                حجم QR (مم)
                <input type="number" min={20} max={120} value={settings.qrMm} onChange={(e) => set({ qrMm: Number(e.target.value) || 40 })} />
              </label>
              <label className="chk">
                <input type="checkbox" checked={settings.text} onChange={(e) => set({ text: e.target.checked })} /> النص تحت الرمز
              </label>
            </>
          ) : (
            <>
              <label>
                عرض الملصق (مم)
                <input type="number" min={40} max={200} value={settings.labelW} onChange={(e) => set({ labelW: Number(e.target.value) || 95 })} />
              </label>
              <label>
                ارتفاع الملصق (مم)
                <input type="number" min={25} max={150} value={settings.labelH} onChange={(e) => set({ labelH: Number(e.target.value) || 45 })} />
              </label>
            </>
          )}
          <label>
            المسافة (مم)
            <input type="number" min={0} max={20} value={settings.gapMm} onChange={(e) => set({ gapMm: Number(e.target.value) })} />
          </label>
          <label>
            هامش الورقة (مم)
            <input type="number" min={0} max={25} value={settings.marginMm} onChange={(e) => set({ marginMm: Number(e.target.value) })} />
          </label>
          <label className="chk">
            <input type="checkbox" checked={settings.cutLines} onChange={(e) => set({ cutLines: e.target.checked })} /> خطوط القص
          </label>
        </div>
        <p className="muted">
          الملصق {geom.labelW} × {geom.labelH} مم · {geom.cols} × {geom.rows} = <b>{geom.perPage} في ورقة A4</b>
          {isItem && ' (ملصق لكل صنف)'}
        </p>

        <div className="row">
          {!isItem && layout !== 'compare' && (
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
          )}
          <label className="grow">
            بحث (رمز أو اسم، أو عدة رموز مفصولة بمسافة)
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="S00056 S01555 …" />
          </label>
        </div>

        <div className="row">
          <button type="button" className="primary" disabled={!manifest || Boolean(progress)} onClick={() => void generate()}>
            إنشاء الرموز ({remaining} متبقٍ من {selected.length})
          </button>
          {progress && (
            <button type="button" onClick={() => (stopRef.current = true)}>
              إيقاف
            </button>
          )}
          <button type="button" disabled={!pages.length || Boolean(progress)} onClick={() => window.print()}>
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

      {layout === 'compare' && (cmpLabels.length > 0 || cmpGroups.length > 0) && (
        <div className="cmp-wrap">
          {DESIGNS.map((d) => (
            <section className="cmp" key={d.id}>
              <h2>{d.title}</h2>
              <p className="muted">{d.note}</p>
              <div className="cmp-grid">
                {d.id === 'item'
                  ? cmpGroups.map((g) => itemLabel(g))
                  : cmpLabels.map((l) => strip(l, d.id as 'strip' | 'band' | 'photo'))}
              </div>
            </section>
          ))}
        </div>
      )}

      {pages.map((page, pi) => (
        <section className={`sheet ${layout === 'square' ? 'squares' : 'strips'}`} key={pi}>
          {isItem
            ? (page as ItemGroup[]).map((g) => itemLabel(g))
            : (page as LabelItem[]).map((l) =>
                layout === 'square' ? squareLabel(l) : strip(l, layout as 'strip' | 'band' | 'photo'),
              )}
        </section>
      ))}
    </div>
  );
}

function css(s: Settings, g: { labelW: number; labelH: number; cols: number }): string {
  const W = s.labelW;
  const H = s.labelH;
  const qr = H - 4; // QR fills the label height minus 2 mm padding top and bottom
  const cell = Math.min((W - 4) / 3 - 1, H - 15);
  const cut = s.cutLines ? 'outline: 0.2mm dashed #b9c0cc; outline-offset: 0;' : '';
  return `
  @page { size: A4 portrait; margin: 0; }
  .labels-root { background: #e9ecf1; min-height: 100vh; padding: 16px 0 40px; color: #111;
    font-family: "Segoe UI", Tahoma, "Noto Sans Arabic", Arial, sans-serif; }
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
  .cmp-grid { display: grid; grid-template-columns: repeat(2, ${W}mm); gap: 3mm; justify-content: center; margin-top: 3mm; }

  .sheet { width: ${PAGE.w}mm; height: ${PAGE.h}mm; box-sizing: border-box; padding: ${s.marginMm}mm; margin: 0 auto 12px;
    background: #fff; display: grid; grid-template-columns: repeat(${g.cols}, ${g.labelW}mm);
    grid-auto-rows: ${g.labelH}mm; gap: ${s.gapMm}mm; justify-content: center; align-content: start;
    box-shadow: 0 2px 10px rgba(0,0,0,.15); overflow: hidden; }

  /* ---- 95 × 45 style labels ---- */
  .lbl { width: ${W}mm; height: ${H}mm; box-sizing: border-box; padding: 2mm; display: flex; align-items: center; gap: 2.2mm;
    background: #fff; overflow: hidden; position: relative; ${cut} }
  .lbl .qr { width: ${qr}mm; height: ${qr}mm; flex: none; display: block; }
  .lbl .info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1mm; line-height: 1.15; }
  .lbl .u { font-size: 5.4mm; font-weight: 800; line-height: 1.25; }
  .lbl .pcs { font-weight: 800; }
  .lbl .code { font-size: 4.6mm; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lbl .code > bdi { font-family: Consolas, "Courier New", monospace; letter-spacing: .15mm; }
  .lbl .model { font-size: 3.4mm; font-weight: 600; color: #444; }
  .lbl .desc { font-size: 3.5mm; color: #222; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .lbl .bc { font-size: 2.8mm; color: #555; white-space: nowrap; }
  .lbl .bc bdi { font-family: Consolas, "Courier New", monospace; }

  .lbl.band { border-right: 6mm solid var(--c); padding-right: 2.5mm; }
  .lbl.band .pill { background: var(--c); color: #fff; border-radius: 1.4mm; padding: 0 2mm; }
  .lbl.band .u { font-size: 4.8mm; }
  .lbl.band .pcs { color: var(--c); }

  .lbl.photo .qr { width: ${qr - 4}mm; height: ${qr - 4}mm; }
  .lbl.photo .photo { width: ${Math.round(W * 0.23)}mm; height: ${qr}mm; object-fit: cover; flex: none; }
  .lbl.photo .u { font-size: 4.4mm; }
  .lbl.photo .code { font-size: 3.9mm; }
  .lbl.photo .model { font-size: 3mm; }
  .lbl.photo .desc { font-size: 3mm; -webkit-line-clamp: 3; }

  .lbl.item { flex-direction: column; align-items: stretch; padding: 1.5mm 2mm; gap: 1mm; }
  .lbl.item .hd { display: flex; align-items: baseline; gap: 2mm; white-space: nowrap; overflow: hidden; height: 5.5mm; }
  .lbl.item .hd .code { font-family: Consolas, "Courier New", monospace; font-size: 4.2mm; font-weight: 700; }
  .lbl.item .hd .model { font-size: 3.3mm; }
  .lbl.item .hd .desc { font-size: 3.3mm; display: block; overflow: hidden; text-overflow: ellipsis; }
  .lbl.item .cells { flex: 1; display: flex; justify-content: space-around; align-items: flex-start; }
  .lbl.item .cell { display: flex; flex-direction: column; align-items: center; width: ${cell + 1}mm; }
  .lbl.item .cell .qr, .lbl.item .ph { width: ${cell}mm; height: ${cell}mm; }
  .lbl.item .ph { box-sizing: border-box; border: 0.3mm dashed #9aa3b2; border-radius: 1.5mm; display: flex; align-items: center;
    justify-content: center; text-align: center; font-size: 2.8mm; color: #6b7487; line-height: 1.4; }
  .lbl.item .cap { font-size: 3.2mm; font-weight: 800; color: var(--c); margin-top: .6mm; white-space: nowrap; }

  /* ---- small square labels ---- */
  .label { box-sizing: border-box; padding: 1mm; display: flex; flex-direction: column; align-items: center; ${cut} overflow: hidden; }
  .label img { width: ${s.qrMm}mm; height: ${s.qrMm}mm; display: block; }
  .txt { width: 100%; text-align: center; line-height: 1.15; margin-top: 0.6mm; }
  .unit { font-size: 3.4mm; font-weight: 800; }
  .name { font-size: 2.7mm; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .label .code { font-family: Consolas, "Courier New", monospace; }
  .label .desc { font-size: 2.4mm; color: #333; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  @media print {
    .no-print { display: none !important; }
    .labels-root { background: #fff; padding: 0; }
    .cmp-wrap { display: none; }
    .sheet { margin: 0; box-shadow: none; break-after: page; page-break-after: always; }
    .lbl, .label, .lbl img, .label img { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }`;
}
