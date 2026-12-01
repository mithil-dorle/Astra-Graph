/**
 * 2D and 3D physics simulation engine.
 * Supports pairwise and Barnes-Hut quadtree/octree repulsion, spring edges,
 * tag cluster cohesion, and 6 geometric layout modes.
 */
import { LumenGraphSettings, GraphData, GraphNode } from '../types';
import { hashString } from './themes';

/** Seeds initial Z-depth coordinates when transitioning from planar 2D into 3D orbital mode. */
export function disperseNodesZ(nodes: GraphNode[]): void {
	for (const node of nodes) {
		if (Math.abs(node.z) < 0.01 && !node.pinned) {
			const h = hashString(node.id);
			const clusterShift = node.primaryTag
				? ((hashString(node.primaryTag) % 180) - 90)
				: 0;
			node.z = clusterShift + (((h % 200) - 100) * 0.9);
			node.vz += (((h >>> 4) % 40) - 20) * 0.12;
		}
	}
}

interface TargetVec {
	x: number;
	y: number;
	z: number;
}

function computeStructuredTargets(
	nodes: GraphNode[],
	layout: LumenGraphSettings['layoutMode'],
	is3d: boolean,
): Map<string, TargetVec> | null {
	const n = nodes.length;
	if (n === 0) return null;

	const targets = new Map<string, TargetVec>();

	if (layout === 'helix') {
		const ordered = [...nodes].sort((a, b) => {
			if (a.ctime !== b.ctime) return a.ctime - b.ctime;
			return a.id.localeCompare(b.id);
		});
		const helixR = Math.min(165, Math.max(82, 65 + n * 1.4));
		const spanLen = Math.min(540, Math.max(240, n * 20));

		ordered.forEach((node, idx) => {
			const t = n > 1 ? idx / (n - 1) - 0.5 : 0;
			const strand = idx % 2 === 0 ? 0 : Math.PI;
			const angle = t * Math.PI * 4.5 + strand;
			if (is3d) {
				targets.set(node.id, {
					x: Math.cos(angle) * helixR,
					y: t * spanLen,
					z: Math.sin(angle) * helixR,
				});
			} else {
				targets.set(node.id, {
					x: t * spanLen,
					y: Math.sin(angle) * helixR * 0.72,
					z: 0,
				});
			}
		});
		return targets;
	}

	if (layout === 'sphere') {
		const ordered = [...nodes].sort((a, b) => {
			const ta = a.primaryTag ?? '~~~';
			const tb = b.primaryTag ?? '~~~';
			if (ta !== tb) return ta.localeCompare(tb);
			return b.degree - a.degree;
		});
		const sphereR = Math.max(135, Math.min(310, 90 + Math.sqrt(n) * 26));
		const goldenAngle = Math.PI * (3 - Math.sqrt(5));

		ordered.forEach((node, idx) => {
			const theta = goldenAngle * idx;
			if (is3d) {
				const yNorm = 1 - (2 * (idx + 0.5)) / n;
				const rRing = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
				targets.set(node.id, {
					x: Math.cos(theta) * rRing * sphereR,
					y: yNorm * sphereR,
					z: Math.sin(theta) * rRing * sphereR,
				});
			} else {
				const r = sphereR * 0.92 * Math.sqrt((idx + 0.5) / n);
				targets.set(node.id, {
					x: Math.cos(theta) * r,
					y: Math.sin(theta) * r,
					z: 0,
				});
			}
		});
		return targets;
	}

	if (layout === 'solar') {
		const groups = new Map<string, GraphNode[]>();
		for (const node of nodes) {
			const key = node.primaryTag ?? (node.folder || 'core');
			let arr = groups.get(key);
			if (!arr) {
				arr = [];
				groups.set(key, arr);
			}
			arr.push(node);
		}

		const groupEntries = Array.from(groups.entries()).sort(
			(a, b) => b[1].length - a[1].length,
		);
		const numSystems = groupEntries.length;
		const goldenAngle = Math.PI * (3 - Math.sqrt(5));

		groupEntries.forEach(([key, members], sysIdx) => {
			members.sort((a, b) => b.degree - a.degree);
			const star = members[0];
			if (!star) return;

			let sx = 0;
			let sy = 0;
			let sz = 0;
			if (numSystems > 1 && sysIdx > 0) {
				const sysAngle = sysIdx * goldenAngle;
				const sysDist = 140 + Math.sqrt(sysIdx) * 115;
				sx = Math.cos(sysAngle) * sysDist;
				sy = Math.sin(sysAngle) * sysDist;
				sz = is3d ? ((hashString(key) % 140) - 70) : 0;
			}

			targets.set(star.id, { x: sx, y: sy, z: sz });

			const tilt = ((hashString(key) % 100) / 100 - 0.5) * 0.7;
			const cosT = Math.cos(tilt);
			const sinT = Math.sin(tilt);

			for (let pIdx = 1; pIdx < members.length; pIdx++) {
				const planet = members[pIdx];
				if (!planet) continue;
				const ringIdx = pIdx - 1;
				const orbitR = 54 + (ringIdx % 5) * 26 + Math.floor(ringIdx / 5) * 32;
				const angle = (ringIdx * 2.39996) + (hashString(planet.id) % 628) / 100;
				const px = Math.cos(angle) * orbitR;
				const py = Math.sin(angle) * orbitR;

				targets.set(planet.id, {
					x: sx + px,
					y: sy + (is3d ? py * cosT : py),
					z: sz + (is3d ? py * sinT : 0),
				});
			}
		});
		return targets;
	}

	return null;
}

interface BHCell {
	cx: number;
	cy: number;
	cz: number;
	halfSize: number;
	mass: number;
	comX: number;
	comY: number;
	comZ: number;
	leafNode: GraphNode | null;
	children: Array<BHCell | null> | null;
}

function createBHCell(cx: number, cy: number, cz: number, halfSize: number): BHCell {
	return {
		cx,
		cy,
		cz,
		halfSize,
		mass: 0,
		comX: 0,
		comY: 0,
		comZ: 0,
		leafNode: null,
		children: null,
	};
}

function insertBHNode(cell: BHCell, node: GraphNode, is3d: boolean, depth: number): void {
	const w = 1 + Math.min(1.5, node.degree * 0.04);
	const nextMass = cell.mass + w;
	cell.comX = (cell.comX * cell.mass + node.x * w) / nextMass;
	cell.comY = (cell.comY * cell.mass + node.y * w) / nextMass;
	cell.comZ = is3d ? (cell.comZ * cell.mass + node.z * w) / nextMass : 0;
	cell.mass = nextMass;

	if (cell.children === null && cell.leafNode === null) {
		cell.leafNode = node;
		return;
	}

	if (depth >= 10) {
		return;
	}

	if (cell.children === null) {
		cell.children = new Array<BHCell | null>(is3d ? 8 : 4).fill(null);
		const prev = cell.leafNode;
		cell.leafNode = null;
		if (prev) {
			placeInChild(cell, prev, is3d, depth);
		}
	}

	placeInChild(cell, node, is3d, depth);
}

function placeInChild(cell: BHCell, node: GraphNode, is3d: boolean, depth: number): void {
	if (!cell.children) return;
	const ix = node.x >= cell.cx ? 1 : 0;
	const iy = node.y >= cell.cy ? 1 : 0;
	const iz = is3d && node.z >= cell.cz ? 1 : 0;
	const idx = ix + (iy << 1) + (iz << 2);
	let child = cell.children[idx];
	if (!child) {
		const hs = cell.halfSize * 0.5;
		child = createBHCell(
			cell.cx + (ix ? hs : -hs),
			cell.cy + (iy ? hs : -hs),
			is3d ? cell.cz + (iz ? hs : -hs) : 0,
			hs,
		);
		cell.children[idx] = child;
	}
	insertBHNode(child, node, is3d, depth + 1);
}

function applyBHRepulsion(
	cell: BHCell,
	node: GraphNode,
	repulsion: number,
	is3d: boolean,
	cooling: number,
): void {
	if (cell.mass === 0) return;
	if (cell.leafNode === node && cell.children === null) return;

	const dx = cell.comX - node.x;
	const dy = cell.comY - node.y;
	const dz = is3d ? cell.comZ - node.z : 0;
	const distSq = dx * dx + dy * dy + dz * dz;
	if (distSq < 0.5) return;

	const dist = Math.sqrt(distSq);
	const size = cell.halfSize * 2;
	if (cell.children === null || size / dist < 0.75) {
		const effDistSq = Math.max(distSq, 240);
		const force = ((repulsion * cell.mass) / effDistSq) * cooling;
		node.vx -= (dx / dist) * force;
		node.vy -= (dy / dist) * force;
		if (is3d) node.vz -= (dz / dist) * force;
		return;
	}

	for (const child of cell.children) {
		if (child) {
			applyBHRepulsion(child, node, repulsion, is3d, cooling);
		}
	}
}

/** Advances one simulation step in 2D or 3D and returns mean kinetic energy. */
export function stepPhysics(
	data: GraphData,
	settings: LumenGraphSettings,
	is3d: boolean,
	draggedNodeId: string | null,
	cooling = 1,
): number {
	const { nodes, edges, clusters } = data;
	const n = nodes.length;
	if (n === 0) return 0;

	const repulsion = settings.repulsionForce * 16;
	const linkDist = settings.linkDistance;
	const gravity = settings.centerGravity;
	const damping = settings.physicsDamping;
	const maxStep = 28;
	const layout = settings.layoutMode;

	const structuredTargets = computeStructuredTargets(nodes, layout, is3d);
	const isStructured = structuredTargets !== null;

	// 1. Repulsion: Barnes-Hut Quadtree/Octree for large vaults (n > 180), exact pairwise below
	const repulsionScale = isStructured ? 0.14 : 1;
	if (n > 180) {
		let minX = Infinity;
		let maxX = -Infinity;
		let minY = Infinity;
		let maxY = -Infinity;
		let minZ = Infinity;
		let maxZ = -Infinity;
		for (const node of nodes) {
			if (node.x < minX) minX = node.x;
			if (node.x > maxX) maxX = node.x;
			if (node.y < minY) minY = node.y;
			if (node.y > maxY) maxY = node.y;
			if (is3d) {
				if (node.z < minZ) minZ = node.z;
				if (node.z > maxZ) maxZ = node.z;
			}
		}
		const halfSpan = Math.max(
			200,
			(maxX - minX) * 0.55,
			(maxY - minY) * 0.55,
			is3d ? (maxZ - minZ) * 0.55 : 0,
		);
		const root = createBHCell(
			(minX + maxX) * 0.5,
			(minY + maxY) * 0.5,
			is3d ? (minZ + maxZ) * 0.5 : 0,
			halfSpan,
		);
		for (const node of nodes) {
			insertBHNode(root, node, is3d, 0);
		}
		for (const node of nodes) {
			if (!node.pinned && node.id !== draggedNodeId) {
				applyBHRepulsion(root, node, repulsion * repulsionScale, is3d, cooling);
			}
		}
	} else {
		const cutoffSq = isStructured ? 320 * 320 : 950 * 950;
		for (let i = 0; i < n; i++) {
			const a = nodes[i];
			if (!a) continue;

			for (let j = i + 1; j < n; j++) {
				const b = nodes[j];
				if (!b) continue;

				let dx = b.x - a.x;
				let dy = b.y - a.y;
				let dz = is3d ? b.z - a.z : 0;

				let distSq = dx * dx + dy * dy + dz * dz;
				if (distSq > cutoffSq) continue;

				if (distSq < 1) {
					dx = (Math.random() - 0.5) * 2;
					dy = (Math.random() - 0.5) * 2;
					dz = is3d ? (Math.random() - 0.5) * 2 : 0;
					distSq = dx * dx + dy * dy + dz * dz + 0.5;
				}

				const minSep = a.radius + b.radius + 14;
				const effDistSq = Math.max(distSq, minSep * minSep * 0.35);
				const dist = Math.sqrt(effDistSq);
				const degreeScale = 1 + Math.min(1.5, (a.degree + b.degree) * 0.04);
				const force = ((repulsion * repulsionScale * degreeScale) / effDistSq) * cooling;

				const fx = (dx / dist) * force;
				const fy = (dy / dist) * force;
				const fz = is3d ? (dz / dist) * force : 0;

				if (!a.pinned && a.id !== draggedNodeId) {
					a.vx -= fx;
					a.vy -= fy;
					a.vz -= fz;
				}
				if (!b.pinned && b.id !== draggedNodeId) {
					b.vx += fx;
					b.vy += fy;
					b.vz += fz;
				}
			}
		}
	}

	// 2. Spring attraction along edges (skip suggested unlinked mention bridges)
	if (!isStructured) {
		for (const edge of edges) {
			if (edge.kind === 'suggested') continue;
			const src = edge.source;
			const dst = edge.target;
			const dx = dst.x - src.x;
			const dy = dst.y - src.y;
			const dz = is3d ? dst.z - src.z : 0;
			const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;

			const targetLen =
				edge.kind === 'tag'
					? linkDist * 0.85
					: edge.kind === 'unresolved'
						? linkDist * 0.95
						: linkDist * (1 + Math.min(0.6, (src.degree + dst.degree) * 0.02));

			const stiffness =
				layout === 'galaxy'
					? 0.032
					: edge.kind === 'tag'
						? 0.045
						: 0.055;
			const displacement = dist - targetLen;
			const force = displacement * stiffness * cooling;

			const fx = (dx / dist) * force;
			const fy = (dy / dist) * force;
			const fz = is3d ? (dz / dist) * force : 0;

			if (!src.pinned && src.id !== draggedNodeId) {
				src.vx += fx;
				src.vy += fy;
				src.vz += fz;
			}
			if (!dst.pinned && dst.id !== draggedNodeId) {
				dst.vx -= fx;
				dst.vy -= fy;
				dst.vz -= fz;
			}
		}
	}

	// 3. Tag Cluster Cohesion & Centroid update
	if (clusters.length > 0) {
		const clusterMap = new Map<string, (typeof clusters)[number]>();
		const clusterAnchorMap = new Map<string, TargetVec>();

		const totalClusters = clusters.length;
		clusters.forEach((c, idx) => {
			c.cx = 0;
			c.cy = 0;
			c.cz = 0;
			clusterMap.set(c.id, c);

			if (layout === 'galaxy') {
				const angle = (idx / Math.max(1, totalClusters)) * Math.PI * 2;
				const galaxyRadius = Math.max(140, Math.min(340, 110 + totalClusters * 22));
				clusterAnchorMap.set(c.id, {
					x: Math.cos(angle) * galaxyRadius,
					y: Math.sin(angle) * galaxyRadius,
					z: is3d ? Math.sin(angle * 2) * 75 : 0,
				});
			}
		});

		const counts = new Map<string, number>();
		for (const node of nodes) {
			if (node.kind !== 'note' || !node.primaryTag) continue;
			const c = clusterMap.get(node.primaryTag);
			if (!c) continue;
			c.cx += node.x;
			c.cy += node.y;
			c.cz += node.z;
			counts.set(c.id, (counts.get(c.id) ?? 0) + 1);
		}

		for (const c of clusters) {
			const count = counts.get(c.id) ?? 1;
			c.cx /= count;
			c.cy /= count;
			c.cz /= count;
		}

		if (layout === 'galaxy') {
			const kGalaxy = 0.042 * cooling;
			for (const node of nodes) {
				if (node.pinned || node.id === draggedNodeId) continue;
				const anchor = node.primaryTag ? clusterAnchorMap.get(node.primaryTag) : null;
				if (anchor) {
					node.vx += (anchor.x - node.x) * kGalaxy;
					node.vy += (anchor.y - node.y) * kGalaxy;
					if (is3d) node.vz += (anchor.z - node.z) * kGalaxy;
				}
			}
		} else if (!isStructured && settings.clusterByTags && settings.clusterStrength > 0) {
			const kCluster = settings.clusterStrength * 0.032 * cooling;
			for (const node of nodes) {
				if (
					node.kind !== 'note' ||
					!node.primaryTag ||
					node.pinned ||
					node.id === draggedNodeId
				) {
					continue;
				}
				const c = clusterMap.get(node.primaryTag);
				if (!c || (counts.get(c.id) ?? 0) < 2) continue;
				node.vx += (c.cx - node.x) * kCluster;
				node.vy += (c.cy - node.y) * kCluster;
				if (is3d) {
					node.vz += (c.cz - node.z) * kCluster;
				}
			}
		}

		for (const c of clusters) {
			c.radius = 36;
		}
		for (const node of nodes) {
			if (node.kind !== 'note' || !node.primaryTag) continue;
			const c = clusterMap.get(node.primaryTag);
			if (!c) continue;
			const d =
				Math.hypot(node.x - c.cx, node.y - c.cy, is3d ? node.z - c.cz : 0) +
				node.radius +
				28;
			if (d > c.radius) {
				c.radius = d;
			}
		}
	}

	// 4. Layout-specific steering & Velocity integration
	let maxDegree = 1;
	if (layout === 'orbital') {
		for (const node of nodes) {
			if (node.degree > maxDegree) maxDegree = node.degree;
		}
	}

	let kinetic = 0;
	for (const node of nodes) {
		if (node.pinned || node.id === draggedNodeId) {
			node.vx = 0;
			node.vy = 0;
			node.vz = 0;
			continue;
		}

		const target = structuredTargets?.get(node.id);
		if (target) {
			const kSteer = 0.095 * cooling;
			node.vx += (target.x - node.x) * kSteer;
			node.vy += (target.y - node.y) * kSteer;
			if (is3d) {
				node.vz += (target.z - node.z) * kSteer;
			}
		} else if (layout === 'orbital') {
			const normDeg = node.degree / maxDegree;
			const targetOrbitR = (1 - Math.pow(normDeg, 0.7)) * 280 + 24;
			const curR = Math.hypot(node.x, node.y, is3d ? node.z * 0.3 : 0) || 1;
			const radialDiff = targetOrbitR - curR;
			const kOrbit = 0.045 * cooling;
			node.vx += (node.x / curR) * radialDiff * kOrbit;
			node.vy += (node.y / curR) * radialDiff * kOrbit;
			if (is3d) {
				node.vz -= node.z * 0.035 * cooling;
			}
		} else {
			node.vx -= node.x * gravity * 0.08 * cooling;
			node.vy -= node.y * gravity * 0.08 * cooling;
			if (is3d) {
				node.vz -= node.z * gravity * 0.08 * cooling;
			}
		}

		if (!is3d) {
			node.z *= 0.85;
			node.vz = 0;
		}

		node.vx *= damping;
		node.vy *= damping;
		node.vz *= damping;

		const speed = Math.hypot(node.vx, node.vy, node.vz);
		if (speed > maxStep) {
			const scale = maxStep / speed;
			node.vx *= scale;
			node.vy *= scale;
			node.vz *= scale;
		}

		node.x += node.vx;
		node.y += node.vy;
		if (is3d) {
			node.z += node.vz;
		}

		kinetic += node.vx * node.vx + node.vy * node.vy + node.vz * node.vz;
	}

	return kinetic / n;
}
