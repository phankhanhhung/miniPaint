// Canvas.toBlob('image/bmp') can silently produce a PNG. Write a top-down
// BITMAPV4HEADER with explicit channel masks so alpha survives the export.
export function encodeBMP(canvas) {
	const { width, height } = canvas;
	const size = width * height * 4;
	const header = new DataView(new ArrayBuffer(14 + 108));
	if (!width || !height || size + header.byteLength > 0xffffffff) throw new RangeError('Invalid BMP dimensions');
	const put = (offset, value) => header.setUint32(offset, value, true);
	header.setUint16(0, 0x4d42, true);
	put(2, header.byteLength + size);
	put(10, header.byteLength);
	put(14, 108);
	put(18, width);
	header.setInt32(22, -height, true);
	header.setUint16(26, 1, true);
	header.setUint16(28, 32, true);
	put(30, 3); // BI_BITFIELDS
	put(34, size);
	put(54, 0x00ff0000);
	put(58, 0x0000ff00);
	put(62, 0x000000ff);
	put(66, 0xff000000);
	put(70, 0x73524742); // sRGB

	const ctx = canvas.getContext('2d');
	const parts = [header];
	for (let y = 0; y < height; y += 128) {
		const { data } = ctx.getImageData(0, y, width, Math.min(128, height - y));
		for (let i = 0; i < data.length; i += 4) {
			const red = data[i];
			data[i] = data[i + 2];
			data[i + 2] = red;
		}
		parts.push(new Blob([data]));
	}
	return new Blob(parts, { type: 'image/bmp' });
}
