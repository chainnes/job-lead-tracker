export async function readCv(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".txt") || file.type.startsWith("text/")) return (await file.text()).slice(0, 20000);
  if (name.endsWith(".docx")) return (await readDocx(file)).slice(0, 20000);
  if (name.endsWith(".pdf")) return (await readPdf(file)).slice(0, 20000);
  throw new Error("Upload a PDF, DOCX, or text CV.");
}

async function readDocx(file: File): Promise<string> {
  const xml = await unzipText(await file.arrayBuffer(), "word/document.xml");
  return xml.replace(/<w:tab\/>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

async function readPdf(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const raw = new TextDecoder("latin1").decode(bytes);
  const chunks: string[] = [];
  const streamPattern = /stream\r?\n([\s\S]*?)endstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamPattern.exec(raw))) {
    const start = match.index + match[0].indexOf("stream") + 6;
    let offset = start;
    if (bytes[offset] === 13) offset++;
    if (bytes[offset] === 10) offset++;
    const end = raw.indexOf("endstream", offset);
    const slice = bytes.slice(offset, end);
    let text = "";
    try {
      const inflated = await inflate(slice, "deflate");
      text = new TextDecoder("latin1").decode(inflated);
    } catch {
      text = new TextDecoder("latin1").decode(slice);
    }
    chunks.push(extractPdfText(text));
  }
  const joined = chunks.join(" ").replace(/\s+/g, " ").trim();
  if (joined.length < 40) throw new Error("Could not read text from that PDF. Paste the CV instead.");
  return joined;
}

function extractPdfText(content: string): string {
  const parts: string[] = [];
  const pattern = /\((?:\\.|[^\\)])*\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content))) {
    parts.push(match[0].slice(1, -1).replace(/\\n/g, " ").replace(/\\(.)/g, "$1"));
  }
  return parts.join(" ");
}

async function inflate(data: Uint8Array, format: "deflate" | "deflate-raw"): Promise<Uint8Array> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const stream = new Blob([copy.buffer]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzipText(buffer: ArrayBuffer, wanted: string): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let offset = 0;
  while (offset + 30 < bytes.length) {
    if (view.getUint32(offset, true) !== 0x04034b50) break;
    const method = view.getUint16(offset + 8, true);
    const compressed = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(bytes.slice(offset + 30, offset + 30 + nameLen));
    const start = offset + 30 + nameLen + extraLen;
    const data = bytes.slice(start, start + compressed);
    if (name === wanted) {
      const raw = method === 0 ? data : await inflate(data, "deflate-raw");
      return new TextDecoder().decode(raw);
    }
    offset = start + compressed;
  }
  throw new Error("That DOCX file could not be read.");
}
