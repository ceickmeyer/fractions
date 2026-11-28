export type Shape = 'bar' | 'circle';

export interface Piece {
	id: number;
	shape: Shape;
	den: number;
	/** one entry per slice across all wholes; true = shaded */
	shaded: boolean[];
	x: number;
	y: number;
	color: string;
	z?: number;
}

export const MAX_DEN = 24;
export const MAX_WHOLES = 4;

export const COLORS = ['#ff6b6b', '#ffb703', '#4cc9f0', '#80ed99', '#b388eb', '#ff8fab', '#f4a261'];

export const BAR_W = 360;
export const BAR_H = 64;
export const RADIUS = 90;
export const GAP = 14;
export const LABEL_H = 56;

export type Parsed = { num: number; den: number } | { error: string };

/** Accepts "3/5", "7/4", "1 1/2", "1+1/2", "2" */
export function parseFraction(raw: string): Parsed {
	const s = raw.trim().replace(/\s*\+\s*/, ' ').replace(/\s+/g, ' ');
	if (!s) return { error: 'Type a fraction like 3/5' };

	let m = s.match(/^(\d+) (\d+)\s*\/\s*(\d+)$/);
	let whole = 0,
		num: number,
		den: number;
	if (m) {
		whole = +m[1];
		num = +m[2];
		den = +m[3];
	} else if ((m = s.match(/^(\d+)\s*\/\s*(\d+)$/))) {
		num = +m[1];
		den = +m[2];
	} else if ((m = s.match(/^(\d+)$/))) {
		num = +m[1];
		den = 1;
	} else {
		return { error: 'Try something like 3/5 or 1 1/2' };
	}

	if (den === 0) return { error: "Can't split into 0 pieces!" };
	if (den > MAX_DEN) return { error: `Bottom number can be up to ${MAX_DEN}` };
	num += whole * den;
	if (num > den * MAX_WHOLES) return { error: `Up to ${MAX_WHOLES} wholes, please` };
	return { num, den };
}

export function wholesFor(p: Pick<Piece, 'shaded' | 'den'>) {
	return p.shaded.length / p.den;
}

export function makeShaded(num: number, den: number): boolean[] {
	const wholes = Math.max(1, Math.ceil(num / den));
	return Array.from({ length: wholes * den }, (_, i) => i < num);
}

export function pieceSize(p: Pick<Piece, 'shape' | 'shaded' | 'den'>) {
	const w = wholesFor(p);
	if (p.shape === 'bar') return { w: BAR_W, h: w * BAR_H + (w - 1) * GAP };
	return { w: w * RADIUS * 2 + (w - 1) * GAP, h: RADIUS * 2 };
}

function gcd(a: number, b: number): number {
	return b ? gcd(b, a % b) : a;
}

export function labelFor(num: number, den: number) {
	const g = gcd(num, den) || 1;
	return {
		num,
		den,
		simple: g > 1 && num > 0 ? { num: num / g, den: den / g } : null,
		mixed: num > den && num % den !== 0 ? { whole: Math.floor(num / den), num: num % den } : null
	};
}

export function slicePath(i: number, den: number, r: number) {
	if (den === 1) return null; // full circle drawn as <circle>
	const a0 = (i / den) * Math.PI * 2 - Math.PI / 2;
	const a1 = ((i + 1) / den) * Math.PI * 2 - Math.PI / 2;
	const large = a1 - a0 > Math.PI ? 1 : 0;
	const p = (a: number) => `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
	return `M0 0 L${p(a0)} A${r} ${r} 0 ${large} 1 ${p(a1)} Z`;
}
