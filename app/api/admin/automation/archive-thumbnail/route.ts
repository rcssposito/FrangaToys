import { NextRequest } from 'next/server';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';

export const dynamic = 'force-dynamic';

const execFileAsync = promisify(execFile);
const UNRAR_PATH = 'C:\\Program Files\\WinRAR\\UnRAR.exe';
const CACHE_DIR = path.join(os.tmpdir(), 'franga-preview-cache');

function ensureCacheDir() {
    if (!fs.existsSync(CACHE_DIR)) {
        fs.mkdirSync(CACHE_DIR, { recursive: true });
    }
}

function md5Short(input: string): string {
    return crypto.createHash('md5').update(input).digest('hex').slice(0, 16);
}

function mimeFromExt(ext: string): string {
    const lower = ext.toLowerCase();
    if (lower === '.png') return 'image/png';
    if (lower === '.webp') return 'image/webp';
    return 'image/jpeg';
}

async function extractEntryBuffer(archivePath: string, innerPath: string, mtimeMs: number): Promise<Buffer | null> {
    const ext = path.extname(archivePath).toLowerCase();

    // Caso 1: Imagem dentro de ZIP aninhado (sub.zip::foto.jpg)
    if (innerPath.includes('::')) {
        const [nestedArchiveName, targetImageName] = innerPath.split('::');
        ensureCacheDir();
        const nestedCachePath = path.join(
            CACHE_DIR,
            `nested_${md5Short(`${archivePath}|${mtimeMs}|${nestedArchiveName}`)}.zip`
        );

        let nestedBuffer: Buffer;
        if (fs.existsSync(nestedCachePath)) {
            nestedBuffer = await fs.promises.readFile(nestedCachePath);
        } else {
            if (ext === '.rar') {
                if (!fs.existsSync(UNRAR_PATH)) {
                    throw new Error('UnRAR.exe não encontrado.');
                }
                const { stdout } = await execFileAsync(
                    UNRAR_PATH,
                    ['p', '-inul', archivePath, nestedArchiveName],
                    { encoding: 'buffer', maxBuffer: 65 * 1024 * 1024 }
                );
                nestedBuffer = stdout;
            } else {
                const { stdout } = await execFileAsync(
                    'tar',
                    ['-xf', archivePath, '-O', nestedArchiveName],
                    { encoding: 'buffer', maxBuffer: 65 * 1024 * 1024 }
                );
                nestedBuffer = stdout;
            }
            if (nestedBuffer && nestedBuffer.length > 0) {
                fs.promises.writeFile(nestedCachePath, nestedBuffer).catch(() => {});
            }
        }

        const nestedZip = new AdmZip(nestedBuffer);
        const imgEntry = nestedZip.getEntry(targetImageName);
        return imgEntry ? imgEntry.getData() : null;
    }

    // Caso 2: Arquivo RAR
    if (ext === '.rar') {
        if (!fs.existsSync(UNRAR_PATH)) {
            throw new Error('UnRAR.exe não encontrado.');
        }
        const { stdout } = await execFileAsync(
            UNRAR_PATH,
            ['p', '-inul', archivePath, innerPath],
            { encoding: 'buffer', maxBuffer: 25 * 1024 * 1024 }
        );
        return stdout;
    }

    // Caso 3: Arquivo ZIP / 7z
    if (ext === '.zip' || ext === '.7z') {
        try {
            const { stdout } = await execFileAsync(
                'tar',
                ['-xf', archivePath, '-O', innerPath],
                { encoding: 'buffer', maxBuffer: 25 * 1024 * 1024 }
            );
            return stdout;
        } catch (tarErr) {
            const stats = await fs.promises.stat(archivePath);
            if (stats.size < 2 * 1024 * 1024 * 1024) {
                const zip = new AdmZip(archivePath);
                const entry = zip.getEntry(innerPath);
                if (entry) return entry.getData();
            }
            throw tarErr;
        }
    }

    return null;
}

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url);
        let archivePath = searchParams.get('archivePath');
        let innerPath = searchParams.get('innerPath');
        const isFull = searchParams.get('full') === '1' || searchParams.get('full') === 'true';

        if (!archivePath || !innerPath) {
            return new Response('Parâmetros archivePath e innerPath obrigatórios.', { status: 400 });
        }

        if (innerPath.startsWith('@ARCHIVE:') && innerPath.includes('||')) {
            const [archHeader, realInner] = innerPath.split('||');
            const sibName = archHeader.replace('@ARCHIVE:', '');
            archivePath = path.join(path.dirname(archivePath), sibName);
            innerPath = realInner;
        }

        if (!fs.existsSync(archivePath)) {
            return new Response('Arquivo compactado não encontrado.', { status: 404 });
        }

        const archiveStats = await fs.promises.stat(archivePath);
        const mtimeMs = Math.floor(archiveStats.mtimeMs);
        const origExt = path.extname(innerPath).toLowerCase() || '.jpg';
        const cacheKey = md5Short(`${archivePath}|${mtimeMs}|${innerPath}|${isFull ? 'full' : 'thumb'}`);
        ensureCacheDir();

        // 1. Verificar cache em disco
        const thumbCachePath = path.join(CACHE_DIR, `${cacheKey}.webp`);
        const fullCachePath = path.join(CACHE_DIR, `${cacheKey}${origExt}`);

        if (!isFull && fs.existsSync(thumbCachePath)) {
            const cached = await fs.promises.readFile(thumbCachePath);
            return new Response(new Uint8Array(cached), {
                headers: {
                    'Content-Type': 'image/webp',
                    'Content-Length': cached.length.toString(),
                    'Cache-Control': 'public, max-age=86400, immutable',
                },
            });
        }

        if (fs.existsSync(fullCachePath)) {
            const cached = await fs.promises.readFile(fullCachePath);
            return new Response(new Uint8Array(cached), {
                headers: {
                    'Content-Type': mimeFromExt(origExt),
                    'Content-Length': cached.length.toString(),
                    'Cache-Control': 'public, max-age=86400, immutable',
                },
            });
        }

        // 2. Extrair do compactado de forma assíncrona
        const rawBuffer = await extractEntryBuffer(archivePath, innerPath, mtimeMs);
        if (!rawBuffer || rawBuffer.length === 0) {
            return new Response('Imagem vazia ou não encontrada no pacote.', { status: 404 });
        }

        // 3. Modo Full (Lightbox) ou arquivo já pequeno (<150KB)
        if (isFull || rawBuffer.length <= 150 * 1024) {
            fs.promises.writeFile(fullCachePath, rawBuffer).catch(() => {});
            return new Response(new Uint8Array(rawBuffer), {
                headers: {
                    'Content-Type': mimeFromExt(origExt),
                    'Content-Length': rawBuffer.length.toString(),
                    'Cache-Control': 'public, max-age=86400, immutable',
                },
            });
        }

        // 4. Modo Grade: gerar thumbnail 480x480> WebP (quality 75) via magick assíncrono
        const tempInPath = path.join(CACHE_DIR, `${cacheKey}_src${origExt}`);
        try {
            await fs.promises.writeFile(tempInPath, rawBuffer);
            await execFileAsync(
                'magick',
                [tempInPath, '-resize', '480x480>', '-quality', '75', '-define', 'webp:lossless=false', thumbCachePath],
                { timeout: 15000 }
            );
            fs.promises.unlink(tempInPath).catch(() => {});

            if (fs.existsSync(thumbCachePath)) {
                const thumbBuf = await fs.promises.readFile(thumbCachePath);
                return new Response(new Uint8Array(thumbBuf), {
                    headers: {
                        'Content-Type': 'image/webp',
                        'Content-Length': thumbBuf.length.toString(),
                        'Cache-Control': 'public, max-age=86400, immutable',
                    },
                });
            }
        } catch {
            fs.promises.unlink(tempInPath).catch(() => {});
        }

        // Fallback para buffer original se magick falhar
        fs.promises.writeFile(fullCachePath, rawBuffer).catch(() => {});
        return new Response(new Uint8Array(rawBuffer), {
            headers: {
                'Content-Type': mimeFromExt(origExt),
                'Content-Length': rawBuffer.length.toString(),
                'Cache-Control': 'public, max-age=86400, immutable',
            },
        });
    } catch (error: any) {
        console.error('Erro ao gerar thumbnail de compactado:', error);
        return new Response('Erro ao extrair miniatura: ' + error.message, { status: 500 });
    }
}
