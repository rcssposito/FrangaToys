import { NextRequest, NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { requireRoles } from '@/lib/server-auth';
import { supabaseAdmin as supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const execFileAsync = promisify(execFile);
const UNRAR_PATH = 'C:\\Program Files\\WinRAR\\UnRAR.exe';

const GEMINI_VISION_MODELS = [
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-2.5-flash',
];

function mimeFromExt(ext: string): string {
    const lower = ext.toLowerCase();
    if (lower === '.png') return 'image/png';
    if (lower === '.webp') return 'image/webp';
    return 'image/jpeg';
}

function normalizeStr(v: string): string {
    return (v || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
}

function cleanJsonResponse(raw: string): string {
    const trimmed = raw.trim();
    const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence && fence[1]) return fence[1].trim();
    const startObj = trimmed.indexOf('{');
    const endObj = trimmed.lastIndexOf('}');
    if (startObj !== -1 && endObj !== -1 && endObj > startObj) {
        return trimmed.slice(startObj, endObj + 1);
    }
    return trimmed;
}

async function extractEntryBuffer(archivePath: string, innerPath: string): Promise<Buffer | null> {
    let targetArchive = archivePath;
    let targetInner = innerPath;

    if (targetInner.startsWith('@ARCHIVE:') && targetInner.includes('||')) {
        const [archHeader, realInner] = targetInner.split('||');
        const sibName = archHeader.replace('@ARCHIVE:', '');
        targetArchive = path.join(path.dirname(archivePath), sibName);
        targetInner = realInner;
    }

    if (!fs.existsSync(targetArchive)) {
        throw new Error(`Compactado não encontrado: ${targetArchive}`);
    }

    const ext = path.extname(targetArchive).toLowerCase();

    if (targetInner.includes('::')) {
        const [nestedArchiveName, targetImageName] = targetInner.split('::');
        let nestedBuffer: Buffer;
        if (ext === '.rar') {
            if (!fs.existsSync(UNRAR_PATH)) throw new Error('UnRAR.exe não encontrado.');
            const { stdout } = await execFileAsync(
                UNRAR_PATH,
                ['p', '-inul', targetArchive, nestedArchiveName],
                { encoding: 'buffer', maxBuffer: 65 * 1024 * 1024 }
            );
            nestedBuffer = stdout;
        } else {
            const { stdout } = await execFileAsync(
                'tar',
                ['-xf', targetArchive, '-O', nestedArchiveName],
                { encoding: 'buffer', maxBuffer: 65 * 1024 * 1024 }
            );
            nestedBuffer = stdout;
        }
        const nestedZip = new AdmZip(nestedBuffer);
        const entry = nestedZip.getEntry(targetImageName);
        return entry ? entry.getData() : null;
    }

    if (ext === '.rar') {
        if (!fs.existsSync(UNRAR_PATH)) throw new Error('UnRAR.exe não encontrado.');
        const { stdout } = await execFileAsync(
            UNRAR_PATH,
            ['p', '-inul', targetArchive, targetInner],
            { encoding: 'buffer', maxBuffer: 25 * 1024 * 1024 }
        );
        return stdout;
    }

    if (ext === '.zip' || ext === '.7z') {
        try {
            const { stdout } = await execFileAsync(
                'tar',
                ['-xf', targetArchive, '-O', targetInner],
                { encoding: 'buffer', maxBuffer: 25 * 1024 * 1024 }
            );
            return stdout;
        } catch {
            const stats = await fs.promises.stat(targetArchive);
            if (stats.size < 2 * 1024 * 1024 * 1024) {
                const zip = new AdmZip(targetArchive);
                const entry = zip.getEntry(targetInner);
                if (entry) return entry.getData();
            }
        }
    }

    return null;
}

async function shrinkBufferIfLarge(buffer: Buffer, origExt: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const origMime = mimeFromExt(origExt);
    if (buffer.length <= 1.5 * 1024 * 1024) {
        return { buffer, mimeType: origMime };
    }

    const tmpIn = path.join(os.tmpdir(), `franga_dim_in_${Date.now()}${origExt || '.jpg'}`);
    const tmpOut = path.join(os.tmpdir(), `franga_dim_out_${Date.now()}.jpg`);
    try {
        await fs.promises.writeFile(tmpIn, buffer);
        await execFileAsync('magick', [tmpIn, '-resize', '1600x1600>', '-quality', '85', tmpOut], {
            timeout: 12000,
        });
        if (fs.existsSync(tmpOut)) {
            const small = await fs.promises.readFile(tmpOut);
            return { buffer: small, mimeType: 'image/jpeg' };
        }
    } catch {
        // fallback para imagem original se magick falhar
    } finally {
        fs.promises.unlink(tmpIn).catch(() => {});
        fs.promises.unlink(tmpOut).catch(() => {});
    }
    return { buffer, mimeType: origMime };
}

function normalizeScaleValues(raw: {
    altura_cm?: number | null;
    largura_cm?: number | null;
    profundidade_cm?: number | null;
    label?: string;
    raw_dimensions?: string;
}) {
    const altura = raw.altura_cm ? Math.max(0, Math.round(Number(raw.altura_cm))) : 0;
    const h1 = raw.largura_cm ? Math.max(0, Math.round(Number(raw.largura_cm))) : 0;
    const h2 = raw.profundidade_cm ? Math.max(0, Math.round(Number(raw.profundidade_cm))) : 0;
    const largura = Math.max(h1, h2);
    const profundidade = Math.min(h1, h2);
    return {
        label: String(raw.label || '').trim(),
        altura_cm: altura,
        largura_cm: largura,
        profundidade_cm: profundidade,
        raw_dimensions: String(raw.raw_dimensions || '').trim(),
    };
}

async function resolveOfficialStudioName(detected: string): Promise<string> {
    if (!detected) return '';
    const normDetected = normalizeStr(detected);
    if (!normDetected) return '';

    const { data: studios } = await supabase
        .from('studios')
        .select('nome')
        .neq('id', 0)
        .not('nome', 'is', null);

    const names = (studios || []).map((s: any) => String(s.nome || '').trim()).filter(Boolean);
    const exact = names.find((n) => normalizeStr(n) === normDetected);
    if (exact) return exact;

    const partial = names.find((n) => {
        const normN = normalizeStr(n);
        return normN.includes(normDetected) || normDetected.includes(normN);
    });
    return partial || '';
}

async function saveDimensionsToMetaFile(
    targetDir: string,
    payload: {
        altura_cm: number;
        largura_cm: number;
        profundidade_cm: number;
        raw_dimensions?: string;
        scale_label?: string;
        studio_detectado?: string;
    }
): Promise<boolean> {
    if (!targetDir || !fs.existsSync(targetDir)) return false;
    try {
        const metaPath = path.join(targetDir, '.franga-meta.json');
        let current: Record<string, any> = {};
        if (fs.existsSync(metaPath)) {
            try {
                current = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
            } catch {}
        }

        let updatedStudio = String(current.studio || '').trim();
        if (!updatedStudio && payload.studio_detectado) {
            updatedStudio = await resolveOfficialStudioName(payload.studio_detectado);
        }

        const nextMeta = {
            ...current,
            studio: updatedStudio,
            altura_cm: payload.altura_cm,
            largura_cm: payload.largura_cm,
            profundidade_cm: payload.profundidade_cm,
            raw_dimensions: payload.raw_dimensions || '',
            scale_label: payload.scale_label || '',
            updatedAt: new Date().toISOString(),
        };
        fs.writeFileSync(metaPath, JSON.stringify(nextMeta, null, 2), 'utf8');
        return true;
    } catch {
        return false;
    }
}

export async function POST(req: NextRequest) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'pricing']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const body = await req.json();
        const {
            archivePath,
            innerPath,
            externalImageBase64,
            figureDir,
            saveToMeta = true,
            applyScaleOnly,
        } = body as {
            archivePath?: string;
            innerPath?: string;
            externalImageBase64?: string;
            figureDir?: string;
            saveToMeta?: boolean;
            applyScaleOnly?: {
                altura_cm: number;
                largura_cm: number;
                profundidade_cm: number;
                raw_dimensions?: string;
                scale_label?: string;
            };
        };

        const targetDir = figureDir || (archivePath ? path.dirname(archivePath) : '');

        // Atalho para trocar entre escalas já detectadas sem chamar IA novamente
        if (applyScaleOnly && targetDir) {
            const norm = normalizeScaleValues({
                altura_cm: applyScaleOnly.altura_cm,
                largura_cm: applyScaleOnly.largura_cm,
                profundidade_cm: applyScaleOnly.profundidade_cm,
                raw_dimensions: applyScaleOnly.raw_dimensions,
                label: applyScaleOnly.scale_label,
            });
            const savedToMeta = await saveDimensionsToMetaFile(targetDir, {
                ...norm,
                scale_label: norm.label,
            });
            return NextResponse.json({ success: true, ...norm, scale_label: norm.label, savedToMeta });
        }

        const geminiKey = process.env.GEMINI_API_KEY;
        if (!geminiKey) {
            return NextResponse.json({ error: 'GEMINI_API_KEY não configurada no ambiente.' }, { status: 500 });
        }

        let mimeType = 'image/jpeg';
        let base64Data = '';

        if (externalImageBase64) {
            const match = externalImageBase64.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,([\s\S]+)$/);
            if (match) {
                mimeType = `image/${match[1].toLowerCase()}`;
                base64Data = match[2];
            } else {
                base64Data = externalImageBase64;
            }
        } else if (archivePath && innerPath) {
            const rawBuf = await extractEntryBuffer(archivePath, innerPath);
            if (!rawBuf || rawBuf.length === 0) {
                return NextResponse.json({ error: 'Não foi possível extrair a imagem do pacote.' }, { status: 404 });
            }
            const ext = path.extname(innerPath).toLowerCase() || '.jpg';
            const prepared = await shrinkBufferIfLarge(rawBuf, ext);
            mimeType = prepared.mimeType;
            base64Data = prepared.buffer.toString('base64');
        } else {
            return NextResponse.json({ error: 'Informe externalImageBase64 ou archivePath + innerPath.' }, { status: 400 });
        }

        const prompt = `Você é um especialista em modelagem e impressão 3D de colecionáveis.
Analise esta imagem técnica / de escala de uma estatueta 3D e extraia com máxima precisão as dimensões físicas da peça montada.

REGRAS OBRIGATÓRIAS:
1. Identifique a ALTURA vertical (linha vertical, "H", ou maior eixo vertical) e as duas medidas horizontais da base ("W", "L", "D").
2. Converta as medidas para CENTÍMETROS arredondando para o número inteiro mais próximo:
   - Se estiver em milímetros (ex: "184 mm" -> 18 cm; "286mm" -> 29 cm; "96 mm" -> 10 cm; "79 mm" -> 8 cm; "66mm" -> 7 cm).
   - Se estiver em polegadas / inches (1 in = 2.54 cm, ex: 10" -> 25 cm).
   - "altura_cm" = eixo vertical arredondado.
   - "largura_cm" = a MAIOR entre as duas medidas horizontais da base.
   - "profundidade_cm" = a MENOR entre as duas medidas horizontais da base.
3. Se a imagem mostrar mais de uma escala (ex: 1:6 e 1:10, ou Chibi + Normal), preencha o array "scales" com TODAS as opções encontradas e coloque a escala principal/padrão (ou 1:10/única) nos campos principais da raiz.
4. Se houver logo ou marca d'água do estúdio modelador na imagem (ex: "Bulkamancer", "Nomnom Figures", "H3LL Creator", "CA3D", "3Dmoonn", "Kaidan 3D", "Tanuki Figures", "LA Figures", "NYMPHA 3D", "Ryodan Studio", "Chibi Land"), preencha "studio_detectado"; caso contrário retorne "".

Retorne APENAS um JSON válido no formato:
{
  "altura_cm": 18,
  "largura_cm": 10,
  "profundidade_cm": 8,
  "raw_dimensions": "184 x 96 x 79 mm",
  "scale_label": "1:10",
  "studio_detectado": "H3LL Creator",
  "confianca": 0.98,
  "scales": [
    {
      "label": "1:10",
      "altura_cm": 18,
      "largura_cm": 10,
      "profundidade_cm": 8,
      "raw_dimensions": "184 x 96 x 79 mm"
    }
  ]
}`;

        let rawJsonText = '';
        let modelUsed = '';
        const errors: string[] = [];

        for (const modelId of GEMINI_VISION_MODELS) {
            try {
                const res = await fetch(
                    `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${geminiKey}`,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        signal: AbortSignal.timeout(15000),
                        body: JSON.stringify({
                            contents: [
                                {
                                    parts: [
                                        { text: prompt },
                                        {
                                            inline_data: {
                                                mime_type: mimeType,
                                                data: base64Data,
                                            },
                                        },
                                    ],
                                },
                            ],
                            generationConfig: { responseMimeType: 'application/json' },
                        }),
                    }
                );

                if (!res.ok) {
                    errors.push(`${modelId}: HTTP ${res.status}`);
                    continue;
                }
                const data = await res.json();
                const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
                if (text) {
                    rawJsonText = text;
                    modelUsed = modelId;
                    break;
                }
            } catch (err: any) {
                errors.push(`${modelId}: ${err.message}`);
            }
        }

        if (!rawJsonText) {
            return NextResponse.json(
                { error: `Nenhum modelo Gemini Vision respondeu (${errors.join(', ')})` },
                { status: 502 }
            );
        }

        const parsed = JSON.parse(cleanJsonResponse(rawJsonText));
        const primary = normalizeScaleValues({
            altura_cm: parsed.altura_cm,
            largura_cm: parsed.largura_cm,
            profundidade_cm: parsed.profundidade_cm,
            label: parsed.scale_label,
            raw_dimensions: parsed.raw_dimensions,
        });

        const scales = Array.isArray(parsed.scales)
            ? parsed.scales
                  .map((s: any) => normalizeScaleValues(s))
                  .filter((s: any) => s.altura_cm > 0)
            : [];

        if (primary.altura_cm <= 0) {
            return NextResponse.json(
                { error: 'A IA não conseguiu identificar medidas válidas nesta imagem.' },
                { status: 422 }
            );
        }

        const studioDetectado = String(parsed.studio_detectado || '').trim();
        let savedToMeta = false;
        if (saveToMeta && targetDir) {
            savedToMeta = await saveDimensionsToMetaFile(targetDir, {
                altura_cm: primary.altura_cm,
                largura_cm: primary.largura_cm,
                profundidade_cm: primary.profundidade_cm,
                raw_dimensions: primary.raw_dimensions,
                scale_label: primary.label,
                studio_detectado: studioDetectado,
            });
        }

        return NextResponse.json({
            success: true,
            modelUsed,
            altura_cm: primary.altura_cm,
            largura_cm: primary.largura_cm,
            profundidade_cm: primary.profundidade_cm,
            raw_dimensions: primary.raw_dimensions,
            scale_label: primary.label,
            studio_detectado: studioDetectado,
            confianca: parsed.confianca ?? 0.95,
            scales,
            savedToMeta,
        });
    } catch (err: any) {
        console.error('[ExtractDimensions Error]:', err);
        return NextResponse.json(
            { error: err.message || 'Erro ao extrair dimensões da imagem' },
            { status: 500 }
        );
    }
}
