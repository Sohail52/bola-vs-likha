// Checks uploads by their real content, not by what the browser says they are.
import { PDFDocument } from 'pdf-lib';
import { UserError } from './http.js';

export const MAX_FILES = 8;
export const MAX_PAGES = 25; // reading costs money per page

const kind = (b) => (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'jpg'
  : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png'
    : b.subarray(0, 1024).includes('%PDF-') ? 'pdf' : null);
const MIME = { jpg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' };

/** Returns { files, pages }. Files are renamed "<index>.<ext>": that is how page references work, and no personal file name is sent on. */
export async function checkUpload(list) {
  if (!list.length || list.length > MAX_FILES || list.some((f) => !(f instanceof File) || !f.size)) throw new UserError('files');
  let pages = 0;
  const files = [];
  for (const [i, f] of list.entries()) {
    const bytes = Buffer.from(await f.arrayBuffer());
    const ext = kind(bytes);
    if (!ext) throw new UserError('files');
    if (ext === 'pdf') {
      try { pages += (await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })).getPageCount(); } catch { throw new UserError('read'); }
    } else pages += 1;
    files.push(new File([bytes], `${i}.${ext}`, { type: MIME[ext] }));
  }
  if (pages > MAX_PAGES) throw new UserError('pages');
  return { files, pages };
}
