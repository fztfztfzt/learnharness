"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, MessageCircleQuestion, Pin, Square, X } from "lucide-react";
import { collectCitations, messageAnchorId, type SideChatThread, type TextSelector } from "@/src/core";
import { resolveCitationRange } from "@/components/selection-text";
import { MessageResponse } from "@/components/ai-elements/message";
import { Textarea } from "@/components/ui/textarea";
import { layoutRailCards, RAIL_CARD_GAP, type RailCardItem } from "@/components/side-thread-rail-layout";
import type { SideThreadState } from "@/components/use-side-thread";

/**
 * THE NOTE RAIL (Vibe Learning's right-hand notes, ported 2026-12-03).
 *
 * Side conversations already exist and are durable (ChatRecord.sideChats).
 * This component is the MISSING PRESENTATION: instead of only a floating
 * companion, each stored thread appears as a compact card in a column to the
 * right of the transcript, pinned to the passage it grew from, showing the
 * learner's question and the helper's answer. Cards stack downward and move
 * out of each other's way (side-thread-rail-layout.ts); the paragraph each
 * thread refers to is highlighted in the prose.
 *
 * The active thread keeps its quiz-style input in its card — asking happens
 * right where the note lives, not in a detached window. Other cards are
 * read-only; "Open" attaches their thread to the rail (the same durable
 * thread, no duplication).
 */

export interface SideThreadRailProps {
	transcript: HTMLElement | null;
	threads: readonly SideChatThread[];
	state: SideThreadState | null;
	draftFor: (threadId: string) => string;
	onDraftChange: (threadId: string, text: string, notify?: boolean) => void;
	onAsk: (text: string, retry?: boolean) => Promise<boolean>;
	onStop: () => void;
	onOpenThread: (thread: SideChatThread) => void;
	onClose: () => void;
	onExpand: () => void;
}

interface RailItem {
	id: string;
	thread?: SideChatThread;
	draft?: { sourceMessageId: string; text: string; selector: TextSelector };
}

const HIGHLIGHT_ALL = "lh-side-note";
const HIGHLIGHT_ACTIVE = "lh-side-note-active";
const STYLE_ID = "lh-side-note-highlight-style";

type HighlightRegistry = { set(name: string, highlight: unknown): void; delete(name: string): boolean };

function highlightRegistry(): HighlightRegistry | null {
	const css = (globalThis as { CSS?: { highlights?: HighlightRegistry } }).CSS;
	return css?.highlights && typeof (globalThis as { Highlight?: unknown }).Highlight === "function" ? css.highlights : null;
}

function ensureHighlightStyles(): void {
	if (document.getElementById(STYLE_ID)) return;
	const style = document.createElement("style");
	style.id = STYLE_ID;
	// Author a named highlight, never touch React-owned markup. The active tint
	// stays legible: body text on it must clear WCAG AA (~4.5:1) in dark themes.
	style.textContent = `
::highlight(${HIGHLIGHT_ALL}) { background-color: color-mix(in oklab, var(--primary) 12%, transparent); }
::highlight(${HIGHLIGHT_ACTIVE}) { background-color: color-mix(in oklab, var(--primary) 24%, transparent); }`;
	document.head.appendChild(style);
}

/** The exact passage a thread grew from: its first attached quote, else its
 *  anchor block. Citations carry both the message and the normalized selector. */
function threadSelector(thread: SideChatThread): { messageId: string; selector: TextSelector } | null {
	for (const message of thread.messages) {
		if (message.role !== "user") continue;
		for (const raw of message.quoteCitations ?? []) {
			const citation = collectCitations(raw)[0]?.citation;
			if (citation) return { messageId: citation.messageId, selector: citation };
		}
	}
	return null;
}

/** Message top: the fallback when the exact passage cannot be located (it was
 *  compacted, re-split, or is simply not rendered). */
function messageTop(transcript: HTMLElement, messageId: string): number | null {
	const element = transcript.ownerDocument.getElementById(messageAnchorId(messageId))
		?? transcript.querySelector(`[data-source-message-id="${CSS.escape(messageId)}"]`);
	return element ? element.getBoundingClientRect().top : null;
}

export function SideThreadRail({
	transcript, threads, state, draftFor, onDraftChange, onAsk, onStop, onOpenThread, onClose, onExpand,
}: SideThreadRailProps) {
	const railRef = useRef<HTMLElement>(null);
	const cardsRef = useRef(new Map<string, HTMLElement>());
	const [tops, setTops] = useState<Record<string, number>>({});
	const [placed, setPlaced] = useState(false);

	const activeId = state?.mode === "rail" ? state.threadId : undefined;
	const draftThreadId = state?.mode === "rail" && state.pendingPassage && !threads.some((thread) => thread.id === state.threadId)
		? state.threadId
		: undefined;

	const items = useMemo<RailItem[]>(() => {
		const next: RailItem[] = [];
		for (const thread of threads) {
			if (thread.messages.length === 0 && thread.id !== state?.threadId) continue;
			next.push({ id: thread.id, thread });
		}
		if (draftThreadId && state?.pendingPassage) {
			const passage = state.pendingPassage;
			next.push({
				id: draftThreadId,
				draft: passage.sourceMessageId && passage.selector
					? { sourceMessageId: passage.sourceMessageId, text: passage.text, selector: { ...passage.selector, text: passage.text } }
					: undefined,
			});
		}
		return next;
	}, [threads, state?.threadId, state?.pendingPassage, draftThreadId]);

	/** The passage range for one card, or null. */
	const rangeFor = useCallback((item: RailItem): Range | null => {
		if (!transcript) return null;
		const located = item.thread ? threadSelector(item.thread) : item.draft
			? { messageId: item.draft.sourceMessageId, selector: item.draft.selector }
			: null;
		if (located) {
			const range = resolveCitationRange(transcript, located.messageId, located.selector);
			if (range) return range;
		}
		const messageId = item.thread?.anchor.messageId ?? item.draft?.sourceMessageId;
		const element = messageId ? transcript.ownerDocument.getElementById(messageAnchorId(messageId)) : null;
		if (!element) return null;
		const range = transcript.ownerDocument.createRange();
		range.selectNodeContents(element);
		return range;
	}, [transcript]);

	const measure = useCallback(() => {
		const rail = railRef.current;
		if (!rail) return;
		const base = rail.getBoundingClientRect().top;
		const measured: RailCardItem[] = [];
		for (const item of items) {
			const card = cardsRef.current.get(item.id);
			if (!card) continue;
			const range = rangeFor(item);
			let top: number | null = null;
			if (range) top = range.getBoundingClientRect().top - base;
			else {
				const messageId = item.thread?.anchor.messageId ?? item.draft?.sourceMessageId;
				const fallback = messageId && transcript ? messageTop(transcript, messageId) : null;
				top = fallback === null ? 0 : fallback - base;
			}
			measured.push({ id: item.id, top, height: card.offsetHeight });
		}
		const placedCards = layoutRailCards(measured, RAIL_CARD_GAP, activeId);
		const next = Object.fromEntries(placedCards.map((card) => [card.id, card.top]));
		// Same geometry on a streaming re-render: do not schedule another pass.
		setTops((previous) => {
			const previousKeys = Object.keys(previous);
			if (previousKeys.length === Object.keys(next).length && previousKeys.every((key) => previous[key] === next[key])) return previous;
			return next;
		});
		setPlaced(true);
		const last = placedCards.at(-1);
		if (last) {
			const lastHeight = measured.find((item) => item.id === last.id)?.height ?? 0;
			rail.style.minHeight = `${Math.max(0, last.top + lastHeight + 24)}px`;
		} else {
			rail.style.minHeight = "0px";
		}
	}, [items, activeId, rangeFor, transcript]);

	// Re-measure after every content/layout change. Card heights change while a
	// reply streams, so observe the cards themselves, not just the transcript.
	useEffect(() => { measure(); }, [measure]);
	useEffect(() => {
		const rail = railRef.current;
		if (!rail || typeof ResizeObserver === "undefined") return;
		let frame = 0;
		const schedule = () => {
			if (frame) return;
			frame = requestAnimationFrame(() => { frame = 0; measure(); });
		};
		const observer = new ResizeObserver(schedule);
		if (transcript) observer.observe(transcript);
		observer.observe(rail);
		// A streaming reply grows its own card without changing the rail's box.
		for (const card of rail.querySelectorAll('[data-testid="side-thread-card"]')) observer.observe(card);
		window.addEventListener("resize", schedule);
		return () => {
			if (frame) cancelAnimationFrame(frame);
			observer.disconnect();
			window.removeEventListener("resize", schedule);
		};
	}, [measure, transcript]);

	// The prose counterpart: highlight every referenced passage, and its own
	// card's passage more strongly while that thread is open in the rail.
	useEffect(() => {
		const registry = highlightRegistry();
		if (!registry || !transcript) return;
		ensureHighlightStyles();
		const HighlightCtor = (globalThis as unknown as { Highlight: new (...ranges: Range[]) => unknown }).Highlight;
		const all: Range[] = [];
		let active: Range | null = null;
		for (const item of items) {
			const range = rangeFor(item);
			if (!range) continue;
			all.push(range);
			if (item.id === activeId) active = range;
		}
		if (all.length > 0) registry.set(HIGHLIGHT_ALL, new HighlightCtor(...all));
		else registry.delete(HIGHLIGHT_ALL);
		if (active) registry.set(HIGHLIGHT_ACTIVE, new HighlightCtor(active));
		else registry.delete(HIGHLIGHT_ACTIVE);
		return () => { registry.delete(HIGHLIGHT_ALL); registry.delete(HIGHLIGHT_ACTIVE); };
	}, [items, activeId, rangeFor, transcript]);

	if (items.length === 0) return null;

	return (
		<aside ref={railRef} aria-label="Notes" data-testid="side-thread-rail" className="relative hidden w-80 shrink-0 xl:block">
			{items.map((item) => {
				const thread = item.thread;
				const active = activeId === item.id;
				const draft = item.id === draftThreadId;
				const quote = item.draft?.text ?? thread?.messages.find((message) => message.role === "user" && message.quotes?.length)?.quotes?.[0] ?? thread?.anchor.blockText ?? "";
				const live = active || draft ? state : null;
				const messages = live?.messages ?? thread?.messages ?? [];
				const answering = live?.answering ?? false;
				const streamText = live?.streamText ?? "";
				const error = live?.error;
				const failedQuestion = live?.failedQuestion;
				const threadId = live?.threadId ?? item.id;
				const draftText = live ? draftFor(threadId) : "";
				const top = tops[item.id];
				return (
					<article
						key={item.id}
						ref={(element) => {
							if (element) cardsRef.current.set(item.id, element);
							else cardsRef.current.delete(item.id);
						}}
						data-testid="side-thread-card"
						data-thread-id={item.id}
						className={`absolute inset-x-0 rounded-xl border bg-background/80 p-3 text-sm shadow-sm backdrop-blur transition-colors ${active ? "border-primary/50" : "border-border/80"}`}
						style={{ top: top ?? 0, visibility: placed && top !== undefined ? "visible" : "hidden" }}
					>
						<div className="flex items-center gap-1.5">
							<MessageCircleQuestion aria-hidden="true" className="size-3.5 text-muted-foreground" />
							<span className="flex-1 font-ui text-xs font-medium uppercase tracking-wide text-muted-foreground">Side note</span>
							{active || draft ? (
								<>
									<button type="button" aria-label="Dock side conversation" title="Dock" className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground" onClick={onExpand}><Pin aria-hidden="true" className="size-3.5" /></button>
									<button type="button" aria-label="Close note" title="Close" className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground" onClick={onClose}><X aria-hidden="true" className="size-3.5" /></button>
								</>
							) : (
								<button
									type="button"
									className="rounded-md px-1.5 py-0.5 font-ui text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
									onClick={() => thread && onOpenThread(thread)}
								>Open</button>
							)}
						</div>
						{quote ? <blockquote className="mt-2 line-clamp-2 border-l-2 border-border pl-2 text-xs italic text-muted-foreground">{quote}</blockquote> : null}
						<div className="mt-2 flex max-h-64 flex-col gap-2 overflow-y-auto pr-1">
							{messages.map((message) => message.role === "user" ? (
								<p key={message.id} className="whitespace-pre-wrap text-sm font-medium">{message.text}</p>
							) : (
								<div key={message.id} className="text-sm">
									<MessageResponse>{message.text}</MessageResponse>
									{message.stopped ? <span className="font-ui text-[11px] text-muted-foreground">Stopped</span> : null}
									{message.error ? <span role="alert" className="text-[11px] text-destructive">{message.error}</span> : null}
								</div>
							))}
							{answering ? <div className="text-sm" data-testid="side-thread-card-stream">{streamText ? <MessageResponse>{streamText}</MessageResponse> : <span className="font-ui text-xs text-muted-foreground">Answering…</span>}</div> : null}
							{error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
							{!answering && failedQuestion !== undefined ? (
								<button type="button" className="self-start font-ui text-xs text-muted-foreground hover:text-foreground" onClick={() => void onAsk("", true)}>Retry answer</button>
							) : null}
						</div>
						{active || draft ? (
							<div className="mt-2 flex items-end gap-1.5">
								<Textarea
									aria-label="Ask about this passage"
									data-testid="side-thread-card-input"
									className="min-h-9 resize-none font-prose text-sm"
									rows={1}
									value={draftText}
									placeholder={messages.length ? "Ask a follow-up…" : "Ask about this passage…"}
									onChange={(event) => onDraftChange(threadId, event.target.value, true)}
									onKeyDown={(event) => {
										if (event.nativeEvent.isComposing) return;
										if (event.key === "Enter" && (!event.shiftKey || event.metaKey || event.ctrlKey)) {
											event.preventDefault();
											event.stopPropagation();
											const text = draftText.trim();
											if (text && !answering) void onAsk(text);
										}
									}}
								/>
								<button
									type="button"
									aria-label={answering ? "Stop side answer" : "Send side question"}
									disabled={!answering && !draftText.trim()}
									onClick={answering ? onStop : () => { const text = draftText.trim(); if (text) void onAsk(text); }}
									className={`flex size-9 shrink-0 items-center justify-center rounded-[10px] transition-colors ${answering ? "bg-secondary text-foreground hover:bg-accent" : "bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40"}`}
								>
									{answering ? <Square aria-hidden="true" className="size-4" /> : <CornerDownLeft aria-hidden="true" className="size-5" />}
								</button>
							</div>
						) : null}
					</article>
				);
			})}
		</aside>
	);
}
