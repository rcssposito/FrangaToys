import { NextRequest, NextResponse } from 'next/server';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';

export const dynamic = 'force-dynamic';

const UNRAR_PATH = 'C:\\Program Files\\WinRAR\\UnRAR.exe';

function applyFolderSelfContainedIcon(figureDir: string, sourceImagePath: string) {
    try {
        const localIconPath = path.join(figureDir, 'folder.ico');
        const desktopIniPath = path.join(figureDir, 'desktop.ini');

        if (fs.existsSync(localIconPath)) {
            try { execSync(`attrib -s -h -r "${localIconPath}"`); } catch {}
            try { fs.unlinkSync(localIconPath); } catch {}
        }

        // Gera o folder.ico 256x256 multi-resolução padrão do Windows
        execSync(
            `magick "${sourceImagePath}" -background none -resize 256x256 -gravity center -extent 256x256 -define icon:auto-resize="256,128,64,48,32,16" "${localIconPath}"`,
            { stdio: 'ignore' }
        );

        if (fs.existsSync(localIconPath)) {
            try { execSync(`attrib +h +s "${localIconPath}"`); } catch {}

            if (fs.existsSync(desktopIniPath)) {
                try { execSync(`attrib -s -h -r "${desktopIniPath}"`); } catch {}
                try { fs.unlinkSync(desktopIniPath); } catch {}
            }

            // Grava desktop.ini em UTF-16LE (Unicode) com linha inicial em branco
            const iniContent = `\r\n[.ShellClassInfo]\r\nIconResource=folder.ico,0\r\n`;
            const bom = Buffer.from([0xFF, 0xFE]);
            const bodyBuf = Buffer.from(iniContent, 'utf16le');
            fs.writeFileSync(desktopIniPath, Buffer.concat([bom, bodyBuf]));

            try { execSync(`attrib +s +h "${desktopIniPath}"`); } catch {}
            try { execSync(`attrib +r "${figureDir}"`); } catch {}
        }
    } catch (err) {
        console.warn('Aviso ao gerar icone da pasta:', err);
    }
}

function optimizeAnyImageToWebp(figureDir: string, targetBaseName: string, rawImagePath: string): string {
    const finalWebpPath = path.join(figureDir, `${targetBaseName}.webp`);
    const tempWebpPath = path.join(figureDir, `${targetBaseName}.tmp.webp`);

    try {
        execSync(
            `magick "${rawImagePath}" -resize "2000x2000>" -quality 80 -define webp:lossless=false "${tempWebpPath}"`,
            { stdio: 'ignore' }
        );

        if (fs.existsSync(tempWebpPath)) {
            const stats = fs.statSync(tempWebpPath);
            if (stats.size > 1024 * 1024) {
                execSync(
                    `magick "${rawImagePath}" -resize "1920x1920>" -quality 60 -define webp:lossless=false "${tempWebpPath}"`,
                    { stdio: 'ignore' }
                );
            }

            if (fs.existsSync(finalWebpPath)) {
                try { fs.unlinkSync(finalWebpPath); } catch {}
            }
            fs.renameSync(tempWebpPath, finalWebpPath);

            if (rawImagePath.toLowerCase() !== finalWebpPath.toLowerCase() && fs.existsSync(rawImagePath)) {
                try { fs.unlinkSync(rawImagePath); } catch {}
            }

            return finalWebpPath;
        }
    } catch (err) {
        if (fs.existsSync(tempWebpPath)) {
            try { fs.unlinkSync(tempWebpPath); } catch {}
        }
        console.warn(`Aviso ao converter ${targetBaseName} para WebP na extração:`, err);
    }

    return rawImagePath;
}

function optimizeCoverToWebpInPlace(figureDir: string, figureName: string, rawCoverPath: string): string {
    return optimizeAnyImageToWebp(figureDir, figureName, rawCoverPath);
}

function decodeExternalBase64Image(
    dataUrlOrBase64: string,
    fallbackExt = '.png'
): { buffer: Buffer; ext: string } {
    const match = dataUrlOrBase64.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,([\s\S]+)$/);
    if (match) {
        const mimeSub = match[1].toLowerCase();
        let ext = fallbackExt;
        if (mimeSub.includes('webp')) ext = '.webp';
        else if (mimeSub.includes('jpeg') || mimeSub.includes('jpg')) ext = '.jpg';
        else if (mimeSub.includes('png')) ext = '.png';
        return { buffer: Buffer.from(match[2], 'base64'), ext };
    }
    const cleanExt = fallbackExt.startsWith('.') ? fallbackExt : `.${fallbackExt}`;
    return { buffer: Buffer.from(dataUrlOrBase64, 'base64'), ext: cleanExt };
}

interface SelectedImageInput {
    source: 'archive' | 'external';
    innerPath?: string;
    base64?: string;
    ext?: string;
}

function escapeRegExp(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanOldExtraGalleryImages(figureDir: string, figureName: string) {
    try {
        const pattern = new RegExp(`^${escapeRegExp(figureName)}_(\\d+)\\.(webp|jpg|jpeg|png)$`, 'i');
        for (const f of fs.readdirSync(figureDir)) {
            const m = f.match(pattern);
            if (m && parseInt(m[1], 10) >= 2) {
                try { fs.unlinkSync(path.join(figureDir, f)); } catch {}
            }
        }
    } catch {}
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const {
            archivePath,
            figureDir: directFigureDir,
            figureName,
            coverInnerPath,
            hoverInnerPath,
            externalImageBase64,
            externalImageExt,
            externalHoverBase64,
            externalHoverExt,
            selectedImages,
        } = body as {
            archivePath?: string;
            figureDir?: string;
            figureName?: string;
            coverInnerPath?: string;
            hoverInnerPath?: string;
            externalImageBase64?: string;
            externalImageExt?: string;
            externalHoverBase64?: string;
            externalHoverExt?: string;
            selectedImages?: SelectedImageInput[];
        };

        const figureDir = directFigureDir || (archivePath ? path.dirname(archivePath) : '');
        const hasGalleryArray = Array.isArray(selectedImages) && selectedImages.length > 0;

        if (!figureDir || !figureName || (!hasGalleryArray && !coverInnerPath && !externalImageBase64)) {
            return NextResponse.json({ error: 'Parâmetros obrigatórios ausentes.' }, { status: 400 });
        }

        if (!fs.existsSync(figureDir)) {
            return NextResponse.json({ error: `Pasta da figura não encontrada: ${figureDir}` }, { status: 404 });
        }

        // Função para extrair um arquivo do compactado para o destino (suporta múltiplos RARs na mesma pasta)
        const extractImageToFile = (rawInnerPath: string, destFile: string) => {
            if (!archivePath) {
                throw new Error('archivePath não informado para extrair imagem do compactado.');
            }
            let targetArchive = archivePath;
            let innerPath = rawInnerPath;
            if (innerPath.startsWith('@ARCHIVE:') && innerPath.includes('||')) {
                const [archHeader, realInner] = innerPath.split('||');
                const sibName = archHeader.replace('@ARCHIVE:', '');
                targetArchive = path.join(figureDir, sibName);
                innerPath = realInner;
            }
            const ext = path.extname(targetArchive).toLowerCase();

            if (innerPath.includes('::')) {
                const [nestedArchiveName, targetImageName] = innerPath.split('::');
                let nestedBuffer: Buffer;

                if (ext === '.rar') {
                    nestedBuffer = execSync(`"${UNRAR_PATH}" p -inul "${targetArchive}" "${nestedArchiveName}"`, {
                        maxBuffer: 60 * 1024 * 1024
                    });
                } else {
                    nestedBuffer = execSync(`tar -xf "${targetArchive}" -O "${nestedArchiveName}"`, {
                        maxBuffer: 60 * 1024 * 1024
                    });
                }

                const nestedZip = new AdmZip(nestedBuffer);
                const imgEntry = nestedZip.getEntry(targetImageName);
                if (!imgEntry) throw new Error('Imagem não encontrada no sub-compactado.');
                fs.writeFileSync(destFile, imgEntry.getData());
            } else if (ext === '.rar') {
                execSync(`"${UNRAR_PATH}" e -y -inul "${targetArchive}" "${innerPath}" "${path.dirname(destFile)}\\"`);
                const extractedName = path.basename(innerPath);
                const extractedPath = path.join(path.dirname(destFile), extractedName);
                if (fs.existsSync(extractedPath) && extractedPath.toLowerCase() !== destFile.toLowerCase()) {
                    if (fs.existsSync(destFile)) fs.unlinkSync(destFile);
                    fs.renameSync(extractedPath, destFile);
                }
            } else {
                try {
                    const imgBuffer = execSync(`tar -xf "${targetArchive}" -O "${innerPath}"`, {
                        maxBuffer: 30 * 1024 * 1024
                    });
                    fs.writeFileSync(destFile, imgBuffer);
                } catch (tarErr) {
                    const stats = fs.statSync(targetArchive);
                    if (stats.size < 2 * 1024 * 1024 * 1024) {
                        const zip = new AdmZip(targetArchive);
                        const entry = zip.getEntry(innerPath);
                        if (!entry) throw new Error('Imagem não encontrada no ZIP.');
                        fs.writeFileSync(destFile, entry.getData());
                    } else {
                        throw tarErr;
                    }
                }
            }
        };

        // Fluxo multi-imagens ordenado (selectedImages: 0 = Capa, 1 = _2 Hover, 2+ = _3, _4... Galeria)
        if (hasGalleryArray && selectedImages) {
            cleanOldExtraGalleryImages(figureDir, figureName);

            let finalCoverPath = '';
            let finalHoverPath: string | null = null;
            const extraExtracted: string[] = [];

            for (let i = 0; i < selectedImages.length; i++) {
                const item = selectedImages[i];
                const targetBaseName = i === 0 ? figureName : `${figureName}_${i + 1}`;
                let rawPath = '';

                if (item.source === 'external' && item.base64) {
                    const { buffer, ext } = decodeExternalBase64Image(item.base64, item.ext || '.png');
                    rawPath = path.join(figureDir, `${targetBaseName}${ext}`);
                    fs.writeFileSync(rawPath, buffer);
                } else if (item.innerPath) {
                    const ext = path.extname(item.innerPath).toLowerCase() || '.jpg';
                    rawPath = path.join(figureDir, `${targetBaseName}${ext}`);
                    extractImageToFile(item.innerPath, rawPath);
                } else {
                    continue;
                }

                const finalWebpPath = optimizeAnyImageToWebp(figureDir, targetBaseName, rawPath);

                if (i === 0) {
                    finalCoverPath = finalWebpPath;
                    applyFolderSelfContainedIcon(figureDir, finalCoverPath);
                } else if (i === 1) {
                    finalHoverPath = finalWebpPath;
                } else {
                    extraExtracted.push(finalWebpPath);
                }
            }

            return NextResponse.json({
                success: true,
                figureName,
                coverExtracted: finalCoverPath,
                hoverExtracted: finalHoverPath,
                extraExtracted,
                totalExtracted: (finalCoverPath ? 1 : 0) + (finalHoverPath ? 1 : 0) + extraExtracted.length,
            });
        }

        // Fluxo legado (Capa + Hover opcional)
        // 1. Extrai a Capa (ou grava a imagem externa enviada/colada) para a pasta da figura
        let rawCoverPath = '';
        if (externalImageBase64) {
            const { buffer, ext } = decodeExternalBase64Image(externalImageBase64, externalImageExt || '.png');
            rawCoverPath = path.join(figureDir, `${figureName}${ext}`);
            fs.writeFileSync(rawCoverPath, buffer);
        } else if (coverInnerPath) {
            const coverExt = path.extname(coverInnerPath).toLowerCase() || '.jpg';
            rawCoverPath = path.join(figureDir, `${figureName}${coverExt}`);
            extractImageToFile(coverInnerPath, rawCoverPath);
        }

        // 2. Já otimiza para .webp e aplica o folder.ico oculto IMEDIATAMENTE (antes do Windows Explorer cachear a pasta amarela!)
        const finalCoverPath = optimizeCoverToWebpInPlace(figureDir, figureName, rawCoverPath);
        applyFolderSelfContainedIcon(figureDir, finalCoverPath);

        // 3. Extrai o Hover (se houver) para a pasta da figura
        let finalHoverPath: string | null = null;
        if (externalHoverBase64) {
            const { buffer, ext } = decodeExternalBase64Image(externalHoverBase64, externalHoverExt || '.png');
            finalHoverPath = path.join(figureDir, `${figureName}_2${ext}`);
            fs.writeFileSync(finalHoverPath, buffer);
        } else if (hoverInnerPath) {
            const hoverExt = path.extname(hoverInnerPath).toLowerCase() || '.jpg';
            finalHoverPath = path.join(figureDir, `${figureName}_2${hoverExt}`);
            extractImageToFile(hoverInnerPath, finalHoverPath);
        }

        return NextResponse.json({
            success: true,
            figureName,
            coverExtracted: finalCoverPath,
            hoverExtracted: finalHoverPath,
            extraExtracted: [],
            totalExtracted: (finalCoverPath ? 1 : 0) + (finalHoverPath ? 1 : 0),
        });
    } catch (error: any) {
        console.error('Erro ao extrair imagem escolhida:', error);
        return NextResponse.json({ error: error.message || 'Erro ao extrair imagem.' }, { status: 400 });
    }
}
