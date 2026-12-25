import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const CLIENT_IMMUTABLE = path.join(ROOT, '.svelte-kit/output/client/_app/immutable');
const MANIFEST_PATH = path.join(ROOT, '.svelte-kit/output/server/manifest-full.js');
const REPORTS_DIR = path.join(ROOT, 'reports');
const SUMMARY_PATH = path.join(REPORTS_DIR, 'bundle-summary.json');
const HTML_REPORT_PATH = path.join(REPORTS_DIR, 'bundle-stats.html');

function kb(bytes) {
	return `${(bytes / 1024).toFixed(1)} Ko`;
}

function walkFiles(dir, base = dir) {
	if (!fs.existsSync(dir)) return [];
	const out = [];
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			out.push(...walkFiles(full, base));
		} else {
			const buf = fs.readFileSync(full);
			const rel = path.relative(base, full).replace(/\\/g, '/');
			out.push({
				file: rel,
				raw: buf.length,
				gzip: zlib.gzipSync(buf).length
			});
		}
	}
	return out;
}

function buildNodeLabelMap() {
	const map = new Map();
	if (!fs.existsSync(MANIFEST_PATH)) return map;
	const src = fs.readFileSync(MANIFEST_PATH, 'utf8');

	const layoutIds = new Set();
	for (const block of src.split(/\n\s*\{\s*\n\s*id:\s*"/)) {
		const idMatch = block.match(/^([^"]+)"/);
		const pageMatch = block.match(
			/page:\s*\{\s*layouts:\s*\[([^\]]*)\],\s*errors:\s*\[([^\]]*)\],\s*leaf:\s*(\d+)/
		);
		if (!idMatch || !pageMatch) continue;
		const routeId = idMatch[1];
		const layoutsStr = pageMatch[1];
		const leafStr = pageMatch[3];
		map.set(Number(leafStr), routeId);
		for (const rawId of layoutsStr.split(',')) {
			const trimmed = rawId.trim();
			if (trimmed && /^\d+$/.test(trimmed)) {
				layoutIds.add(Number(trimmed));
			}
		}
	}

	if (!map.has(0)) map.set(0, '+layout (racine)');
	for (const id of layoutIds) {
		if (!map.has(id)) {
			map.set(id, `+layout #${id}`);
		}
	}
	return map;
}

if (!fs.existsSync(CLIENT_IMMUTABLE)) {
	console.error('❌ Aucun build client trouvé dans .svelte-kit/output/client/_app/immutable.');
	process.exit(1);
}

const allFiles = walkFiles(CLIENT_IMMUTABLE);
const jsFiles = allFiles.filter((f) => f.file.endsWith('.js'));
const cssFiles = allFiles.filter((f) => f.file.endsWith('.css'));
const nodeLabels = buildNodeLabelMap();

const totalJsRaw = jsFiles.reduce((s, f) => s + f.raw, 0);
const totalJsGzip = jsFiles.reduce((s, f) => s + f.gzip, 0);
const totalCssRaw = cssFiles.reduce((s, f) => s + f.raw, 0);
const totalCssGzip = cssFiles.reduce((s, f) => s + f.gzip, 0);

// Regrouper par node (JS + CSS associé)
const nodeStats = new Map();
for (const f of allFiles) {
	const mJs = f.file.match(/^nodes\/(\d+)\.[^/]+\.js$/);
	const mCss = f.file.match(/^assets\/(\d+)\.[^/]+\.css$/);
	const nodeId = mJs ? Number(mJs[1]) : mCss ? Number(mCss[1]) : null;
	if (nodeId === null) continue;
	const cur = nodeStats.get(nodeId) ?? {
		nodeId,
		label: nodeLabels.get(nodeId) ?? `node #${nodeId}`,
		jsRaw: 0,
		jsGzip: 0,
		cssRaw: 0,
		cssGzip: 0
	};
	if (mJs) {
		cur.jsRaw += f.raw;
		cur.jsGzip += f.gzip;
	} else {
		cur.cssRaw += f.raw;
		cur.cssGzip += f.gzip;
	}
	nodeStats.set(nodeId, cur);
}

const topRoutes = [...nodeStats.values()]
	.map((r) => ({ ...r, totalGzip: r.jsGzip + r.cssGzip }))
	.sort((a, b) => b.totalGzip - a.totalGzip)
	.slice(0, 12);

const topSharedChunks = jsFiles
	.filter((f) => f.file.startsWith('chunks/'))
	.sort((a, b) => b.gzip - a.gzip)
	.slice(0, 10);

const topCss = [...cssFiles].sort((a, b) => b.gzip - a.gzip).slice(0, 8);

console.log('\n================================================================');
console.log('📦 AUDIT BUNDLE CLIENT (SvelteKit 3 / Vite 8)');
console.log('================================================================');
console.log(
	`Total JS  : ${kb(totalJsRaw)} brut | ${kb(totalJsGzip)} gzip (${jsFiles.length} chunks)`
);
console.log(
	`Total CSS : ${kb(totalCssRaw)} brut | ${kb(totalCssGzip)} gzip (${cssFiles.length} fichiers)`
);

console.log('\n🏆 Top 12 routes / layouts (JS + CSS gzip) :');
for (const r of topRoutes) {
	console.log(
		`  ${kb(r.totalGzip).padStart(8)} gzip  (JS ${kb(r.jsGzip).padStart(7)} + CSS ${kb(r.cssGzip).padStart(7)})  ${r.label}`
	);
}

console.log('\n🧩 Top 10 chunks JS partagés (gzip) :');
for (const c of topSharedChunks) {
	console.log(`  ${kb(c.gzip).padStart(8)} gzip  (${kb(c.raw).padStart(8)} brut)  ${c.file}`);
}

console.log('\n🎨 Top 8 fichiers CSS (gzip) :');
for (const c of topCss) {
	console.log(`  ${kb(c.gzip).padStart(8)} gzip  (${kb(c.raw).padStart(8)} brut)  ${c.file}`);
}

fs.mkdirSync(REPORTS_DIR, { recursive: true });
fs.writeFileSync(
	SUMMARY_PATH,
	JSON.stringify(
		{
			generatedAt: new Date().toISOString(),
			totals: {
				jsFiles: jsFiles.length,
				jsRawBytes: totalJsRaw,
				jsGzipBytes: totalJsGzip,
				cssFiles: cssFiles.length,
				cssRawBytes: totalCssRaw,
				cssGzipBytes: totalCssGzip
			},
			topRoutes,
			topSharedChunks,
			topCss
		},
		null,
		2
	)
);

console.log('\n📊 Rapports générés :');
if (fs.existsSync(HTML_REPORT_PATH)) {
	console.log(`  - Treemap interactif : reports/bundle-stats.html`);
}
console.log(`  - Résumé JSON        : reports/bundle-summary.json`);
console.log('================================================================\n');
