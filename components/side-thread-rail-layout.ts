/**
 * The note rail's placement law (ported from Vibe Learning's layoutRail):
 * every card wants to start at its anchor paragraph; cards are stacked in
 * anchor order and pushed down so they never overlap. The ACTIVE card keeps
 * its anchor and the cards above it move UP instead — the one you are reading
 * stays put while the others make room.
 *
 * Pure geometry, no DOM: the rail measures each anchor/height and this decides
 * the tops. Hermetic tests in tests/side-thread-rail-layout.test.ts.
 */

export interface RailCardItem {
	id: string;
	/** Desired top: the anchor paragraph's top, relative to the rail. */
	top: number;
	height: number;
}

export interface RailCardPosition {
	id: string;
	top: number;
}

/** Gap between stacked cards, px (the CSS margin is not trusted: heights are
 *  measured without margins). */
export const RAIL_CARD_GAP = 10;

export function layoutRailCards(
	items: readonly RailCardItem[],
	gap = RAIL_CARD_GAP,
	activeId?: string,
): RailCardPosition[] {
	if (items.length === 0) return [];
	const ordered = [...items].sort((a, b) => a.top - b.top || a.id.localeCompare(b.id));
	const positions = ordered.map((item) => Math.max(0, item.top));
	const activeIndex = activeId === undefined ? -1 : ordered.findIndex((item) => item.id === activeId);
	// Keep the active card on its anchor; pull everything above it up.
	for (let i = activeIndex - 1; i >= 0; i--) {
		positions[i] = Math.min(positions[i]!, positions[i + 1]! - ordered[i]!.height - gap);
	}
	// Then push everything down out of the previous card.
	for (let i = 0; i < ordered.length; i++) {
		positions[i] = Math.max(positions[i]!, i === 0 ? 0 : positions[i - 1]! + ordered[i - 1]!.height + gap);
	}
	return ordered.map((item, i) => ({ id: item.id, top: Math.round(positions[i]!) }));
}
