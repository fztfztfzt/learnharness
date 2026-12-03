/**
 * THE FIGURE FENCE'S ADMISSION BOUNDARY (Vibe Learning port, 2026-12-03).
 *
 * The teacher may answer with one hand-authored SVG inside a ```figure fence.
 * That markup is model output, so it never reaches the live tree as-authored:
 * this module parses it as an inert XML document and REBUILDS it from vetted
 * static elements and attributes. Scripts, event handlers, stylesheets,
 * animations, external URLs, foreign namespaces and arbitrary attributes are
 * discarded. IDs and local references are namespaced per figure.
 *
 * The subset is deliberately small: shapes, text, gradients, clip paths,
 * masks, markers and patterns — enough for an explanatory figure, nothing that
 * can execute or fetch.
 *
 * COLOR: the fence is rendered INLINE (not as an `<image>` document), so the
 * app's theme variables apply. Gradients/ink accept the page variables below
 * (`var(--accent)` etc.) plus ordinary CSS colors. Anything else is dropped.
 */

const NS = "http://www.w3.org/2000/svg";
const XLINK = "http://www.w3.org/1999/xlink";

/** What a figure may contain. No `<image>`, `<foreignObject>`, `<a>`, `<style>`,
 *  `<script>`, `<iframe>`, `<use href="…external">`. */
const ELEMENTS = new Set([
	"svg", "g", "defs", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
	"text", "tspan", "title", "desc", "clipPath", "mask",
	"linearGradient", "radialGradient", "stop", "marker", "pattern", "use",
]);

/** Bounded length values (no `calc()`, no `url()`, no `expression()`). */
const NUMERIC = new Set([
	"x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height",
	"dx", "dy", "stroke-width", "stroke-dashoffset", "font-size", "letter-spacing",
	"word-spacing", "offset", "markerWidth", "markerHeight", "refX", "refY", "textLength",
]);

const ENUMS: Record<string, readonly string[]> = {
	"stroke-linecap": ["butt", "round", "square"],
	"stroke-linejoin": ["miter", "round", "bevel"],
	"fill-rule": ["nonzero", "evenodd"],
	"clip-rule": ["nonzero", "evenodd"],
	"text-anchor": ["start", "middle", "end"],
	"font-style": ["normal", "italic", "oblique"],
	"font-weight": ["normal", "bold", "100", "200", "300", "400", "500", "600", "700", "800", "900"],
	"alignment-baseline": ["baseline", "middle", "central", "hanging", "text-before-edge", "text-after-edge", "alphabetic"],
	"dominant-baseline": ["auto", "middle", "central", "hanging", "alphabetic", "text-before-edge", "text-after-edge"],
	"baseline-shift": ["baseline", "sub", "super"],
	gradientUnits: ["userSpaceOnUse", "objectBoundingBox"],
	clipPathUnits: ["userSpaceOnUse", "objectBoundingBox"],
	maskUnits: ["userSpaceOnUse", "objectBoundingBox"],
	maskContentUnits: ["userSpaceOnUse", "objectBoundingBox"],
	patternUnits: ["userSpaceOnUse", "objectBoundingBox"],
	patternContentUnits: ["userSpaceOnUse", "objectBoundingBox"],
	markerUnits: ["strokeWidth", "userSpaceOnUse"],
	spreadMethod: ["pad", "reflect", "repeat"],
	orient: ["auto", "auto-start-reverse"],
};

/** The figure fence's theme variables — a small palette that follows the active
 *  theme (defined in app/globals.css). Nothing else may reach the document. */
export const FIGURE_COLOR_VARIABLES = [
	"lh-figure-ink", "lh-figure-ink-2", "lh-figure-ink-3", "lh-figure-rule",
	"lh-figure-sheet", "lh-figure-paper", "lh-figure-accent", "lh-figure-accent-soft",
	"lh-figure-marker", "lh-figure-ok", "lh-figure-r-causes", "lh-figure-r-contrast",
] as const;

const VARIABLE = new RegExp(`^var\\(--(${FIGURE_COLOR_VARIABLES.join("|")})\\)$`);
const NUMBER = "[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?";
const LENGTH = new RegExp(`^${NUMBER}(?:px|pt|pc|cm|mm|in|em|ex|%)?$`);
const NUMBER_LIST = new RegExp(`^${NUMBER}(?:[\\s,]+${NUMBER})*$`);
const TRANSFORM = new RegExp(`^(?:(?:matrix|translate|scale|rotate|skewX|skewY)\\(\\s*${NUMBER}(?:[\\s,]+${NUMBER})*\\s*\\)\\s*)+$`);
const PATH_DATA = /^[MmZzLlHhVvCcSsQqTtAa0-9eE.,+\s-]+$/;
const LOCAL_URL = /^url\(\s*['"]?#([^\s'"()]+)['"]?\s*\)$/;
const PLAIN_COLOR = /^(?:[a-z]+|#[\da-f]{3,8}|(?:rgb|hsl)a?\([\d\s.,%+/-]+\))$/i;

/** Styles a figure may set on an element (the declaration form is parsed by
 *  the browser, then only these properties are admitted). */
const STYLE_PROPERTIES = new Set([
	"fill", "stroke", "color", "fill-opacity", "stroke-opacity", "opacity",
	"stroke-width", "stroke-dasharray", "stroke-dashoffset", "stroke-linecap",
	"stroke-linejoin", "stroke-miterlimit", "fill-rule", "font-family", "font-size",
	"font-style", "font-weight", "text-anchor", "dominant-baseline",
	"alignment-baseline", "baseline-shift",
]);

let serial = 0;

export interface FigureSvg {
	/** The rebuilt, inert root (SVG namespace). Safe to append. */
	element: SVGSVGElement;
	/** Declared natural width in px (the viewBox width as a fallback). */
	width: number;
}

export function figureViewBox(value: string): string | undefined {
	const numbers = value.trim().split(/[\s,]+/).map(Number);
	return numbers.length === 4 && numbers.every(Number.isFinite) && numbers[2]! > 0 && numbers[3]! > 0
		? numbers.join(" ")
		: undefined;
}

/** `CSS.supports` is absent in Node (hermetic tests); the grammar already
 *  bounded the value there. */
function supportsColor(value: string): boolean {
	const css = (globalThis as { CSS?: { supports?: (property: string, value: string) => boolean } }).CSS;
	return typeof css?.supports !== "function" || css.supports("color", value);
}

/** The color grammar shared by attributes and style declarations. Exported
 *  for hermetic tests. */
export function safeFigureColor(raw: string): string | undefined {
	const value = raw.trim();
	if (VARIABLE.test(value)) return value;
	const reference = LOCAL_URL.exec(value);
	if (reference) return undefined; // resolved by the caller once ids are known
	if (PLAIN_COLOR.test(value) && supportsColor(value)) return value;
	return value === "none" ? value : undefined;
}

function localId(raw: string): string | undefined {
	const match = LOCAL_URL.exec(raw.trim());
	return match ? match[1] : undefined;
}

/** Parse + rebuild one figure. Throws on malformed/non-static input; the
 *  caller falls back to the readable source. */
export function parseFigureSvg(source: string): FigureSvg {
	if (typeof DOMParser === "undefined") throw new Error("figures need a browser DOM");
	if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error("document declarations are not allowed");
	// HTML parsing (not XML): a teacher-authored `<svg>` usually omits xmlns,
	// and HTML puts every SVG element in the SVG namespace for us. The tree is
	// still rebuilt from the static whitelist below; nothing is inserted as-is.
	const parsed = new DOMParser().parseFromString(source, "text/html");
	const root = parsed.querySelector("svg");
	if (!root || root.localName !== "svg") throw new Error("expected one complete <svg> document");

	const prefix = `figure-${++serial}-`;
	const ids = new Map<string, string>();
	for (const element of root.querySelectorAll("[id]")) {
		const id = element.getAttribute("id");
		if (id && ELEMENTS.has(element.localName) && element.namespaceURI === NS && !ids.has(id)) {
			ids.set(id, `${prefix}${ids.size}`);
		}
	}
	const fragment = (value: string): string | undefined => {
		const id = value.startsWith("#") ? ids.get(value.slice(1)) : undefined;
		return id ? `#${id}` : undefined;
	};

	const safeValue = (name: string, raw: string): string | undefined => {
		const value = raw.trim();
		if (NUMERIC.has(name)) return LENGTH.test(value) && Number.isFinite(Number.parseFloat(value)) ? value : undefined;
		if (name === "id") return ids.get(value);
		if (name === "href") return fragment(value);
		if (name === "viewBox") return figureViewBox(value);
		if (name === "d") return PATH_DATA.test(value) ? value : undefined;
		if (name === "points") return NUMBER_LIST.test(value) ? value : undefined;
		if (name === "transform" || name === "gradientTransform" || name === "patternTransform") return TRANSFORM.test(value) ? value : undefined;
		if (name === "fill" || name === "stroke" || name === "color" || name === "stop-color") {
			if (VARIABLE.test(value) || (PLAIN_COLOR.test(value) && supportsColor(value)) || value === "none") return value;
			const id = localId(value);
			const target = id ? ids.get(id) : undefined;
			return target ? `url(#${target})` : undefined;
		}
		if (name === "clip-path" || name === "mask" || name === "marker-start" || name === "marker-mid" || name === "marker-end") {
			const id = localId(value);
			const target = id ? ids.get(id) : undefined;
			return target ? `url(#${target})` : undefined;
		}
		if (name === "opacity" || name === "fill-opacity" || name === "stroke-opacity" || name === "stop-opacity" || name === "stroke-miterlimit") {
			return LENGTH.test(value) && Number.isFinite(Number.parseFloat(value)) ? value : undefined;
		}
		if (name === "stroke-dasharray") return value === "none" || NUMBER_LIST.test(value) ? value : undefined;
		if (name === "font-family") {
			if (!/^[a-z\d ,"'-]+$/i.test(value)) return undefined;
			return value.split(",").map((font) => {
				const clean = font.trim().replace(/^['"]|['"]$/g, "");
				return /^(?:sans-serif|serif|monospace)$/i.test(clean) ? clean : "sans-serif";
			}).join(",");
		}
		if (name === "preserveAspectRatio") return /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?:\s+(?:meet|slice))?)$/.test(value) ? value : undefined;
		if (name === "role") return value === "img" || value === "presentation" ? value : undefined;
		if (name === "aria-label") return value.length <= 300 ? value : undefined;
		return ENUMS[name]?.includes(value) ? value : undefined;
	};

	const assigned = new Set<string>();
	const copy = (element: Element): SVGElement | undefined => {
		if (element.namespaceURI !== NS || !ELEMENTS.has(element.localName)) return undefined;
		const output = document.createElementNS(NS, element.localName);
		for (const attribute of element.attributes) {
			const name = attribute.localName;
			// Normalize xlink:href; every other foreign namespace is dropped.
			if (attribute.namespaceURI && !(attribute.namespaceURI === XLINK && name === "href")) continue;
			const value = safeValue(name, attribute.value);
			if (value === undefined) continue;
			if (name === "id") {
				if (assigned.has(value)) continue;
				assigned.add(value);
			}
			output.setAttribute(name, value);
		}
		// The declaration form (`style="…"`) is parsed by the browser, then only
		// the admitted properties are copied as presentation attributes.
		const declarations = (element as SVGElement).style;
		if (declarations) {
			for (const property of STYLE_PROPERTIES) {
				const value = safeValue(property, declarations.getPropertyValue(property));
				if (value !== undefined) output.setAttribute(property, value);
			}
		}
		for (const child of element.childNodes) {
			if (child.nodeType === Node.TEXT_NODE) {
				if (["text", "tspan", "title", "desc"].includes(element.localName)) {
					output.appendChild(document.createTextNode(child.textContent ?? ""));
				}
			} else if (child.nodeType === Node.ELEMENT_NODE) {
				const safe = copy(child as Element);
				if (safe) output.appendChild(safe);
			}
		}
		return output;
	};

	const svg = copy(root) as SVGSVGElement | undefined;
	if (!svg || svg.localName !== "svg") throw new Error("the figure's root did not survive admission");
	let box = svg.getAttribute("viewBox");
	if (!box) {
		const width = Number.parseFloat(svg.getAttribute("width") ?? "");
		const height = Number.parseFloat(svg.getAttribute("height") ?? "");
		if (!(Number.isFinite(width) && height > 0 && width > 0)) throw new Error("the figure needs a viewBox or width+height");
		box = `0 0 ${width} ${height}`;
		svg.setAttribute("viewBox", box);
	}
	const boxNumbers = box.split(" ").map(Number);
	const declaredWidth = boxNumbers[2];
	const natural = declaredWidth !== undefined && Number.isFinite(declaredWidth) && declaredWidth > 0
		? declaredWidth
		: Number.parseFloat(svg.getAttribute("width") ?? "720");
	svg.removeAttribute("height");
	svg.removeAttribute("width");
	svg.setAttribute("role", svg.getAttribute("role") ?? "img");
	svg.setAttribute("preserveAspectRatio", svg.getAttribute("preserveAspectRatio") ?? "xMidYMid meet");
	// Layout is owned by CSS: fill the column, keep the authored proportions.
	svg.style.width = "100%";
	svg.style.height = "auto";
	svg.style.display = "block";
	svg.style.maxWidth = `${natural}px`;
	return { element: svg, width: natural };
}
