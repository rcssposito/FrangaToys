import { NextRequest, NextResponse } from 'next/server';
import { requireRoles } from '@/lib/server-auth';
import { supabaseAdmin as supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function pad2(n: number) {
    return String(n).padStart(2, '0');
}

function calcEquipmentDepForMonth(equipList: any[], targetYear: number, targetMonth: number): number {
    return equipList.reduce((acc, eq) => {
        const [yStr, mStr] = String(eq.data_aquisicao || '').split('-');
        const acqY = parseInt(yStr, 10);
        const acqM = parseInt(mStr, 10);
        if (!acqY || !acqM) return acc;
        const vida = Math.max(1, Number(eq.vida_util_meses) || 36);
        const diffMonths = (targetYear - acqY) * 12 + (targetMonth - acqM);
        if (diffMonths >= 0 && diffMonths < vida) {
            const valAq = Number(eq.valor_aquisicao) || 0;
            const valRes = Math.min(valAq, Math.max(0, Number(eq.valor_residual) || 0));
            return acc + (valAq - valRes) / vida;
        }
        return acc;
    }, 0);
}

interface UsageRates {
    taxaResinaPadraoHora: number;
    taxaResinaGiganteHora: number;
    taxaFdmHora: number;
    taxaPinturaHora: number;
    taxaApoioPorPeca: number;
}

function computeUsageRates(equipList: any[]): UsageRates {
    const resinStdRates: number[] = [];
    const resinGiantRates: number[] = [];
    const fdmRates: number[] = [];
    let pinturaRateSum = 0;
    let apoioPerPieceSum = 0;

    for (const eq of equipList) {
        const valAq = Number(eq.valor_aquisicao) || 0;
        const valRes = Math.min(valAq, Math.max(0, Number(eq.valor_residual) || 0));
        const depValue = Math.max(0, valAq - valRes);
        const vidaMeses = Math.max(1, Number(eq.vida_util_meses) || 60);
        const vidaHoras = vidaMeses * 50; // 60m = 3.000h de uso real
        const vidaPecas = vidaMeses * 25; // 60m = 1.500 peças produzidas

        const cat = String(eq.categoria || '').toLowerCase();
        const nome = String(eq.nome || '').toLowerCase();

        if (cat.includes('resina')) {
            const rateH = depValue / vidaHoras;
            const isGiant = nome.includes('m7') || nome.includes('max') || nome.includes('jupiter') || nome.includes('mega');
            if (isGiant) resinGiantRates.push(rateH);
            else resinStdRates.push(rateH);
        } else if (cat.includes('fdm') || cat.includes('pla')) {
            fdmRates.push(depValue / vidaHoras);
        } else if (cat.includes('pintura')) {
            pinturaRateSum += depValue / vidaHoras;
        } else {
            apoioPerPieceSum += depValue / vidaPecas;
        }
    }

    const avg = (arr: number[]) => arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
    const allResin = [...resinStdRates, ...resinGiantRates];
    const taxaResinaPadraoHora = resinStdRates.length > 0 ? avg(resinStdRates) : avg(allResin);
    const taxaResinaGiganteHora = resinGiantRates.length > 0 ? avg(resinGiantRates) : taxaResinaPadraoHora;
    const taxaFdmHora = avg(fdmRates);

    return {
        taxaResinaPadraoHora,
        taxaResinaGiganteHora,
        taxaFdmHora,
        taxaPinturaHora: pinturaRateSum,
        taxaApoioPorPeca: apoioPerPieceSum,
    };
}

function calcUsageDepForSales(sales: any[], rates: UsageRates, regime: 'competencia' | 'caixa') {
    let depImpressao = 0;
    let depPintura = 0;
    let depApoio = 0;
    let horasImpressaoTotal = 0;
    let horasPinturaTotal = 0;
    let pecasTotal = 0;

    for (const s of sales) {
        const val = Number(s.valor_venda_final) || 0;
        const frete = Number(s.valor_frete) || 0;
        const totalPed = val + frete;
        const isPago = s.status_pagamento === 'Pago' || s.status === 'Concluída';
        const rec = isPago ? totalPed : Math.min(totalPed, Math.max(0, Number(s.valor_pago_parcial) || 0));
        const peso = regime === 'competencia' ? 1 : (totalPed > 0 ? Math.min(1, rec / totalPed) : 0);
        if (peso <= 0) continue;

        const qty = Math.max(1, Number(s.quantidade) || 1);
        const fig = Array.isArray(s.figuras) ? s.figuras[0] : s.figuras;
        const meta = Array.isArray(fig?.figuras_meta) ? fig.figuras_meta[0] : fig?.figuras_meta;

        const hImp = (Number(meta?.horas_impressao) || 0) * qty * peso;
        const hPint = (Number(meta?.horas_pintura) || 0) * qty * peso;
        const pecas = qty * peso;

        const isPla = String(s.material || '').toLowerCase() === 'pla';
        const isGiantResin = !isPla && ((Number(meta?.altura_cm) || 0) >= 30 || (Number(meta?.resina_kg) || 0) >= 1);
        const printerRate = isPla
            ? rates.taxaFdmHora
            : (isGiantResin ? rates.taxaResinaGiganteHora : rates.taxaResinaPadraoHora);

        depImpressao += hImp * printerRate;
        depPintura += hPint * rates.taxaPinturaHora;
        depApoio += pecas * rates.taxaApoioPorPeca;

        horasImpressaoTotal += hImp;
        horasPinturaTotal += hPint;
        pecasTotal += pecas;
    }

    const total = depImpressao + depPintura + depApoio;
    return {
        total: Number(total.toFixed(2)),
        depImpressao: Number(depImpressao.toFixed(2)),
        depPintura: Number(depPintura.toFixed(2)),
        depApoio: Number(depApoio.toFixed(2)),
        horasImpressao: Math.round(horasImpressaoTotal * 10) / 10,
        horasPintura: Math.round(horasPinturaTotal * 10) / 10,
        pecas: Math.round(pecasTotal * 10) / 10,
    };
}

export async function GET(req: NextRequest) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const { searchParams } = new URL(req.url);
        const now = new Date();
        const year = parseInt(searchParams.get('year') || now.getFullYear().toString(), 10);
        const month = parseInt(searchParams.get('month') || (now.getMonth() + 1).toString(), 10); // 1-12
        const regime = searchParams.get('regime') === 'caixa' ? 'caixa' : 'competencia';
        const scope = searchParams.get('scope') === 'anual' ? 'anual' : 'mensal';
        const rawDepMode = searchParams.get('dep_mode');
        const depMode: 'uso' | 'linear' | 'off' = rawDepMode === 'linear' ? 'linear' : rawDepMode === 'off' ? 'off' : 'uso';

        // Janela do período selecionado (UTC para vendas, YYYY-MM-DD para financeiro_lancamentos)
        const startDate = scope === 'anual'
            ? new Date(Date.UTC(year, 0, 1, 0, 0, 0))
            : new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
        const endDate = scope === 'anual'
            ? new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999))
            : new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

        const startDateStr = startDate.toISOString().split('T')[0];
        const endDateStr = endDate.toISOString().split('T')[0];

        // Período anterior para comparativo
        let prevStartDate: Date;
        let prevEndDate: Date;
        let prevYear: number;
        let prevMonth: number;

        if (scope === 'anual') {
            prevYear = year - 1;
            prevMonth = 1;
            prevStartDate = new Date(Date.UTC(prevYear, 0, 1, 0, 0, 0));
            prevEndDate = new Date(Date.UTC(prevYear, 11, 31, 23, 59, 59, 999));
        } else {
            const prevMonthDate = new Date(Date.UTC(year, month - 2, 1));
            prevYear = prevMonthDate.getUTCFullYear();
            prevMonth = prevMonthDate.getUTCMonth() + 1;
            prevStartDate = new Date(Date.UTC(prevYear, prevMonth - 1, 1, 0, 0, 0));
            prevEndDate = new Date(Date.UTC(prevYear, prevMonth, 0, 23, 59, 59, 999));
        }
        const prevStartStr = prevStartDate.toISOString().split('T')[0];
        const prevEndStr = prevEndDate.toISOString().split('T')[0];

        const yearStart = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
        const yearEnd = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));
        const yearStartStr = `${year}-01-01`;
        const yearEndStr = `${year}-12-31`;

        const studiosQuery = supabase
            .from('studios_mensalidades')
            .select(`
                id,
                ano,
                mes,
                ativo,
                valor_pago,
                tier_tipo,
                observacao,
                studio: studios ( id, nome, custo_mensal, ativo, logo_url )
            `)
            .eq('ano', year);

        const [
            { data: pricingParams },
            { data: currentSales, error: salesError },
            { data: prevSales },
            { data: yearStudiosData },
            { data: yearLedgerData, error: ledgerError },
            { data: prevLedgerData },
            { data: yearSalesData },
            { data: activeEquipments, error: equipError }
        ] = await Promise.all([
            supabase
                .from('pricing_params')
                .select('*')
                .eq('id', 1)
                .single(),
            supabase
                .from('vendas')
                .select(`
                    id,
                    data_venda,
                    cliente_nome,
                    cliente_contato,
                    canal_venda,
                    status,
                    status_pagamento,
                    valor_venda_final,
                    valor_frete,
                    valor_pago_parcial,
                    link_pagamento,
                    material,
                    custo_producao_snapshot,
                    lucro_real,
                    quantidade,
                    comissao_vendedor,
                    valor_pago_pintor,
                    pintor_nome,
                    vendedor,
                    figura_id,
                    figuras: figuras (
                        id,
                        nome,
                        codigo,
                        imagem_url,
                        studios: studios ( id, nome ),
                        figuras_meta (
                            altura_cm,
                            resina_kg,
                            horas_impressao,
                            horas_pintura
                        )
                    )
                `)
                .gte('data_venda', startDate.toISOString())
                .lte('data_venda', endDate.toISOString())
                .not('status', 'in', '("Cancelado","Cancelada")')
                .order('data_venda', { ascending: false }),
            supabase
                .from('vendas')
                .select(`
                    id, valor_venda_final, valor_frete, valor_pago_parcial, custo_producao_snapshot,
                    valor_pago_pintor, comissao_vendedor, lucro_real, status, status_pagamento, link_pagamento,
                    quantidade, material,
                    figuras: figuras (
                        figuras_meta ( altura_cm, resina_kg, horas_impressao, horas_pintura )
                    )
                `)
                .gte('data_venda', prevStartDate.toISOString())
                .lte('data_venda', prevEndDate.toISOString())
                .not('status', 'in', '("Cancelado","Cancelada")'),
            studiosQuery,
            supabase
                .from('financeiro_lancamentos')
                .select('*')
                .gte('data_competencia', yearStartStr)
                .lte('data_competencia', yearEndStr)
                .order('data_competencia', { ascending: false }),
            supabase
                .from('financeiro_lancamentos')
                .select('tipo_contabil, valor, status')
                .gte('data_competencia', prevStartStr)
                .lte('data_competencia', prevEndStr),
            supabase
                .from('vendas')
                .select(`
                    data_venda, valor_venda_final, valor_frete, valor_pago_parcial, custo_producao_snapshot,
                    valor_pago_pintor, comissao_vendedor, lucro_real, status, status_pagamento, link_pagamento,
                    quantidade, material,
                    figuras: figuras (
                        figuras_meta ( altura_cm, resina_kg, horas_impressao, horas_pintura )
                    )
                `)
                .gte('data_venda', yearStart.toISOString())
                .lte('data_venda', yearEnd.toISOString())
                .not('status', 'in', '("Cancelado","Cancelada")'),
            supabase
                .from('financeiro_equipamentos')
                .select('*')
                .eq('ativo', true)
        ]);

        if (salesError) throw salesError;
        if (ledgerError) throw ledgerError;
        if (equipError) throw equipError;

        const equipList = activeEquipments || [];
        const usageRates = computeUsageRates(equipList);
        const currentYearReal = now.getFullYear();
        const currentMonthReal = now.getMonth() + 1;

        const custoResinaKg = Number(pricingParams?.custo_resina_kg) || 200;
        const custoHImpressao = Number(pricingParams?.custo_h_impressao) || 2;
        const taxaCartao = Number(pricingParams?.taxa_cartao) || 1.15;

        // 1. Estúdios ativos no período selecionado
        const periodStudiosRaw = (yearStudiosData || []).filter((item: any) =>
            item.ativo !== false && (scope === 'anual' || Number(item.mes) === month)
        );

        let totalAssinaturasEstudios = 0;
        let listaEstudios: any[] = [];

        if (scope === 'anual') {
            const byStudio = new Map<number | string, any>();
            periodStudiosRaw.forEach((item: any) => {
                const studioObj = Array.isArray(item.studio) ? item.studio[0] : item.studio;
                const stId = studioObj?.id ?? item.id;
                const val = Number(item.valor_pago) || 0;
                const existing = byStudio.get(stId);
                if (existing) {
                    existing.valor += val;
                    existing.meses_pagos += 1;
                } else {
                    byStudio.set(stId, {
                        id: stId,
                        nome: studioObj?.nome || 'Estúdio',
                        valor: val,
                        tier: item.tier_tipo || 'Mensalidade',
                        ativo: true,
                        meses_pagos: 1,
                        origem: 'mensalidade_registrada',
                    });
                }
            });
            listaEstudios = Array.from(byStudio.values()).sort((a, b) => b.valor - a.valor);
            totalAssinaturasEstudios = listaEstudios.reduce((acc, curr) => acc + curr.valor, 0);
        } else if (periodStudiosRaw.length > 0) {
            listaEstudios = periodStudiosRaw.map((item: any) => {
                const studioObj = Array.isArray(item.studio) ? item.studio[0] : item.studio;
                return {
                    id: studioObj?.id || item.id,
                    nome: studioObj?.nome || 'Estúdio',
                    valor: Number(item.valor_pago) || 0,
                    tier: item.tier_tipo,
                    ativo: item.ativo,
                    observacao: item.observacao,
                    origem: 'mensalidade_registrada'
                };
            });
            totalAssinaturasEstudios = listaEstudios.reduce((acc, curr) => acc + curr.valor, 0);
        } else {
            const { data: activeStudios } = await supabase
                .from('studios')
                .select('id, nome, custo_mensal, ativo, logo_url')
                .eq('ativo', true);

            listaEstudios = (activeStudios || []).map(s => ({
                id: s.id,
                nome: s.nome,
                valor: Number(s.custo_mensal) || 0,
                tier: 'Mensalidade Fixa',
                ativo: s.ativo,
                origem: 'custo_mensal_cadastrado'
            }));
            totalAssinaturasEstudios = listaEstudios.reduce((acc, curr) => acc + curr.valor, 0);
        }

        // 2. Lançamentos financeiros do período selecionado
        const periodLedger = (yearLedgerData || []).filter((l: any) =>
            l.data_competencia >= startDateStr && l.data_competencia <= endDateStr
        );

        let receitasExtras = 0;
        let receitasExtrasRecebidas = 0;
        let impostos = 0;
        let impostosPagos = 0;
        let despesasOperacionais = 0;
        let despesasOperacionaisPagas = 0;
        let despesasPendentes = 0;
        let retiradasProlabore = 0;
        let retiradasPagas = 0;
        let comprasInsumoTotal = 0;
        let comprasInsumoPagas = 0;
        let capexTotal = 0;
        let capexPago = 0;
        let aportesTotal = 0;
        let aportesRecebidos = 0;
        let depreciacaoManual = 0;

        const despesasCatMap = new Map<string, number>();

        periodLedger.forEach((l: any) => {
            const val = Number(l.valor) || 0;
            const tipo = l.tipo_contabil || 'despesa_operacional';
            const isPago = l.status === 'pago';
            const entraDre = regime === 'competencia' || isPago;

            if (tipo === 'compra_insumo') {
                comprasInsumoTotal += val;
                if (isPago) comprasInsumoPagas += val;
                return; // Nunca entra no DRE para não contar em dobro com custo_producao_snapshot
            }

            if (tipo === 'capex') {
                capexTotal += val;
                if (isPago) capexPago += val;
                return; // Compra de equipamento sai do Caixa; no DRE entra via Depreciação
            }

            if (tipo === 'aporte_pessoal') {
                aportesTotal += val;
                if (isPago) aportesRecebidos += val;
                return; // Aporte de sócio entra no Caixa; nunca é receita/lucro no DRE
            }

            if (tipo === 'depreciacao') {
                if (entraDre) depreciacaoManual += val;
                return; // Despesa não-caixa: entra no DRE, nunca sai do Fluxo de Caixa
            }

            if (!isPago && tipo !== 'receita_extra') {
                despesasPendentes += val;
            }

            if (tipo === 'receita_extra') {
                if (entraDre) receitasExtras += val;
                if (isPago) receitasExtrasRecebidas += val;
            } else if (tipo === 'imposto') {
                if (entraDre) impostos += val;
                if (isPago) impostosPagos += val;
            } else if (tipo === 'retirada_prolabore') {
                if (entraDre) retiradasProlabore += val;
                if (isPago) retiradasPagas += val;
            } else {
                // despesa_operacional
                if (entraDre) {
                    despesasOperacionais += val;
                    despesasCatMap.set(l.categoria, (despesasCatMap.get(l.categoria) || 0) + val);
                }
                if (isPago) despesasOperacionaisPagas += val;
            }
        });

        let depreciacaoEquipamentos = 0;
        let depreciacaoDetalhe: any = null;

        if (depMode === 'uso') {
            const usageStats = calcUsageDepForSales(currentSales || [], usageRates, regime);
            depreciacaoEquipamentos = usageStats.total;
            depreciacaoDetalhe = {
                horas_impressao: usageStats.horasImpressao,
                horas_pintura: usageStats.horasPintura,
                pecas: usageStats.pecas,
                dep_impressao: usageStats.depImpressao,
                dep_pintura: usageStats.depPintura,
                dep_apoio: usageStats.depApoio,
                taxa_resina_padrao_h: Number(usageRates.taxaResinaPadraoHora.toFixed(2)),
                taxa_resina_gigante_h: Number(usageRates.taxaResinaGiganteHora.toFixed(2)),
                taxa_fdm_h: Number(usageRates.taxaFdmHora.toFixed(2)),
                taxa_pintura_h: Number(usageRates.taxaPinturaHora.toFixed(2)),
                taxa_apoio_peca: Number(usageRates.taxaApoioPorPeca.toFixed(2)),
            };
        } else if (depMode === 'linear') {
            if (scope === 'mensal') {
                depreciacaoEquipamentos = calcEquipmentDepForMonth(equipList, year, month);
            } else {
                const maxMonth = year < currentYearReal ? 12 : (year > currentYearReal ? 0 : currentMonthReal);
                for (let m = 1; m <= maxMonth; m++) {
                    depreciacaoEquipamentos += calcEquipmentDepForMonth(equipList, year, m);
                }
            }
        }
        depreciacaoEquipamentos = Number(depreciacaoEquipamentos.toFixed(2));
        depreciacaoManual = depMode === 'off' ? 0 : Number(depreciacaoManual.toFixed(2));
        const totalDepreciacao = depMode === 'off' ? 0 : Number((depreciacaoEquipamentos + depreciacaoManual).toFixed(2));

        const despesasPorCategoria = Array.from(despesasCatMap.entries())
            .map(([categoria, total]) => ({ categoria, total: Number(total.toFixed(2)) }))
            .sort((a, b) => b.total - a.total);

        // 3. Cálculos DRE das vendas + Contas a Receber
        let faturamentoProdutos = 0;
        let faturamentoFrete = 0;
        let faturamentoRecebido = 0;
        let faturamentoPendente = 0;
        let somaLucroRealVendas = 0;
        let totalTaxasCartao = 0;
        let totalCustoProducaoSnapshot = 0;
        let totalCustoPintores = 0;
        let totalComissaoVendedores = 0;

        const pedidosDetalhados: any[] = [];
        const contasReceber: any[] = [];

        (currentSales || []).forEach((sale: any) => {
            const valVenda = Number(sale.valor_venda_final) || 0;
            const valFrete = Number(sale.valor_frete) || 0;
            const totalPedido = valVenda + valFrete;
            const custoProd = Number(sale.custo_producao_snapshot) || 0;
            const valPintor = Number(sale.valor_pago_pintor) || 0;
            const comissao = Number(sale.comissao_vendedor) || 0;
            const lucroReal = sale.lucro_real !== null && sale.lucro_real !== undefined
                ? Number(sale.lucro_real)
                : (valVenda - custoProd - valPintor - comissao);

            const isPago = sale.status_pagamento === 'Pago' || sale.status === 'Concluída';
            const valorRecebido = isPago
                ? totalPedido
                : Math.min(totalPedido, Math.max(0, Number(sale.valor_pago_parcial) || 0));
            const valorPendente = Math.max(0, Number((totalPedido - valorRecebido).toFixed(2)));
            const ratioRecebido = isPago ? 1 : (totalPedido > 0 ? Math.min(1, valorRecebido / totalPedido) : 0);

            const taxaCartaoItem = (sale.link_pagamento && taxaCartao > 1)
                ? Number((valVenda - valVenda / taxaCartao).toFixed(2))
                : 0;

            faturamentoRecebido += valorRecebido;
            faturamentoPendente += valorPendente;

            const peso = regime === 'competencia' ? 1 : ratioRecebido;
            if (peso > 0) {
                faturamentoProdutos += valVenda * peso;
                faturamentoFrete += valFrete * peso;
                totalTaxasCartao += taxaCartaoItem * peso;
                totalCustoProducaoSnapshot += custoProd * peso;
                totalCustoPintores += valPintor * peso;
                totalComissaoVendedores += comissao * peso;
                somaLucroRealVendas += lucroReal * peso;
            }

            const figura = Array.isArray(sale.figuras) ? sale.figuras[0] : sale.figuras;
            const studioName = figura?.studios?.nome || (Array.isArray(figura?.studios) ? figura.studios[0]?.nome : 'Ateliê');
            const figuraNome = figura?.nome || 'Figura';

            if (valorPendente > 0.01) {
                contasReceber.push({
                    id: sale.id,
                    data_venda: sale.data_venda,
                    cliente_nome: sale.cliente_nome,
                    cliente_contato: sale.cliente_contato,
                    figura_nome: figuraNome,
                    valor_total: Number(totalPedido.toFixed(2)),
                    valor_recebido: Number(valorRecebido.toFixed(2)),
                    valor_pendente: valorPendente,
                    status: sale.status,
                    status_pagamento: sale.status_pagamento || 'Pendente',
                });
            }

            pedidosDetalhados.push({
                id: sale.id,
                data_venda: sale.data_venda,
                cliente_nome: sale.cliente_nome,
                cliente_contato: sale.cliente_contato,
                canal_venda: sale.canal_venda,
                status: sale.status,
                status_pagamento: sale.status_pagamento,
                valor_total: Number(totalPedido.toFixed(2)),
                valor_venda: valVenda,
                valor_frete: valFrete,
                valor_recebido: Number(valorRecebido.toFixed(2)),
                valor_pendente: valorPendente,
                taxa_cartao_estimada: taxaCartaoItem,
                material: sale.material || 'Resina',
                figura_nome: figuraNome,
                studio_nome: studioName,
                custo_producao: custoProd,
                valor_pintor: valPintor,
                pintor_nome: sale.pintor_nome,
                comissao_vendedor: comissao,
                vendedor: sale.vendedor,
                lucro_real: Number(lucroReal.toFixed(2)),
            });
        });

        const receitaBrutaTotal = Number((faturamentoProdutos + faturamentoFrete + receitasExtras).toFixed(2));
        const deducoesTotal = Number((totalTaxasCartao + impostos).toFixed(2));
        const receitaLiquida = Number((receitaBrutaTotal - deducoesTotal).toFixed(2));

        const totalCustoProducaoVariavel = Number((totalCustoProducaoSnapshot + totalCustoPintores + totalComissaoVendedores).toFixed(2));
        const lucroBruto = Number((receitaLiquida - totalCustoProducaoVariavel).toFixed(2));

        const despesasFixasTotal = Number((totalAssinaturasEstudios + despesasOperacionais + totalDepreciacao).toFixed(2));
        const ebitda = Number((lucroBruto - totalAssinaturasEstudios - despesasOperacionais).toFixed(2));
        const lucroLiquidoReal = Number((lucroBruto - despesasFixasTotal).toFixed(2));
        const saldoPosRetiradas = Number((lucroLiquidoReal - retiradasProlabore).toFixed(2));

        const margemLiquidaPct = receitaBrutaTotal > 0 ? (lucroLiquidoReal / receitaBrutaTotal) * 100 : 0;
        const margemBrutaPct = receitaLiquida > 0 ? (lucroBruto / receitaLiquida) * 100 : 0;

        // 4. Fluxo de Caixa (Entradas & Saídas efetivas)
        const totalEntradasCaixa = Number((faturamentoRecebido + receitasExtrasRecebidas + aportesRecebidos).toFixed(2));
        const saidasDespesasOpEImpostos = Number((despesasOperacionaisPagas + impostosPagos).toFixed(2));
        const saidasPintoresComissoes = Number((totalCustoPintores + totalComissaoVendedores).toFixed(2));
        const totalSaidasCaixa = Number((
            saidasDespesasOpEImpostos +
            totalAssinaturasEstudios +
            comprasInsumoPagas +
            capexPago +
            saidasPintoresComissoes +
            retiradasPagas
        ).toFixed(2));
        const saldoCaixa = Number((totalEntradasCaixa - totalSaidasCaixa).toFixed(2));

        // 5. Comparativo período anterior
        let prevFaturamento = 0;
        let prevTaxasCartao = 0;
        let prevCpv = 0;
        (prevSales || []).forEach((s: any) => {
            const val = Number(s.valor_venda_final) || 0;
            const frete = Number(s.valor_frete) || 0;
            const totalPed = val + frete;
            const isPrevPago = s.status_pagamento === 'Pago' || s.status === 'Concluída';
            const rec = isPrevPago ? totalPed : Math.min(totalPed, Math.max(0, Number(s.valor_pago_parcial) || 0));
            const peso = regime === 'competencia' ? 1 : (totalPed > 0 ? Math.min(1, rec / totalPed) : 0);
            if (peso > 0) {
                prevFaturamento += totalPed * peso;
                if (s.link_pagamento && taxaCartao > 1) {
                    prevTaxasCartao += (val - val / taxaCartao) * peso;
                }
                const cpvItem = (Number(s.custo_producao_snapshot) || 0) + (Number(s.valor_pago_pintor) || 0) + (Number(s.comissao_vendedor) || 0);
                prevCpv += cpvItem * peso;
            }
        });

        let prevReceitasExtras = 0;
        let prevDespesasDre = 0;
        (prevLedgerData || []).forEach((l: any) => {
            const val = Number(l.valor) || 0;
            const entra = regime === 'competencia' || l.status === 'pago';
            if (!entra || l.tipo_contabil === 'compra_insumo' || l.tipo_contabil === 'capex' || l.tipo_contabil === 'aporte_pessoal' || l.tipo_contabil === 'retirada_prolabore') return;
            if (l.tipo_contabil === 'receita_extra') prevReceitasExtras += val;
            else prevDespesasDre += val;
        });

        let prevDepEquip = 0;
        if (depMode === 'uso') {
            prevDepEquip = calcUsageDepForSales(prevSales || [], usageRates, regime).total;
        } else if (depMode === 'linear') {
            if (scope === 'mensal') {
                prevDepEquip = calcEquipmentDepForMonth(equipList, prevYear, prevMonth);
            } else {
                for (let m = 1; m <= 12; m++) {
                    prevDepEquip += calcEquipmentDepForMonth(equipList, prevYear, m);
                }
            }
        }
        const prevFaturamentoTotal = prevFaturamento + prevReceitasExtras;
        const prevLucroEstimado = prevFaturamentoTotal - prevTaxasCartao - prevCpv - prevDespesasDre - prevDepEquip - totalAssinaturasEstudios;

        const diffFaturamentoPct = prevFaturamentoTotal > 0
            ? ((receitaBrutaTotal - prevFaturamentoTotal) / prevFaturamentoTotal) * 100
            : 0;
        const diffLucroPct = Math.abs(prevLucroEstimado) > 0 && prevFaturamentoTotal > 0
            ? ((lucroLiquidoReal - prevLucroEstimado) / Math.abs(prevLucroEstimado)) * 100
            : 0;

        // 6. Evolução Mensal do Ano (12 meses para gráfico e comparação anual)
        const evolucaoMensal = Array.from({ length: 12 }, (_, idx) => {
            const mNum = idx + 1;
            const mPrefix = `${year}-${pad2(mNum)}-`;

            let mRec = 0;
            let mTaxas = 0;
            let mCpv = 0;
            let mEntradasCaixa = 0;
            let mPintCom = 0;

            (yearSalesData || []).forEach((s: any) => {
                const d = new Date(s.data_venda);
                if (d.getUTCMonth() + 1 !== mNum) return;
                const val = Number(s.valor_venda_final) || 0;
                const frete = Number(s.valor_frete) || 0;
                const tot = val + frete;
                const isP = s.status_pagamento === 'Pago' || s.status === 'Concluída';
                const rec = isP ? tot : Math.min(tot, Math.max(0, Number(s.valor_pago_parcial) || 0));
                const peso = regime === 'competencia' ? 1 : (tot > 0 ? Math.min(1, rec / tot) : 0);

                mEntradasCaixa += rec;
                const itemPintCom = (Number(s.valor_pago_pintor) || 0) + (Number(s.comissao_vendedor) || 0);
                mPintCom += itemPintCom;

                if (peso > 0) {
                    mRec += tot * peso;
                    if (s.link_pagamento && taxaCartao > 1) {
                        mTaxas += (val - val / taxaCartao) * peso;
                    }
                    mCpv += ((Number(s.custo_producao_snapshot) || 0) + itemPintCom) * peso;
                }
            });

            const mEstudios = (yearStudiosData || [])
                .filter((st: any) => st.ativo !== false && Number(st.mes) === mNum)
                .reduce((acc: number, st: any) => acc + (Number(st.valor_pago) || 0), 0);

            let mExtra = 0;
            let mExtraPago = 0;
            let mDespDre = 0;
            let mSaidasCaixaLedger = 0;

            (yearLedgerData || []).forEach((l: any) => {
                if (!String(l.data_competencia || '').startsWith(mPrefix)) return;
                const val = Number(l.valor) || 0;
                const isP = l.status === 'pago';
                const entra = regime === 'competencia' || isP;

                if (l.tipo_contabil === 'receita_extra') {
                    if (entra) mExtra += val;
                    if (isP) {
                        mExtraPago += val;
                        mEntradasCaixa += val;
                    }
                } else if (l.tipo_contabil === 'aporte_pessoal') {
                    if (isP) mEntradasCaixa += val;
                } else if (l.tipo_contabil === 'depreciacao') {
                    if (entra && depMode !== 'off') mDespDre += val;
                } else {
                    if (isP) mSaidasCaixaLedger += val;
                    if (entra && (l.tipo_contabil === 'despesa_operacional' || l.tipo_contabil === 'imposto')) {
                        mDespDre += val;
                    }
                }
            });

            let mEquipDep = 0;
            if (depMode === 'uso') {
                const monthSales = (yearSalesData || []).filter((s: any) => new Date(s.data_venda).getUTCMonth() + 1 === mNum);
                mEquipDep = calcUsageDepForSales(monthSales, usageRates, regime).total;
            } else if (depMode === 'linear') {
                const shouldCalcEquipDep = year < currentYearReal || (year === currentYearReal && mNum <= currentMonthReal);
                mEquipDep = shouldCalcEquipDep ? calcEquipmentDepForMonth(equipList, year, mNum) : 0;
            }

            const mRecTot = Number((mRec + mExtra).toFixed(2));
            const mCustosDesp = Number((mTaxas + mCpv + mDespDre + mEquipDep + mEstudios).toFixed(2));
            const mLucro = Number((mRecTot - mCustosDesp).toFixed(2));
            const mSaidasCaixa = Number((mSaidasCaixaLedger + mEstudios + mPintCom).toFixed(2));

            return {
                mes: mNum,
                label: MONTH_SHORT[idx],
                receita: mRecTot,
                custos_e_despesas: mCustosDesp,
                lucro_liquido: mLucro,
                entradas_caixa: Number(mEntradasCaixa.toFixed(2)),
                saidas_caixa: mSaidasCaixa,
            };
        });

        // 7. Termômetro Fiscal MEI (Limites 2026: 81k | 2027: 110k | 2028: 140k)
        const tetoAnual = year <= 2026 ? 81000 : (year === 2027 ? 110000 : 140000);
        const tetoLabel = year <= 2026 ? 'Teto MEI 2026' : (year === 2027 ? 'Novo Teto MEI 2027' : 'Previsão Teto MEI 2028');
        const faturamentoSalesAno = (yearSalesData || []).reduce(
            (acc: number, s: any) => acc + (Number(s.valor_venda_final) || 0) + (Number(s.valor_frete) || 0),
            0
        );
        const receitasExtrasAno = (yearLedgerData || [])
            .filter((l: any) => l.tipo_contabil === 'receita_extra')
            .reduce((acc: number, l: any) => acc + (Number(l.valor) || 0), 0);
        const faturamentoAcumuladoAno = Number((faturamentoSalesAno + receitasExtrasAno).toFixed(2));
        const percentualConsumido = tetoAnual > 0 ? Number(((faturamentoAcumuladoAno / tetoAnual) * 100).toFixed(1)) : 0;
        const saldoDisponivelAno = Number(Math.max(0, tetoAnual - faturamentoAcumuladoAno).toFixed(2));
        const mesesDecorridos = year < currentYearReal ? 12 : (year > currentYearReal ? 1 : currentMonthReal);
        const mediaMensalAtual = Number((faturamentoAcumuladoAno / mesesDecorridos).toFixed(2));
        const mediaMensalLimite = Number((tetoAnual / 12).toFixed(2));
        const projecaoAnual = Number((mediaMensalAtual * 12).toFixed(2));
        const statusAlerta = (percentualConsumido >= 90 || projecaoAnual > tetoAnual)
            ? 'critico'
            : (percentualConsumido >= 75 || projecaoAnual > tetoAnual * 0.85)
                ? 'atencao'
                : 'ok';

        return NextResponse.json({
            periodo: {
                ano: year,
                mes: month,
                regime,
                scope,
                dep_mode: depMode,
                data_inicio: startDate.toISOString(),
                data_fim: endDate.toISOString(),
                ano_anterior: prevYear,
                mes_anterior: prevMonth
            },
            parametros_utilizados: {
                custo_resina_kg: custoResinaKg,
                custo_h_impressao: custoHImpressao,
                taxa_cartao: taxaCartao
            },
            kpis: {
                faturamento_total: receitaBrutaTotal,
                faturamento_produtos: Number(faturamentoProdutos.toFixed(2)),
                faturamento_frete: Number(faturamentoFrete.toFixed(2)),
                receitas_extras: Number(receitasExtras.toFixed(2)),
                faturamento_recebido: Number(faturamentoRecebido.toFixed(2)),
                faturamento_pendente: Number(faturamentoPendente.toFixed(2)),
                soma_lucro_real_vendas: Number(somaLucroRealVendas.toFixed(2)),
                total_pedidos: pedidosDetalhados.length,
                pedidos_pagos: pedidosDetalhados.filter(p => p.status_pagamento === 'Pago' || p.status === 'Concluída').length,
                pedidos_pendentes: pedidosDetalhados.filter(p => p.status_pagamento !== 'Pago' && p.status !== 'Concluída').length,
                total_custos_producao: totalCustoProducaoVariavel,
                total_custo_impressao_resina: Number(totalCustoProducaoSnapshot.toFixed(2)),
                total_custo_pintores: Number(totalCustoPintores.toFixed(2)),
                total_comissoes_vendedores: Number(totalComissaoVendedores.toFixed(2)),
                total_taxas_cartao: Number(totalTaxasCartao.toFixed(2)),
                total_impostos: Number(impostos.toFixed(2)),
                total_despesas_operacionais: Number(despesasOperacionais.toFixed(2)),
                total_assinaturas_estudios: Number(totalAssinaturasEstudios.toFixed(2)),
                total_compras_insumo: Number(comprasInsumoTotal.toFixed(2)),
                total_capex: Number(capexTotal.toFixed(2)),
                total_aportes_pessoais: Number(aportesTotal.toFixed(2)),
                total_depreciacao: totalDepreciacao,
                total_retiradas_prolabore: Number(retiradasProlabore.toFixed(2)),
                despesas_pendentes: Number(despesasPendentes.toFixed(2)),
                ebitda,
                lucro_bruto: lucroBruto,
                margem_bruta_pct: Number(margemBrutaPct.toFixed(1)),
                lucro_liquido_real: lucroLiquidoReal,
                saldo_pos_retiradas: saldoPosRetiradas,
                margem_liquida_pct: Number(margemLiquidaPct.toFixed(1)),
                comparativo: {
                    prev_faturamento: Number(prevFaturamentoTotal.toFixed(2)),
                    diff_faturamento_pct: Number(diffFaturamentoPct.toFixed(1)),
                    prev_lucro: Number(prevLucroEstimado.toFixed(2)),
                    diff_lucro_pct: Number(diffLucroPct.toFixed(1))
                }
            },
            dre: {
                receita_bruta: {
                    total: receitaBrutaTotal,
                    vendas_produtos: Number(faturamentoProdutos.toFixed(2)),
                    fretes: Number(faturamentoFrete.toFixed(2)),
                    receitas_extras: Number(receitasExtras.toFixed(2)),
                },
                deducoes: {
                    total: deducoesTotal,
                    taxas_cartao: Number(totalTaxasCartao.toFixed(2)),
                    impostos: Number(impostos.toFixed(2)),
                },
                receita_liquida: receitaLiquida,
                custos_variaveis_cpv: {
                    total: totalCustoProducaoVariavel,
                    impressao_e_resina: Number(totalCustoProducaoSnapshot.toFixed(2)),
                    pintores_freelancers: Number(totalCustoPintores.toFixed(2)),
                    comissoes_vendedores: Number(totalComissaoVendedores.toFixed(2))
                },
                lucro_bruto: lucroBruto,
                despesas_fixas: {
                    total: despesasFixasTotal,
                    assinaturas_patreon: Number(totalAssinaturasEstudios.toFixed(2)),
                    despesas_operacionais: Number(despesasOperacionais.toFixed(2)),
                    depreciacao: totalDepreciacao,
                    depreciacao_modo: depMode,
                    depreciacao_equipamentos: depreciacaoEquipamentos,
                    depreciacao_manual: depreciacaoManual,
                    depreciacao_detalhe: depreciacaoDetalhe,
                    por_categoria: despesasPorCategoria,
                    qtd_estudios: listaEstudios.length
                },
                ebitda,
                lucro_liquido_real: lucroLiquidoReal,
                retiradas_prolabore: Number(retiradasProlabore.toFixed(2)),
                saldo_pos_retiradas: saldoPosRetiradas,
                compras_insumo_informativo: Number(comprasInsumoTotal.toFixed(2)),
                capex_informativo: Number(capexTotal.toFixed(2)),
                aportes_informativo: Number(aportesTotal.toFixed(2)),
                margem_liquida_pct: Number(margemLiquidaPct.toFixed(1)),
                margem_bruta_pct: Number(margemBrutaPct.toFixed(1))
            },
            fluxo_caixa: {
                entradas_vendas: Number(faturamentoRecebido.toFixed(2)),
                entradas_extras: Number(receitasExtrasRecebidas.toFixed(2)),
                entradas_aportes: Number(aportesRecebidos.toFixed(2)),
                total_entradas: totalEntradasCaixa,
                saidas_despesas_operacionais: saidasDespesasOpEImpostos,
                saidas_estudios: Number(totalAssinaturasEstudios.toFixed(2)),
                saidas_compras_insumo: Number(comprasInsumoPagas.toFixed(2)),
                saidas_capex: Number(capexPago.toFixed(2)),
                saidas_pintores_comissoes: saidasPintoresComissoes,
                saidas_retiradas: Number(retiradasPagas.toFixed(2)),
                total_saidas: totalSaidasCaixa,
                saldo_caixa: saldoCaixa,
            },
            fiscal_mei: {
                ano: year,
                teto_anual: tetoAnual,
                teto_label: tetoLabel,
                faturamento_acumulado_ano: faturamentoAcumuladoAno,
                percentual_consumido: percentualConsumido,
                saldo_disponivel_ano: saldoDisponivelAno,
                meses_decorridos: mesesDecorridos,
                media_mensal_atual: mediaMensalAtual,
                media_mensal_limite: mediaMensalLimite,
                projecao_anual: projecaoAnual,
                status_alerta: statusAlerta,
            },
            contas_receber: contasReceber.sort((a, b) => b.valor_pendente - a.valor_pendente),
            evolucao_mensal: evolucaoMensal,
            estudios: listaEstudios,
            pedidos: pedidosDetalhados
        });

    } catch (error: any) {
        console.error('DRE API Error:', error);
        return NextResponse.json({ error: error.message || 'Erro ao consolidar DRE' }, { status: 500 });
    }
}
