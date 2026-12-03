"use client";

import { useEffect, useState } from "react";
import { CheckIcon, CopyIcon, MaximizeIcon } from "lucide-react";
import { parseFigureSvg } from "@/lib/figure-svg";
import { useSessionMermaid } from "@/components/session-overlay";

/**
 * THE FIGURE FENCE (Vibe Learning port, 2026-12-03).
 *
 * The teacher writes one explanatory SVG inline:
 *
 *     ```figure
 *     <svg viewBox="0 0 720 320">…</svg>
 *     ```
 *
 * Rendered INLINE (not through `<img>`) so the app's theme variables reach the
 * strokes; the markup itself is rebuilt by lib/figure-svg (static subset only).
 * While the fence is still streaming we show a quiet placeholder, exactly like
 * the mermaid block. A malformed figure falls back to its readable source —
 * never a blank gap or a broken transcript.
 */

async function copySource(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		/* fall through to the legacy path */
	}
	try {
		const area = document.createElement("textarea");
		area.value = text;
		area.setAttribute("readonly", "");
		area.style.position = "fixed";
		area.style.opacity = "0";
		document.body.appendChild(area);
		area.select();
		const ok = document.execCommand("copy");
		area.remove();
		return ok;
	} catch {
		return false;
	}
}

export function FigureInline({ source, incomplete }: { source: string; incomplete: boolean }) {
	const overlay = useSessionMermaid();
	const [figure, setFigure] = useState<{ html: string; width: number } | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		if (incomplete) return;
		try {
			const parsed = parseFigureSvg(source);
			if (!parsed.element.getAttribute("aria-label")) parsed.element.setAttribute("aria-label", "Figure");
			// String form, not a DOM append: Streamdown re-renders this host and
			// would otherwise drop externally appended children.
			setFigure({ html: parsed.element.outerHTML, width: parsed.width });
			setFailure(null);
		} catch (error) {
			setFigure(null);
			setFailure(error instanceof Error ? error.message : String(error));
		}
	}, [source, incomplete]);

	if (incomplete) {
		return (
			<div data-testid="md-figure" className="my-4 flex justify-center p-4" aria-busy="true">
				<span className="inline-block size-4 animate-spin rounded-full border border-current border-b-2 text-muted-foreground" />
			</div>
		);
	}

	if (failure !== null) {
		return (
			<div data-testid="md-figure" className="my-4 space-y-2">
				<p role="status" className="text-xs text-muted-foreground">Figure could not be drawn ({failure}). Its source follows.</p>
				<pre className="overflow-x-auto rounded-lg bg-muted/50 p-3 text-xs"><code>{source}</code></pre>
			</div>
		);
	}

	return (
		<div data-testid="md-figure" className="group/md relative my-6">
			{figure === null
				? <div className="my-4 flex justify-center p-4" aria-busy="true"><span className="inline-block size-4 animate-spin rounded-full border border-current border-b-2 text-muted-foreground" /></div>
				: <div className="mx-auto flex w-full justify-center" style={{ maxWidth: figure.width }} dangerouslySetInnerHTML={{ __html: figure.html }} />}
			<div className="absolute top-0 right-0 flex items-start gap-0.5">
				<button
					type="button"
					aria-label={copied ? "Figure source copied" : "Copy figure source"}
					data-testid="md-figure-copy"
					className="flex size-6 items-center justify-center rounded-md text-muted-foreground/70 opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/md:opacity-100"
					onClick={() => {
						void copySource(source).then((ok) => {
							if (!ok) return;
							setCopied(true);
							window.setTimeout(() => setCopied(false), 1500);
						});
					}}
				>
					{copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
				</button>
				{overlay && figure ? (
					<button
						type="button"
						aria-label="Open figure fullscreen"
						title="Open fullscreen"
						data-testid="md-figure-expand"
						className="flex size-6 items-center justify-center rounded-md text-muted-foreground/70 opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/md:opacity-100"
						onClick={() => overlay.openFigure(figure.html, false, true)}
					>
						<MaximizeIcon className="size-3.5" />
					</button>
				) : null}
			</div>
		</div>
	);
}
