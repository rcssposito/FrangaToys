
import { NextResponse, NextRequest } from 'next/server';
import { requireRoles } from '@/lib/server-auth';
import { supabaseAdmin as supabase } from '@/lib/supabase';
import { createClient } from '@/lib/supabase/server';
import { deleteFigureRowFromSheets } from '@/lib/google-sheets';
import { deleteFromR2 } from '@/lib/storage';
import { calculateFigurePrices } from '@/lib/pricing';

export const dynamic = 'force-dynamic';




function normalizeSearchText(v: string): string {
    return (v || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

// LISTAR FIGURAS + METADADOS
export async function GET(req: NextRequest) {
    try {
    const sessionOrResponse = await requireRoles(['admin', 'pricing']);
    if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const { data: settings } = await supabase
            .from('pricing_params')
            .select('*')
            .eq('id', 1)
            .single();

        const { searchParams } = new URL(req.url);
        const search = (searchParams.get('search') || '').trim();
        const categoria_id = searchParams.get('categoria_id');
        const studio_id = searchParams.get('studio_id');
        const visibility = searchParams.get('visibility') || 'all';
        const sort = searchParams.get('sort') || 'nome_asc';
        const includeBundles = searchParams.get('include_bundles') === 'true';
        const page = Math.max(0, parseInt(searchParams.get('page') || '0', 10) || 0);
        const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') || '50', 10) || 50));

        // Combinar parâmetro unificado `audit` (separado por vírgula) com flags legadas individuais
        const auditSet = new Set<string>();
        const auditParam = searchParams.get('audit');
        if (auditParam) {
            auditParam
                .split(',')
                .map(s => s.trim())
                .filter(Boolean)
                .forEach(s => auditSet.add(s));
        }
        for (const legacyKey of [
            'sem_preco',
            'sem_medidas',
            'sem_foto',
            'sem_estudio',
            'campanha',
            'tem_extras',
            'pronta_entrega',
            'pintura_real',
        ]) {
            if (searchParams.get(legacyKey) === 'true') {
                auditSet.add(legacyKey);
            }
        }

        // Dynamically select join type based on filtering
        const shouldFilterCategory = categoria_id !== null && categoria_id !== undefined && categoria_id !== '';
        const seriesJoin = shouldFilterCategory ? 'series:series!inner' : 'series:series';
        const categoryJoin = shouldFilterCategory ? 'categorias:categorias!inner' : 'categorias:categorias';

        const buildBaseQuery = () => {
            let q = supabase
                .from('figuras')
                .select(`
        id, 
        nome, 
        codigo,
        imagem_url,
        imagem_secundaria,
        fotos_extras,
        disponivel,
        is_bundle,
        tem_extras,
        sinonimos,
        serie_id,
        studio_id,
        tem_pintura_real,
        slug,
        pronta_entrega,
        estoque_pronta_entrega,
        studios (
          nome
        ),
        ${seriesJoin} ( 
            nome, 
            ${categoryJoin} ( nome, id ) 
        ),
        figuras_meta ( 
          altura_cm, 
          largura_cm, 
          profundidade_cm, 
          resina_kg, 
          horas_impressao, 
          horas_pintura,
          escala,
          is_campanha,
          is_campanha_active,
          desconto_campanha,
          preco_fixo_campanha
        )
      `);

            if (shouldFilterCategory) {
                q = q.eq('series.categorias.id', categoria_id);
            }
            if (studio_id && studio_id !== '0') {
                q = q.eq('studio_id', studio_id);
            }
            if (visibility === 'visible') {
                q = q.eq('disponivel', true);
            } else if (visibility === 'hidden') {
                q = q.eq('disponivel', false);
            }
            if (auditSet.has('tem_extras')) {
                q = q.eq('tem_extras', true);
            }
            if (auditSet.has('pronta_entrega')) {
                q = q.eq('pronta_entrega', true);
            }
            if (auditSet.has('pintura_real')) {
                q = q.eq('tem_pintura_real', true);
            }
            q = q.order('id', { ascending: true });
            return q;
        };

        // Paginar em blocos de 1000 para superar o limite max-rows=1000 do PostgREST/Supabase
        const chunkSize = 1000;
        const maxScan = 10000;
        let currentOffset = 0;
        const data: any[] = [];

        while (currentOffset < maxScan) {
            const batchEnd = currentOffset + chunkSize - 1;
            const { data: batchData, error } = await buildBaseQuery().range(currentOffset, batchEnd);
            if (error) throw error;
            if (!batchData || batchData.length === 0) break;
            data.push(...batchData);
            if (batchData.length < chunkSize) break;
            currentOffset += chunkSize;
        }

        // Helper to extract category safely
        const getCategory = (item: any) => {
            const series = Array.isArray(item.series) ? item.series[0] : item.series;
            if (!series) return { nome: 'Outros', id: 0 };

            const cat = Array.isArray(series.categorias) ? series.categorias[0] : series.categorias;
            if (!cat) return { nome: 'Outros', id: 0 };

            return cat;
        };

        // Formatar para ficar plano (flat) para o frontend
        let formatted = data.map((item: any) => {
            // Prioriza metadados que estão em campanha ou ativos (para quando a figura tem múltiplas escalas)
            const metas = Array.isArray(item.figuras_meta) ? item.figuras_meta : [item.figuras_meta].filter(Boolean);
            const meta = metas.find((m: any) => m.is_campanha || m.is_campanha_active || m.preco_fixo_campanha > 0 || m.desconto_campanha > 0) || metas[0] || {};
            const cat = getCategory(item);

            const custoProducao = settings ? Math.ceil(
                ((meta.resina_kg || 0) * (settings.custo_resina_kg || 0)) +
                ((meta.horas_impressao || 0) * (settings.custo_h_impressao || 0))
            ) : 0;

            return {
                id: item.id,
                nome: item.nome,
                codigo: item.codigo,
                serie_id: item.serie_id,
                serie: (Array.isArray(item.series) ? item.series[0]?.nome : item.series?.nome) || 'Sem Série',
                categoria: cat.nome || 'Outros',
                categoria_id: cat.id || 0,
                imagem_url: item.imagem_url,
                imagem_secundaria: item.imagem_secundaria || null,
                fotos_extras: Array.isArray(item.fotos_extras) ? item.fotos_extras : [],
                disponivel: item.disponivel || false,
                is_bundle: Boolean(item.is_bundle),
                tem_extras: item.tem_extras || false,
                tem_pintura_real: item.tem_pintura_real || false,
                slug: item.slug || '',
                sinonimos: item.sinonimos || '',
                studio_id: item.studio_id,
                studios: item.studios,
                altura_cm: meta.altura_cm ?? 0,
                largura_cm: meta.largura_cm ?? 0,
                profundidade_cm: meta.profundidade_cm ?? 0,
                resina_kg: meta.resina_kg ?? 0,
                horas_impressao: meta.horas_impressao ?? 0,
                horas_pintura: meta.horas_pintura ?? 0,
                escala: meta.escala ?? 100,
                is_campanha: meta.is_campanha || false,
                is_campanha_active: meta.is_campanha_active || false,
                desconto_campanha: meta.desconto_campanha || 0,
                preco_fixo_campanha: meta.preco_fixo_campanha || 0,
                custo_producao: custoProducao,
                precos: settings ? calculateFigurePrices(meta, settings) : null,
                pronta_entrega: item.pronta_entrega || false,
                estoque_pronta_entrega: Number(item.estoque_pronta_entrega) || 0,
            };
        });

        // Excluir bundles da aba de figuras individuais por padrão
        if (!includeBundles) {
            formatted = formatted.filter((f: any) => !f.is_bundle);
        }

        // Busca combinada em nome, série, #ID/SKU, sinônimos e estúdio
        if (search) {
            const normQuery = normalizeSearchText(search);
            const idDigitsMatch = search.match(/^#?(\d+)$/);
            const idDigits = idDigitsMatch ? idDigitsMatch[1] : null;

            formatted = formatted.filter((f: any) => {
                if (idDigits && String(f.id) === idDigits) return true;
                const studioObj = Array.isArray(f.studios) ? f.studios[0] : f.studios;
                const haystack = normalizeSearchText(
                    `${f.nome || ''} ${f.serie || ''} ${f.codigo || ''} ${f.sinonimos || ''} ${studioObj?.nome || ''}`
                );
                return normQuery.length > 0 && haystack.includes(normQuery);
            });
        }

        // Filtros combináveis (AND) de auditoria
        if (auditSet.has('sem_preco')) {
            formatted = formatted.filter(
                (f: any) =>
                    !f.is_bundle &&
                    (!(Number(f.resina_kg) > 0) ||
                        !(Number(f.horas_impressao) > 0) ||
                        !(Number(f.horas_pintura) > 0))
            );
        }
        if (auditSet.has('sem_medidas')) {
            formatted = formatted.filter(
                (f: any) => !f.is_bundle && !(Number(f.altura_cm) > 0)
            );
        }
        if (auditSet.has('sem_foto')) {
            formatted = formatted.filter(
                (f: any) => !f.imagem_url || String(f.imagem_url).trim() === ''
            );
        }
        if (auditSet.has('sem_estudio')) {
            formatted = formatted.filter(
                (f: any) => !f.studio_id || Number(f.studio_id) === 0
            );
        }
        if (auditSet.has('campanha')) {
            formatted = formatted.filter((f: any) =>
                Boolean(
                    f.is_campanha ||
                        f.is_campanha_active ||
                        Number(f.preco_fixo_campanha) > 0 ||
                        Number(f.desconto_campanha) > 0
                )
            );
        }

        // Aggregate sales for the current year to calculate popularity and gross faturamento
        try {
            const currentYear = new Date().getFullYear();
            const startOfYear = new Date(currentYear, 0, 1).toISOString();
            const endOfYear = new Date(currentYear, 11, 31, 23, 59, 59, 999).toISOString();

            const { data: sales, error: salesError } = await supabase
                .from('vendas')
                .select('figura_id, quantidade, valor_venda_final')
                .neq('status', 'Cancelado')
                .gte('data_venda', startOfYear)
                .lte('data_venda', endOfYear);

            if (salesError) {
                console.error('Error fetching sales for catalog BI metrics:', salesError);
            } else {
                // Map figure_id -> { count, faturamento }
                const figureSalesMap = new Map<number, { count: number, faturamento: number }>();
                sales?.forEach((sale: any) => {
                    if (sale.figura_id) {
                        const s = figureSalesMap.get(sale.figura_id) || { count: 0, faturamento: 0 };
                        s.count += (Number(sale.quantidade) || 1);
                        s.faturamento += (Number(sale.valor_venda_final) || 0);
                        figureSalesMap.set(sale.figura_id, s);
                    }
                });

                // Attach to formatted items
                formatted = formatted.map((f: any) => {
                    const stats = figureSalesMap.get(f.id) || { count: 0, faturamento: 0 };
                    
                    let badge_desempenho = 'Encalhado';
                    if (stats.count >= 5) {
                        badge_desempenho = 'Estrela';
                    } else if (stats.count > 0) {
                        badge_desempenho = 'Lento';
                    }

                    return {
                        ...f,
                        vendas_count: stats.count,
                        faturamento_gerado: stats.faturamento,
                        badge_desempenho
                    };
                });
            }
        } catch (biError) {
            console.error('Critical failure in figures BI aggregation:', biError);
        }

        // Ordenação final antes da paginação
        formatted.sort((a: any, b: any) => {
            if (sort === 'recentes') {
                return Number(b.id) - Number(a.id);
            }
            if (sort === 'mais_vendidas') {
                const diff = (Number(b.vendas_count) || 0) - (Number(a.vendas_count) || 0);
                return diff !== 0 ? diff : String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR');
            }
            if (sort === 'encalhadas') {
                const diff = (Number(a.vendas_count) || 0) - (Number(b.vendas_count) || 0);
                return diff !== 0 ? diff : Number(b.id) - Number(a.id);
            }
            return String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR');
        });

        const totalCount = formatted.length;
        const startIdx = page * limit;
        const paginated = formatted.slice(startIdx, startIdx + limit);
        const nextCursor = startIdx + limit < totalCount ? page + 1 : undefined;

        return NextResponse.json({ items: paginated, nextCursor, totalCount });

    } catch (error: any) {
        console.error('Error fetching figures:', error);
        return NextResponse.json({ error: 'Failed to fetch figures' }, { status: 500 });
    }
}

// ATUALIZAR FIGURA (METADATA)
export async function PUT(req: Request) {
    try {
    const sessionOrResponse = await requireRoles(['admin', 'pricing']);
    if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        

        const body = await req.json();
        const { id, nome, serie, imagem_url, disponivel, tem_extras, tem_pintura_real, sinonimos, studio_id, ...rawMeta } = body;

        const updateFields: any = {};
        if (nome !== undefined) updateFields.nome = nome;
        if (imagem_url !== undefined) updateFields.imagem_url = imagem_url;
        if (body.imagem_secundaria !== undefined) updateFields.imagem_secundaria = body.imagem_secundaria;
        if (body.fotos_extras !== undefined) updateFields.fotos_extras = body.fotos_extras;
        if (disponivel !== undefined) {
            updateFields.disponivel = disponivel;
            // Se desativou a figura, desativa preventivamente qualquer bundle que dependa dela
            if (disponivel === false) {
                try {
                    const { data: bLinks } = await supabase
                        .from('figuras_bundles')
                        .select('bundle_id')
                        .eq('componente_id', id);

                    if (bLinks && bLinks.length > 0) {
                        const bIds = Array.from(new Set(bLinks.map((b: any) => b.bundle_id)));
                        await supabase
                            .from('figuras')
                            .update({ disponivel: false })
                            .in('id', bIds);
                    }
                } catch (cascadeErr) {
                    console.error('[Figure Update] Erro ao desativar bundles dependentes:', cascadeErr);
                }
            }
        }
        if (tem_extras !== undefined) updateFields.tem_extras = tem_extras;
        if (tem_pintura_real !== undefined) updateFields.tem_pintura_real = tem_pintura_real;
        if (studio_id !== undefined) updateFields.studio_id = studio_id;
        if (body.pronta_entrega !== undefined) updateFields.pronta_entrega = Boolean(body.pronta_entrega);
        if (body.estoque_pronta_entrega !== undefined) updateFields.estoque_pronta_entrega = Number(body.estoque_pronta_entrega) || 0;
        // Removido: O catálogo não pode escrever diretamente o sinônimo na tabela figuras.
        // if (sinonimos !== undefined) updateFields.sinonimos = sinonimos;

        if (Object.keys(updateFields).length > 0 || sinonimos !== undefined) {
            // Get slug dynamically if we need to sync to figuras_sinonimos
            let figuraSlug = null;
            if (sinonimos !== undefined) {
                const { data: slugData } = await supabase
                    .from('figuras')
                    .select('slug')
                    .eq('id', id)
                    .single();
                figuraSlug = slugData?.slug;
            }

            if (Object.keys(updateFields).length > 0) {
                const { error: figError } = await supabase
                    .from('figuras')
                    .update(updateFields)
                    .eq('id', id);

                if (figError) {
                    console.error('Error updating figuras:', figError);
                }
            }

            if (sinonimos !== undefined && figuraSlug) {
                const { error: sinError } = await supabase
                    .from('figuras_sinonimos')
                    .upsert({ figura_slug: figuraSlug, sinonimos }, { onConflict: 'figura_slug' });
                
                if (sinError) {
                    console.error('Error updating figuras_sinonimos from catalog:', sinError);
                }
            }
        }

        // Filter to ensure only valid columns are passed to Supabase
        // Filter and enforce clean-up rules
        const meta: any = {
            resina_kg: rawMeta.resina_kg,
            horas_impressao: rawMeta.horas_impressao,
            horas_pintura: rawMeta.horas_pintura,
            altura_cm: rawMeta.altura_cm,
            largura_cm: rawMeta.largura_cm,
            profundidade_cm: rawMeta.profundidade_cm,
            escala: rawMeta.escala,
            is_campanha: rawMeta.is_campanha,
            is_campanha_active: rawMeta.is_campanha_active,
            desconto_campanha: rawMeta.desconto_campanha,
            preco_fixo_campanha: rawMeta.preco_fixo_campanha
        };

        // Regra de Ouro: Se a peça for removida da gestão de campanha (is_campanha === false),
        // ZERAMOS os valores promocionais. Se for apenas desativada (is_campanha_active === false), os preços permanecem para exibir no "Esgotado".
        if (rawMeta.is_campanha === false) {
            meta.desconto_campanha = 0;
            meta.preco_fixo_campanha = 0;
        }

        // Limpa campos undefined para evitar sobrescrever com NULL via upsert 
        // (PostgREST ignora campos ausentes, preservando o valor atual no DB)
        Object.keys(meta).forEach(key => meta[key] === undefined && delete meta[key]);

        // SMART SCALING LOGIC
        // SMART SCALING LOGIC (Non-Destructive)
        // Fetch current meta including ORIGINAL dimensions
        const { data: currentMeta, error: fetchError } = await supabase
            .from('figuras_meta')
            .select('escala, altura_cm, largura_cm, profundidade_cm, altura_original, largura_original, profundidade_original')
            .eq('figura_id', id)
            .single();

        if (!fetchError && currentMeta) {
            const oldScale = Number(currentMeta.escala) || 100;
            const newScale = Number(meta.escala) || 100;

            const hasScaleChanged = oldScale !== newScale && newScale > 0;

            if (hasScaleChanged) {
                // CASE 1: Scale Changed -> Recalculate dimensions from ORIGINAL
                // If original is missing (shouldn't happen with backfill), backfill on the fly
                const factor = newScale / 100.0;

                const originalH = currentMeta.altura_original ?? (currentMeta.altura_cm && oldScale > 0 ? currentMeta.altura_cm / (oldScale / 100.0) : null);
                const originalW = currentMeta.largura_original ?? (currentMeta.largura_cm && oldScale > 0 ? currentMeta.largura_cm / (oldScale / 100.0) : null);
                const originalD = currentMeta.profundidade_original ?? (currentMeta.profundidade_cm && oldScale > 0 ? currentMeta.profundidade_cm / (oldScale / 100.0) : null);

                if (originalH !== null) meta.altura_cm = Math.round(Number(originalH) * factor);
                if (originalW !== null) meta.largura_cm = Math.round(Number(originalW) * factor);
                if (originalD !== null) meta.profundidade_cm = Math.round(Number(originalD) * factor);

                // Ensure Originals are set if they were missing and we have them now
                if (originalH !== null) meta.altura_original = originalH;
                if (originalW !== null) meta.largura_original = originalW;
                if (originalD !== null) meta.profundidade_original = originalD;

            } else {
                // CASE 2: Scale NOT Changed -> Check for Manual Dimension Edits
                // If user edited height manually, we must update the ORIGINAL to match this new reality at current scale.
                const scaleFactor = (newScale || 100) / 100.0;

                if (meta.altura_cm !== undefined && meta.altura_cm !== currentMeta.altura_cm) {
                    meta.altura_original = meta.altura_cm !== null ? meta.altura_cm / scaleFactor : null;
                }
                if (meta.largura_cm !== undefined && meta.largura_cm !== currentMeta.largura_cm) {
                    meta.largura_original = meta.largura_cm !== null ? meta.largura_cm / scaleFactor : null;
                }
                if (meta.profundidade_cm !== undefined && meta.profundidade_cm !== currentMeta.profundidade_cm) {
                    meta.profundidade_original = meta.profundidade_cm !== null ? meta.profundidade_cm / scaleFactor : null;
                }
            }
        } else {
            // CASE 3: New Record (No currentMeta)
            // Initialize Original Dimensions based on provided dimensions and scale
            const scaleFactor = (Number(meta.escala) || 100) / 100.0;
            if (meta.altura_cm !== undefined) meta.altura_original = meta.altura_cm !== null ? meta.altura_cm / scaleFactor : null;
            if (meta.largura_cm !== undefined) meta.largura_original = meta.largura_cm !== null ? meta.largura_cm / scaleFactor : null;
            if (meta.profundidade_cm !== undefined) meta.profundidade_original = meta.profundidade_cm !== null ? meta.profundidade_cm / scaleFactor : null;
        }

        console.log('Upserting meta for ID:', id, meta);

        // Atualiza apenas a tabela meta
        const { error } = await supabase
            .from('figuras_meta')
            .upsert({
                figura_id: id,
                ...meta
            }, { onConflict: 'figura_id' });

        if (error) {
            console.error('Supabase Upsert Error Detailed:', JSON.stringify(error, null, 2));
            return NextResponse.json({ error: 'Database Error', details: error }, { status: 500 });
        }

        return NextResponse.json({ success: true, updatedMeta: meta });
    } catch (error: any) {
        console.error('API Catch Error:', error);
        return NextResponse.json({ error: error.message || 'Unknown Error', stack: error.stack }, { status: 500 });
    }
}

// DELETAR FIGURA
export async function DELETE(req: Request) {
    try {
    const sessionOrResponse = await requireRoles(['admin', 'pricing']);
    if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        

        const { id } = await req.json();
        if (!id) return NextResponse.json({ error: 'ID obrigatório' }, { status: 400 });

        // 1. Buscar dados completos da figura para limpeza (Nome, Código, Slug e Imagens)
        const { data: figura, error: errorBusca } = await supabase
            .from('figuras')
            .select('id, nome, codigo, slug, imagem_url, imagem_secundaria, fotos_extras')
            .eq('id', id)
            .single();

        if (errorBusca) {
            console.error('[DeleteFigura] ⚠️ Erro ao buscar figura no Supabase:', errorBusca);
        }

        // 1.2 Limpeza sincronizada na planilha Google Sheets
        let sheetsResult: any = null;
        try {
            console.log(`[GoogleSheets] Excluindo linha da figura ID: ${figura?.id || id}, Nome: "${figura?.nome || 'N/A'}"`);
            sheetsResult = await deleteFigureRowFromSheets({
                id: figura?.id || id,
                nome: figura?.nome,
                codigo: figura?.codigo,
            });
        } catch (sheetsErr) {
            console.error('[GoogleSheets] Erro na exclusão de linha:', sheetsErr);
        }

        // 1.5 Limpeza de Imagens nos Storages (Cloudflare R2 e ImageKit)
        const fotosExtras = Array.isArray(figura?.fotos_extras) ? figura.fotos_extras : [];
        const todasFotos = [figura?.imagem_url, figura?.imagem_secundaria, ...fotosExtras].filter(Boolean) as string[];

        for (const fotoUrl of todasFotos) {
            try {
                // 1.5.1 Deleta da réplica no Cloudflare R2
                await deleteFromR2(fotoUrl);
                // 1.5.2 Deleta do ImageKit
                await deleteImageFromImageKit(fotoUrl);
            } catch (storageErr) {
                console.error(`[StorageCleanup] Falha ao deletar foto (${fotoUrl}):`, storageErr);
            }
        }

        // 2. Desvincular Vendas (Preserva o histórico financeiro, apenas remove a ligação com o ID)
        const { error: errorVendas } = await supabase
            .from('vendas')
            .update({ figura_id: null })
            .eq('figura_id', id);
        
        if (errorVendas) console.error('Erro ao desvincular vendas:', errorVendas);

        // 2.5 Deletar Histórico de Analytics
        const { error: errorAnalytics } = await supabase
            .from('figuras_analytics')
            .delete()
            .eq('figura_id', id);
        
        if (errorAnalytics) console.error('Erro ao deletar analytics:', errorAnalytics);

        // 3. Deletar Metadados
        const { error: errorMeta } = await supabase
            .from('figuras_meta')
            .delete()
            .eq('figura_id', id);

        if (errorMeta) console.error('Erro ao deletar metadados:', errorMeta);

        // 4. Deletar Sinônimos (se o slug existir)
        if (figura?.slug) {
            const { error: errorSin } = await supabase
                .from('figuras_sinonimos')
                .delete()
                .eq('figura_slug', figura.slug);
            
            if (errorSin) console.error('Erro ao deletar sinônimos:', errorSin);
        }

        // 5. Exclusão Final da Figura
        const { error: errorFigura } = await supabase
            .from('figuras')
            .delete()
            .eq('id', id);

        if (errorFigura) throw errorFigura;

        return NextResponse.json({ 
            success: true,
            sheets: sheetsResult
        });
    } catch (error: any) {
        console.error('Erro fatal na exclusão:', error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}

// HELPER: Limpeza de imagem no ImageKit via API REST
async function deleteImageFromImageKit(url: string) {
    const privateKey = process.env.IMAGEKIT_PRIVATE_KEY;
    const endpoint = process.env.IMAGEKIT_URL_ENDPOINT || 'https://ik.imagekit.io/lojinha3d';

    if (!privateKey) {
        console.warn('[ImageKit] Private Key não configurada. Limpeza abortada.');
        return;
    }

    try {
        // 1. Extrair o path relativo (ignora query params e o hostname)
        // Ex: https://ik.imagekit.io/lojinha3d/random/figura.webp -> random/figura.webp
        const cleanUrl = url.split('?')[0];
        let path = cleanUrl;
        if (cleanUrl.startsWith('http')) {
            try {
                const urlObj = new URL(cleanUrl);
                path = urlObj.pathname.replace(/^\/lojinha3d\//, '/');
            } catch (_) {}
        }
        if (path.startsWith('/')) path = path.substring(1);
        
        if (!path) return;

        console.log(`[ImageKit] Tentando localizar arquivo: ${path}`);

        // Auth Header (Basic Auth: privateKey + :)
        const auth = Buffer.from(`${privateKey}:`).toString('base64');

        // 2. Buscar o fileId pelo path (ImageKit API)
        // IMPORTANTE: encodeURIComponent no path para evitar erro em nomes com espaços/traços
        const listResponse = await fetch(`https://api.imagekit.io/v1/files?path=${encodeURIComponent(path)}`, {
            headers: { 'Authorization': `Basic ${auth}` }
        });

        if (!listResponse.ok) {
            console.error(`[ImageKit] Erro ao buscar arquivo (${listResponse.status}): ${listResponse.statusText}`);
            return;
        }
        
        const files: any = await listResponse.json();
        if (!files || files.length === 0) {
            // Tenta uma busca secundária sem o path exato se falhou (fallback)
            console.log(`[ImageKit] Busca exata por path falhou para: ${path}. Tentando busca por nome.`);
            const fileName = path.split('/').pop() || '';
            const listResponseFallback = await fetch(`https://api.imagekit.io/v1/files?name=${encodeURIComponent(fileName)}`, {
                headers: { 'Authorization': `Basic ${auth}` }
            });
            const fallbackFiles: any = await listResponseFallback.json();
            
            if (!fallbackFiles || fallbackFiles.length === 0) {
                console.log(`[ImageKit] Arquivo não encontrado após fallback: ${fileName}`);
                return;
            }
            
            // Verifica se o path bate (segurança para não deletar arquivos com mesmo nome em pastas diferentes)
            const match = fallbackFiles.find((f: any) => f.filePath === '/' + path || f.filePath === path);
            if (!match) {
                console.log(`[ImageKit] Nome encontrado mas caminho não confere.`);
                return;
            }
            files.push(match);
        }

        const fileId = files[0].fileId;

        // 3. Deletar pelo fileId
        console.log(`[ImageKit] Deletando fileId: ${fileId}`);
        const deleteResponse = await fetch(`https://api.imagekit.io/v1/files/${fileId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Basic ${auth}` }
        });

        if (deleteResponse.ok) {
            console.log(`[ImageKit] Limpeza concluída com sucesso: ${fileId} (${path})`);
        } else {
            const errorData = await deleteResponse.json();
            console.error(`[ImageKit] Falha na exclusão do arquivo ${fileId}:`, errorData);
        }
    } catch (err) {
        console.error('[ImageKit] Erro crítico na limpeza automática:', err);
    }
}
