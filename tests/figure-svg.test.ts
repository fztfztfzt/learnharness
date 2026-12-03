import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { figureViewBox, safeFigureColor } from "../lib/figure-svg.ts";

describe("figure fence: admission grammar", () => {
	it("accepts a sane viewBox and rejects degenerate ones", () => {
		assert.equal(figureViewBox("0 0 720 320"), "0 0 720 320");
		assert.equal(figureViewBox("0,0,600,400"), "0 0 600 400");
		assert.equal(figureViewBox("0 0 0 320"), undefined);
		assert.equal(figureViewBox("0 0 720"), undefined);
		assert.equal(figureViewBox("0 0 720 nope"), undefined);
	});

	it("admits the page's theme variables and ordinary colors only", () => {
		for (const value of ["var(--lh-figure-ink)", "var(--lh-figure-ink-2)", "var(--lh-figure-ink-3)",
			"var(--lh-figure-rule)", "var(--lh-figure-sheet)", "var(--lh-figure-paper)",
			"var(--lh-figure-accent)", "var(--lh-figure-accent-soft)", "var(--lh-figure-marker)",
			"var(--lh-figure-ok)", "var(--lh-figure-r-causes)", "var(--lh-figure-r-contrast)",
			"#0af", "#00aaff", "rgb(10, 20, 30)", "hsl(200 40% 50%)", "none"]) {
			assert.equal(safeFigureColor(value), value, value);
		}
	});

	it("refuses unknown variables, external references and CSS expressions", () => {
		for (const value of ["var(--bogus)", "url(#gradient)", "url(https://evil.example/x.svg)",
			"expression(alert(1))", "url(javascript:alert(1))", "color-mix(in srgb, red, blue)"]) {
			assert.equal(safeFigureColor(value), undefined, value);
		}
	});
});
