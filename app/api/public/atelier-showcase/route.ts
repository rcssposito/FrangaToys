import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

type ShowcaseStage = 'pintura' | 'producao' | 'finalizada';

interface ShowcaseEntry {
    id: number;
    nome: string;
    serie: string;
    studio: string;
    imagem_url: string;
    tem_pintura_real: boolean;
    stage: ShowcaseStage;
    stageLabel: string;
    priority: number;
    orderIdx: number;
}

function resolveStage(status: string): { stage: ShowcaseStage; stageLabel: string; priority: number } | null {
    if (status === 'Pintura Secagem') {
        return { stage: 'pintura', stageLabel: 'Em Pintura', priority: 1 };
    }
    if (status === 'Imprimindo' || status === 'Lavagem e Cura') {
        return { stage: 'producao', stageLabel: 'Em Produção 3D', priority: 2 };
    }
    if (status === 'Pronto p/ Entrega' || status === 'Concluída') {
        return { stage: 'finalizada', stageLabel: 'Finalizada', priority: 3 };
    }
    return null;
}

export async function GET() {
    try {
        const { data, error } = await supabase
            .from('vendas')
            .select(`
                status,
                data_venda,
                figura_id,
                figuras (
                    id,
                    nome,
                    imagem_url,
                    disponivel,
                    tem_pintura_real,
                    series ( nome ),
                    studios ( nome )
                )
            `)
            .in('status', ['Pintura Secagem', 'Imprimindo', 'Lavagem e Cura', 'Pronto p/ Entrega', 'Concluída'])
            .order('data_venda', { ascending: false })
            .limit(100);

        if (error) throw error;

        const deduped = new Map<number, ShowcaseEntry>();

        (data || []).forEach((row: any, idx: number) => {
            const stageInfo = resolveStage(String(row.status || ''));
            if (!stageInfo) return;

            const fig = Array.isArray(row.figuras) ? row.figuras[0] : row.figuras;
            const figId = Number(fig?.id);
            if (!fig || !(figId > 0) || !fig.disponivel || !fig.imagem_url) return;

            const figNome = String(fig.nome || '').trim();
            if (!figNome || figNome.toLowerCase().includes('imprima sua figura')) return;

            const serieObj = Array.isArray(fig.series) ? fig.series[0] : fig.series;
            const serieNome = String(serieObj?.nome || '').trim();
            if (serieNome.toLowerCase() === 'naruto') return;

            const studioObj = Array.isArray(fig.studios) ? fig.studios[0] : fig.studios;
            const studioNome = String(studioObj?.nome || '').trim();

            const existing = deduped.get(figId);
            if (!existing || stageInfo.priority < existing.priority) {
                deduped.set(figId, {
                    id: figId,
                    nome: figNome,
                    serie: serieNome,
                    studio: studioNome,
                    imagem_url: String(fig.imagem_url),
                    tem_pintura_real: Boolean(fig.tem_pintura_real),
                    stage: stageInfo.stage,
                    stageLabel: stageInfo.stageLabel,
                    priority: stageInfo.priority,
                    orderIdx: existing ? Math.min(existing.orderIdx, idx) : idx,
                });
            }
        });

        const toPublicItem = ({ priority: _p, orderIdx: _o, ...publicItem }: ShowcaseEntry) => publicItem;

        const allEntries = Array.from(deduped.values());

        const inProduction = allEntries
            .filter((entry) => entry.stage === 'pintura' || entry.stage === 'producao')
            .sort((a, b) => {
                if (a.priority !== b.priority) return a.priority - b.priority;
                return a.orderIdx - b.orderIdx;
            })
            .map(toPublicItem);

        const recentlyFinished = allEntries
            .filter((entry) => entry.stage === 'finalizada')
            .sort((a, b) => {
                if (a.tem_pintura_real !== b.tem_pintura_real) return a.tem_pintura_real ? -1 : 1;
                return a.orderIdx - b.orderIdx;
            })
            .slice(0, 12)
            .map(toPublicItem);

        return NextResponse.json(
            { inProduction, recentlyFinished },
            {
                headers: {
                    'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
                },
            }
        );
    } catch (err: any) {
        console.error('[AtelierShowcase GET Error]:', err);
        return NextResponse.json({ inProduction: [], recentlyFinished: [] }, { status: 200 });
    }
}
