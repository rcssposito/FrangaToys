import { NextRequest, NextResponse } from 'next/server';
import { requireRoles } from '@/lib/server-auth';
import { supabaseAdmin as supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'pricing']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        // 1. Buscar parâmetros atuais de precificação
        const { data: pricingParams } = await supabase
            .from('pricing_params')
            .select('*')
            .eq('id', 1)
            .single();

        // 2. Paginar todas as figuras > 0 com suas séries, estúdios e metadados
        const allFigures: any[] = [];
        let from = 0;
        const step = 1000;
        while (true) {
            const { data, error } = await supabase
                .from('figuras')
                .select(`
                    id,
                    nome,
                    slug,
                    imagem_url,
                    disponivel,
                    is_bundle,
                    series (
                        nome,
                        categorias ( nome )
                    ),
                    studios ( id, nome, merchant ),
                    figuras_meta (
                        altura_cm,
                        largura_cm,
                        profundidade_cm,
                        resina_kg,
                        horas_impressao,
                        horas_pintura,
                        escala
                    )
                `)
                .gt('id', 0)
                .order('id', { ascending: false })
                .range(from, from + step - 1);

            if (error) throw error;
            if (!data || data.length === 0) break;
            allFigures.push(...data);
            if (data.length < step) break;
            from += step;
        }

        const pendingItems = [];
        for (const f of allFigures) {
            if (f.is_bundle) continue;
            const meta = Array.isArray(f.figuras_meta) ? f.figuras_meta[0] : f.figuras_meta;
            const resinaKg = Number(meta?.resina_kg) || 0;
            const horasImp = Number(meta?.horas_impressao) || 0;
            const horasPint = Number(meta?.horas_pintura) || 0;
            const alturaCm = Number(meta?.altura_cm) || 0;

            const isIncomplete =
                !meta ||
                resinaKg <= 0 ||
                horasImp <= 0 ||
                horasPint <= 0 ||
                alturaCm <= 0;

            if (!isIncomplete) continue;

            const serieObj = Array.isArray(f.series) ? f.series[0] : f.series;
            const catObj = Array.isArray(serieObj?.categorias) ? serieObj.categorias[0] : serieObj?.categorias;
            const studioObj = Array.isArray(f.studios) ? f.studios[0] : f.studios;
            const serieNome = String(serieObj?.nome || '').trim();

            pendingItems.push({
                id: Number(f.id),
                nome: String(f.nome || '').trim(),
                slug: f.slug || '',
                imagem_url: f.imagem_url || '',
                disponivel: Boolean(f.disponivel),
                serie: serieNome,
                categoria: String(catObj?.nome || 'Random').trim(),
                studio: String(studioObj?.nome || '').trim(),
                studio_merchant: Boolean(studioObj?.merchant),
                is_naruto: serieNome.toLowerCase() === 'naruto',
                meta: meta
                    ? {
                          altura_cm: Number(meta.altura_cm) || 0,
                          largura_cm: Number(meta.largura_cm) || 0,
                          profundidade_cm: Number(meta.profundidade_cm) || 0,
                          resina_kg: Number(meta.resina_kg) || 0,
                          horas_impressao: Number(meta.horas_impressao) || 0,
                          horas_pintura: Number(meta.horas_pintura) || 0,
                          escala: Number(meta.escala) || 100,
                      }
                    : null,
            });
        }

        return NextResponse.json({
            success: true,
            totalPending: pendingItems.length,
            pricingParams: pricingParams || null,
            items: pendingItems,
        });
    } catch (err: any) {
        console.error('[PendingPricing GET Error]:', err);
        return NextResponse.json(
            { error: err.message || 'Erro ao carregar fila de precificação pendente' },
            { status: 500 }
        );
    }
}

export async function POST(req: NextRequest) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'pricing']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const body = await req.json();
        const id = Number(body.id);
        const publishToStorefront = Boolean(body.publishToStorefront);

        if (!Number.isInteger(id) || id <= 0) {
            return NextResponse.json({ error: 'ID de figura inválido.' }, { status: 400 });
        }

        const parseNonNegative = (val: unknown, fallback = 0): number => {
            if (val === undefined || val === null || val === '') return fallback;
            const parsed = Number(val);
            return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
        };

        // 1. Buscar metadados existentes para preservar campos não enviados em salvamento parcial
        const { data: existingMeta } = await supabase
            .from('figuras_meta')
            .select('altura_cm, largura_cm, profundidade_cm, resina_kg, horas_impressao, horas_pintura, escala')
            .eq('figura_id', id)
            .maybeSingle();

        const finalAltura = body.altura_cm !== undefined
            ? parseNonNegative(body.altura_cm, 0)
            : Number(existingMeta?.altura_cm) || 0;
        const finalLargura = body.largura_cm !== undefined
            ? parseNonNegative(body.largura_cm, 0)
            : Number(existingMeta?.largura_cm) || 0;
        const finalProf = body.profundidade_cm !== undefined
            ? parseNonNegative(body.profundidade_cm, 0)
            : Number(existingMeta?.profundidade_cm) || 0;
        const finalResina = body.resina_kg !== undefined
            ? parseNonNegative(body.resina_kg, 0)
            : Number(existingMeta?.resina_kg) || 0;
        const finalHorasImp = body.horas_impressao !== undefined
            ? parseNonNegative(body.horas_impressao, 0)
            : Number(existingMeta?.horas_impressao) || 0;
        const finalHorasPint = body.horas_pintura !== undefined
            ? parseNonNegative(body.horas_pintura, 0)
            : Number(existingMeta?.horas_pintura) || 0;
        const rawEscala = body.escala !== undefined
            ? parseNonNegative(body.escala, 100)
            : Number(existingMeta?.escala) || 100;
        const finalEscala = rawEscala > 0 ? rawEscala : 100;

        const hasAnyValue =
            finalAltura > 0 ||
            finalLargura > 0 ||
            finalProf > 0 ||
            finalResina > 0 ||
            finalHorasImp > 0 ||
            finalHorasPint > 0;

        if (!hasAnyValue) {
            return NextResponse.json(
                { error: 'Preencha pelo menos uma medida ou dado de produção para salvar.' },
                { status: 400 }
            );
        }

        const isComplete =
            finalAltura > 0 &&
            finalResina > 0 &&
            finalHorasImp > 0 &&
            finalHorasPint > 0;

        // 2. Upsert em figuras_meta (preservando *_original alinhado com a escala)
        const factor = finalEscala > 0 ? finalEscala / 100 : 1;
        const { error: metaErr } = await supabase
            .from('figuras_meta')
            .upsert(
                [
                    {
                        figura_id: id,
                        altura_cm: finalAltura,
                        largura_cm: finalLargura,
                        profundidade_cm: finalProf,
                        altura_original: Math.round((finalAltura / factor) * 100) / 100,
                        largura_original: Math.round((finalLargura / factor) * 100) / 100,
                        profundidade_original: Math.round((finalProf / factor) * 100) / 100,
                        resina_kg: finalResina,
                        horas_impressao: finalHorasImp,
                        horas_pintura: finalHorasPint,
                        escala: finalEscala,
                    },
                ],
                { onConflict: 'figura_id' }
            );

        if (metaErr) {
            throw new Error(`Erro ao salvar figuras_meta: ${metaErr.message}`);
        }

        // 3. Atualizar disponibilidade na vitrine apenas se completo e permitido (bloqueando Naruto e incompletos)
        let narutoBlocked = false;
        let incompleteBlocked = false;

        const { data: figData } = await supabase
            .from('figuras')
            .select('disponivel, series ( nome )')
            .eq('id', id)
            .maybeSingle();

        const serieObj = Array.isArray(figData?.series) ? figData.series[0] : figData?.series;
        const isNaruto = String(serieObj?.nome || '').trim().toLowerCase() === 'naruto';
        let finalDisponivel = Boolean(figData?.disponivel);

        if (publishToStorefront) {
            if (isNaruto) {
                narutoBlocked = true;
                finalDisponivel = false;
                await supabase.from('figuras').update({ disponivel: false }).eq('id', id);
            } else if (!isComplete) {
                incompleteBlocked = true;
            } else {
                finalDisponivel = true;
                await supabase.from('figuras').update({ disponivel: true }).eq('id', id);
            }
        }

        return NextResponse.json({
            success: true,
            id,
            isComplete,
            disponivel: finalDisponivel,
            narutoBlocked,
            incompleteBlocked,
            meta: {
                altura_cm: finalAltura,
                largura_cm: finalLargura,
                profundidade_cm: finalProf,
                resina_kg: finalResina,
                horas_impressao: finalHorasImp,
                horas_pintura: finalHorasPint,
                escala: finalEscala,
            },
        });
    } catch (err: any) {
        console.error('[PendingPricing POST Error]:', err);
        return NextResponse.json(
            { error: err.message || 'Erro ao salvar precificação da figura' },
            { status: 500 }
        );
    }
}
