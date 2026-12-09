import { NextResponse } from 'next/server';
import { requireRoles } from '@/lib/server-auth';
import { supabaseAdmin as supabase } from '@/lib/supabase';
import { sendTelegramAlert } from '@/lib/telegram';
import { isRodrigoPintor } from '@/lib/painters';
import { calculateDirectProductionCost } from '@/lib/pricing';

// LISTAR VENDAS (Histórico com Filtro Temporal)
export async function GET(req: Request) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'sales', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const { searchParams } = new URL(req.url);
        const year = searchParams.get('year');
        const month = searchParams.get('month'); // '0' a '11' ou 'all'
        const startDate = searchParams.get('startDate');
        const endDate = searchParams.get('endDate');
        const limitParam = searchParams.get('limit');

        let query = supabase
            .from('vendas')
            .select(`
                *,
                figuras ( 
                    nome, 
                    imagem_url,
                    studios ( nome )
                )
            `)
            .order('data_venda', { ascending: false });

        if (startDate) {
            query = query.gte('data_venda', startDate);
        }
        if (endDate) {
            query = query.lte('data_venda', endDate);
        } else if (year && year !== 'all') {
            const y = parseInt(year);
            if (!isNaN(y)) {
                if (month !== null && month !== undefined && month !== 'all' && month !== '') {
                    const m = parseInt(month);
                    if (!isNaN(m) && m >= 0 && m <= 11) {
                        const start = new Date(Date.UTC(y, m, 1, 0, 0, 0)).toISOString();
                        const end = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999)).toISOString();
                        query = query.gte('data_venda', start).lte('data_venda', end);
                    }
                } else {
                    const start = new Date(Date.UTC(y, 0, 1, 0, 0, 0)).toISOString();
                    const end = new Date(Date.UTC(y, 11, 31, 23, 59, 59, 999)).toISOString();
                    query = query.gte('data_venda', start).lte('data_venda', end);
                }
            }
        }

        if (limitParam) {
            const limit = parseInt(limitParam);
            if (!isNaN(limit) && limit > 0) {
                query = query.limit(limit);
            }
        }

        const { data: sales, error } = await query;

        if (error) throw error;

        // Fetch display names for vendors
        const { data: users } = await supabase
            .from('admin_users')
            .select('email, nome');

        const userMap = (users || []).reduce((acc: any, u) => {
            acc[u.email.toLowerCase()] = u.nome;
            return acc;
        }, {});

        const formatted = (sales || []).map(s => ({
            ...s,
            vendedor_nome: (() => {
                const name = userMap[(s.vendedor || '').toLowerCase()] || s.vendedor || 'Ateliê';
                return name.toLowerCase().includes('rodrigo') ? '@frangatoys' : name;
            })()
        }));

        return NextResponse.json(formatted);
    } catch (error: any) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}

// REGISTRAR VENDA (SUPORTA CARRINHO / MÚLTIPLOS ITENS)
export async function POST(req: Request) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'sales', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const body = await req.json();
        const {
            carrinho, // Array de { id, nome, quantidade, valor_final, resina_kg }
            cliente_nome,
            cliente_contato,
            canal_venda,
            vendedor, // Email do usuário na sessão
            pintura_freelancer, // Booleano
            pintor_nome, // Nome ou email recebido do novo Select no Frontend
            data_venda,
            observacao,
            valor_frete,
            cliente_id, // Novo campo para CRM
            metodo_entrega, // Novo campo para logística
            cupom_codigo, // Novo campo para cupons
            cpf,
            cep,
            logradouro,
            numero,
            bairro,
            cidade,
            uf
        } = body;

        if (!carrinho || !Array.isArray(carrinho) || carrinho.length === 0) {
            throw new Error('Carrinho vazio ou inválido');
        }

        // --- MOTOR DE AUTO-CRM (POST) ---
        let final_cliente_id = cliente_id;
        let final_cliente_nome = cliente_nome;
        const sanitizedPhone = cliente_contato ? cliente_contato.replace(/\D/g, '') : '';

        const clientData = {
            nome: cliente_nome,
            telefone: sanitizedPhone || null,
            cpf: cpf || null,
            cep: cep || null,
            logradouro: logradouro || null,
            numero: numero || null,
            bairro: bairro || null,
            cidade: cidade || null,
            uf: uf || null
        };

        if (final_cliente_id) {
            // 1. Atualizar cliente existente se ID for enviado
            await supabase
                .from('clientes')
                .update(clientData)
                .eq('id', final_cliente_id);
        } else if (sanitizedPhone && sanitizedPhone.trim() !== '') {
            // 2. Tentar localizar por telefone
            const { data: existing } = await supabase
                .from('clientes')
                .select('id, nome')
                .eq('telefone', sanitizedPhone)
                .maybeSingle();

            if (existing) {
                final_cliente_id = existing.id;
                if (existing.nome) final_cliente_nome = existing.nome;

                await supabase
                    .from('clientes')
                    .update(clientData)
                    .eq('id', final_cliente_id);
            } else if (cliente_nome) {
                // 3. Criar novo se não existir
                const { data: novo } = await supabase
                    .from('clientes')
                    .insert([{
                        ...clientData,
                        id: crypto.randomUUID()
                    }])
                    .select('id')
                    .maybeSingle();
                if (novo) final_cliente_id = novo.id;
            }
        }

        console.log(`Registering ${carrinho.length} items for client ${cliente_nome}`);
        if (vendedor) {
            console.log(`Sale made by vendor: ${vendedor}`);
        }

        // 1. Buscar configurações globais de preço (para saber custo de resina/h_impressao atual)
        const { data: settings, error: settingsError } = await supabase
            .from('pricing_params')
            .select('*')
            .eq('id', 1)
            .single();

        if (settingsError) throw new Error('Falha ao obter parâmetros de precificação');

        let cupom_ativo = null;
        if (cupom_codigo) {
            const { data: cupom } = await supabase
                .from('cupoms_desconto')
                .select('*')
                .eq('codigo', cupom_codigo)
                .maybeSingle();

            if (cupom && cupom.ativo && (cupom.usos_restantes === null || cupom.usos_restantes > 0)) {
                if (!cupom.data_validade || new Date(cupom.data_validade) >= new Date()) {
                    cupom_ativo = cupom;
                }
            }
        }

        let totalResinaConsumida = 0;
        const salesToInsert = [];

        // 2. Processar cada item do carrinho para calcular lucros individuais (snapshot)
        for (const item of carrinho) {
            // Buscar metadados técnicos da figura (escala, horas, etc)
            const { data: meta, error: metaError } = await supabase
                .from('figuras_meta')
                .select('*')
                .eq('figura_id', item.id)
                .single();

            if (metaError) {
                console.error(`Error fetching meta for figure ${item.id}:`, metaError);
                continue; // Pular item se houver erro ou usar valores default
            }

            // Remover da campanha para evitar venda duplicada com desconto, mas mantê-la na vitrine (e mantendo os preços para histórico na tela de esgotado)
            if (meta.is_campanha_active) {
                await supabase.from('figuras_meta').update({
                    is_campanha_active: false
                }).eq('figura_id', item.id);
            }

            // Cálculo do custo: se o item enviou custos customizados exclusivos da venda (ex: Categoria Outros), usa os valores da venda sem sujar o catálogo
            const material = (item.material === 'PLA' || item.is_pla === true) ? 'PLA' : 'Resina';
            const isPla = material === 'PLA';

            const hasCustomCost = Boolean(
                item.custom_cost_configured ||
                item.custo_producao_unitario !== undefined ||
                item.horas_impressao !== undefined ||
                item.horas_pintura !== undefined
            );

            const effectiveResinaKg = isPla
                ? 0
                : (hasCustomCost
                    ? (Number(item.resina_kg) || 0)
                    : (Number(meta.resina_kg) || 0));
            const effectiveHorasImpressao = hasCustomCost
                ? (Number(item.horas_impressao) || 0)
                : (Number(meta.horas_impressao) || 0);
            const effectiveHorasPintura = hasCustomCost
                ? (Number(item.horas_pintura) || 0)
                : (Number(meta.horas_pintura) || 0);

            const custo_impressao_raw = effectiveHorasImpressao * (settings.custo_h_impressao || 0);

            const custo_unitario_real = (isPla && !item.custom_cost_configured)
                ? Math.ceil(custo_impressao_raw)
                : ((hasCustomCost && item.custo_producao_unitario !== undefined && item.custo_producao_unitario !== null)
                    ? Math.max(0, Number(Number(item.custo_producao_unitario).toFixed(2)) || 0)
                    : calculateDirectProductionCost(effectiveResinaKg, effectiveHorasImpressao, settings));
            const custo_total_real = Number((custo_unitario_real * item.quantidade).toFixed(2));

            // Deduções
            let comissao_vendedor = 0;
            const OWNER_EMAIL = 'rcssposito@gmail.com';

            if (vendedor && vendedor.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
                // 15% de comissão sobre o valor final do item (apenas se não for o dono)
                comissao_vendedor = Math.round(item.valor_final * 0.15);
            }

            let custo_pintura_freelancer = 0;
            const isRodrigo = isRodrigoPintor(pintor_nome);

            if (pintura_freelancer && !isRodrigo) {
                // Custo do freelancer = horas de pintura * custo_h_pintura
                custo_pintura_freelancer = Math.ceil(effectiveHorasPintura * (settings.custo_h_pintura || 50)) * item.quantidade;
            }

            // Lucro Real = Valor Final - Custos da Impressora - Custo Terceiro - Comissão
            const lucro_real = Number((item.valor_final - custo_total_real - custo_pintura_freelancer - comissao_vendedor).toFixed(2));

            totalResinaConsumida += effectiveResinaKg * item.quantidade;

            salesToInsert.push({
                figura_id: item.id,
                cliente_nome: final_cliente_nome,
                cliente_contato,
                canal_venda,
                vendedor,
                comissao_vendedor,
                pintura_freelancer: pintura_freelancer && !isRodrigo,
                pintor_nome: pintor_nome || null,
                valor_venda_final: item.valor_final,
                valor_frete: salesToInsert.length === 0 ? (Number(valor_frete) || 0) : 0, // Apenas no primeiro item para não duplicar no dashboard
                custo_producao_snapshot: custo_total_real,
                resina_kg_snapshot: effectiveResinaKg,
                horas_impressao_snapshot: effectiveHorasImpressao,
                horas_pintura_snapshot: effectiveHorasPintura,
                material,
                lucro_real,
                valor_pago_pintor: custo_pintura_freelancer,
                status: 'Aguardando Pagamento',
                quantidade: item.quantidade,
                observacao: observacao || '',
                link_pagamento: body.link_pagamento || null,
                checkout_id: body.checkout_id || null,
                cliente_id: final_cliente_id || null, // Vínculo oficial (Auto-CRM)
                data_venda: data_venda || new Date().toISOString(),
                metodo_entrega: metodo_entrega || 'retirada'
            });
        }

        // 3. Inserir vendas em lote
        const { data: insertedData, error: insertError } = await supabase
            .from('vendas')
            .insert(salesToInsert)
            .select();

        if (insertError) throw insertError;

        if (cupom_ativo && cupom_ativo.usos_restantes !== null) {
            await supabase.from('cupoms_desconto')
                .update({ usos_restantes: cupom_ativo.usos_restantes - 1 })
                .eq('id', cupom_ativo.id);
        }

        // --- TELEGRAM ALERT ---
        try {
            const itemsList = carrinho.map((item: any) => {
                const totalVal = item.valor_final;
                const unitVal = totalVal / item.quantidade;
                const valFormatted = item.quantidade > 1
                    ? `R$ ${unitVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} cada - Total: R$ ${totalVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                    : `R$ ${totalVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
                const plaTag = (item.material === 'PLA' || item.is_pla) ? ' [PLA]' : '';
                return `• ${item.quantidade}x ${item.nome}${plaTag} (${valFormatted})`;
            }).join('\n');
            const totalVenda = carrinho.reduce((sum: number, item: any) => sum + item.valor_final, 0) + (Number(valor_frete) || 0);

            const telegramMsg = `🛠 *VENDA MANUAL REGISTRADA!*\n` +
                `_(Registrada via Admin)_\n\n` +
                `👤 *Cliente:* ${cliente_nome}\n` +
                `📱 *WhatsApp:* ${cliente_contato}\n` +
                `💰 *Valor Total:* R$ ${totalVenda.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}\n` +
                `🚚 *Entrega:* ${metodo_entrega === 'retirada' ? 'Retirada no Ateliê' : 'Envio via Frete'}\n\n` +
                `📦 *Itens:*\n${itemsList}\n\n` +
                `👤 *Vendedor:* ${vendedor || 'Admin'}\n\n` +
                `🔗 [Ver no Kanban Administrativo](${process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'}/admin/kanban)`;

            await sendTelegramAlert(telegramMsg);
        } catch (alertError) {
            console.error('Error preparing/sending Telegram alert:', alertError);
        }

        return NextResponse.json(insertedData);
    } catch (error: any) {
        console.error('Sales POST Batch API Crash:', error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}

// ATUALIZAR VENDA (Edição Básica e Atribuição de Pintor)
export async function PATCH(req: Request) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'sales', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const body = await req.json();
        const {
            id,
            cliente_nome,
            cliente_contato,
            canal_venda,
            vendedor,
            status,
            observacao,
            pintura_freelancer,
            pintor_nome,
            cliente_id,
            metodo_entrega,
            figura_id,
            quantidade,
            valor_venda_final,
            cpf,
            cep,
            logradouro,
            numero,
            bairro,
            cidade,
            uf,
            link_pagamento,
            checkout_id,
            material
        } = body;

        if (!id) return NextResponse.json({ error: 'ID obrigatório' }, { status: 400 });

        // --- MOTOR DE AUTO-CRM (PATCH) ---
        let final_cliente_id = cliente_id;
        let final_cliente_nome = cliente_nome;
        const sanitizedPhone = cliente_contato ? cliente_contato.replace(/\D/g, '') : '';

        // Se não temos um ID mas temos o contato, tentamos vincular ou criar
        if (!final_cliente_id && sanitizedPhone && sanitizedPhone.trim() !== '') {
            // 1. Tentar localizar por telefone exato
            const { data: existing } = await supabase
                .from('clientes')
                .select('id, nome')
                .eq('telefone', sanitizedPhone)
                .maybeSingle();

            if (existing) {
                final_cliente_id = existing.id;
                if (existing.nome) final_cliente_nome = existing.nome;
            } else if (cliente_nome) {
                // 2. Criar novo se não existir
                const { data: novo } = await supabase
                    .from('clientes')
                    .insert([{
                        nome: cliente_nome,
                        telefone: sanitizedPhone,
                        id: crypto.randomUUID()
                    }])
                    .select('id')
                    .maybeSingle();
                if (novo) final_cliente_id = novo.id;
            }
        }

        // Se o cliente existe (ou acabou de ser criado), atualizamos as informações dele
        if (final_cliente_id) {
            const updatePayload: any = {};
            if (cliente_nome) updatePayload.nome = cliente_nome;
            if (cliente_contato) updatePayload.telefone = sanitizedPhone;
            if (cpf !== undefined) updatePayload.cpf = cpf || null;
            if (cep !== undefined) updatePayload.cep = cep || null;
            if (logradouro !== undefined) updatePayload.logradouro = logradouro || null;
            if (numero !== undefined) updatePayload.numero = numero || null;
            if (bairro !== undefined) updatePayload.bairro = bairro || null;
            if (cidade !== undefined) updatePayload.cidade = cidade || null;
            if (uf !== undefined) updatePayload.uf = uf || null;

            await supabase
                .from('clientes')
                .update(updatePayload)
                .eq('id', final_cliente_id);
        }

        // 1. Buscar a venda atual para ter os snapshots de custo e valor original
        const { data: currentSale, error: fetchError } = await supabase
            .from('vendas')
            .select('*')
            .eq('id', id)
            .single();

        if (fetchError || !currentSale) throw new Error('Venda não encontrada');

        const finalFiguraId = figura_id !== undefined ? figura_id : currentSale.figura_id;
        const finalQuantidade = quantidade !== undefined ? Number(quantidade) : currentSale.quantidade;
        const finalValorVendaFinal = valor_venda_final !== undefined ? Number(valor_venda_final) : currentSale.valor_venda_final;
        const finalVendedor = vendedor !== undefined ? vendedor : currentSale.vendedor;
        const finalPinturaFreelancer = pintura_freelancer !== undefined ? pintura_freelancer : currentSale.pintura_freelancer;

        // Fetch pricing settings and figure metadata
        const { data: settings, error: settingsError } = await supabase
            .from('pricing_params')
            .select('*')
            .eq('id', 1)
            .single();

        if (settingsError) throw new Error('Falha ao obter parâmetros de precificação');

        const { data: meta, error: metaError } = await supabase
            .from('figuras_meta')
            .select('*')
            .eq('figura_id', finalFiguraId)
            .single();

        if (metaError) throw new Error('Falha ao obter metadados da figura');

        const sameFigure = Number(finalFiguraId) === Number(currentSale.figura_id);
        const prevMaterial = currentSale.material === 'PLA' ? 'PLA' : 'Resina';
        const finalMaterial = material !== undefined
            ? (material === 'PLA' ? 'PLA' : 'Resina')
            : prevMaterial;
        const materialChanged = finalMaterial !== prevMaterial;

        const effectiveResinaKg = finalMaterial === 'PLA'
            ? 0
            : materialChanged
                ? (Number(meta.resina_kg) || 0)
                : (body.resina_kg_snapshot !== undefined && body.resina_kg_snapshot !== null
                    ? (Number(body.resina_kg_snapshot) || 0)
                    : (sameFigure && currentSale.resina_kg_snapshot !== null && currentSale.resina_kg_snapshot !== undefined
                        ? Number(currentSale.resina_kg_snapshot)
                        : (Number(meta.resina_kg) || 0)));
        const effectiveHorasImpressao = body.horas_impressao_snapshot !== undefined && body.horas_impressao_snapshot !== null
            ? Number(body.horas_impressao_snapshot)
            : (sameFigure && currentSale.horas_impressao_snapshot !== null && currentSale.horas_impressao_snapshot !== undefined
                ? Number(currentSale.horas_impressao_snapshot)
                : (Number(meta.horas_impressao) || 0));
        const effectiveHorasPintura = body.horas_pintura_snapshot !== undefined && body.horas_pintura_snapshot !== null
            ? Number(body.horas_pintura_snapshot)
            : (sameFigure && currentSale.horas_pintura_snapshot !== null && currentSale.horas_pintura_snapshot !== undefined
                ? Number(currentSale.horas_pintura_snapshot)
                : (Number(meta.horas_pintura) || 0));

        const custo_impressao_raw = effectiveHorasImpressao * (settings.custo_h_impressao || 0);

        const custo_unitario_real = finalMaterial === 'PLA'
            ? Math.ceil(custo_impressao_raw)
            : calculateDirectProductionCost(effectiveResinaKg, effectiveHorasImpressao, settings);
        const custoProducaoManual = Boolean(body.custo_producao_manual);
        const custo_total_real = (custoProducaoManual && body.custo_producao_snapshot !== undefined && body.custo_producao_snapshot !== null)
            ? Math.max(0, Number(Number(body.custo_producao_snapshot).toFixed(2)) || 0)
            : (!materialChanged && body.custo_producao_snapshot !== undefined && body.custo_producao_snapshot !== null)
                ? Number(body.custo_producao_snapshot)
                : (!materialChanged && sameFigure && Number(finalQuantidade) === Number(currentSale.quantidade) && currentSale.custo_producao_snapshot !== null && currentSale.custo_producao_snapshot !== undefined
                    ? Number(currentSale.custo_producao_snapshot)
                    : custo_unitario_real * finalQuantidade);

        // Reconciliar estoque de resina se material, quantidade, figura ou status mudou em relação a status já consumidos
        let oldResinaPerUnit = 0;
        if (prevMaterial !== 'PLA') {
            if (currentSale.resina_kg_snapshot !== null && currentSale.resina_kg_snapshot !== undefined) {
                oldResinaPerUnit = Number(currentSale.resina_kg_snapshot) || 0;
            } else if (Number(currentSale.figura_id) > 0) {
                if (sameFigure) {
                    oldResinaPerUnit = Number(meta.resina_kg) || 0;
                } else {
                    const { data: prevMeta } = await supabase
                        .from('figuras_meta')
                        .select('resina_kg')
                        .eq('figura_id', currentSale.figura_id)
                        .maybeSingle();
                    oldResinaPerUnit = Number(prevMeta?.resina_kg) || 0;
                }
            }
        }
        const consumedStatuses = ['Lavagem e Cura', 'Pintura Secagem', 'Pronto p/ Entrega', 'Concluída'];
        const wasConsumed = consumedStatuses.includes(currentSale.status);
        const finalStatus = status !== undefined ? status : currentSale.status;
        const isConsumedNow = consumedStatuses.includes(finalStatus);
        const oldConsumedResin = wasConsumed ? oldResinaPerUnit * (Number(currentSale.quantidade) || 1) : 0;
        const newConsumedResin = isConsumedNow ? effectiveResinaKg * finalQuantidade : 0;
        const stockDelta = oldConsumedResin - newConsumedResin; // >0 estorna resina, <0 desconta resina
        if (Math.abs(stockDelta) > 0.0001) {
            const currentStock = Number(settings.estoque_resina_kg) || 0;
            const newStock = Math.max(0, Number((currentStock + stockDelta).toFixed(3)));
            await supabase
                .from('pricing_params')
                .update({ estoque_resina_kg: newStock })
                .eq('id', 1);
        }

        // Deduções
        let comissao_vendedor = 0;
        const OWNER_EMAIL = 'rcssposito@gmail.com';

        if (finalVendedor && finalVendedor.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
            // 15% de comissão sobre o valor final do item
            comissao_vendedor = Math.round(finalValorVendaFinal * 0.15);
        }

        const finalPintorNome = pintor_nome !== undefined ? pintor_nome : currentSale.pintor_nome;
        const isRodrigo = isRodrigoPintor(finalPintorNome);

        let custo_pintura_freelancer = 0;
        if (finalPinturaFreelancer && !isRodrigo) {
            custo_pintura_freelancer = Math.ceil(effectiveHorasPintura * (settings.custo_h_pintura || 50)) * finalQuantidade;
        }

        // Lucro Real = Valor Final - Custos da Impressora - Custo Terceiro - Comissão
        const lucro_real = Number((finalValorVendaFinal - custo_total_real - custo_pintura_freelancer - comissao_vendedor).toFixed(2));
        const valor_pago_pintor = custo_pintura_freelancer;

        const { data, error } = await supabase
            .from('vendas')
            .update({
                cliente_nome: final_cliente_nome,
                cliente_contato,
                canal_venda,
                vendedor: finalVendedor,
                status,
                observacao,
                pintura_freelancer: finalPinturaFreelancer && !isRodrigo,
                pintor_nome: finalPintorNome || null,
                valor_pago_pintor,
                custo_producao_snapshot: custo_total_real,
                resina_kg_snapshot: effectiveResinaKg,
                horas_impressao_snapshot: effectiveHorasImpressao,
                horas_pintura_snapshot: effectiveHorasPintura,
                material: finalMaterial,
                comissao_vendedor,
                lucro_real,
                figura_id: finalFiguraId,
                quantidade: finalQuantidade,
                valor_venda_final: finalValorVendaFinal,
                cliente_id: final_cliente_id === undefined ? currentSale.cliente_id : final_cliente_id,
                metodo_entrega: metodo_entrega === undefined ? currentSale.metodo_entrega : metodo_entrega,
                link_pagamento: link_pagamento === undefined ? currentSale.link_pagamento : (link_pagamento || null),
                checkout_id: checkout_id === undefined ? currentSale.checkout_id : (checkout_id || null)
            })
            .eq('id', id)
            .select();

        if (error) throw error;

        return NextResponse.json(data);
    } catch (error: any) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}

// DELETAR VENDA
export async function DELETE(req: Request) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'sales', 'finance']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const body = await req.json();
        const id = body.id;

        if (!id) return NextResponse.json({ error: 'ID obrigatório' }, { status: 400 });

        const { error } = await supabase.from('vendas').delete().eq('id', id);
        if (error) throw error;

        return NextResponse.json({ success: true });
    } catch (error: any) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
