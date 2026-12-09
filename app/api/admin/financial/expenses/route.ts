import { NextRequest, NextResponse } from 'next/server';
import { requireRoles } from '@/lib/server-auth';
import { supabaseAdmin as supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const VALID_TIPOS = new Set([
    'despesa_operacional',
    'imposto',
    'compra_insumo',
    'capex',
    'depreciacao',
    'aporte_pessoal',
    'retirada_prolabore',
    'receita_extra',
]);

function pad2(n: number) {
    return String(n).padStart(2, '0');
}

function getDateWindow(year: number, month: number, scope: string) {
    if (scope === 'anual') {
        return {
            startDate: `${year}-01-01`,
            endDate: `${year}-12-31`,
        };
    }
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
        startDate: `${year}-${pad2(month)}-01`,
        endDate: `${year}-${pad2(month)}-${pad2(lastDay)}`,
    };
}

export async function GET(req: NextRequest) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const { searchParams } = new URL(req.url);
        const now = new Date();
        const year = parseInt(searchParams.get('year') || now.getFullYear().toString(), 10);
        const month = parseInt(searchParams.get('month') || (now.getMonth() + 1).toString(), 10);
        const scope = searchParams.get('scope') === 'anual' ? 'anual' : 'mensal';
        const tipoFilter = searchParams.get('tipo') || 'all';
        const statusFilter = searchParams.get('status') || 'all';

        const { startDate, endDate } = getDateWindow(year, month, scope);

        const { data, error } = await supabase
            .from('financeiro_lancamentos')
            .select('*')
            .gte('data_competencia', startDate)
            .lte('data_competencia', endDate)
            .order('data_competencia', { ascending: false })
            .order('created_at', { ascending: false });

        if (error) throw error;

        const allRows = data || [];

        let despesasOperacionais = 0;
        let impostos = 0;
        let comprasInsumo = 0;
        let capex = 0;
        let depreciacao = 0;
        let aportesPessoais = 0;
        let retiradasProlabore = 0;
        let receitasExtras = 0;
        let totalPago = 0;
        let totalPendente = 0;

        const categoryMap = new Map<string, { categoria: string; tipo_contabil: string; total: number }>();

        allRows.forEach((row: any) => {
            const val = Number(row.valor) || 0;
            const tipo = row.tipo_contabil || 'despesa_operacional';

            if (tipo === 'despesa_operacional') despesasOperacionais += val;
            else if (tipo === 'imposto') impostos += val;
            else if (tipo === 'compra_insumo') comprasInsumo += val;
            else if (tipo === 'capex') capex += val;
            else if (tipo === 'depreciacao') depreciacao += val;
            else if (tipo === 'aporte_pessoal') aportesPessoais += val;
            else if (tipo === 'retirada_prolabore') retiradasProlabore += val;
            else if (tipo === 'receita_extra') receitasExtras += val;

            if (row.status === 'pago') totalPago += val;
            else totalPendente += val;

            const catKey = `${tipo}::${row.categoria}`;
            const existing = categoryMap.get(catKey);
            if (existing) {
                existing.total += val;
            } else {
                categoryMap.set(catKey, {
                    categoria: row.categoria,
                    tipo_contabil: tipo,
                    total: val,
                });
            }
        });

        const lancamentos = allRows.filter((row: any) => {
            if (tipoFilter !== 'all' && row.tipo_contabil !== tipoFilter) return false;
            if (statusFilter !== 'all' && row.status !== statusFilter) return false;
            return true;
        });

        return NextResponse.json({
            periodo: { year, month, scope, startDate, endDate },
            lancamentos,
            resumo: {
                despesas_operacionais: Number(despesasOperacionais.toFixed(2)),
                impostos: Number(impostos.toFixed(2)),
                compras_insumo: Number(comprasInsumo.toFixed(2)),
                capex: Number(capex.toFixed(2)),
                depreciacao: Number(depreciacao.toFixed(2)),
                aportes_pessoais: Number(aportesPessoais.toFixed(2)),
                retiradas_prolabore: Number(retiradasProlabore.toFixed(2)),
                receitas_extras: Number(receitasExtras.toFixed(2)),
                total_pago: Number(totalPago.toFixed(2)),
                total_pendente: Number(totalPendente.toFixed(2)),
                por_categoria: Array.from(categoryMap.values()).sort((a, b) => b.total - a.total),
            },
        });
    } catch (error: any) {
        console.error('Financial Expenses GET Error:', error);
        return NextResponse.json({ error: error.message || 'Erro ao buscar lançamentos' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const body = await req.json();

        // Duplicar lançamentos recorrentes do mês anterior como pendentes
        if (body.action === 'duplicate_recurring') {
            const year = parseInt(body.year, 10);
            const month = parseInt(body.month, 10);
            if (!year || !month || month < 1 || month > 12) {
                return NextResponse.json({ error: 'Ano e mês inválidos' }, { status: 400 });
            }

            const prevYear = month === 1 ? year - 1 : year;
            const prevMonth = month === 1 ? 12 : month - 1;
            const prevWin = getDateWindow(prevYear, prevMonth, 'mensal');
            const targetWin = getDateWindow(year, month, 'mensal');

            const [{ data: prevRecurring, error: prevErr }, { data: existingTarget, error: existErr }] = await Promise.all([
                supabase
                    .from('financeiro_lancamentos')
                    .select('*')
                    .eq('recorrente', true)
                    .gte('data_competencia', prevWin.startDate)
                    .lte('data_competencia', prevWin.endDate),
                supabase
                    .from('financeiro_lancamentos')
                    .select('descricao, categoria')
                    .gte('data_competencia', targetWin.startDate)
                    .lte('data_competencia', targetWin.endDate),
            ]);

            if (prevErr) throw prevErr;
            if (existErr) throw existErr;

            const existingKeys = new Set(
                (existingTarget || []).map((r: any) =>
                    `${String(r.descricao || '').trim().toLowerCase()}||${String(r.categoria || '').trim().toLowerCase()}`
                )
            );

            const lastDayTarget = new Date(Date.UTC(year, month, 0)).getUTCDate();
            const toInsert = (prevRecurring || [])
                .filter((r: any) => {
                    const key = `${String(r.descricao || '').trim().toLowerCase()}||${String(r.categoria || '').trim().toLowerCase()}`;
                    return !existingKeys.has(key);
                })
                .map((r: any) => {
                    const origDay = parseInt(String(r.data_competencia).split('-')[2] || '1', 10) || 1;
                    const clampedDay = Math.min(origDay, lastDayTarget);
                    return {
                        descricao: r.descricao,
                        categoria: r.categoria,
                        tipo_contabil: r.tipo_contabil,
                        valor: Number(r.valor) || 0,
                        data_competencia: `${year}-${pad2(month)}-${pad2(clampedDay)}`,
                        data_pagamento: null,
                        status: 'pendente',
                        recorrente: true,
                        forma_pagamento: r.forma_pagamento || null,
                        observacao: r.observacao || null,
                    };
                });

            if (toInsert.length === 0) {
                return NextResponse.json({
                    success: true,
                    insertedCount: 0,
                    lancamentos: [],
                    message: 'Nenhum novo lançamento recorrente para copiar do mês anterior.',
                });
            }

            const { data: inserted, error: insertErr } = await supabase
                .from('financeiro_lancamentos')
                .insert(toInsert)
                .select();

            if (insertErr) throw insertErr;

            return NextResponse.json({
                success: true,
                insertedCount: inserted?.length || 0,
                lancamentos: inserted || [],
            });
        }

        const descricao = String(body.descricao || '').trim();
        const categoria = String(body.categoria || '').trim();
        const tipo_contabil = VALID_TIPOS.has(body.tipo_contabil) ? body.tipo_contabil : 'despesa_operacional';
        const valor = Number(body.valor);
        const data_competencia = String(body.data_competencia || '').trim();
        const status = body.status === 'pendente' ? 'pendente' : 'pago';
        const data_pagamento = status === 'pago'
            ? (body.data_pagamento || data_competencia)
            : null;

        if (!descricao || !categoria || !data_competencia || !Number.isFinite(valor) || valor < 0) {
            return NextResponse.json(
                { error: 'Descrição, categoria, data de competência e valor válido são obrigatórios.' },
                { status: 400 }
            );
        }

        const { data, error } = await supabase
            .from('financeiro_lancamentos')
            .insert([{
                descricao,
                categoria,
                tipo_contabil,
                valor: Number(valor.toFixed(2)),
                data_competencia,
                data_pagamento,
                status,
                recorrente: Boolean(body.recorrente),
                forma_pagamento: body.forma_pagamento ? String(body.forma_pagamento).trim() : null,
                observacao: body.observacao ? String(body.observacao).trim() : null,
            }])
            .select()
            .single();

        if (error) throw error;

        return NextResponse.json({ success: true, lancamento: data });
    } catch (error: any) {
        console.error('Financial Expenses POST Error:', error);
        return NextResponse.json({ error: error.message || 'Erro ao criar lançamento' }, { status: 500 });
    }
}

export async function PATCH(req: NextRequest) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const body = await req.json();
        const { id } = body;

        if (!id) {
            return NextResponse.json({ error: 'ID é obrigatório' }, { status: 400 });
        }

        const { data: existing, error: fetchErr } = await supabase
            .from('financeiro_lancamentos')
            .select('*')
            .eq('id', id)
            .single();

        if (fetchErr || !existing) {
            return NextResponse.json({ error: 'Lançamento não encontrado' }, { status: 404 });
        }

        const updates: Record<string, any> = {
            updated_at: new Date().toISOString(),
        };

        if (body.descricao !== undefined) updates.descricao = String(body.descricao).trim();
        if (body.categoria !== undefined) updates.categoria = String(body.categoria).trim();
        if (body.tipo_contabil !== undefined && VALID_TIPOS.has(body.tipo_contabil)) {
            updates.tipo_contabil = body.tipo_contabil;
        }
        if (body.valor !== undefined) {
            const v = Number(body.valor);
            if (!Number.isFinite(v) || v < 0) {
                return NextResponse.json({ error: 'Valor inválido' }, { status: 400 });
            }
            updates.valor = Number(v.toFixed(2));
        }
        if (body.data_competencia !== undefined) updates.data_competencia = body.data_competencia;
        if (body.recorrente !== undefined) updates.recorrente = Boolean(body.recorrente);
        if (body.forma_pagamento !== undefined) updates.forma_pagamento = body.forma_pagamento || null;
        if (body.observacao !== undefined) updates.observacao = body.observacao || null;

        if (body.status !== undefined) {
            const nextStatus = body.status === 'pendente' ? 'pendente' : 'pago';
            updates.status = nextStatus;
            if (nextStatus === 'pago') {
                updates.data_pagamento = body.data_pagamento !== undefined
                    ? (body.data_pagamento || new Date().toISOString().split('T')[0])
                    : (existing.data_pagamento || new Date().toISOString().split('T')[0]);
            } else {
                updates.data_pagamento = null;
            }
        } else if (body.data_pagamento !== undefined) {
            updates.data_pagamento = body.data_pagamento || null;
        }

        const { data, error } = await supabase
            .from('financeiro_lancamentos')
            .update(updates)
            .eq('id', id)
            .select()
            .single();

        if (error) throw error;

        return NextResponse.json({ success: true, lancamento: data });
    } catch (error: any) {
        console.error('Financial Expenses PATCH Error:', error);
        return NextResponse.json({ error: error.message || 'Erro ao atualizar lançamento' }, { status: 500 });
    }
}

export async function DELETE(req: NextRequest) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const { searchParams } = new URL(req.url);
        const id = searchParams.get('id');

        if (!id) {
            return NextResponse.json({ error: 'ID é obrigatório' }, { status: 400 });
        }

        const { error } = await supabase
            .from('financeiro_lancamentos')
            .delete()
            .eq('id', id);

        if (error) throw error;

        return NextResponse.json({ success: true });
    } catch (error: any) {
        console.error('Financial Expenses DELETE Error:', error);
        return NextResponse.json({ error: error.message || 'Erro ao excluir lançamento' }, { status: 500 });
    }
}
