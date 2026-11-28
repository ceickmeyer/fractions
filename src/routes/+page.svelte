<script lang="ts">
	import { onMount } from 'svelte';
	import { fly } from 'svelte/transition';
	import FractionPiece from '../lib/FractionPiece.svelte';
	import {
		COLORS,
		LABEL_H,
		MAX_DEN,
		makeShaded,
		parseFraction,
		pieceSize,
		type Piece,
		type Shape
	} from '../lib/fraction';

	const STORE = 'fractions-board-v1';
	const SNAP = 24;
	const TAP_SLOP = 8;

	let pieces = $state<Piece[]>([]);
	let input = $state('');
	let shape = $state<Shape>('bar');
	let showLabels = $state(true);
	let error = $state('');
	let selectedId = $state<number | null>(null);
	let overTrash = $state(false);
	let zoom = $state(1);
	const ZOOMS = [0.5, 0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];
	type Tool = 'move' | 'pen' | 'eraser';
	type Stroke = { id: number; pts: number[] }; // flat [x0, y0, x1, y1, ...] in board units
	let tool = $state<Tool>('move');
	let strokes = $state<Stroke[]>([]);
	// pointerId -> stroke being drawn, or null when that pointer is erasing
	const inking = new Map<number, Stroke | null>();
	// Once an Apple Pencil touches the board, the pencil inks and fingers only move pieces.
	let pencilSeen = $state(false);
	const INK = '#e63946';
	const INK_W = 6;
	const ERASE_R = 18;
	let loaded = false;
	let nextId = 1;
	let colorIdx = 0;
	let spawnStep = 0;

	let board: HTMLDivElement;
	let trash: HTMLDivElement;
	let inputEl: HTMLInputElement;

	type Drag = {
		id: number;
		dx: number;
		dy: number;
		sx: number;
		sy: number;
		moved: boolean;
		slice: number | null;
	};
	const drags = new Map<number, Drag>();
	let draggingIds = $state<number[]>([]);

	const selected = $derived(pieces.find((p) => p.id === selectedId) ?? null);

	onMount(() => {
		try {
			const saved = JSON.parse(localStorage.getItem(STORE) ?? 'null');
			if (saved?.pieces) {
				pieces = saved.pieces;
				shape = saved.shape ?? 'bar';
				showLabels = saved.showLabels ?? true;
				zoom = saved.zoom ?? 1;
				strokes = saved.strokes ?? [];
				nextId = Math.max(0, ...pieces.map((p) => p.id)) + 1;
				colorIdx = pieces.length;
			}
		} catch {}
		loaded = true;
	});

	$effect(() => {
		const data = JSON.stringify({ pieces, shape, showLabels, zoom, strokes });
		if (!loaded) return;
		try {
			localStorage.setItem(STORE, data);
		} catch {}
	});

	function add(e?: Event) {
		e?.preventDefault();
		const r = parseFraction(input);
		if ('error' in r) {
			error = r.error;
			return;
		}
		error = '';
		const shaded = makeShaded(r.num, r.den);
		const proto = { shape, den: r.den, shaded };
		const size = pieceSize(proto);
		const v = view();
		const off = (spawnStep++ % 8) * 28;
		const p: Piece = {
			id: nextId++,
			...proto,
			color: COLORS[colorIdx++ % COLORS.length],
			x: Math.max(v.left + 8, v.cx - size.w / 2 - 100 + off),
			y: Math.max(v.top + 70 / zoom, v.cy - size.h / 2 - 120 + off),
			z: Math.max(0, ...pieces.map((q) => q.z ?? 0)) + 1
		};
		pieces.push(p);
		selectedId = p.id;
		inputEl.blur(); // hide the iPad keyboard so the board is visible
	}

	function quick(f: string) {
		input = f;
		add();
	}

	// z-index instead of reordering the array: moving DOM nodes mid-touch can drop pointer capture
	function bringToFront(id: number) {
		const p = pieces.find((q) => q.id === id);
		const top = Math.max(0, ...pieces.map((q) => q.z ?? 0));
		if (p && (p.z ?? 0) !== top) p.z = top + 1;
	}

	/** Board is scaled around its center; convert between screen and board ("world") units. */
	function view() {
		const r = board.getBoundingClientRect();
		const cx = r.width / 2,
			cy = r.height / 2;
		return {
			r,
			cx,
			cy,
			left: cx - cx / zoom,
			top: cy - cy / zoom,
			right: cx + cx / zoom,
			bottom: cy + cy / zoom
		};
	}
	function toWorld(e: PointerEvent) {
		const { r, cx, cy } = view();
		return { x: cx + (e.clientX - r.left - cx) / zoom, y: cy + (e.clientY - r.top - cy) / zoom };
	}

	function setZoom(dir: number) {
		const i = ZOOMS.findIndex((z) => z >= zoom - 1e-6);
		zoom = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? ZOOMS.length - 1 : i) + dir))];
	}

	function onPieceDown(e: PointerEvent, piece: Piece) {
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		e.preventDefault();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		const sliceAttr = (e.target as Element).getAttribute?.('data-slice');
		const w = toWorld(e);
		drags.set(e.pointerId, {
			id: piece.id,
			dx: w.x - piece.x,
			dy: w.y - piece.y,
			sx: e.clientX,
			sy: e.clientY,
			moved: false,
			slice: sliceAttr == null ? null : +sliceAttr
		});
		selectedId = piece.id;
		bringToFront(piece.id);
	}

	function onMove(e: PointerEvent) {
		const d = drags.get(e.pointerId);
		if (!d) return;
		if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < TAP_SLOP) return;
		if (!d.moved) {
			d.moved = true;
			draggingIds = [...draggingIds, d.id];
		}
		const p = pieces.find((q) => q.id === d.id);
		if (!p) return;
		const w = toWorld(e);
		p.x = w.x - d.dx;
		p.y = w.y - d.dy;
		overTrash = hitTrash(e);
	}

	function onUp(e: PointerEvent) {
		const d = drags.get(e.pointerId);
		if (!d) return;
		drags.delete(e.pointerId);
		draggingIds = draggingIds.filter((id) => id !== d.id);
		const p = pieces.find((q) => q.id === d.id);
		if (!p) return;

		if (!d.moved) {
			if (d.slice != null && e.type === 'pointerup') p.shaded[d.slice] = !p.shaded[d.slice];
			return;
		}
		if (hitTrash(e)) {
			remove(p.id);
		} else {
			snap(p);
			clamp(p);
		}
		overTrash = false;
	}

	function hitTrash(e: PointerEvent) {
		const r = trash?.getBoundingClientRect();
		if (!r) return false;
		const pad = 20;
		return (
			e.clientX > r.left - pad &&
			e.clientX < r.right + pad &&
			e.clientY > r.top - pad &&
			e.clientY < r.bottom + pad
		);
	}

	/** Line pieces up with each other: align edges, stack under, or butt end-to-end. */
	function snap(p: Piece) {
		const me = pieceSize(p);
		const below = showLabels ? LABEL_H : 6;
		let bestX: number | null = null,
			bestY: number | null = null;
		let dX = SNAP,
			dY = SNAP;
		for (const o of pieces) {
			if (o.id === p.id) continue;
			const os = pieceSize(o);
			// only consider pieces that are nearby
			if (
				p.x > o.x + os.w + 80 ||
				p.x + me.w < o.x - 80 ||
				p.y > o.y + os.h + below + 80 ||
				p.y + me.h + below < o.y - 80
			)
				continue;
			for (const cx of [o.x, o.x + os.w, o.x - me.w, o.x + os.w - me.w]) {
				const dist = Math.abs(p.x - cx);
				if (dist < dX) [dX, bestX] = [dist, cx];
			}
			for (const cy of [o.y, o.y + os.h + below, o.y - me.h - below, o.y + os.h - me.h]) {
				const dist = Math.abs(p.y - cy);
				if (dist < dY) [dY, bestY] = [dist, cy];
			}
		}
		if (bestX != null) p.x = bestX;
		if (bestY != null) p.y = bestY;
	}

	function clamp(p: Piece) {
		const v = view();
		const s = pieceSize(p);
		const m = 60 / zoom;
		p.x = Math.min(Math.max(p.x, v.left - s.w + m), v.right - m);
		p.y = Math.min(Math.max(p.y, v.top), v.bottom - m);
	}

	function remove(id: number) {
		pieces = pieces.filter((p) => p.id !== id);
		if (selectedId === id) selectedId = null;
	}

	function duplicate(p: Piece) {
		const c: Piece = {
			...p,
			shaded: [...p.shaded],
			id: nextId++,
			x: p.x + 30,
			y: p.y + 30,
			z: Math.max(0, ...pieces.map((q) => q.z ?? 0)) + 1
		};
		pieces.push(c);
		selectedId = c.id;
	}

	function flip(p: Piece) {
		p.shape = p.shape === 'bar' ? 'circle' : 'bar';
	}

	/** Cut every slice in half: 1/2 -> 2/4 */
	function cut(p: Piece) {
		if (p.den * 2 > MAX_DEN) return;
		p.shaded = p.shaded.flatMap((s) => [s, s]);
		p.den *= 2;
	}

	/** Smallest factor f where every group of f neighboring slices matches: 2/4 -> 1/2 */
	function joinFactor(p: Piece) {
		for (let f = 2; f <= p.den; f++) {
			if (p.den % f) continue;
			let ok = true;
			for (let i = 0; i < p.shaded.length && ok; i += f)
				for (let j = 1; j < f; j++) if (p.shaded[i + j] !== p.shaded[i]) ok = false;
			if (ok) return f;
		}
		return null;
	}
	function join(p: Piece) {
		const f = joinFactor(p);
		if (!f) return;
		p.shaded = p.shaded.filter((_, i) => i % f === 0);
		p.den /= f;
	}

	function fillAll(p: Piece) {
		const on = !p.shaded.every(Boolean);
		p.shaded = p.shaded.map(() => on);
	}

	function clearBoard() {
		if ((pieces.length || strokes.length) && confirm('Clear everything?')) {
			pieces = [];
			strokes = [];
			selectedId = null;
			spawnStep = 0;
		}
	}

	function onBoardDown(e: PointerEvent) {
		if (e.target === board) selectedId = null;
	}

	function setTool(t: Tool) {
		tool = t;
		if (t !== 'move') selectedId = null;
	}

	// Capture-phase handler on the board: decides whether this pointer inks or falls
	// through to the normal piece drag. Pencil always inks (eraser if that tool is on);
	// fingers/mouse ink only when a drawing tool is picked and no pencil has been used.
	function onInkDown(e: PointerEvent) {
		if ((e.target as Element).closest?.('.palette, .tools, button')) return;
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		if (e.pointerType === 'pen') pencilSeen = true;
		const inks = e.pointerType === 'pen' || (tool !== 'move' && !(e.pointerType === 'touch' && pencilSeen));
		if (!inks) return;
		e.preventDefault();
		e.stopPropagation();
		board.setPointerCapture(e.pointerId);
		const w = toWorld(e);
		if (tool === 'eraser') {
			erase(w.x, w.y);
			inking.set(e.pointerId, null);
			return;
		}
		strokes.push({ id: nextId++, pts: [w.x, w.y, w.x + 0.1, w.y] });
		inking.set(e.pointerId, strokes[strokes.length - 1]); // keep the reactive proxy
	}
	function onInkMove(e: PointerEvent) {
		if (!inking.has(e.pointerId)) return;
		const st = inking.get(e.pointerId);
		const w = toWorld(e);
		if (!st) return erase(w.x, w.y);
		const n = st.pts.length;
		if (Math.hypot(w.x - st.pts[n - 2], w.y - st.pts[n - 1]) < 2 / zoom) return;
		st.pts.push(w.x, w.y);
	}
	function onInkUp(e: PointerEvent) {
		inking.delete(e.pointerId);
	}
	function erase(x: number, y: number) {
		const r = ERASE_R / zoom;
		const hit = (st: Stroke) => {
			for (let i = 0; i < st.pts.length; i += 2)
				if (Math.hypot(st.pts[i] - x, st.pts[i + 1] - y) < r) return true;
			return false;
		};
		if (strokes.some(hit)) strokes = strokes.filter((st) => !hit(st));
	}
	function inkPath(pts: number[]) {
		let d = `M${pts[0]} ${pts[1]}`;
		// smooth with quadratic curves through midpoints
		for (let i = 2; i < pts.length - 2; i += 2) {
			const mx = (pts[i] + pts[i + 2]) / 2,
				my = (pts[i + 1] + pts[i + 3]) / 2;
			d += ` Q${pts[i]} ${pts[i + 1]} ${mx} ${my}`;
		}
		return d + ` L${pts[pts.length - 2]} ${pts[pts.length - 1]}`;
	}
</script>

<svelte:window
	onpointermove={(e) => (inking.has(e.pointerId) ? onInkMove(e) : onMove(e))}
	onpointerup={(e) => (inking.has(e.pointerId) ? onInkUp(e) : onUp(e))}
	onpointercancel={(e) => (inking.has(e.pointerId) ? onInkUp(e) : onUp(e))}
/>

<div class="app">
	<header>
		<form class="entry" onsubmit={add}>
			<input
				bind:this={inputEl}
				bind:value={input}
				oninput={() => (error = '')}
				placeholder="3/5"
				autocomplete="off"
				autocapitalize="off"
				spellcheck="false"
				enterkeyhint="go"
				aria-label="Fraction"
			/>
			<div class="seg" role="radiogroup" aria-label="Shape">
				<button
					type="button"
					role="radio"
					aria-checked={shape === 'bar'}
					class:active={shape === 'bar'}
					onclick={() => (shape = 'bar')}
					aria-label="Bar"
				>
					<svg viewBox="0 0 40 20" width="40" height="20">
						<rect x="1" y="3" width="38" height="14" rx="2" />
						<line x1="13.7" y1="3" x2="13.7" y2="17" />
						<line x1="26.3" y1="3" x2="26.3" y2="17" />
					</svg>
				</button>
				<button
					type="button"
					role="radio"
					aria-checked={shape === 'circle'}
					class:active={shape === 'circle'}
					onclick={() => (shape = 'circle')}
					aria-label="Circle"
				>
					<svg viewBox="0 0 24 24" width="24" height="24">
						<circle cx="12" cy="12" r="10" />
						<line x1="12" y1="2" x2="12" y2="12" />
						<line x1="12" y1="12" x2="20.7" y2="17" />
						<line x1="12" y1="12" x2="3.3" y2="17" />
					</svg>
				</button>
			</div>
			<button class="add" type="submit">Make it!</button>
		</form>

		<div class="quick">
			{#each ['1/2', '1/3', '1/4', '2/3', '3/4', '1/6', '1/8', '5/4'] as f}
				<button type="button" onclick={() => quick(f)}>{f}</button>
			{/each}
		</div>

		<div class="right">
			<div class="zoom" role="group" aria-label="Zoom">
				<button type="button" onclick={() => setZoom(-1)} disabled={zoom <= ZOOMS[0]} aria-label="Zoom out">−</button>
				<button type="button" class="pct" onclick={() => (zoom = 1)} aria-label="Reset zoom">{Math.round(zoom * 100)}%</button>
				<button type="button" onclick={() => setZoom(1)} disabled={zoom >= ZOOMS[ZOOMS.length - 1]} aria-label="Zoom in">+</button>
			</div>
			<button
				type="button"
				class="toggle"
				class:active={showLabels}
				onclick={() => (showLabels = !showLabels)}
			>
				Labels
			</button>
			<button type="button" class="ghost" onclick={clearBoard}>Clear</button>
		</div>
		{#if error}<div class="error">{error}</div>{/if}
	</header>

	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="board" bind:this={board} onpointerdown={onBoardDown} onpointerdowncapture={onInkDown}>
		{#if pieces.length === 0}
			<div class="empty">
				<div>
					Type a fraction like <b>3/5</b> and tap <b>Make it!</b><br />
					Drag pieces around · tap a slice to color it in · drag to the 🗑️ to remove
				</div>
			</div>
		{/if}

		<div class="world" style:transform="scale({zoom})">
		{#each pieces as piece (piece.id)}
			<FractionPiece
				{piece}
				selected={piece.id === selectedId}
				dragging={draggingIds.includes(piece.id)}
				showLabel={showLabels}
				onpointerdown={(e) => onPieceDown(e, piece)}
			/>
		{/each}
			<svg class="ink" aria-hidden="true">
				{#each strokes as st (st.id)}
					<path d={inkPath(st.pts)} stroke={INK} stroke-width={INK_W} />
				{/each}
			</svg>
		</div>

		{#if tool !== 'move' && !pencilSeen}
			<!-- covers the pieces so mouse/finger ink instead of dragging; input handled by onInkDown -->
			<div class="inklayer" class:eraser={tool === 'eraser'}></div>
		{/if}

		<div class="palette" role="radiogroup" aria-label="Tool">
			<button role="radio" aria-checked={tool === 'move'} class:active={tool === 'move'} onclick={() => setTool('move')} aria-label="Move">✋</button>
			<button role="radio" aria-checked={tool === 'pen'} class:active={tool === 'pen'} onclick={() => setTool('pen')} aria-label="Pen">
				<svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 20l1-5L16 4l4 4L9 19z" fill="#fff" stroke="#2b2d42" stroke-width="2" stroke-linejoin="round"/><path d="M4 20l1-5 4 4z" fill={INK} stroke="#2b2d42" stroke-width="2" stroke-linejoin="round"/></svg>
			</button>
			<button role="radio" aria-checked={tool === 'eraser'} class:active={tool === 'eraser'} onclick={() => setTool('eraser')} aria-label="Eraser">
				<svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 15l9-9 7 7-6 6H8z" fill="#ffb3c1" stroke="#2b2d42" stroke-width="2" stroke-linejoin="round"/><path d="M3 15l5 4h5" fill="none" stroke="#2b2d42" stroke-width="2"/><line x1="7.5" y1="10.5" x2="14.5" y2="17.5" stroke="#2b2d42" stroke-width="2"/></svg>
			</button>
			{#if strokes.length}
				<button class="wipe" onclick={() => (strokes = [])} aria-label="Erase all drawing">Wipe</button>
			{/if}
		</div>

		{#if selected}
			<div class="tools" transition:fly={{ y: 40, duration: 160 }}>
				<button onclick={() => cut(selected)} disabled={selected.den * 2 > MAX_DEN}>✂️ Cut</button>
				<button onclick={() => join(selected)} disabled={!joinFactor(selected)}>🧩 Join</button>
				<button onclick={() => flip(selected)}>{selected.shape === 'bar' ? '⚪ Circle' : '▬ Bar'}</button>
				<button onclick={() => fillAll(selected)}>🎨 Fill</button>
				<button onclick={() => duplicate(selected)}>⧉ Copy</button>
				<button onclick={() => remove(selected.id)} aria-label="Delete">🗑️</button>
			</div>
		{/if}

		<div class="trash" class:hot={overTrash} class:show={draggingIds.length > 0} bind:this={trash}>
			🗑️
		</div>
	</div>
</div>

<style>
	:global(html, body) {
		margin: 0;
		height: 100%;
		overflow: hidden;
		overscroll-behavior: none;
		background: #fff8ec;
		font-family:
			ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
		color: #2b2d42;
		-webkit-tap-highlight-color: transparent;
	}
	:global(button) {
		font: inherit;
		color: inherit;
		touch-action: manipulation;
		cursor: pointer;
	}
	.app {
		height: 100dvh;
		display: flex;
		flex-direction: column;
	}
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 12px;
		padding: calc(12px + env(safe-area-inset-top)) 16px 12px;
		background: #fff;
		border-bottom: 3px solid #2b2d42;
		position: relative;
		z-index: 10;
	}
	.entry {
		display: flex;
		gap: 10px;
		align-items: center;
	}
	input {
		width: 96px;
		font-size: 30px;
		font-weight: 800;
		text-align: center;
		padding: 8px 12px;
		border: 3px solid #2b2d42;
		border-radius: 14px;
		background: #fff8ec;
		color: inherit;
		outline: none;
	}
	input:focus {
		box-shadow: 0 0 0 4px #ffb70355;
	}
	.seg {
		display: flex;
		border: 3px solid #2b2d42;
		border-radius: 14px;
		overflow: hidden;
	}
	.seg button {
		border: 0;
		background: #fff;
		padding: 10px 12px;
		display: grid;
		place-items: center;
		min-height: 52px;
	}
	.seg button + button {
		border-left: 3px solid #2b2d42;
	}
	.seg button.active {
		background: #4cc9f0;
	}
	.seg svg {
		fill: #fff;
		stroke: #2b2d42;
		stroke-width: 2;
	}
	.add {
		font-size: 22px;
		font-weight: 800;
		padding: 0 14px;
		min-height: 58px;
		border: 3px solid #2b2d42;
		border-radius: 14px;
		background: #ffb703;
		box-shadow: 0 4px 0 #2b2d42;
	}
	.add:active {
		transform: translateY(3px);
		box-shadow: 0 1px 0 #2b2d42;
	}
	.quick {
		display: flex;
		gap: 4px;
		flex-wrap: wrap;
	}
	.quick button {
		font-size: 18px;
		font-weight: 700;
		min-width: 46px;
		padding: 0 4px;
		min-height: 44px;
		border: 2px solid #2b2d42;
		border-radius: 12px;
		background: #fff8ec;
	}
	.world {
		position: absolute;
		inset: 0;
		transform-origin: center center;
		pointer-events: none;
		transition: transform 0.18s ease;
	}
	.ink {
		position: absolute;
		left: 0;
		top: 0;
		width: 100%;
		height: 100%;
		overflow: visible;
		pointer-events: none;
		z-index: 99998;
		fill: none;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.inklayer {
		position: absolute;
		inset: 0;
		z-index: 99990;
		touch-action: none;
		cursor: crosshair;
	}
	.inklayer.eraser {
		cursor: cell;
	}
	.palette {
		position: absolute;
		left: 12px;
		top: 50%;
		transform: translateY(-50%);
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 5px;
		background: #2b2d42;
		border-radius: 16px;
		z-index: 100000;
		box-shadow: 0 6px 16px rgb(0 0 0 / 0.2);
	}
	.palette button {
		width: 52px;
		height: 52px;
		border: 0;
		border-radius: 12px;
		background: #fff;
		font-size: 24px;
		display: grid;
		place-items: center;
	}
	.palette button.active {
		background: #ffb703;
	}
	.palette .wipe {
		font-size: 13px;
		font-weight: 800;
		height: 40px;
		background: #ffd6d9;
	}
	.world > :global(.piece) {
		pointer-events: auto;
	}
	.zoom {
		display: flex;
		border: 2px solid #2b2d42;
		border-radius: 12px;
		overflow: hidden;
		background: #fff;
	}
	.zoom button {
		border: 0;
		background: none;
		min-width: 44px;
		min-height: 40px;
		font-size: 24px;
		font-weight: 800;
		line-height: 1;
	}
	.zoom button:disabled {
		opacity: 0.3;
	}
	.zoom .pct {
		font-size: 15px;
		min-width: 52px;
		border-left: 2px solid #2b2d42;
		border-right: 2px solid #2b2d42;
	}
	.right {
		margin-left: auto;
		display: flex;
		gap: 8px;
	}
	.toggle,
	.ghost {
		font-size: 16px;
		font-weight: 700;
		min-height: 44px;
		padding: 0 14px;
		border: 2px solid #2b2d42;
		border-radius: 12px;
		background: #fff;
	}
	.toggle.active {
		background: #80ed99;
	}
	.error {
		position: absolute;
		left: 16px;
		top: 100%;
		margin-top: 8px;
		background: #ff6b6b;
		color: #fff;
		font-weight: 700;
		padding: 8px 14px;
		border-radius: 10px;
		border: 2px solid #2b2d42;
	}
	.board {
		position: relative;
		flex: 1;
		overflow: hidden;
		touch-action: none;
		background-image: radial-gradient(#2b2d4222 1.5px, transparent 1.5px);
		background-size: 28px 28px;
	}
	.empty {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		text-align: center;
		font-size: 22px;
		line-height: 1.8;
		opacity: 0.55;
		pointer-events: none;
		padding: 20px;
	}
	.tools {
		position: absolute;
		left: 0;
		right: 0;
		bottom: calc(20px + env(safe-area-inset-bottom));
		margin: 0 auto;
		width: fit-content;
		display: flex;
		gap: 4px;
		padding: 5px;
		background: #2b2d42;
		border-radius: 14px;
		z-index: 100000;
		box-shadow: 0 6px 16px rgb(0 0 0 / 0.2);
	}
	.tools button {
		border: 0;
		background: #fff;
		border-radius: 10px;
		font-size: 16px;
		font-weight: 700;
		min-height: 44px;
		padding: 0 12px;
		white-space: nowrap;
	}
	.tools button:disabled {
		opacity: 0.35;
	}
	.trash {
		position: absolute;
		right: 20px;
		bottom: calc(20px + env(safe-area-inset-bottom));
		width: 84px;
		height: 84px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		font-size: 38px;
		background: #fff;
		border: 3px dashed #2b2d42;
		opacity: 0;
		transform: scale(0.7);
		transition: all 0.15s;
		pointer-events: none;
		z-index: 99999;
	}
	.trash.show {
		opacity: 0.85;
		transform: scale(1);
	}
	.trash.hot {
		background: #ff6b6b;
		transform: scale(1.25);
		opacity: 1;
	}
</style>
