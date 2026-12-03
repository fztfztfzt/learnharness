import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { layoutRailCards } from "../components/side-thread-rail-layout.ts";

const card = (id: string, top: number, height: number) => ({ id, top, height });

describe("note rail placement", () => {
	it("is empty for no cards", () => {
		assert.deepEqual(layoutRailCards([]), []);
	});

	it("keeps a non-overlapping card on its anchor", () => {
		assert.deepEqual(layoutRailCards([card("a", 40, 50)]), [{ id: "a", top: 40 }]);
	});

	it("pushes a colliding card below the previous one", () => {
		const placed = layoutRailCards([card("a", 100, 80), card("b", 120, 40)], 10);
		assert.deepEqual(placed, [{ id: "a", top: 100 }, { id: "b", top: 190 }]);
	});

	it("keeps the ACTIVE card on its anchor and pulls the cards above it up", () => {
		const placed = layoutRailCards([card("a", 100, 80), card("b", 130, 60)], 10, "b");
		assert.deepEqual(placed, [{ id: "a", top: 40 }, { id: "b", top: 130 }]);
	});

	it("orders by anchor, never negative, and chains the gap", () => {
		const placed = layoutRailCards([card("late", 200, 40), card("early", 10, 60), card("mid", 30, 20)], 10);
		assert.deepEqual(placed, [{ id: "early", top: 10 }, { id: "mid", top: 80 }, { id: "late", top: 200 }]);
		const clamped = layoutRailCards([card("x", -50, 30), card("y", -20, 30)], 10);
		assert.deepEqual(clamped, [{ id: "x", top: 0 }, { id: "y", top: 40 }]);
	});
});
