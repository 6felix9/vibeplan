const REQUEST_TIMEOUT_MS = 2_000;

/** Photos never change at the same URL, so each one is measured once per server process. */
const ratios = new Map<string, Promise<number | null>>();

/** Reads width / height from the start of a WebP file (the scraper only stores lossy WebP). */
function parseWebpRatio(header: Buffer) {
  if (header.length < 30 || header.toString("latin1", 8, 12) !== "WEBP") return null;

  const format = header.toString("latin1", 12, 16);
  if (format === "VP8 ") {
    return (header.readUInt16LE(26) & 0x3fff) / (header.readUInt16LE(28) & 0x3fff);
  }
  if (format === "VP8X") {
    return (header.readUIntLE(24, 3) + 1) / (header.readUIntLE(27, 3) + 1);
  }
  return null;
}

async function measurePhoto(url: string) {
  const response = await fetch(url, {
    headers: { Range: "bytes=0-31" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status !== 206) {
    // Not a partial answer: don't download the whole photo.
    await response.body?.cancel();
    return null;
  }
  return parseWebpRatio(Buffer.from(await response.arrayBuffer()));
}

/**
 * Width / height of a deal photo, so cards get their final height before the photo loads.
 * Downloads 32 bytes. Null when it can't be read.
 */
export function getPhotoRatio(url: string): Promise<number | null> {
  let ratio = ratios.get(url);
  if (!ratio) {
    ratio = measurePhoto(url).catch(() => {
      ratios.delete(url); // try again next time
      return null;
    });
    ratios.set(url, ratio);
  }
  return ratio;
}
