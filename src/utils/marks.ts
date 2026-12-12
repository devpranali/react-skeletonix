import * as TAGS from '../constants/tags';
import type { HtmlTagGroup } from '../constants/tags';
import { setLooseText } from './highlights';

export type MarkKind = 'keep' | 'ignore';

const MARK_ATTR = 'data-skeleton';
const KIND_ATTR = 'data-skx';
const READY_ATTR = 'data-skx-ready';
const KEEP_PATH_ATTR = 'data-skx-keep-path';
const KEEP_SELECTOR = '[data-skeleton="keep"], .not-skeleton';
const HTML_NS = 'http://www.w3.org/1999/xhtml';

/** Builds a selector for `exceptTags` + `exceptTagGroups`, or '' when empty. */
export function tagsSelector(tags: string[] = [], groups: HtmlTagGroup[] = []): string {
    const all = new Set<string>(tags);
    groups.forEach((group) => (TAGS[group] as readonly string[] | undefined)?.forEach((tag) => all.add(tag)));
    return Array.from(all).join(', ');
}

const warned = new Set<string>();

/** Returns the selector if the browser accepts it; warns once otherwise. */
export function validSelector(selector: string | undefined): string {
    if (!selector || typeof document === 'undefined') return '';
    try {
        document.createDocumentFragment().querySelector(selector);
        return selector;
    } catch {
        if (!warned.has(selector)) {
            warned.add(selector);
            console.warn(`[react-skeletonix] Ignoring invalid selector: "${selector}"`);
        }
        return '';
    }
}

/* ------------------------------------------------------------------ */
/* Element classification                                              */
/*                                                                     */
/* Each element inside a loading skeleton gets data-skx:               */
/*   t  text line(s)          f  empty text, filled with a line        */
/*   b  block (media, control, explicit shape)                         */
/*   e  empty element (drawn only if it has a size)                    */
/*   c  covered (canvas, iframe, checkbox...: inset outline)           */
/*   i  image without pixels (no src / failed): block, no broken frame  */
/*   g  chart (large SVG): its shapes are drawn in the skeleton colour: */
/*      gf filled, gs stroked, gb both                                 */
/* Containers get nothing and are descended into. The stylesheet then  */
/* only needs cheap attribute rules; its own :has()-based detection is */
/* a fallback for server-rendered HTML before hydration.               */
/* ------------------------------------------------------------------ */

const set = (...items: string[]) => new Set(items);

const TEXT_TAGS = set('p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'label', 'figcaption', 'legend', 'caption', 'summary', 'dt');
const PHRASING = set('br', 'wbr', 'b', 'i', 'u', 's', 'strong', 'em', 'small', 'mark', 'sub', 'sup', 'code', 'kbd', 'abbr', 'time', 'q', 'cite', 'var', 'samp', 'del', 'ins');
const BLOCK_TAGS = set('img', 'svg', 'textarea', 'select', 'button');
const BLOCK_CLASSES = ['sk-block', 'sk-circle', 'sk-rect', 'sk-pill'];
const COVERED_TAGS = set('progress', 'meter', 'canvas', 'iframe', 'embed', 'object', 'audio', 'video');
const CONTROL_TAGS = set('input', 'select', 'textarea');
// Explicit shapes and fields: an element containing one is not a text line.
const SHAPES = '[data-skeleton], .sk-block, .sk-pill, .sk-circle, .sk-rect, .sk-line';
const SHAPES_OR_FIELDS = `input, select, textarea, ${SHAPES}`;
const COVERED_INPUTS = set('checkbox', 'radio', 'range', 'color', 'file');
const FILLABLE = set('p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'label', 'li', 'td', 'th', 'dd', 'dt', 'figcaption', 'caption', 'blockquote');
const NON_VISUAL = set(
    'br', 'wbr', 'option', 'optgroup', 'script', 'style', 'template', 'noscript', 'source', 'track', 'area', 'param',
    'col', 'colgroup', 'datalist', 'slot', 'link', 'meta', 'title', 'base', 'map', 'head'
);
// Treated as inline content without asking getComputedStyle (icons and
// controls are often display:block, e.g. with Tailwind, yet sit in a line).
const INLINE_TAGS = set(
    'a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'button', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'i', 'img', 'input',
    'ins', 'kbd', 'label', 'mark', 'q', 's', 'samp', 'select', 'small', 'span', 'strong', 'sub', 'sup', 'svg', 'time',
    'u', 'var', 'wbr', 'picture'
);

function hasDirectText(el: Element): boolean {
    for (let node = el.firstChild; node; node = node.nextSibling) {
        if (node.nodeType === 3 && node.nodeValue && node.nodeValue.trim()) return true;
    }
    return false;
}

interface Classification {
    kinds: Map<Element, string>;
    /** Text nodes next to block-level children, drawn with a CSS highlight. */
    loose: Text[];
    /** `dynamic` mode: static content, shown as it is (marked keep). */
    statics: Element[];
    /** `dynamic` mode: elements with static loose text (their own text stays visible). */
    staticText: Element[];
}

/*
 * `dynamic` mode: only content that is still waiting for data becomes a
 * skeleton. While loading, data bindings render empty (`{{ user?.name }}`,
 * `{user?.name}`), so anything that already has real text is static UI:
 * labels, legends, headings, button captions, icons and images with a
 * source stay visible. Empty values, form fields, charts and media without
 * a source are drawn as skeleton. `data-skeleton="dynamic"` marks content
 * that is data even though it has text (placeholder text): it is always
 * drawn as a skeleton.
 */
const MEANINGFUL = /[\p{L}\p{N}]/u;
const hasMeaningfulText = (el: Element) => MEANINGFUL.test(el.textContent ?? '');

function classifyRoot(root: Element, fill: boolean, dynamic: boolean, result: Classification): void {
    const { kinds: out, loose, statics, staticText } = result;
    const hasKeep = !!root.querySelector(KEEP_SELECTOR);
    const keepInside = (el: Element) => hasKeep && !!el.querySelector(KEEP_SELECTOR);
    const isInline = (el: Element) => INLINE_TAGS.has(el.localName) || getComputedStyle(el).display.startsWith('inline');
    // A line of text may contain icons, links, buttons..., but not form fields,
    // explicit shapes or block-level elements (painting it would cover them),
    // e.g. <label>Notifications <span class="sk-pill"><input/></span></label>.
    const isLine = (children: HTMLCollection) =>
        Array.from(children).every(
            (c) => !CONTROL_TAGS.has(c.localName) && !c.matches(SHAPES) && !c.querySelector(SHAPES_OR_FIELDS) && isInline(c)
        );
    // Empty elements: sized ones are placeholders, zero-sized ones are text
    // whose data is missing. Decided after the walk, so layout is read once.
    const empties: Element[] = [];
    // Text elements that may really be a shape with a label (avatar "JD",
    // icon tile): checked against their size after the walk.
    const texts: Element[] = [];

    const isDynamicData = (el: Element) => !dynamic || !!el.closest('[data-skeleton="dynamic"]');
    // Static content in dynamic mode: returns true when `el` was kept.
    const keptStatic = (el: Element, isStatic: boolean) => {
        if (!isStatic || isDynamicData(el)) return false;
        statics.push(el);
        return true;
    };

    const visit = (el: Element): void => {
        const marker = el.getAttribute(MARK_ATTR);
        if (marker && marker !== 'dynamic') {
            if (marker === 'block') out.set(el, 'b');
            else if (marker === 'line') out.set(el, 't');
            return; // keep / ignore / unite are handled by the stylesheet
        }
        const tag = el.localName;
        const cls = el.classList;
        if (cls.contains('not-skeleton') || NON_VISUAL.has(tag)) return;
        if (cls.contains('skx-wrapper')) {
            for (const child of Array.from(el.children)) visit(child);
            return;
        }
        if (el.namespaceURI !== HTML_NS && tag !== 'svg') return;

        if (tag === 'input') {
            const type = (el as HTMLInputElement).type;
            if (type !== 'hidden') out.set(el, COVERED_INPUTS.has(type) ? 'c' : 'b');
            return;
        }
        if (COVERED_TAGS.has(tag)) {
            out.set(el, 'c');
            return;
        }
        if (tag === 'img') {
            const img = el as HTMLImageElement;
            // No source yet, or failed to load: an empty block, without the
            // browser's missing/broken-image frame.
            const empty = !img.getAttribute('src') || (img.complete && img.naturalWidth === 0);
            // Dynamic mode: an image that already has a source (logo, icon) is static.
            if (keptStatic(el, !empty)) return;
            out.set(el, empty ? 'i' : 'b');
            return;
        }

        const children = el.children;
        const painted = (kind: string) => {
            // Kept content inside: draw its parts instead of one block.
            if (keepInside(el)) descend(el);
            else out.set(el, kind);
        };

        // A chart (large SVG with several shapes) keeps its shapes, drawn in
        // the skeleton colour, instead of becoming one block.
        if (tag === 'svg' && !BLOCK_CLASSES.some((c) => cls.contains(c)) && isChart(el)) {
            out.set(el, 'g');
            markChartShapes(el, out);
            return;
        }
        const shape = BLOCK_CLASSES.some((c) => cls.contains(c));
        // Dynamic mode: icons and buttons with a caption or icon are static UI.
        // (Explicit shape classes are always drawn: the author asked for them.)
        if (!shape && tag === 'svg' && keptStatic(el, true)) return;
        if (!shape && tag === 'button' && keptStatic(el, hasMeaningfulText(el) || !!el.querySelector('svg, img'))) return;
        if (BLOCK_TAGS.has(tag) || shape) return painted('b');
        if (cls.contains('sk-line')) return painted('t');

        let onlyPhrasing = true;
        for (let i = 0; i < children.length; i++) {
            if (!PHRASING.has(children[i].localName)) {
                onlyPhrasing = false;
                break;
            }
        }

        const text = () => {
            // Dynamic mode: text that is already there (a label, a legend) is static.
            if (keptStatic(el, hasMeaningfulText(el))) return;
            painted('t');
            if (out.get(el) === 't') texts.push(el);
        };

        if (onlyPhrasing) {
            if (children.length || hasDirectText(el)) return text();
            if (fill && FILLABLE.has(tag)) return painted('f');
            if (TEXT_TAGS.has(tag)) return painted('t');
            empties.push(el);
            return;
        }
        // Text with inline elements: <div>12 items <svg/></div>, <p>Hi <a/></p>
        if ((TEXT_TAGS.has(tag) || hasDirectText(el)) && isLine(children)) return text();

        descend(el);
    };

    const descend = (el: Element) => {
        for (let node = el.firstChild; node; node = node.nextSibling) {
            if (node.nodeType === 3) {
                if (!node.nodeValue || !node.nodeValue.trim()) continue;
                // Dynamic mode: static text next to fields (<label>Name <input/></label>) stays visible.
                if (MEANINGFUL.test(node.nodeValue) && !isDynamicData(el)) {
                    if (!staticText.includes(el)) staticText.push(el);
                } else {
                    loose.push(node as Text);
                }
            } else if (node.nodeType === 1) {
                visit(node as Element);
            }
        }
    };

    if (!root.classList.contains('skx-container')) visit(root);

    for (const el of empties) {
        const rect = el.getBoundingClientRect();
        out.set(el, fill && (rect.width === 0 || rect.height === 0) ? 'f' : 'e');
    }
    for (const el of texts) {
        if (isLabelledShape(el)) out.set(el, 'b');
    }
}

const CHART_SHAPES = 'rect, circle, ellipse, path, polygon, polyline, line, text';

/** An SVG big enough not to be an icon, with several shapes: a chart or diagram. */
function isChart(svg: Element): boolean {
    const box = svg.getBoundingClientRect();
    return box.width >= 80 && box.height >= 60 && svg.querySelectorAll(CHART_SHAPES).length >= 3;
}

/**
 * Chart shapes keep their geometry: filled shapes are filled with the
 * skeleton colour (gf), outlines and lines are stroked with it (gs), shapes
 * with both get both (gb). Read once from the computed fill/stroke, so
 * `fill="none"` lines are never turned into filled areas.
 */
function markChartShapes(svg: Element, out: Map<Element, string>): void {
    svg.querySelectorAll(CHART_SHAPES).forEach((shape) => {
        const style = getComputedStyle(shape);
        const filled = style.fill !== 'none' && shape.localName !== 'line';
        const stroked = style.stroke !== 'none' && parseFloat(style.strokeWidth) > 0;
        out.set(shape, filled && stroked ? 'gb' : stroked ? 'gs' : 'gf');
    });
}

/* ------------------------------------------------------------------ */
/* Adaptive colours on visible surfaces                                */
/*                                                                     */
/* With surfaces="visible", cards and bubbles keep their background.   */
/* The default grey looks wrong on a coloured surface (blue bubble)    */
/* and disappears on one close to it (light grey bubble). Such         */
/* surfaces get data-skx-tint and their own --skx-tint-base/highlight, */
/* derived from their background. Neutral surfaces (white or dark      */
/* cards) keep the configured colours.                                 */
/* ------------------------------------------------------------------ */

type Rgb = [number, number, number];

function parseRgb(value: string): { rgb: Rgb; alpha: number } | null {
    const m = value.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)/);
    if (!m) return null;
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { rgb: [+m[1], +m[2], +m[3]], alpha: a };
}

const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: Rgb, b: Rgb) => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
};
const chroma = ([r, g, b]: Rgb) => (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
const mix = (c: Rgb, to: Rgb, t: number): Rgb => c.map((v, i) => Math.round(v + (to[i] - v) * t)) as Rgb;
const css = ([r, g, b]: Rgb) => `rgb(${r}, ${g}, ${b})`;

const resolved = new Map<string, Rgb | null>();

/** Resolves any CSS colour (hex, names, hsl…) to rgb by letting the browser compute it. */
function resolveColor(value: string): Rgb | null {
    if (!value) return null;
    if (!resolved.has(value)) resolved.set(value, computeColor(value));
    return resolved.get(value)!;
}

function computeColor(value: string): Rgb | null {
    const direct = parseRgb(value);
    if (direct) return direct.rgb;
    const probe = document.createElement('span');
    probe.style.color = value;
    if (!probe.style.color) return null;
    probe.style.display = 'none';
    document.documentElement.appendChild(probe);
    const resolved = parseRgb(getComputedStyle(probe).color);
    probe.remove();
    return resolved?.rgb ?? null;
}

/** Skeleton colours for a surface, or null when the configured ones already fit. */
function tintFor(bg: Rgb, base: Rgb | null): { base: string; highlight: string } | null {
    const coloured = chroma(bg) > 0.1;
    const invisible = base !== null && contrast(bg, base) < 1.08;
    if (!coloured && !invisible) return null;
    // Light surfaces get a slightly darker shade, dark or saturated ones a lighter one.
    if (luminance(bg) > 0.45) return { base: css(mix(bg, [0, 0, 0], 0.08)), highlight: css(mix(bg, [255, 255, 255], 0.35)) };
    return { base: css(mix(bg, [255, 255, 255], 0.2)), highlight: css(mix(bg, [255, 255, 255], 0.34)) };
}

const TINT_ATTR = 'data-skx-tint';

/** Finds the surfaces that need their own colours, below roots with visible surfaces. */
function surfaceTints(roots: Element[], kinds: Map<Element, string>): Map<Element, { base: string; highlight: string }> {
    const tints = new Map<Element, { base: string; highlight: string }>();
    for (const root of roots) {
        if (!root.closest('.skx-surfaces-visible')) continue;
        const base = resolveColor(getComputedStyle(root).getPropertyValue('--skx-_base').trim());
        const visit = (el: Element) => {
            // Painted elements, kept and ignored content are not surfaces.
            if (kinds.has(el) || el.matches(KEEP_SELECTOR) || el.getAttribute(MARK_ATTR)) return;
            const bg = parseRgb(getComputedStyle(el).backgroundColor);
            if (bg && bg.alpha > 0.5) {
                const tint = tintFor(bg.rgb, base);
                if (tint) tints.set(el, tint);
            }
            for (const child of Array.from(el.children)) visit(child);
        };
        visit(root);
    }
    return tints;
}

/* ------------------------------------------------------------------ */
/* Gaps between touching blocks                                        */
/*                                                                     */
/* Blocks that touch (a menu of buttons without margins, stacked       */
/* inputs) would merge into one big shape. Each touching edge is       */
/* clipped by a couple of pixels with clip-path, which only changes    */
/* painting: the element keeps its exact size, so there is no layout   */
/* shift. Blocks that already have a gap are left alone.               */
/* ------------------------------------------------------------------ */

const GAP_ATTR = 'data-skx-gap';
const GAP_KINDS = new Set(['b', 'i', 'e']);
const GAP = 2; // px clipped from each touching edge (4px visible gap)
const TOUCH = 2; // px: closer than this counts as touching

function blockGaps(kinds: Map<Element, string>): Map<Element, string> {
    const blocks = Array.from(kinds).filter(([, kind]) => GAP_KINDS.has(kind)).map(([el]) => el);
    if (blocks.length < 2) return new Map();
    const rects = blocks.map((el) => el.getBoundingClientRect());
    const edges = new Map<Element, { t: number; r: number; b: number; l: number }>();
    const edge = (el: Element) => {
        let e = edges.get(el);
        if (!e) edges.set(el, (e = { t: 0, r: 0, b: 0, l: 0 }));
        return e;
    };
    const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);

    // Blocks are in document order, so neighbours are compared pairwise.
    for (let i = 1; i < blocks.length; i++) {
        const a = rects[i - 1];
        const b = rects[i];
        if (!a.width || !a.height || !b.width || !b.height) continue;
        const across = overlap(a.left, a.right, b.left, b.right);
        const along = overlap(a.top, a.bottom, b.top, b.bottom);
        const below = b.top - a.bottom;
        const right = b.left - a.right;
        if (across > Math.min(a.width, b.width) / 2 && below > -TOUCH && below < TOUCH) {
            edge(blocks[i - 1]).b = Math.min(GAP, a.height * 0.15);
            edge(blocks[i]).t = Math.min(GAP, b.height * 0.15);
        } else if (along > Math.min(a.height, b.height) / 2 && right > -TOUCH && right < TOUCH) {
            edge(blocks[i - 1]).r = Math.min(GAP, a.width * 0.15);
            edge(blocks[i]).l = Math.min(GAP, b.width * 0.15);
        }
    }

    const clips = new Map<Element, string>();
    edges.forEach(({ t, r, b, l }, el) => {
        // Keep the element's own corner radius on the clipped shape.
        const radius = getComputedStyle(el).borderTopLeftRadius || '0';
        const px = (v: number) => `${+v.toFixed(2)}px`;
        clips.set(el, `inset(${px(t)} ${px(r)} ${px(b)} ${px(l)} round ${radius})`);
    });
    return clips;
}

/**
 * A round or roughly square box that is much taller than the text inside it,
 * e.g. an avatar with initials or an icon tile with an emoji. Drawn as one
 * solid shape instead of text lines (which would stripe it).
 */
function isLabelledShape(el: Element): boolean {
    const box = el.getBoundingClientRect();
    if (box.height < 24 || !box.width) return false;
    const style = getComputedStyle(el);
    const round = parseFloat(style.borderTopLeftRadius) > 0;
    if (!round && box.width > box.height * 2.5) return false;
    const range = document.createRange();
    range.selectNodeContents(el);
    const textHeight = range.getBoundingClientRect().height;
    if (!textHeight) return false;
    const px = (v: string) => parseFloat(v) || 0;
    const inner = box.height - px(style.paddingTop) - px(style.paddingBottom) - px(style.borderTopWidth) - px(style.borderBottomWidth);
    return inner > textHeight * 1.6;
}

/**
 * DOM pass over the skeleton roots, re-run when their content changes while
 * loading. It sets the attributes the stylesheet relies on:
 *
 * - data-skx on every element (see above) and data-skx-ready on the roots;
 * - data-skeleton="keep|ignore" for `exceptTags` / `excludeSelector`
 *   matches, including content rendered by child components;
 * - data-skx-keep-path on ancestors of kept content, so they do not pass a
 *   transparent text colour down to it.
 *
 * Only attributes added here are changed or removed.
 */
export function decorateSubtrees(
    roots: Element[],
    rules: Array<[selector: string, kind: MarkKind]>,
    { fill = true, dynamic = false }: { fill?: boolean; dynamic?: boolean } = {}
): () => void {
    if (!roots.length || typeof document === 'undefined') return () => { };

    const added: Array<[Element, string]> = [];
    const setOnce = (el: Element, name: string, value: string) => {
        if (el.hasAttribute(name)) return;
        el.setAttribute(name, value);
        added.push([el, name]);
    };
    const active = rules.filter(([selector]) => selector);
    const owner = {};
    let kinds = new Map<Element, string>();

    const run = () => {
        const result: Classification = { kinds: new Map(), loose: [], statics: [], staticText: [] };
        const next = result.kinds;
        // Switch every root off the CSS fallback first, so a style read below
        // never evaluates the heavier fallback selectors.
        roots.forEach((root) => setOnce(root, READY_ATTR, ''));
        for (const root of roots) {
            for (const [selector, kind] of active) {
                if (root.matches(selector)) setOnce(root, MARK_ATTR, kind);
                root.querySelectorAll(selector).forEach((el) => setOnce(el, MARK_ATTR, kind));
            }
            root.querySelectorAll(KEEP_SELECTOR).forEach((kept) => {
                for (let el = kept.parentElement; el; el = el.parentElement) {
                    if (el.hasAttribute(KEEP_PATH_ATTR)) break;
                    setOnce(el, KEEP_PATH_ATTR, '');
                    if (el === root) break;
                }
            });
            classifyRoot(root, fill, dynamic, result);
        }
        // Dynamic mode: static content is shown as it is (keep), and its ancestors keep
        // their text colour so it stays readable; fields next to static text stay masked.
        result.statics.forEach((el) => setOnce(el, MARK_ATTR, 'keep'));
        // Text colour is inherited, so every ancestor up to the root must keep it too.
        const keepColour = [...result.statics.map((el) => el.parentElement), ...result.staticText];
        keepColour.forEach((start) => {
            for (let el = start; el; el = el.parentElement) {
                if (el.hasAttribute(KEEP_PATH_ATTR)) break;
                setOnce(el, KEEP_PATH_ATTR, '');
                if (roots.includes(el)) break;
            }
        });
        setLooseText(owner, result.loose);
        kinds.forEach((_, el) => {
            if (!next.has(el)) el.removeAttribute(KIND_ATTR);
        });
        next.forEach((kind, el) => {
            if (el.getAttribute(KIND_ATTR) !== kind) el.setAttribute(KIND_ATTR, kind);
        });
        kinds = next;

        // After classification, so painted elements are known (they are not surfaces).
        const nextTints = surfaceTints(roots, next);
        tinted.forEach((_, el) => {
            if (!nextTints.has(el)) clearTint(el);
        });
        nextTints.forEach((tint, el) => {
            const style = (el as HTMLElement).style;
            el.setAttribute(TINT_ATTR, '');
            style.setProperty('--skx-tint-base', tint.base);
            style.setProperty('--skx-tint-highlight', tint.highlight);
        });
        tinted = nextTints;

        const nextGaps = blockGaps(next);
        gapped.forEach((_, el) => {
            if (!nextGaps.has(el)) clearGap(el);
        });
        nextGaps.forEach((clip, el) => {
            el.setAttribute(GAP_ATTR, '');
            (el as HTMLElement).style.setProperty('--skx-clip', clip);
        });
        gapped = nextGaps;
    };
    let tinted = new Map<Element, unknown>();
    let gapped = new Map<Element, string>();
    const clearGap = (el: Element) => {
        el.removeAttribute(GAP_ATTR);
        (el as HTMLElement).style.removeProperty('--skx-clip');
    };
    const clearTint = (el: Element) => {
        const style = (el as HTMLElement).style;
        el.removeAttribute(TINT_ATTR);
        style.removeProperty('--skx-tint-base');
        style.removeProperty('--skx-tint-highlight');
    };

    run();

    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
        observer = new MutationObserver(run);
        roots.forEach((root) => observer!.observe(root, { childList: true, subtree: true, characterData: true }));
    }
    // An image that fails to load after this pass must lose its broken frame.
    // (error events do not bubble, so listen in the capture phase.)
    const onError = (e: Event) => {
        if ((e.target as Element | null)?.localName === 'img') run();
    };
    roots.forEach((root) => root.addEventListener('error', onError, true));

    return () => {
        observer?.disconnect();
        roots.forEach((root) => root.removeEventListener('error', onError, true));
        setLooseText(owner, []);
        tinted.forEach((_, el) => clearTint(el));
        tinted.clear();
        gapped.forEach((_, el) => clearGap(el));
        gapped.clear();
        kinds.forEach((_, el) => el.removeAttribute(KIND_ATTR));
        kinds.clear();
        added.forEach(([el, name]) => el.removeAttribute(name));
        added.length = 0;
    };
}
