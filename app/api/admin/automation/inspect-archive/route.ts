import { NextRequest, NextResponse } from 'next/server';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';

export const dynamic = 'force-dynamic';

const UNRAR_PATH = 'C:\\Program Files\\WinRAR\\UnRAR.exe';

interface InnerImage {
    innerPath: string;
    fileName: string;
    type: 'render_color' | 'render_grey' | 'dimension' | 'technical' | 'test_print' | 'other';
    score: number;
    isSuggestedCover?: boolean;
    isSuggestedHover?: boolean;
}

// Filtro para ignorar arquivos fantasmas do macOS e lixo de sistema
function isValidImageEntry(entryName: string, size?: number): boolean {
    const base = path.basename(entryName);
    // Ignora arquivos AppleDouble metadata forks (._*) e pastas do Mac
    if (base.startsWith('._') || base.startsWith('.')) return false;
    if (entryName.includes('__MACOSX')) return false;
    if (entryName.toLowerCase().includes('.ds_store')) return false;
    if (entryName.toLowerCase().includes('thumbs.db')) return false;
    if (size !== undefined && size < 2048) return false; // Menor que 2KB não é imagem real
    return /\.(jpg|jpeg|png|webp)$/i.test(base);
}

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url);
        const archivePath = searchParams.get('archivePath');

        if (!archivePath) {
            return NextResponse.json({ error: 'Parâmetro archivePath obrigatório.' }, { status: 400 });
        }

        if (!fs.existsSync(archivePath)) {
            return NextResponse.json({ error: `Arquivo não encontrado: ${archivePath}` }, { status: 404 });
        }

        const figureDir = path.dirname(archivePath);
        const primaryBaseName = path.basename(archivePath);
        const allSiblingArchives = fs.readdirSync(figureDir)
            .filter(f => /\.(rar|zip|7z)$/i.test(f))
            .sort((a, b) => {
                const aIsImg = /image|render|foto|pic|art/i.test(a) ? 0 : (a === primaryBaseName ? 1 : 2);
                const bIsImg = /image|render|foto|pic|art/i.test(b) ? 0 : (b === primaryBaseName ? 1 : 2);
                return aIsImg - bIsImg;
            });

        let rawEntries: Array<{ innerPath: string; fileName: string }> = [];

        const scanSingleArchive = (targetArchivePath: string, prefixWithArchiveName: boolean) => {
            const ext = path.extname(targetArchivePath).toLowerCase();
            const archBase = path.basename(targetArchivePath);
            const formatInner = (p: string) => prefixWithArchiveName ? `@ARCHIVE:${archBase}||${p}` : p;
            const foundBefore = rawEntries.length;

            if (ext === '.rar') {
                if (!fs.existsSync(UNRAR_PATH)) {
                    throw new Error('UnRAR.exe não encontrado em C:\\Program Files\\WinRAR');
                }
                const output = execSync(`"${UNRAR_PATH}" lb "${targetArchivePath}"`, { encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 });
                const lines = output.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
                lines.forEach(l => {
                    if (isValidImageEntry(l)) {
                        rawEntries.push({ innerPath: formatInner(l), fileName: path.basename(l) });
                    }
                });
            } else if (ext === '.zip' || ext === '.7z') {
                try {
                    const output = execSync(`tar -tf "${targetArchivePath}"`, {
                        encoding: 'utf-8',
                        maxBuffer: 25 * 1024 * 1024
                    });

                    const lines = output.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

                    for (const line of lines) {
                        const normalized = line.replace(/\\/g, '/');
                        if (normalized.endsWith('/')) continue;

                        if (isValidImageEntry(normalized)) {
                            rawEntries.push({ innerPath: formatInner(normalized), fileName: path.basename(normalized) });
                        } else if (/\.(zip)$/i.test(normalized) && !normalized.includes('__MACOSX') && !path.basename(normalized).startsWith('._')) {
                            const isLikelyRenders = /render|image|foto|pic|preview|art/i.test(normalized);
                            if (isLikelyRenders) {
                                try {
                                    const subBuffer = execSync(`tar -xf "${targetArchivePath}" -O "${line}"`, {
                                        maxBuffer: 60 * 1024 * 1024
                                    });
                                    const subZip = new AdmZip(subBuffer);
                                    const subEntries = subZip.getEntries();
                                    for (const sub of subEntries) {
                                        if (sub.isDirectory) continue;
                                        if (isValidImageEntry(sub.entryName, sub.header.size)) {
                                            rawEntries.push({
                                                innerPath: formatInner(`${normalized}::${sub.entryName}`),
                                                fileName: path.basename(sub.entryName)
                                            });
                                        }
                                    }
                                } catch (subErr) {
                                    console.warn('Erro ao abrir sub-zip:', line, subErr);
                                }
                            }
                        }
                    }
                } catch (zipErr: any) {
                    const stats = fs.statSync(targetArchivePath);
                    if (stats.size < 2 * 1024 * 1024 * 1024) {
                        const zip = new AdmZip(targetArchivePath);
                        const entries = zip.getEntries();
                        for (const entry of entries) {
                            if (entry.isDirectory) continue;
                            const name = entry.entryName;
                            if (isValidImageEntry(name, entry.header.size)) {
                                rawEntries.push({ innerPath: formatInner(name), fileName: path.basename(name) });
                            }
                        }
                    }
                }
            }

            return rawEntries.length - foundBefore;
        };

        for (const sibName of allSiblingArchives) {
            const sibPath = path.join(figureDir, sibName);
            const isDifferentFromPrimary = sibName !== primaryBaseName;
            try {
                const countAdded = scanSingleArchive(sibPath, isDifferentFromPrimary);
                // Se já encontrou fotos num arquivo dedicado de imagens (Images*.rar), não precisa varrer os RARs gigantes de STL
                if (countAdded > 0 && /image|render|foto|pic|art/i.test(sibName)) {
                    break;
                }
            } catch (e) {
                console.warn('Aviso ao inspecionar pacote irmão:', sibName, e);
            }
        }

        if (!rawEntries.length) {
            return NextResponse.json({
                success: true,
                totalImages: 0,
                images: []
            });
        }

        // Classificação heurística (evita falso positivo de "Pre-Supported" / "3 - Com suporte")
        const classifiedImages: InnerImage[] = rawEntries.map(item => {
            const cleanedInner = item.innerPath
                .toLowerCase()
                .replace(/pre[-_ ]?supported|presupported|unsupported|com suporte/g, ' ');
            const cleanFile = item.fileName
                .toLowerCase()
                .replace(/pre[-_ ]?supported|presupported|unsupported/g, ' ');
            const innerSubPath = cleanedInner.includes('||')
                ? cleanedInner.split('||').slice(1).join(' ')
                : cleanedInner;
            const fileName = item.fileName;
            let score = 50;
            let type: InnerImage['type'] = 'other';

            if (/test[-_ ]?print|\bprint(ed)?\b/.test(cleanedInner)) {
                type = 'test_print';
                score = 15;
            } else if (
                /\b(dimension|dimensions|size|measure|height|parts|cut|exploded|keyed|spec|specs|info|chart|scale)\b/.test(cleanFile) ||
                /\b(dimension|dimensions|size|measure|height|parts|cut|exploded|keyed|spec|specs|info|chart)\b/.test(innerSubPath)
            ) {
                type = 'dimension';
                score = 20;
            } else if (/\b(assembly|chitubox|support|wireframe)\b/.test(cleanFile) ||
                       /\b(assembly|chitubox|wireframe)\b/.test(cleanedInner)) {
                type = 'technical';
                score = 5;
            } else if (/\b(grey|clay|gray|sculpt)\b/.test(cleanedInner)) {
                type = 'render_grey';
                score = 35;
            } else if (/\b(color|render|final|promo|cover|beauty|photo)\b/.test(cleanedInner)) {
                type = 'render_color';
                score = 92;
            } else {
                type = 'render_color';
                score = 72;
            }

            // Bônus se contiver "1" ou "01" ou "main" ou "cover"
            if (cleanFile.includes('cover') || cleanFile.includes('(1)') || cleanFile.includes('01.') || cleanFile.includes('_01') || cleanFile.includes('main')) {
                score += 15;
            }

            // Penaliza levemente NSFW para não pré-selecionar automaticamente como capa principal
            if (/\bnsfw\b|nude|topless/.test(cleanedInner)) {
                score -= 18;
            }

            return {
                innerPath: item.innerPath,
                fileName,
                type,
                score
            };
        });

        // Ordena por pontuação (melhores primeiro)
        classifiedImages.sort((a, b) => b.score - a.score);

        // Marca a primeira como Capa apenas (Hover é 100% opcional)
        if (classifiedImages.length > 0) {
            classifiedImages[0].isSuggestedCover = true;
        }

        return NextResponse.json({
            success: true,
            archivePath,
            folderPath: figureDir,
            totalImages: classifiedImages.length,
            images: classifiedImages
        });
    } catch (error: any) {
        console.error('Erro ao inspecionar compactado:', error);
        return NextResponse.json({ error: error.message || 'Erro ao inspecionar compactado.' }, { status: 500 });
    }
}
