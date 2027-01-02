// Keep the upstream distribution intact. Only publish the editor assets and the host adapter.
const fs = require('node:fs');
const path = require('node:path');
const webpack = require('webpack');
const config = require('../webpack.config.js');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist-remote');
const engine = path.join(out, 'engine');

async function build() {
	const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
	const body = html.match(/<div class="wrapper">[\s\S]*?(?=<\/body>)/)?.[0];
	if (!body || /<script/i.test(body)) throw new Error('Unexpected miniPaint template');
	fs.rmSync(out, { recursive: true, force: true });
	fs.mkdirSync(engine, { recursive: true });
	fs.writeFileSync(path.join(out, 'template.js'), 'export default ' + JSON.stringify(body) + ';\n');
	for (const file of ['file-bar.js', 'editor.js', 'editor-theme.js']) {
		fs.copyFileSync(path.join(__dirname, file), path.join(out, file));
	}
	for (const file of ['app', 'project']) {
		fs.copyFileSync(path.join(__dirname, file + '.mjs'), path.join(out, file + '.js'));
	}
	fs.copyFileSync(path.join(root, 'MIT-LICENSE.txt'), path.join(engine, 'MIT-LICENSE.txt'));
	fs.cpSync(path.join(root, 'images'), path.join(engine, 'images'), {
		recursive: true, filter: file => !path.basename(file).startsWith('preview'),
	});
	// Compile self-contained workers first. Neither the WASM binary nor ag-psd
	// can be loaded relative to a blob URL in the sandbox.
	await compile({
		context: root,
		mode: 'production',
		target: 'webworker',
		entry: {
			psd: './src/js/libs/psd/psd-worker.js',
			avif: './src/js/libs/avif/avif-worker.js',
			filter: './src/js/libs/filters/filter-worker.js',
			inpaint: './src/js/libs/inpaint/inpaint-worker.js',
		},
		output: { path: path.join(root, '.northstar', 'codecs'), filename: '[name].worker.txt' },
		module: { rules: [{ test: /\.wasm$/, type: 'asset/inline' }] },
		optimization: { splitChunks: false },
		performance: { hints: false },
	});
	fs.copyFileSync(path.join(root, 'src/js/libs/gifjs/gif.worker.js'), path.join(root, '.northstar/codecs/gif.worker.txt'));
	await compile({
		...config,
		context: root,
		mode: 'production',
		module: { rules: [
			...config.module.rules,
			{ test: /\.worker\.txt$/, type: 'asset/source' },
			{ test: /(?:layout\.css|gui-layers\.js)$/, enforce: 'pre', loader: path.join(__dirname, 'icons.cjs') },
		] },
		plugins: [
			...config.plugins,
			new webpack.NormalModuleReplacementPlugin(/\/codec-worker\.js$/, path.join(__dirname, 'workers.js')),
			new webpack.NormalModuleReplacementPlugin(/\/libs\/ai\/ai\.js$/, path.join(__dirname, 'offline-ai.js')),
		],
		devtool: false,
		entry: [...config.entry, './northstar/bridge.js'],
		output: { ...config.output, path: path.join(engine, 'dist') },
		performance: { hints: false },
	});
}

async function compile(options) {
	const compiler = webpack(options);
	await new Promise((resolve, reject) => {
		compiler.run((error, stats) => {
			compiler.close(() => {
				if (error) return reject(error);
				console.log(stats.toString({ all: false, errors: true, warnings: true, timings: true }));
				if (stats.hasErrors()) return reject(new Error('miniPaint compilation failed'));
				resolve();
			});
		});
	});
}
build().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
