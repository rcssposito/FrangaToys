import { NextRequest, NextResponse } from 'next/server';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { requireRoles } from '@/lib/server-auth';
import { supabaseAdmin as supabase } from '@/lib/supabase';
import { uploadToR2 } from '@/lib/storage';
import { mirrorCatalogToSheets } from '@/lib/google-sheets';

export const dynamic = 'force-dynamic';

const DEFAULT_BASE_ROOT = 'D:\\rcssp\\Downloads\\3d\\3 - Com suporte';
const VALID_CATEGORIES = ['Anime', 'Games', 'Marvel', 'DC', 'Random'] as const;

const GEMINI_MODELS_TO_TRY = [
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-2.5-flash',
    'gemini-3-flash-preview',
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash-lite',
];

const GROQ_MODELS_TO_TRY = [
    'openai/gpt-oss-120b',
    'qwen/qwen3.8-27b',
    'openai/gpt-oss-20b',
    'allam-2-7b',
];

function toCleanFileName(name: string): string {
    return name
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\w-]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '');
}

function generateCleanSlug(text: string): string {
    if (!text) return '';
    return text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function mapCategoryFolder(folderName: string): (typeof VALID_CATEGORIES)[number] | null {
    const cleaned = folderName.replace(/^\d+\s*-\s*/, '').trim().toLowerCase();
    return VALID_CATEGORIES.find((c) => c.toLowerCase() === cleaned) || null;
}

function contentTypeFromExt(ext: string): string {
    const lower = ext.toLowerCase();
    if (lower === '.png') return 'image/png';
    if (lower === '.jpg' || lower === '.jpeg') return 'image/jpeg';
    return 'image/webp';
}

function readImageBufferAsWebpIfPossible(filePath: string): { buffer: Buffer; ext: string; contentType: string } {
    const rawExt = path.extname(filePath).toLowerCase() || '.webp';
    const rawBuffer = fs.readFileSync(filePath);

    if (rawExt === '.webp') {
        return { buffer: rawBuffer, ext: '.webp', contentType: 'image/webp' };
    }

    const tempWebp = path.join(os.tmpdir(), `franga_${Date.now()}_${Math.random().toString(36).slice(2)}.webp`);
    try {
        execFileSync(
            'magick',
            [filePath, '-resize', '2000x2000>', '-quality', '85', '-define', 'webp:lossless=false', tempWebp],
            { stdio: 'ignore', timeout: 15000, windowsHide: true }
        );
        if (fs.existsSync(tempWebp)) {
            const converted = fs.readFileSync(tempWebp);
            try { fs.unlinkSync(tempWebp); } catch {}
            return { buffer: converted, ext: '.webp', contentType: 'image/webp' };
        }
    } catch {
        if (fs.existsSync(tempWebp)) {
            try { fs.unlinkSync(tempWebp); } catch {}
        }
    }

    return { buffer: rawBuffer, ext: rawExt, contentType: contentTypeFromExt(rawExt) };
}

function cleanJsonObjectResponse(raw: string): string {
    const trimmed = raw.trim();
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch && fenceMatch[1]) {
        return fenceMatch[1].trim();
    }
    const startIdx = trimmed.indexOf('[');
    const endIdx = trimmed.lastIndexOf(']');
    if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
        return trimmed.slice(startIdx, endIdx + 1);
    }
    return trimmed;
}

async function generateBatchSynonyms(
    items: Array<{ id: number; nome: string; slug: string }>
): Promise<Array<{ figura_slug: string; sinonimos: string }>> {
    if (items.length === 0) return [];
    const geminiKey = process.env.GEMINI_API_KEY;
    const groqKey = process.env.GROQ_API_KEY;
    if (!geminiKey && !groqKey) return [];

    const payloadList = items.map((it) => ({ slug: it.slug, nome: it.nome }));
    const prompt = `Você é um especialista em E-commerce de Colecionáveis de Cultura Pop.
Para cada produto da lista abaixo, gere até 10 termos de busca altamente específicos separados por vírgula (personagens relacionados, transformações, golpes, nome da obra em português e inglês, autor/estúdio se famoso).
PROIBIDO usar termos genéricos como: "action figure", "boneco", "estatueta", "figura de ação", "miniatura", "impressão 3d", "colecionável".

Retorne APENAS um array JSON válido no formato:
[
  { "slug": "slug-exato-da-entrada", "sinonimos": "termo1, termo2, termo3, ..." }
]

PRODUTOS:
${JSON.stringify(payloadList)}`;

    let rawText: string | null = null;

    if (geminiKey) {
        for (const modelId of GEMINI_MODELS_TO_TRY) {
            try {
                const res = await fetch(
                    `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${geminiKey}`,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        signal: AbortSignal.timeout(12000),
                        body: JSON.stringify({
                            contents: [{ parts: [{ text: prompt }] }],
                            generationConfig: { responseMimeType: 'application/json' },
                        }),
                    }
                );
                if (!res.ok) continue;
                const data = await res.json();
                const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
                if (text) {
                    rawText = text;
                    break;
                }
            } catch {}
        }
    }

    if (!rawText && groqKey) {
        for (const gModel of GROQ_MODELS_TO_TRY) {
            try {
                const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${groqKey}`,
                        'Content-Type': 'application/json',
                    },
                    signal: AbortSignal.timeout(12000),
                    body: JSON.stringify({
                        model: gModel,
                        messages: [{ role: 'user', content: prompt }],
                        temperature: 0.3,
                    }),
                });
                if (!res.ok) continue;
                const data = await res.json();
                const text = data.choices?.[0]?.message?.content;
                if (text) {
                    rawText = text;
                    break;
                }
            } catch {}
        }
    }

    if (!rawText) return [];

    try {
        const parsed = JSON.parse(cleanJsonObjectResponse(rawText));
        if (!Array.isArray(parsed)) return [];
        const validSlugs = new Set(items.map((i) => i.slug));
        return parsed
            .filter((p: any) => p && typeof p.slug === 'string' && validSlugs.has(p.slug) && typeof p.sinonimos === 'string' && p.sinonimos.trim())
            .map((p: any) => ({
                figura_slug: p.slug,
                sinonimos: p.sinonimos.trim(),
            }));
    } catch {
        return [];
    }
}

export async function GET(req: NextRequest) {
    try {
        const sessionOrResponse = await requireRoles(['admin']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const { searchParams } = new URL(req.url);
        const baseRoot = searchParams.get('folderPath') || DEFAULT_BASE_ROOT;

        // 1. Nomes já publicados no Supabase (paginado)
        const existingNames = new Set<string>();
        let from = 0;
        const step = 1000;
        while (true) {
            const { data, error } = await supabase
                .from('figuras')
                .select('nome')
                .order('id', { ascending: true })
                .range(from, from + step - 1);
            if (error) throw error;
            if (!data || data.length === 0) break;
            for (const row of data) {
                if (row.nome) existingNames.add(String(row.nome).trim().toLowerCase());
            }
            if (data.length < step) break;
            from += step;
        }

        // 2. Lista oficial de estúdios
        const { data: studiosRows, error: studiosErr } = await supabase
            .from('studios')
            .select('id, nome')
            .neq('id', 0)
            .not('nome', 'is', null)
            .order('nome', { ascending: true });

        if (studiosErr) throw studiosErr;

        const studios = Array.from(
            new Set((studiosRows || []).map((s: any) => String(s.nome || '').trim()).filter(Boolean))
        );

        // 3. Varredura local das pastas prontas ainda não publicadas
        const pending: Array<{
            figureName: string;
            category: string;
            serie: string;
            studio: string;
            folderPath: string;
            coverFile: string;
            hoverFile: string | null;
            extraFiles: string[];
            hasMetaFile: boolean;
            altura_cm: number | null;
            largura_cm: number | null;
            profundidade_cm: number | null;
        }> = [];

        if (fs.existsSync(baseRoot)) {
            const catDirs = fs.readdirSync(baseRoot, { withFileTypes: true })
                .filter((d) => d.isDirectory() && !d.name.startsWith('.'));

            for (const catDir of catDirs) {
                const category = mapCategoryFolder(catDir.name);
                if (!category) continue;

                const catPath = path.join(baseRoot, catDir.name);
                const figDirs = fs.readdirSync(catPath, { withFileTypes: true })
                    .filter((d) => d.isDirectory() && !d.name.startsWith('.'));

                for (const figDir of figDirs) {
                    const figureName = figDir.name.trim();
                    if (!figureName || existingNames.has(figureName.toLowerCase())) continue;

                    const figPath = path.join(catPath, figDir.name);
                    const files = fs.readdirSync(figPath).filter((f) => {
                        const full = path.join(figPath, f);
                        return fs.statSync(full).isFile();
                    });

                    const imageFiles = files.filter(
                        (f) => /\.(webp|jpg|jpeg|png)$/i.test(f) && !f.toLowerCase().endsWith('.ico') && !f.startsWith('._')
                    );

                    const coverFiles = imageFiles.filter((f) => !/_(\d+)\.(webp|jpg|jpeg|png)$/i.test(f));
                    if (coverFiles.length === 0) continue;

                    // Prioriza <NomeDaFigura>.webp, depois qualquer .webp, depois outras extensões
                    const lowerFig = figureName.toLowerCase();
                    const coverFile =
                        coverFiles.find((f) => f.toLowerCase() === `${lowerFig}.webp`) ||
                        coverFiles.find((f) => f.toLowerCase().endsWith('.webp')) ||
                        coverFiles[0];

                    const hoverCandidates = imageFiles.filter((f) => /_2\.(webp|jpg|jpeg|png)$/i.test(f));
                    const hoverFile =
                        hoverCandidates.find((f) => f.toLowerCase().endsWith('.webp')) ||
                        hoverCandidates[0] ||
                        null;

                    const extraFiles = imageFiles
                        .map((f) => {
                            const m = f.match(/_(\d+)\.(webp|jpg|jpeg|png)$/i);
                            const num = m ? parseInt(m[1], 10) : 0;
                            return { file: f, num };
                        })
                        .filter((item) => item.num >= 3)
                        .sort((a, b) => a.num - b.num)
                        .map((item) => item.file);

                    let metaStudio = '';
                    let metaSerie = '';
                    let hasMetaFile = false;
                    let metaAltura: number | null = null;
                    let metaLargura: number | null = null;
                    let metaProfundidade: number | null = null;
                    const metaPath = path.join(figPath, '.franga-meta.json');
                    if (fs.existsSync(metaPath)) {
                        try {
                            const parsedMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
                            metaStudio = String(parsedMeta.studio || '').trim();
                            metaSerie = String(parsedMeta.serie || '').trim();
                            if (Number(parsedMeta.altura_cm) > 0) metaAltura = Number(parsedMeta.altura_cm);
                            if (Number(parsedMeta.largura_cm) > 0) metaLargura = Number(parsedMeta.largura_cm);
                            if (Number(parsedMeta.profundidade_cm) > 0) metaProfundidade = Number(parsedMeta.profundidade_cm);
                            hasMetaFile = true;
                        } catch {}
                    }

                    const nameSerie = figureName.includes(' - ')
                        ? figureName.slice(0, figureName.indexOf(' - ')).trim()
                        : '';
                    const derivedSerie = nameSerie || metaSerie || category;

                    pending.push({
                        figureName,
                        category,
                        serie: derivedSerie,
                        studio: metaStudio,
                        folderPath: figPath,
                        coverFile,
                        hoverFile,
                        extraFiles,
                        hasMetaFile,
                        altura_cm: metaAltura,
                        largura_cm: metaLargura,
                        profundidade_cm: metaProfundidade,
                    });
                }
            }
        }

        pending.sort((a, b) => a.figureName.toLowerCase().localeCompare(b.figureName.toLowerCase()));

        return NextResponse.json({
            success: true,
            totalPending: pending.length,
            studios,
            pending,
        });
    } catch (err: any) {
        console.error('[PublishNew GET Error]:', err);
        return NextResponse.json(
            { error: err.message || 'Erro ao listar pacotes prontos para publicação' },
            { status: 500 }
        );
    }
}

interface PublishItemInput {
    figureName: string;
    category: string;
    serie: string;
    studio: string;
    folderPath: string;
    coverFile: string;
    hoverFile?: string | null;
    extraFiles?: string[];
    altura_cm?: number | null;
    largura_cm?: number | null;
    profundidade_cm?: number | null;
}

export async function POST(req: NextRequest) {
    try {
        const sessionOrResponse = await requireRoles(['admin']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const body = await req.json();
        const items: PublishItemInput[] = Array.isArray(body?.items) ? body.items : [];
        if (items.length === 0) {
            return NextResponse.json({ error: 'Nenhum item selecionado para publicar.' }, { status: 400 });
        }

        const encoder = new TextEncoder();
        const stream = new ReadableStream({
            async start(controller) {
                const send = (payload: Record<string, any>) => {
                    try {
                        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
                    } catch {
                        // Stream fechada pelo cliente
                    }
                };

                try {
                    send({
                        type: 'log',
                        message: 'Carregando tabelas de referência (categorias, séries, estúdios e catálogo)...',
                    });

                    // 1. Pré-carregar tabelas de referência em memória (sem queries N+1)
                    const [{ data: catsData }, { data: seriesData }, { data: studiosData }] = await Promise.all([
                        supabase.from('categorias').select('id, nome'),
                        supabase.from('series').select('id, nome, categoria_id'),
                        supabase.from('studios').select('id, nome, merchant'),
                    ]);

                    const existingSlugs = new Set<string>();
                    const existingNamesMap = new Map<string, number>();
                    let from = 0;
                    while (true) {
                        const { data } = await supabase
                            .from('figuras')
                            .select('id, nome, slug')
                            .order('id', { ascending: true })
                            .range(from, from + 999);
                        if (!data || data.length === 0) break;
                        for (const f of data) {
                            if (f.slug) existingSlugs.add(String(f.slug).toLowerCase());
                            if (f.nome) existingNamesMap.set(String(f.nome).trim().toLowerCase(), Number(f.id));
                        }
                        if (data.length < 1000) break;
                        from += 1000;
                    }

                    const categoryMap = new Map<string, number>();
                    for (const c of catsData || []) {
                        if (c.nome) categoryMap.set(String(c.nome).trim().toLowerCase(), Number(c.id));
                    }

                    const seriesMap = new Map<string, { id: number; categoria_id: number }>();
                    for (const s of seriesData || []) {
                        if (s.nome) seriesMap.set(String(s.nome).trim().toLowerCase(), { id: Number(s.id), categoria_id: Number(s.categoria_id) });
                    }

                    const studioMap = new Map<string, { id: number; merchant: boolean }>();
                    for (const st of studiosData || []) {
                        if (st.nome) studioMap.set(String(st.nome).trim().toLowerCase(), { id: Number(st.id), merchant: Boolean(st.merchant) });
                    }

                    const getOrCreateCategoriaId = async (catName: string): Promise<number> => {
                        const key = catName.trim().toLowerCase();
                        if (categoryMap.has(key)) return categoryMap.get(key)!;
                        const { data: inserted, error } = await supabase
                            .from('categorias')
                            .insert([{ nome: catName.trim() }])
                            .select('id')
                            .single();
                        if (error || !inserted) throw new Error(`Erro ao criar categoria ${catName}: ${error?.message}`);
                        const id = Number(inserted.id);
                        categoryMap.set(key, id);
                        return id;
                    };

                    const getOrUpdateSerieId = async (serieName: string, categoriaId: number): Promise<number> => {
                        const cleanSerie = serieName.trim();
                        const key = cleanSerie.toLowerCase();
                        const existing = seriesMap.get(key);
                        if (existing) {
                            if (existing.categoria_id !== categoriaId) {
                                await supabase.from('series').update({ categoria_id: categoriaId }).eq('id', existing.id);
                                existing.categoria_id = categoriaId;
                            }
                            return existing.id;
                        }
                        const { data: inserted, error } = await supabase
                            .from('series')
                            .insert([{ nome: cleanSerie, categoria_id: categoriaId }])
                            .select('id')
                            .single();
                        if (error || !inserted) throw new Error(`Erro ao criar série ${cleanSerie}: ${error?.message}`);
                        const id = Number(inserted.id);
                        seriesMap.set(key, { id, categoria_id: categoriaId });
                        return id;
                    };

                    const getOrCreateStudio = async (studioName: string): Promise<{ id: number | null; merchant: boolean }> => {
                        const cleanStudio = (studioName || '').trim();
                        if (!cleanStudio) return { id: null, merchant: false };
                        const key = cleanStudio.toLowerCase();
                        if (studioMap.has(key)) return studioMap.get(key)!;
                        const { data: inserted, error } = await supabase
                            .from('studios')
                            .insert([{ nome: cleanStudio, merchant: false }])
                            .select('id, merchant')
                            .single();
                        if (error || !inserted) throw new Error(`Erro ao criar estúdio ${cleanStudio}: ${error?.message}`);
                        const info = { id: Number(inserted.id), merchant: Boolean(inserted.merchant) };
                        studioMap.set(key, info);
                        return info;
                    };

                    const makeUniqueSlug = (figureName: string): string => {
                        const base = generateCleanSlug(figureName) || `figura-${Date.now()}`;
                        let candidate = base;
                        let suffix = 2;
                        while (existingSlugs.has(candidate)) {
                            candidate = `${base}-${suffix}`;
                            suffix += 1;
                        }
                        existingSlugs.add(candidate);
                        return candidate;
                    };

                    const published: Array<{ id: number; nome: string; slug: string; imagem_url: string }> = [];
                    const results: Array<{ figureName: string; success: boolean; id?: number; imagem_url?: string; error?: string }> = [];

                    for (let itemIdx = 0; itemIdx < items.length; itemIdx++) {
                        const item = items[itemIdx];
                        const prefix = `[${itemIdx + 1}/${items.length}]`;

                        try {
                            const figureName = item.figureName.trim();
                            const category = VALID_CATEGORIES.find((c) => c.toLowerCase() === item.category.trim().toLowerCase()) || 'Random';
                            const nameSerie = figureName.includes(' - ')
                                ? figureName.slice(0, figureName.indexOf(' - ')).trim()
                                : '';
                            const serieName = (item.serie || '').trim() || nameSerie || category;

                            if (existingNamesMap.has(figureName.toLowerCase())) {
                                const errMsg = 'Figura já existe no banco de dados.';
                                results.push({ figureName, success: false, error: errMsg });
                                send({ type: 'log', message: `[FALHA] ${prefix} ${figureName}: ${errMsg}` });
                                continue;
                            }

                            const coverPath = path.join(item.folderPath, item.coverFile);
                            if (!fs.existsSync(coverPath)) {
                                const errMsg = `Arquivo de capa não encontrado: ${item.coverFile}`;
                                results.push({ figureName, success: false, error: errMsg });
                                send({ type: 'log', message: `[FALHA] ${prefix} ${figureName}: ${errMsg}` });
                                continue;
                            }

                            const totalImgs =
                                1 +
                                (item.hoverFile ? 1 : 0) +
                                (Array.isArray(item.extraFiles) ? item.extraFiles.length : 0);
                            send({
                                type: 'log',
                                message: `${prefix} ${figureName}: enviando ${totalImgs} imagem(ns) para o R2...`,
                            });

                            // 1. Upload da capa (convertendo para WebP se necessário) no R2 com nome sanitizado
                            const { buffer, ext, contentType } = readImageBufferAsWebpIfPossible(coverPath);
                            const cleanBase = toCleanFileName(figureName);
                            const r2Folder = category.toLowerCase();
                            const r2Result = await uploadToR2(buffer, r2Folder, `${cleanBase}${ext}`, contentType);

                            // Upload opcional da imagem _2 de hover
                            let imagemSecundariaUrl: string | null = null;
                            if (item.hoverFile) {
                                const hoverPath = path.join(item.folderPath, item.hoverFile);
                                if (fs.existsSync(hoverPath)) {
                                    const hoverData = readImageBufferAsWebpIfPossible(hoverPath);
                                    const hoverRes = await uploadToR2(hoverData.buffer, r2Folder, `${cleanBase}_2${hoverData.ext}`, hoverData.contentType);
                                    imagemSecundariaUrl = hoverRes.url;
                                }
                            }

                            // Upload opcional das fotos extras da galeria (_3, _4, _5...)
                            const fotosExtrasUrls: string[] = [];
                            if (Array.isArray(item.extraFiles) && item.extraFiles.length > 0) {
                                for (let idx = 0; idx < item.extraFiles.length; idx++) {
                                    const extraName = item.extraFiles[idx];
                                    const extraPath = path.join(item.folderPath, extraName);
                                    if (fs.existsSync(extraPath)) {
                                        const extraData = readImageBufferAsWebpIfPossible(extraPath);
                                        const extraRes = await uploadToR2(
                                            extraData.buffer,
                                            r2Folder,
                                            `${cleanBase}_${idx + 3}${extraData.ext}`,
                                            extraData.contentType
                                        );
                                        fotosExtrasUrls.push(extraRes.url);
                                    }
                                }
                            }

                            send({
                                type: 'log',
                                message: `${prefix} ${figureName}: salvando no Supabase...`,
                            });

                            // 2. Resolver FK de categoria, série e estúdio (nova peça entra como rascunho até precificar no Passo 4)
                            const categoriaId = await getOrCreateCategoriaId(category);
                            const serieId = await getOrUpdateSerieId(serieName, categoriaId);
                            const studioInfo = await getOrCreateStudio(item.studio);
                            const disponivel = false;
                            const slug = makeUniqueSlug(figureName);

                            // 3. Inserir figura no Supabase
                            const { data: insertedFig, error: figErr } = await supabase
                                .from('figuras')
                                .insert([{
                                    nome: figureName,
                                    serie_id: serieId,
                                    imagem_url: r2Result.url,
                                    imagem_secundaria: imagemSecundariaUrl,
                                    fotos_extras: fotosExtrasUrls,
                                    studio_id: studioInfo.id,
                                    disponivel,
                                    slug,
                                }])
                                .select('id, nome, slug, imagem_url')
                                .single();

                            if (figErr || !insertedFig) {
                                throw new Error(figErr?.message || 'Erro ao inserir figura no Supabase');
                            }

                            existingNamesMap.set(figureName.toLowerCase(), Number(insertedFig.id));

                            // 3.1 Se veio dimensões do .franga-meta.json (ou do payload), pré-popula figuras_meta
                            let metaAltura = Number(item.altura_cm) || 0;
                            let metaLargura = Number(item.largura_cm) || 0;
                            let metaProf = Number(item.profundidade_cm) || 0;
                            const metaPath = path.join(item.folderPath, '.franga-meta.json');
                            if (metaAltura <= 0 && fs.existsSync(metaPath)) {
                                try {
                                    const rawMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
                                    metaAltura = Number(rawMeta.altura_cm) || 0;
                                    metaLargura = Number(rawMeta.largura_cm) || 0;
                                    metaProf = Number(rawMeta.profundidade_cm) || 0;
                                } catch {}
                            }

                            if (metaAltura > 0) {
                                await supabase
                                    .from('figuras_meta')
                                    .upsert(
                                        [
                                            {
                                                figura_id: Number(insertedFig.id),
                                                altura_cm: metaAltura,
                                                largura_cm: metaLargura,
                                                profundidade_cm: metaProf,
                                                altura_original: metaAltura,
                                                largura_original: metaLargura,
                                                profundidade_original: metaProf,
                                                escala: 100,
                                            },
                                        ],
                                        { onConflict: 'figura_id' }
                                    );
                            }

                            // 4. Limpar .franga-meta.json local após publicação
                            if (fs.existsSync(metaPath)) {
                                try { fs.unlinkSync(metaPath); } catch {}
                            }

                            published.push({
                                id: Number(insertedFig.id),
                                nome: insertedFig.nome,
                                slug: insertedFig.slug,
                                imagem_url: insertedFig.imagem_url,
                            });
                            results.push({
                                figureName,
                                success: true,
                                id: Number(insertedFig.id),
                                imagem_url: insertedFig.imagem_url,
                            });
                            send({
                                type: 'log',
                                message: `[OK] Publicado #${insertedFig.id}: ${figureName} ➔ ${insertedFig.imagem_url}${metaAltura > 0 ? ` (${metaAltura}×${metaLargura}×${metaProf}cm)` : ''}`,
                            });
                        } catch (err: any) {
                            const errMsg = err.message || 'Falha ao publicar figura';
                            results.push({
                                figureName: item.figureName,
                                success: false,
                                error: errMsg,
                            });
                            send({
                                type: 'log',
                                message: `[FALHA] ${prefix} ${item.figureName}: ${errMsg}`,
                            });
                        }
                    }

                    // 5. Gerar sinônimos IA em lotes de até 10 figuras
                    let synonymsGenerated = 0;
                    if (published.length > 0) {
                        send({
                            type: 'log',
                            message: `Gerando sinônimos IA em lote para ${published.length} figura(s)...`,
                        });
                        for (let i = 0; i < published.length; i += 10) {
                            const batch = published.slice(i, i + 10);
                            const syns = await generateBatchSynonyms(batch);
                            if (syns.length > 0) {
                                const { error: synErr } = await supabase
                                    .from('figuras_sinonimos')
                                    .upsert(syns, { onConflict: 'figura_slug' });
                                if (!synErr) synonymsGenerated += syns.length;
                            }
                        }
                        if (synonymsGenerated > 0) {
                            send({
                                type: 'log',
                                message: `[OK] Sinônimos IA gerados em lote para ${synonymsGenerated} figura(s).`,
                            });
                        }
                    }

                    // 6. Espelhar catálogo atualizado no Google Sheets (se houve publicação)
                    let sheetMirror: any = null;
                    if (published.length > 0) {
                        send({
                            type: 'log',
                            message: 'Espelhando catálogo atualizado no Google Sheets...',
                        });
                        try {
                            sheetMirror = await mirrorCatalogToSheets();
                            if (sheetMirror?.success) {
                                send({
                                    type: 'log',
                                    message: `[OK] Planilha espelhada (${sheetMirror.totalFigures} figuras em ${sheetMirror.durationMs}ms).`,
                                });
                            } else if (sheetMirror?.error) {
                                send({
                                    type: 'log',
                                    message: `[FALHA] Espelho Sheets: ${sheetMirror.error}`,
                                });
                            }
                        } catch (mirrorErr: any) {
                            sheetMirror = { success: false, error: mirrorErr.message };
                            send({
                                type: 'log',
                                message: `[FALHA] Espelho Sheets: ${mirrorErr.message}`,
                            });
                        }
                    }

                    send({
                        type: 'done',
                        success: true,
                        publishedCount: published.length,
                        failedCount: results.filter((r) => !r.success).length,
                        synonymsGenerated,
                        sheetMirror,
                        results,
                    });
                } catch (err: any) {
                    console.error('[PublishNew POST Stream Error]:', err);
                    send({
                        type: 'error',
                        error: err.message || 'Erro ao publicar lote de figuras',
                    });
                } finally {
                    try {
                        controller.close();
                    } catch {
                        // já fechada
                    }
                }
            },
        });

        return new Response(stream, {
            headers: {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'Cache-Control': 'no-cache, no-transform',
                'Connection': 'keep-alive',
                'X-Accel-Buffering': 'no',
            },
        });
    } catch (err: any) {
        console.error('[PublishNew POST Error]:', err);
        return NextResponse.json(
            { error: err.message || 'Erro ao publicar lote de figuras' },
            { status: 500 }
        );
    }
}
