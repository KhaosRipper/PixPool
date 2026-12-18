import path from 'node:path';
import { ZipArchive } from 'archiver';
import type { Response } from 'express';
import type { PhotoRecord } from '../../domain/types.js';

export type ZipEntry =
  | {
      filePath: string;
      arcName: string;
    }
  | {
      content: string | Buffer;
      arcName: string;
    };

export function uniqueArchiveNames(
  photos: readonly PhotoRecord[]
): Array<{ photo: PhotoRecord; arcName: string }> {
  const seen = new Map<string, number>();
  return photos.map((photo) => {
    let name = photo.originalFilename;
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    if (count > 0) {
      const ext = path.extname(name);
      const base = path.basename(name, ext);
      name = `${base}_${count}${ext}`;
    }
    return { photo, arcName: name };
  });
}

export function streamZip(
  res: Response,
  zipFilename: string,
  files: readonly ZipEntry[]
): Promise<void> {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${zipFilename}"`);

  const archive = new ZipArchive({ zlib: { level: 6 } });
  archive.on('error', (err: Error) => {
    if (!res.headersSent) res.status(500);
    res.end(`Fehler beim Erstellen des ZIP-Archivs: ${err.message}`);
  });
  archive.pipe(res);

  for (const f of files) {
    if ('content' in f) {
      archive.append(f.content, { name: f.arcName });
    } else {
      archive.file(f.filePath, { name: f.arcName });
    }
  }

  return archive.finalize();
}
