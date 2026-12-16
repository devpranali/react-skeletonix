# Changelog

## 2.2.1 (2026-12-17)

### Fixed
- Documentation links (README and package homepage) open the React docs, https://docs.skeletonix.devpranali.com/react.

## 2.2.0 (2026-12-15)

### Added
- **`dynamic` option: skeleton only what is waiting for data.** With `dynamic`, text that is already there while loading (form labels, legends, headings, button captions), icons and images with a source stay visible; empty values, form fields, charts and media without a source become skeleton. While loading, data bindings render empty, so this is detected automatically. Mark placeholder text, or text that mixes data with fixed words (`{count} reviews`), with `data-skeleton="dynamic"`. Render-function lists are always fully drawn. Default `false` in 2.x, so existing skeletons do not change; it is planned to become the default in 3.0.
- **Adaptive colours on visible surfaces.** With `surfaces="visible"`, a card, bubble or panel whose background is coloured (e.g. a blue chat bubble), or so close to the skeleton grey that the blocks disappear, gets its own skeleton colours derived from that background: a darker shade on light surfaces, a lighter one on dark or saturated surfaces. White and dark neutral surfaces keep the configured colours.
- **SVG charts keep their shape.** A large SVG (at least 80×60 px with three or more shapes) is drawn as a chart: every bar, line and label keeps its geometry in the skeleton colour and the chart pulses, instead of becoming one block. `fill="none"` lines stay lines. Small icons are still one block; add `data-skeleton="block"` to force a block.

### Fixed
- Blocks that touch each other (a menu of buttons without margins, stacked fields) no longer merge into one shape: each touching edge is clipped by 2px, so a small gap shows between them. Painting only: sizes and layout are unchanged. Blocks that already have a gap are not touched.
- `<progress>` and `<meter>` are fully covered while loading: their native bar, drawn in pseudo-elements above the cover, no longer shows through.
- A textarea's resize grip no longer shows on top of its skeleton block.
- The mark of a checked radio or checkbox no longer shows as a dot in the middle of its cover.

## 2.1.0 (2026-09-30)

### Added
- `surfaces` option (`'hidden' | 'outlined' | 'visible'`): keep the borders, or the whole background, border and shadow, of cards, columns and panels while their content is a skeleton. Works on `<Skeleton>` and `<SkeletonTheme>`. Default `'hidden'` keeps the 2.0 look.
- `SkeletonSurfaces` type.

Includes the 2.0.1 fixes below.

## 2.0.1 (2026-09-30)

### Fixed
- Images with no `src` yet (`<img src={user?.avatar}>`) or that failed to load are drawn as clean blocks, without the browser's missing/broken-image frame or icon.
- A label that contains a form field or an explicit shape (e.g. a switch marked `sk-pill`) is no longer drawn as one text block covering it.
- The cover over video, canvas, iframes and native controls reaches past the element edge, so anti-aliased edge pixels never show what is underneath.

## 2.0.0 (2026-09-30)

Every 1.x prop and export still exists, but some output changed. See [Upgrading from 1.x](README.md#upgrading-from-1x).

### Breaking changes
- Loaded render-function items are no longer wrapped: the `className`, `style`, `id` and handlers passed to `<Skeleton>` only apply while loading.
- CSS classes renamed from `skeletonify-*` to `skx-*` (the `--skeletonify-*` variables are still read).
- Elements with the class `avatar`, `icon` or `line` no longer get special shapes; use `.sk-circle`, `.sk-block`, `.sk-line` or `data-skeleton`.
- Loading content is `inert` (not focusable or clickable), including `SkeletonKeep` content.
- The ES build is now `dist/react-skeletonix.js` (was `react-skeletonix.es.js`); `require()` now loads `dist/react-skeletonix.cjs` instead of the UMD file.

### Fixed
- Skeletons now render when the child is a single element (e.g. `<h4>`), for text inside `div`/`a`/`td`/`span`, and for images (previously blank).
- Components with hooks, class components, `memo` and `forwardRef` no longer crash or show real content.
- `data` passed as a single object no longer crashes.
- Loaded state renders the children untouched: no leftover wrapper, classes or attributes.
- `lazy` works with render-function children and pauses when scrolled out of view.
- `showWrapper={false}` no longer adds a `div` for component children, so it is safe inside `<tbody>`, `<ul>` and `<select>`.
- The CSS no longer changes layout (display, width, min sizes) and no longer styles generic classes such as `.icon`, `.avatar` or `.line`.
- `.not-skeleton` protects its whole subtree; `excludeSelector` only affects its own skeleton.
- `randomWidth` is stable between renders and on SSR.
- Forwarded refs point to the skeleton root; a child's own ref is kept; user keys are kept.
- `id` and event handlers are no longer duplicated across `count` copies.

### Added
- Complex UI support: multi-line text becomes one bar per line; empty text still shows a line (`fillEmpty`), also in plain `div`/`span` elements; text mixed with icons/inline elements is one line; text next to form fields or blocks (`<label>Name <input/></label>`) gets its own bar via the CSS Custom Highlight API; video, canvas, iframes, checkboxes, radios, sliders, colour/file inputs, `progress` and `meter` become solid blocks; bare text children become an inline line.
- `useSkeleton()` hook and `SkeletonScope` (for portals).
- `lazy` now animates only the copies in the viewport.
- Faster on large skeletons: elements are classified once by a DOM pass and styled with simple attribute rules (CSS-only detection remains for SSR before hydration).
- A single element child is no longer remounted when loading ends (state and effects are kept).
- `colorScheme` (`light` / `dark` / `auto`), `placeholderData`.
- `SkeletonTheme` accepts every option and can be nested.
- `SkeletonKeep`, `SkeletonIgnore`, `SkeletonUnite`, `exceptTags`, `exceptTagGroups` work in every mode.
- `data-skeleton="keep|ignore|unite|block|line"` attributes.
- `inert` + `aria-busy` while loading; `prefers-reduced-motion` support.
- `'use client'` banner for Next.js App Router.
- Exported types: `SkeletonProps`, `SkeletonOptions`, `SkeletonThemeProps`, `SkeletonVariant`, `SkeletonColorScheme`, `HtmlTagGroup`.
- ES, CommonJS and UMD builds with matching type declarations; `react-skeletonix/style.css` export.

### Changed
- `useAST` is deprecated and has no effect.
- `Skeleton` accepts `HTMLDivElement` refs as in 1.0.x (typed `Ref<HTMLElement> | Ref<HTMLDivElement>`).
- CSS classes and variables use the `skx-` prefix (`--skeletonify-*` variables are still read).
- JS bundle no longer includes a copy of `react/jsx-runtime`; React stays external.
