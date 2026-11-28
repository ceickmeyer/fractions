<script lang="ts">
	import {
		BAR_H,
		BAR_W,
		GAP,
		LABEL_H,
		RADIUS,
		labelFor,
		pieceSize,
		slicePath,
		type Piece
	} from './fraction';

	let {
		piece,
		selected,
		showLabel,
		dragging,
		onpointerdown
	}: {
		piece: Piece;
		selected: boolean;
		showLabel: boolean;
		dragging: boolean;
		onpointerdown: (e: PointerEvent) => void;
	} = $props();

	const size = $derived(pieceSize(piece));
	const wholes = $derived(piece.shaded.length / piece.den);
	const count = $derived(piece.shaded.filter(Boolean).length);
	const label = $derived(labelFor(count, piece.den));
	const PAD = 4;
</script>

<div
	class="piece"
	class:selected
	class:dragging
	style:left="{piece.x}px"
	style:top="{piece.y}px"
	style:--c={piece.color}
	style:z-index={piece.z ?? 0}
	{onpointerdown}
	role="button"
	tabindex="-1"
>
	<svg
		width={size.w + PAD * 2}
		height={size.h + PAD * 2}
		viewBox="{-PAD} {-PAD} {size.w + PAD * 2} {size.h + PAD * 2}"
	>
		{#each { length: wholes } as _, w}
			{#if piece.shape === 'bar'}
				{@const y = w * (BAR_H + GAP)}
				{@const sw = BAR_W / piece.den}
				{#each { length: piece.den } as _, i}
					{@const idx = w * piece.den + i}
					<rect
						data-slice={idx}
						x={i * sw}
						{y}
						width={sw}
						height={BAR_H}
						class:on={piece.shaded[idx]}
					/>
				{/each}
				<rect class="outline" x="0" {y} width={BAR_W} height={BAR_H} rx="3" />
			{:else}
				<g transform="translate({w * (RADIUS * 2 + GAP) + RADIUS} {RADIUS})">
					{#each { length: piece.den } as _, i}
						{@const idx = w * piece.den + i}
						{@const d = slicePath(i, piece.den, RADIUS)}
						{#if d}
							<path data-slice={idx} {d} class:on={piece.shaded[idx]} />
						{:else}
							<circle data-slice={idx} r={RADIUS} class:on={piece.shaded[idx]} />
						{/if}
					{/each}
					<circle class="outline" r={RADIUS} />
				</g>
			{/if}
		{/each}
	</svg>

	{#if showLabel}
		<div class="label" style:height="{LABEL_H}px">
			<span class="frac"><span>{label.num}</span><span>{label.den}</span></span>
			{#if label.mixed}
				<span class="eq">=</span>
				<span class="whole">{label.mixed.whole}</span>
				<span class="frac"><span>{label.mixed.num}</span><span>{piece.den}</span></span>
			{/if}
			{#if label.simple && label.simple.den !== piece.den}
				<span class="eq">=</span>
				{#if label.simple.den === 1}
					<span class="whole">{label.simple.num}</span>
				{:else}
					<span class="frac"><span>{label.simple.num}</span><span>{label.simple.den}</span></span>
				{/if}
			{/if}
		</div>
	{/if}
</div>

<style>
	.piece {
		position: absolute;
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		display: flex;
		flex-direction: column;
		align-items: center;
		cursor: grab;
		transition:
			transform 0.12s ease,
			filter 0.12s ease;
	}
	.piece.dragging {
		transform: scale(1.04);
		filter: drop-shadow(0 10px 14px rgb(0 0 0 / 0.18));
		cursor: grabbing;
	}
	/* mild tinted halo behind the selected piece */
	.piece::before {
		content: '';
		position: absolute;
		inset: -12px;
		border-radius: 20px;
		background: color-mix(in srgb, var(--c) 22%, transparent);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--c) 45%, transparent);
		opacity: 0;
		transition: opacity 0.15s;
		pointer-events: none;
		z-index: -1;
	}
	.piece.selected::before {
		opacity: 1;
	}
	svg {
		display: block;
		overflow: visible;
	}
	rect,
	path,
	circle {
		fill: #fff;
		stroke: #2b2d42;
		stroke-width: 2.5;
		stroke-linejoin: round;
		transition: fill 0.15s;
	}
	.on {
		fill: var(--c);
	}
	.outline {
		fill: none;
		stroke-width: 4;
		pointer-events: none;
	}
	.label {
		display: flex;
		align-items: center;
		gap: 10px;
		font-weight: 800;
		color: #2b2d42;
		font-size: 22px;
		pointer-events: none;
	}
	.frac {
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		line-height: 1.05;
	}
	.frac span:first-child {
		border-bottom: 3px solid currentColor;
		padding: 0 4px;
	}
	.whole {
		font-size: 30px;
		margin-right: -6px;
	}
	.eq {
		opacity: 0.45;
	}
</style>
