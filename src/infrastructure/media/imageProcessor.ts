import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const THUMB_WIDTH = 480;
const DISPLAY_MAX_DIMENSION = 2000;
const JPEG_QUALITY = 78;

export async function processImage(originalPath: string, thumbPath: string): Promise<void> {
  await fs.mkdir(path.dirname(thumbPath), { recursive: true });
  const buffer = await fs.readFile(originalPath);
  const image = sharp(buffer, { failOn: 'none' }).rotate();

  const [compressed, thumb] = await Promise.all([
    image
      .clone()
      .resize({
        width: DISPLAY_MAX_DIMENSION,
        height: DISPLAY_MAX_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
      .toBuffer(),
    image
      .clone()
      .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
      .jpeg({ quality: 70 })
      .toBuffer(),
  ]);

  await Promise.all([fs.writeFile(originalPath, compressed), fs.writeFile(thumbPath, thumb)]);
}
