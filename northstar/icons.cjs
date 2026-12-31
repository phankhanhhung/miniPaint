// CSS masks require CORS when used in a sandbox. Embed only the masks, including layer thumbnails.
const fs = require('node:fs');
const path = require('node:path');

module.exports = function inlineIcons(source) {
	const icon = name => {
		const file = path.join(__dirname, '..', 'images', 'icons', name + '.svg');
		this.addDependency(file);
		return 'url(data:image/svg+xml;base64,' + fs.readFileSync(file).toString('base64') + ')';
	};
	if (this.resourcePath.endsWith('.css')) {
		return source.replace(/--icon: url\(images\/icons\/([\w-]+)\.svg\)/g, (_, name) => '--icon: ' + icon(name));
	}
	const thumbs = Object.fromEntries(['text', 'brush', 'pencil', 'layer-gradient'].map(name => [name, icon(name)]));
	return 'const inlineIcons = ' + JSON.stringify(thumbs) + ';\n' +
		source.replace("url(images/icons/' + TYPE_ICONS[layer.type] + '.svg)", "' + inlineIcons[TYPE_ICONS[layer.type]] + '");
};
