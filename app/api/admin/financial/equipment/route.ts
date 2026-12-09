import { NextRequest, NextResponse } from 'next/server';
import { requireRoles } from '@/lib/server-auth';
import { supabaseAdmin as supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const { data, error } = await supabase
            .from('financeiro_equipamentos')
            .select('*')
            .order('data_aquisicao', { ascending: false })
            .order('created_at', { ascending: false });

        if (error) throw error;

        const now = new Date();
        const curYear = now.getFullYear();
        const curMonth = now.getMonth() + 1;

        let totalInvestido = 0;
        let depreciacaoMensalAtiva = 0;
        let qtdAtivos = 0;

        const equipamentos = (data || []).map((eq: any) => {
            const valAq = Number(eq.valor_aquisicao) || 0;
            const valRes = Math.min(valAq, Math.max(0, Number(eq.valor_residual) || 0));
            const vida = Math.max(1, Number(eq.vida_util_meses) || 36);
            const depreciavel = Math.max(0, valAq - valRes);
            const depMensal = Number((depreciavel / vida).toFixed(2));

            const [yStr, mStr] = String(eq.data_aquisicao || '').split('-');
            const acqY = parseInt(yStr, 10) || curYear;
            const acqM = parseInt(mStr, 10) || curMonth;
            const diffMonths = (curYear - acqY) * 12 + (curMonth - acqM);
            const mesesDepreciados = diffMonths >= 0 ? Math.min(vida, diffMonths + 1) : 0;
            const emDepreciacaoNesteMes = Boolean(eq.ativo) && diffMonths >= 0 && diffMonths < vida;

            const valorDepreciadoAcumulado = Number(
                Math.min(depreciavel, depMensal * mesesDepreciados).toFixed(2)
            );
            const valorContabilAtual = Number(Math.max(valRes, valAq - valorDepreciadoAcumulado).toFixed(2));

            totalInvestido += valAq;
            if (eq.ativo) {
                qtdAtivos += 1;
                if (emDepreciacaoNesteMes) {
                    depreciacaoMensalAtiva += depreciavel / vida;
                }
            }

            return {
                ...eq,
                valor_aquisicao: valAq,
                valor_residual: valRes,
                vida_util_meses: vida,
                depreciacao_mensal: depMensal,
                meses_depreciados: mesesDepreciados,
                valor_depreciado_acumulado: valorDepreciadoAcumulado,
                valor_contabil_atual: valorContabilAtual,
                em_depreciacao: emDepreciacaoNesteMes,
            };
        });

        return NextResponse.json({
            equipamentos,
            resumo: {
                total_investido: Number(totalInvestido.toFixed(2)),
                depreciacao_mensal_ativa: Number(depreciacaoMensalAtiva.toFixed(2)),
                qtd_ativos: qtdAtivos,
            },
        });
    } catch (error: any) {
        console.error('Financial Equipment GET Error:', error);
        return NextResponse.json({ error: error.message || 'Erro ao buscar equipamentos' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const body = await req.json();
        const nome = String(body.nome || '').trim();
        const categoria = String(body.categoria || 'Impressora 3D Resina').trim();
        const valorAquisicao = Number(body.valor_aquisicao);
        const valorResidual = Math.max(0, Number(body.valor_residual) || 0);
        const vidaUtilMeses = Math.max(1, parseInt(body.vida_util_meses, 10) || 36);
        const dataAquisicao = String(body.data_aquisicao || '').trim();
        const observacao = body.observacao ? String(body.observacao).trim() : null;

        if (!nome || !dataAquisicao || !Number.isFinite(valorAquisicao) || valorAquisicao < 0) {
            return NextResponse.json(
                { error: 'Nome, data de aquisição e valor válido são obrigatórios.' },
                { status: 400 }
            );
        }

        const { data: eqData, error: eqErr } = await supabase
            .from('financeiro_equipamentos')
            .insert([{
                nome,
                categoria,
                valor_aquisicao: Number(valorAquisicao.toFixed(2)),
                valor_residual: Number(Math.min(valorAquisicao, valorResidual).toFixed(2)),
                vida_util_meses: vidaUtilMeses,
                data_aquisicao: dataAquisicao,
                ativo: body.ativo !== false,
                observacao,
            }])
            .select()
            .single();

        if (eqErr) throw eqErr;

        if (body.registrar_capex === true && valorAquisicao > 0) {
            const { error: capexErr } = await supabase
                .from('financeiro_lancamentos')
                .insert([{
                    descricao: `Compra Equipamento: ${nome}`,
                    categoria: 'CAPEX / Equipamentos',
                    tipo_contabil: 'capex',
                    valor: Number(valorAquisicao.toFixed(2)),
                    data_competencia: dataAquisicao,
                    data_pagamento: dataAquisicao,
                    status: 'pago',
                    recorrente: false,
                    forma_pagamento: body.forma_pagamento || 'PIX',
                    observacao,
                }]);

            if (capexErr) {
                console.error('Erro ao registrar CAPEX automático:', capexErr);
            }
        }

        return NextResponse.json({ success: true, equipamento: eqData });
    } catch (error: any) {
        console.error('Financial Equipment POST Error:', error);
        return NextResponse.json({ error: error.message || 'Erro ao cadastrar equipamento' }, { status: 500 });
    }
}

export async function PATCH(req: NextRequest) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const body = await req.json();
        const { id } = body;
        if (!id) return NextResponse.json({ error: 'ID é obrigatório' }, { status: 400 });

        const updates: Record<string, any> = {};
        if (body.nome !== undefined) updates.nome = String(body.nome).trim();
        if (body.categoria !== undefined) updates.categoria = String(body.categoria).trim();
        if (body.valor_aquisicao !== undefined) updates.valor_aquisicao = Number(Number(body.valor_aquisicao).toFixed(2));
        if (body.valor_residual !== undefined) updates.valor_residual = Number(Math.max(0, Number(body.valor_residual)).toFixed(2));
        if (body.vida_util_meses !== undefined) updates.vida_util_meses = Math.max(1, parseInt(body.vida_util_meses, 10) || 36);
        if (body.data_aquisicao !== undefined) updates.data_aquisicao = body.data_aquisicao;
        if (body.ativo !== undefined) updates.ativo = Boolean(body.ativo);
        if (body.observacao !== undefined) updates.observacao = body.observacao || null;

        const { data, error } = await supabase
            .from('financeiro_equipamentos')
            .update(updates)
            .eq('id', id)
            .select()
            .single();

        if (error) throw error;

        return NextResponse.json({ success: true, equipamento: data });
    } catch (error: any) {
        console.error('Financial Equipment PATCH Error:', error);
        return NextResponse.json({ error: error.message || 'Erro ao atualizar equipamento' }, { status: 500 });
    }
}

export async function DELETE(req: NextRequest) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const { searchParams } = new URL(req.url);
        const id = searchParams.get('id');
        if (!id) return NextResponse.json({ error: 'ID é obrigatório' }, { status: 400 });

        const { error } = await supabase
            .from('financeiro_equipamentos')
            .delete()
            .eq('id', id);

        if (error) throw error;

        return NextResponse.json({ success: true });
    } catch (error: any) {
        console.error('Financial Equipment DELETE Error:', error);
        return NextResponse.json({ error: error.message || 'Erro ao excluir equipamento' }, { status: 500 });
    }
}
