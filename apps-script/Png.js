// Minimal PNG encoder for square black-and-white images (1-bit greyscale).
// Returns unsigned byte values (0-255).
function encodeMonochromePng_(size, isDarkPixel) {
  const bytesPerRow = Math.ceil(size / 8);
  const raw = new Array(size * (bytesPerRow + 1)).fill(0);
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (bytesPerRow + 1);
    for (let x = 0; x < size; x += 1) {
      if (!isDarkPixel(x, y)) {
        raw[rowStart + 1 + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }

  const header = [
    ...uint32Bytes_(size),
    ...uint32Bytes_(size),
    1, // bit depth
    0, // colour type: greyscale
    0, // compression: deflate
    0, // filter method
    0, // no interlace
  ];

  return [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...pngChunk_("IHDR", header),
    ...pngChunk_("IDAT", zlibCompress_(raw)),
    ...pngChunk_("IEND", []),
  ];
}

// PNG needs a zlib stream. Utilities.gzip produces a gzip stream, which wraps the
// same deflate data, so the gzip wrapper is swapped for a zlib one.
function zlibCompress_(bytes) {
  const gzip = Utilities.gzip(Utilities.newBlob(toSignedBytes_(bytes)))
    .getBytes()
    .map((byte) => byte & 0xff);
  const deflate = gzip.slice(gzipHeaderLength_(gzip), gzip.length - 8);
  return [0x78, 0x9c, ...deflate, ...uint32Bytes_(adler32_(bytes))];
}

function gzipHeaderLength_(gzip) {
  const FHCRC = 0x02;
  const FEXTRA = 0x04;
  const FNAME = 0x08;
  const FCOMMENT = 0x10;
  const flags = gzip[3];
  let offset = 10;
  if (flags & FEXTRA) offset += 2 + (gzip[offset] | (gzip[offset + 1] << 8));
  if (flags & FNAME) offset = gzip.indexOf(0, offset) + 1;
  if (flags & FCOMMENT) offset = gzip.indexOf(0, offset) + 1;
  if (flags & FHCRC) offset += 2;
  return offset;
}

function pngChunk_(type, data) {
  const typeBytes = type.split("").map((char) => char.charCodeAt(0));
  const body = [...typeBytes, ...data];
  return [...uint32Bytes_(data.length), ...body, ...uint32Bytes_(crc32_(body))];
}

let crc32Table_ = null;

function crc32_(bytes) {
  if (!crc32Table_) {
    crc32Table_ = [];
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crc32Table_.push(c >>> 0);
    }
  }
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = crc32Table_[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32_(bytes) {
  let a = 1;
  let b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function uint32Bytes_(value) {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function toSignedBytes_(bytes) {
  return bytes.map((byte) => (byte > 127 ? byte - 256 : byte));
}
