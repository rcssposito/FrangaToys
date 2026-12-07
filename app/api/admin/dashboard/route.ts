
import { NextResponse } from 'next/server';
import { requireRoles } from '@/lib/server-auth';
import { supabaseAdmin as supabase } from '@/lib/supabase';
import { calculateFigurePrices } from '@/lib/pricing';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const sessionOrResponse = await requireRoles(['admin', 'sales', 'pricing', 'finance', 'orcamento', 'production', 'painter']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const { searchParams } = new URL(req.url);
        const startDateParam = searchParams.get('startDate');
        const endDateParam = searchParams.get('endDate');

        // --- Date Range Logic ---
        const now = new Date();
        const currentStart = startDateParam ? new Date(startDateParam) : new Date(now.getFullYear(), 0, 1);
        const currentEnd = endDateParam ? new Date(endDateParam) : new Date(now.getFullYear(), 11, 31);

        // Previous Period Logic
        const duration = currentEnd.getTime() - currentStart.getTime();
        const previousStart = new Date(currentStart.getTime());
        const previousEnd = new Date(currentEnd.getTime());
        const dayDiff = Math.ceil(duration / (1000 * 60 * 60 * 24));

        // Dynamic label for comparison
        let comparisonLabel = "vs. período anterior";

        if (dayDiff > 300) {
            previousStart.setFullYear(previousStart.getFullYear() - 1);
            previousEnd.setFullYear(previousEnd.getFullYear() - 1);
            comparisonLabel = `vs. ${previousStart.getFullYear()}`;
        } else {
            previousStart.setMonth(previousStart.getMonth() - 1);
            const isLastDay = new Date(currentEnd.getTime() + 86400000).getDate() === 1;
            if (isLastDay) {
                previousEnd.setDate(0);
            } else {
                previousEnd.setMonth(previousEnd.getMonth() - 1);
            }
            comparisonLabel = "vs. mês anterior";
        }

        // 1. Fetch Current Period Sales
        let query = supabase
            .from('vendas')
            .select(`
                *,
                figuras (
                    id,
                    nome,
                    studios ( nome ),
                    series ( 
                        nome,
                        categorias ( nome )
                    ),
                    figuras_meta (
                        horas_impressao,
                        horas_pintura,
                        resina_kg
                    )
                )
            `)

            .gte('data_venda', currentStart.toISOString())
            .lte('data_venda', currentEnd.toISOString())
            .not('status', 'in', '("Cancelado","Cancelada")');

        // 2. Fetch Previous Period Sales
        let prevQuery = supabase
            .from('vendas')
            .select('valor_venda_final, lucro_real, quantidade, valor_frete, status')
            .gte('data_venda', previousStart.toISOString())
            .lte('data_venda', previousEnd.toISOString())
            .not('status', 'in', '("Cancelado","Cancelada")');

        // 3. Prepare parallel queries for Studios, Settings, Printing Queue Resin, Users, and Studio Monthly Expenses
        const startYear = currentStart.getFullYear();
        const endYear = currentEnd.getFullYear();

        const studiosQuery = supabase
            .from('studios')
            .select('nome, custo_mensal, qtd_display, ativo, figuras(id, imagem_url, series:series(nome, categorias:categorias(nome, id)), figuras_meta(escala, resina_kg, horas_pintura))');

        const settingsQuery = supabase
            .from('pricing_params')
            .select('*')
            .order('id', { ascending: true })
            .limit(1);

        const pendingResinQuery = supabase
            .from('vendas')
            .select(`
                quantidade,
                material,
                resina_kg_snapshot,
                figuras (
                    id,
                    figuras_meta (
                        resina_kg
                    )
                )
            `)
            .in('status', ['Fila de Impressão', 'Imprimindo']);

        const usersQuery = supabase.from('admin_users').select('email, nome');

        const mensalidadesQuery = supabase
            .from('studios_mensalidades')
            .select('ano, mes, valor_pago, ativo')
            .gte('ano', startYear)
            .lte('ano', endYear)
            .eq('ativo', true);

        const [
            currRes,
            prevRes,
            { data: studios, error: studiosError },
            { data: settingsList },
            { data: pendingResinData },
            { data: users },
            { data: mensalidadesData }
        ] = await Promise.all([
            query,
            prevQuery,
            studiosQuery,
            settingsQuery,
            pendingResinQuery,
            usersQuery,
            mensalidadesQuery
        ]);

        if (currRes.error) throw currRes.error;
        if (prevRes.error) throw prevRes.error;
        if (studiosError) throw studiosError;

        const sales = currRes.data;
        const prevSales = prevRes.data;

        const settings = settingsList?.[0];
        const resinStock = Number(settings?.estoque_resina_kg) || 0;

        // 5. Calculate Total Resin Required (Only for printing queue, prioritizing per-sale resina_kg_snapshot)
        let totalResinRequired = 0;
        if (pendingResinData) {
            totalResinRequired = pendingResinData.reduce((acc, sale: any) => {
                if (sale.material === 'PLA') return acc;
                const figura = Array.isArray(sale.figuras) ? sale.figuras[0] : sale.figuras;
                const metaList = figura?.figuras_meta;
                const meta = Array.isArray(metaList) ? metaList[0] : metaList;
                const hasSnapshot = sale.resina_kg_snapshot !== null && sale.resina_kg_snapshot !== undefined;
                const isCustomPlaceholder = Number(figura?.id) <= 0;
                const resinaPerUnit = hasSnapshot
                    ? (Number(sale.resina_kg_snapshot) || 0)
                    : (isCustomPlaceholder ? 0 : (Number(meta?.resina_kg) || 0));
                return acc + (resinaPerUnit * (Number(sale.quantidade) || 1));
            }, 0);
        }

        const userMap = (users || []).reduce((acc: any, u) => {
            if (u.email) acc[u.email.toLowerCase()] = u.nome || u.email.split('@')[0];
            return acc;
        }, {});

        // 4. Fetch Figures & Metadata for Dynamic Pricing Calculations
        const allFiguresData: any[] = [];
        let figPage = 0;
        const figPageSize = 1000;
        let figHasMore = true;

        while (figHasMore) {
            const { data: batch, error: batchError } = await supabase
                .from('figuras')
                .select('id, nome, figuras_meta(resina_kg, horas_impressao, horas_pintura, is_campanha, is_campanha_active, desconto_campanha, preco_fixo_campanha)')
                .range(figPage * figPageSize, (figPage + 1) * figPageSize - 1);

            if (batchError) {
                console.error("Error fetching figures batch:", batchError);
                break;
            }

            if (batch && batch.length > 0) {
                allFiguresData.push(...batch);
                if (batch.length < figPageSize) figHasMore = false;
                figPage++;
            } else {
                figHasMore = false;
            }
        }

        console.log(`[PricingDebug] Total Figures Fetched: ${allFiguresData.length}`);

        // Map and calculate real prices using calculateFigurePrices
        const pricingMap = new Map(); // ID -> { price, cost, name }
        if (allFiguresData && settings) {
            allFiguresData.forEach((fig: any) => {
                const meta = Array.isArray(fig.figuras_meta) ? fig.figuras_meta[0] : fig.figuras_meta;
                let price = 0;
                let cost = 0;
                if (meta) {
                    const prices = calculateFigurePrices(meta, settings);
                    price = prices.pix_colorido; // Standard catalog colored PIX price (pix_colorido)
                    cost = prices.custo_producao; // Cost of production
                }
                pricingMap.set(fig.id, {
                    name: fig.nome,
                    cost: cost,
                    price: price
                });
            });
        }

        // --- KPI Calculation & Trends ---
        const calculateKPIs = (data: any[]) => {
            const paidSales = data.filter(s => (s.valor_venda_final || 0) > 0);
            const totalOutstanding = data.reduce((acc, s) => {
                if (s.status_pagamento === 'Pago') return acc;
                const totalVenda = (s.valor_venda_final || 0) + (s.valor_frete || 0);
                const pago = s.valor_pago_parcial || 0;
                return acc + Math.max(0, totalVenda - pago);
            }, 0);
            return {
                revenue: data.reduce((acc, s) => acc + (s.valor_venda_final || 0) + (s.valor_frete || 0), 0),
                profit: data.reduce((acc, s) => acc + (s.lucro_real || 0), 0),
                paidSalesCount: paidSales.length,
                totalItems: data.reduce((acc, s) => acc + (s.quantidade || 1), 0),
                outstanding: totalOutstanding,
            };
        };

        const currentKPIs = calculateKPIs(sales);
        const previousKPIs = calculateKPIs(prevSales);

        const calculateTrend = (curr: number, prev: number) => {
            if (prev === 0) {
                if (curr === 0) return 0;
                return null;
            }
            return ((curr - prev) / prev) * 100;
        };

        const trends = {
            revenue: calculateTrend(currentKPIs.revenue, previousKPIs.revenue),
            profit: calculateTrend(currentKPIs.profit, previousKPIs.profit),
            paidSalesCount: calculateTrend(currentKPIs.paidSalesCount, previousKPIs.paidSalesCount),
            totalItems: calculateTrend(currentKPIs.totalItems, previousKPIs.totalItems),
            outstanding: calculateTrend(currentKPIs.outstanding, previousKPIs.outstanding)
        };

        // --- Financial Ratios (Custos Reais de Estúdios) ---
        const activeStudios = (studios || []).filter(s => s.ativo === true);
        const monthlyFixedCost = activeStudios.reduce((acc, s) => acc + (s.custo_mensal || 0), 0);
        let costMultiplier = 1;
        if (dayDiff > 300) costMultiplier = 12;

        let totalFixedCost = monthlyFixedCost * costMultiplier;

        if (mensalidadesData && mensalidadesData.length > 0) {
            // Filtrar meses que se encaixam no período [currentStart, currentEnd]
            const periodExpenses = mensalidadesData.filter(m => {
                const itemDate = new Date(m.ano, m.mes - 1, 15);
                return itemDate >= currentStart && itemDate <= currentEnd;
            });

            if (periodExpenses.length > 0) {
                totalFixedCost = periodExpenses.reduce((acc, m) => acc + (Number(m.valor_pago) || 0), 0);
            }
        }

        const profitMargin = currentKPIs.revenue > 0
            ? (currentKPIs.profit / currentKPIs.revenue) * 100
            : 0;

        const revenueCoverage = totalFixedCost > 0
            ? (currentKPIs.revenue / totalFixedCost) * 100
            : 0;

        // --- Grouping Logic ---
        const studioSalesMap: { [key: string]: { revenue: number, profit: number, itemsSold: number } } = {};
        const productSalesMap: { [key: string]: { id: number, name: string, studio: string, revenue: number, qty: number } } = {};
        const categorySalesMap: { [key: string]: number } = {};
        const seriesSalesMap: { [key: string]: { value: number, category: string, studios: { [key: string]: number } } } = {};
        const sellerSalesMap: { [key: string]: { revenue: number, qty: number, commission: number, figures: any[] } } = {};
        const customerSalesMap: { [key: string]: { revenue: number, count: number } } = {};

        sales.forEach(sale => {
            // @ts-ignore
            const figure = sale.figuras;
            // @ts-ignore
            let studioName = figure?.studios?.nome || 'Outros';
            // @ts-ignore
            if (Array.isArray(figure?.studios)) studioName = figure?.studios[0]?.nome || 'Outros';

            // --- Customer Aggregation ---
            const customerName = sale.cliente_nome || 'Cliente Final';
            if (!customerSalesMap[customerName]) {
                customerSalesMap[customerName] = { revenue: 0, count: 0 };
            }
            customerSalesMap[customerName].revenue += (sale.valor_venda_final || 0);
            customerSalesMap[customerName].count += 1;

            // --- Seller Aggregation ---
            // @ts-ignore
            const rawVendedor = (sale.vendedor || '').toLowerCase();
            const sellerName = rawVendedor ? (userMap[rawVendedor] || rawVendedor) : 'FrangaToys';

            if ((sale.valor_venda_final || 0) > 0) {
                if (!sellerSalesMap[sellerName]) {
                    sellerSalesMap[sellerName] = { revenue: 0, qty: 0, commission: 0, figures: [] };
                }
                sellerSalesMap[sellerName].revenue += (sale.valor_venda_final || 0);
                sellerSalesMap[sellerName].qty += (sale.quantidade || 1);
                sellerSalesMap[sellerName].commission += (sale.comissao_vendedor || 0);
            }

            if (!studioSalesMap[studioName]) {
                studioSalesMap[studioName] = { revenue: 0, profit: 0, itemsSold: 0 };
            }
            studioSalesMap[studioName].revenue += (sale.valor_venda_final || 0);
            studioSalesMap[studioName].profit += (sale.lucro_real || 0);
            studioSalesMap[studioName].itemsSold += (sale.quantidade || 1);

            if (figure) {
                const key = figure.id;

                if ((sale.valor_venda_final || 0) > 0 && sellerSalesMap[sellerName]) {
                    sellerSalesMap[sellerName].figures.push({
                        id: figure.id,
                        name: figure.nome,
                        price: sale.valor_venda_final || 0,
                        qty: sale.quantidade || 1,
                        date: sale.data_venda,
                        commission: sale.comissao_vendedor || 0
                    });
                }

                if (!productSalesMap[key]) {
                    productSalesMap[key] = {
                        id: figure.id,
                        name: figure.nome,
                        studio: studioName,
                        revenue: 0,
                        qty: 0
                    };
                }
                productSalesMap[key].revenue += (sale.valor_venda_final || 0);
                productSalesMap[key].qty += (sale.quantidade || 1);

                // Category & Series Aggregation
                // @ts-ignore
                const seriesName = figure.series?.nome || 'Sem Série';
                // @ts-ignore
                const categoryName = figure.series?.categorias?.nome || 'Sem Categoria';

                categorySalesMap[categoryName] = (categorySalesMap[categoryName] || 0) + (sale.quantidade || 1); // Count unit sales

                if (!seriesSalesMap[seriesName]) {
                    seriesSalesMap[seriesName] = { value: 0, category: categoryName, studios: {} };
                }
                seriesSalesMap[seriesName].value += (sale.quantidade || 1);

                // Studio breakdown for this series
                if (!seriesSalesMap[seriesName].studios[studioName]) {
                    seriesSalesMap[seriesName].studios[studioName] = 0;
                }
                seriesSalesMap[seriesName].studios[studioName] += (sale.quantidade || 1);
            }
        });

        const topProducts = Object.values(productSalesMap)
            .sort((a, b) => b.revenue - a.revenue)
            .slice(0, 5);

        const topCustomers = Object.entries(customerSalesMap)
            .map(([name, data]) => ({ name, revenue: data.revenue, count: data.count }))
            .sort((a, b) => b.revenue - a.revenue)
            .slice(0, 10);

        // Calculate production deadline and metadata for each sale
        const nowMs = new Date().getTime();
        sales.forEach((s: any) => {
            const figura = Array.isArray(s.figuras) ? s.figuras[0] : s.figuras;
            const metas = figura?.figuras_meta;
            const meta = Array.isArray(metas) ? metas[0] : metas;
            const isCustomPlaceholder = Number(figura?.id) <= 0;

            const hoursPrint = s.horas_impressao_snapshot !== null && s.horas_impressao_snapshot !== undefined
                ? (Number(s.horas_impressao_snapshot) || 0)
                : (isCustomPlaceholder ? 0 : (Number(meta?.horas_impressao) || 0));
            const hoursPaint = s.horas_pintura_snapshot !== null && s.horas_pintura_snapshot !== undefined
                ? (Number(s.horas_pintura_snapshot) || 0)
                : (isCustomPlaceholder ? 0 : (Number(meta?.horas_pintura) || 0));
            const resinaKg = s.material === 'PLA'
                ? 0
                : (s.resina_kg_snapshot !== null && s.resina_kg_snapshot !== undefined
                    ? (Number(s.resina_kg_snapshot) || 0)
                    : (isCustomPlaceholder ? 0 : (Number(meta?.resina_kg) || 0)));

            const daysPrint = Math.ceil(hoursPrint / 24);
            const daysPaint = Math.ceil(hoursPaint / 8);
            const totalProdDays = daysPrint + daysPaint;

            const saleDate = new Date(s.data_venda);
            // Production deadline is strictly 45 days after the sale date
            const bufferDays = 45;
            const deadlineDate = new Date(saleDate.getTime() + bufferDays * 24 * 60 * 60 * 1000);

            s._deadlineTime = deadlineDate.getTime();
            s._daysRemaining = s.status === 'Concluída' || s.status === 'Cancelada'
                ? null
                : Math.ceil((deadlineDate.getTime() - nowMs) / (1000 * 60 * 60 * 24));
            s._resinaKg = resinaKg * (Number(s.quantidade) || 1);
            s._horasPintura = hoursPaint * (Number(s.quantidade) || 1);
            s._horasImpressao = hoursPrint * (Number(s.quantidade) || 1);
            s._pinturaFreelancer = s.pintura_freelancer || false;
            s._clienteNome = s.cliente_nome || 'Cliente Desconhecido';
        });

        const activeProductionSales = sales.filter(s =>
            s.status !== 'Concluída' &&
            s.status !== 'Cancelada' &&
            s.status !== 'Pronto p/ Entrega'
        );

        const recentActivity = activeProductionSales
            .sort((a, b) => (a._deadlineTime || 0) - (b._deadlineTime || 0))
            .slice(0, 15)
            .map(s => ({
                id: s.id,
                date: s.data_venda,
                deadline: new Date(s._deadlineTime).toISOString(),
                daysRemaining: s._daysRemaining,
                // @ts-ignore
                product: s.figuras?.nome || 'Figura Desconhecida',
                customer: s._clienteNome,
                value: s.valor_venda_final,
                resina: s._resinaKg,
                hoursPrint: s._horasImpressao,
                hoursPaint: s._horasPintura,
                freelancer: s._pinturaFreelancer,
                status: s.status
            }));

        const inventoryByStudio = studios
            .map(s => {
                const seriesCount: { [key: string]: number } = {};
                // @ts-ignore
                s.figuras?.forEach((f: any) => {
                    const sName = f.series?.nome || 'Sem Série';
                    seriesCount[sName] = (seriesCount[sName] || 0) + 1;
                });

                return {
                    name: s.nome,
                    // @ts-ignore
                    value: s.figuras?.length || 0,
                    series: seriesCount
                };
            })
            .sort((a, b) => b.value - a.value);

        const totalInventoryCount = inventoryByStudio.reduce((acc, item) => acc + item.value, 0);

        // --- New Aggregation: Inventory by Series & Scale ---
        const seriesInventoryMap: { [key: string]: { value: number, category: string, categoryId: number, studios: { [key: string]: number } } } = {};
        const scaleInventoryMap: { [key: string]: number } = {};
        const resourcesByStudioMap: { [key: string]: { resin: number, paint: number } } = {};

        studios.forEach(s => {
            // @ts-ignore
            s.figuras?.forEach((f: any) => {
                // --- Series Logic ---
                const seriesData = Array.isArray(f.series) ? f.series[0] : f.series;
                const sName = seriesData?.nome || 'Sem Série';

                const catData = Array.isArray(seriesData?.categorias) ? seriesData.categorias[0] : seriesData?.categorias;
                const cName = catData?.nome || 'Outros';
                const cId = catData?.id || 999;

                if (!seriesInventoryMap[sName]) {
                    seriesInventoryMap[sName] = { value: 0, category: cName, categoryId: cId, studios: {} };
                }
                seriesInventoryMap[sName].value += 1;

                const studioName = s.nome;
                seriesInventoryMap[sName].studios[studioName] = (seriesInventoryMap[sName].studios[studioName] || 0) + 1;

                if (!resourcesByStudioMap[studioName]) {
                    resourcesByStudioMap[studioName] = { resin: 0, paint: 0 };
                }

                // --- Scale Logic (New) ---
                const meta = Array.isArray(f.figuras_meta) ? f.figuras_meta[0] : f.figuras_meta;
                const scaleRaw = meta?.escala;
                let scaleLabel = 'Outros';

                if (scaleRaw) {
                    // Normalize common scales if needed, or just use raw value if clean
                    // Assuming scale is stored as number (e.g. 10 for 1/10) or string '1/10'
                    // Based on previous files, it seemed to be a number (escala: number | string).
                    // Let's assume it might be 10, 6, 4 etc. and convert to '1/10', '1/6'
                    // OR if it's already '1/10', use it. 
                    // Let's check api/admin/figures/page.tsx, it had placeholder="100".
                    // Let's assume it's a number representing the denominator (e.g. 6 for 1/6) or just a string.
                    // The user asked for "1/10, 1/6".
                    // If it's a number, I'll format it. If string, use as is.
                    scaleLabel = !isNaN(Number(scaleRaw)) ? `1/${scaleRaw}` : String(scaleRaw);
                }

                scaleInventoryMap[scaleLabel] = (scaleInventoryMap[scaleLabel] || 0) + 1;

                // --- Resources Logic (New) ---
                const isCustomOrOutros = Number(f.id) <= 0 || studioName.toLowerCase() === 'custom' || studioName.toLowerCase() === 'outros' || cId === 0;
                if (meta && !isCustomOrOutros) {
                    resourcesByStudioMap[studioName].resin += (Number(meta.resina_kg) || 0);
                    resourcesByStudioMap[studioName].paint += (Number(meta.horas_pintura) || 0);
                }
            });
        });

        const inventoryBySeries = Object.entries(seriesInventoryMap)
            .map(([name, data]) => ({ name, value: data.value, category: data.category, categoryId: data.categoryId, studios: data.studios }))
            .sort((a, b) => b.value - a.value);

        const inventoryByScale = Object.entries(scaleInventoryMap)
            .map(([name, value]) => ({ name, value }))
            .sort((a, b) => b.value - a.value);

        const resourcesByStudio = Object.entries(resourcesByStudioMap)
            .map(([name, data]) => ({ name, resin: Math.round(data.resin * 10) / 10, paint: Math.round(data.paint) })) // Round 1 decimal
            .sort((a, b) => b.resin - a.resin)
            .slice(0, 10); // Top 10

        const revenueByStudio = Object.entries(studioSalesMap)
            .map(([name, data]) => ({ name, value: data.revenue }))
            .sort((a, b) => b.value - a.value);

        const profitByStudio = Object.entries(studioSalesMap)
            .map(([name, data]) => ({ name, value: data.profit }))
            .sort((a, b) => b.value - a.value);

        const soldByStudio = Object.entries(studioSalesMap)
            .map(([name, data]) => ({ name, value: data.itemsSold }))
            .sort((a, b) => b.value - a.value);

        const costByStudio = activeStudios
            .map(s => ({ name: s.nome, value: s.custo_mensal || 0 }))
            .sort((a: any, b: any) => b.value - a.value);

        const revenueVsCost = activeStudios.map(s => {
            const revenue = studioSalesMap[s.nome]?.revenue || 0;
            return {
                name: s.nome,
                revenue,
                cost: s.custo_mensal || 0
            };
        })
            .filter(i => i.revenue > 0 || i.cost > 0)
            .sort((a: any, b: any) => b.revenue - a.revenue);

        // Map aggregated maps to arrays for charts
        const salesByCategory = Object.entries(categorySalesMap)
            .map(([name, value]) => ({ name, value }))
            .sort((a, b) => b.value - a.value);

        const salesBySeries = Object.entries(seriesSalesMap)
            .map(([name, data]) => ({ name, value: data.value, category: data.category, studios: data.studios }))
            .sort((a, b) => b.value - a.value);

        // --- New Price Analytics ---
        let totalPortfolioValue = 0;
        let totalPortfolioBasic = 0;

        // Collect all valid premium prices to determine the dynamic range
        const validItems: { id: number, name: string, price: number, image_url: string }[] = [];

        // Build a map of Images from the 'figuras' we fetched in the studios query
        const imageMap = new Map<number, string>();
        if (studios) {
            studios.forEach(s => {
                if (s.figuras) {
                    s.figuras.forEach((f: any) => {
                        if (f.imagem_url) {
                            imageMap.set(f.id, f.imagem_url);
                        }
                    });
                }
            });
        }

        // Ensure pricingMap is populated (we did this in step 4)
        console.log(`[PricingDebug] Map Size: ${pricingMap.size}`);

        pricingMap.forEach((val, key) => {
            const raw = val.price; // Premium
            const rawBasic = val.cost; // Basic (mapped from 'Total (R$)')

            const num = Number(raw);
            const numBasic = Number(rawBasic);

            if (!isNaN(num)) {
                totalPortfolioValue += num;
                if (num > 0) {
                    validItems.push({
                        id: key,
                        name: val.name,
                        price: num,
                        image_url: imageMap.get(key) || ''
                    });
                }
            }
            if (!isNaN(numBasic)) totalPortfolioBasic += numBasic;
        });

        console.log(`[PricingDebug] Total Premium: ${totalPortfolioValue}`);
        console.log(`[PricingDebug] Total Basic: ${totalPortfolioBasic}`);

        // Calculate dynamic distribution if we have prices
        let priceDistribution: { name: string, value: number, sortKey: number, figures: any[] }[] = [];

        if (validItems.length > 0) {
            // Find Min and Max
            const minPrice = Math.min(...validItems.map(i => i.price));
            const maxPrice = Math.max(...validItems.map(i => i.price));

            if (maxPrice === minPrice) {
                // Edge case: all items have the exact same price
                priceDistribution = [{
                    name: `R$ ${minPrice.toFixed(0)}`,
                    value: validItems.length,
                    sortKey: minPrice,
                    figures: validItems.sort((a, b) => b.price - a.price)
                }];
            } else {
                // Determine a nice round step size based on actual catalog range
                const rawStep = (maxPrice - minPrice) / 5;
                let step = 100;
                if (rawStep > 1000) {
                    step = Math.ceil(rawStep / 500) * 500;
                } else if (rawStep > 100) {
                    step = Math.ceil(rawStep / 100) * 100;
                } else if (rawStep > 50) {
                    step = 50;
                } else if (rawStep > 20) {
                    step = 25;
                } else {
                    step = 10;
                }

                // Start from a round min (never less than 0)
                const start = Math.max(0, Math.floor(minPrice / step) * step);

                const buckets = [
                    { min: start, max: start + step, name: `R$ ${start} - ${start + step}`, figures: [] as any[] },
                    { min: start + step, max: start + 2 * step, name: `R$ ${start + step} - ${start + 2 * step}`, figures: [] as any[] },
                    { min: start + 2 * step, max: start + 3 * step, name: `R$ ${start + 2 * step} - ${start + 3 * step}`, figures: [] as any[] },
                    { min: start + 3 * step, max: start + 4 * step, name: `R$ ${start + 3 * step} - ${start + 4 * step}`, figures: [] as any[] },
                    { min: start + 4 * step, max: Infinity, name: `R$ ${start + 4 * step}+`, figures: [] as any[] }
                ];

                // Assign prices to buckets
                validItems.forEach(item => {
                    const p = item.price;
                    for (const bucket of buckets) {
                        if (p >= bucket.min && p < bucket.max) {
                            bucket.figures.push(item);
                            break;
                        }
                    }
                });

                priceDistribution = buckets.map(b => ({
                    name: b.name,
                    value: b.figures.length,
                    sortKey: b.min,
                    figures: b.figures.sort((a, b) => b.price - a.price)
                }));
            }
        } else {
            priceDistribution = [];
        }

        // Avg Price by Studio (Filter out Zeros)
        const avgPriceByStudio = studios.map(s => {
            let sum = 0;
            let count = 0;
            if (s.figuras) {
                s.figuras.forEach((f: any) => {
                    const pEntry = pricingMap.get(f.id);
                    if (pEntry && Number(pEntry.price) > 0) { // STRICTLY > 0
                        sum += Number(pEntry.price);
                        count++;
                    }
                });
            }
            return {
                name: s.nome,
                value: count > 0 ? (sum / count) : 0,
                count
            };
        }).filter(s => s.value > 0).sort((a, b) => b.value - a.value);

        // --- Seller Chart ---
        const salesBySeller = Object.entries(sellerSalesMap).map(([name, data]) => {
            const enrichedFigures = data.figures.map(f => ({
                ...f,
                image_url: imageMap.get(f.id) || ''
            })).sort((a, b) => b.price - a.price);

            return {
                name,
                value: data.revenue,
                qty: data.qty,
                commission: data.commission,
                figures: enrichedFigures
            };
        }).sort((a, b) => b.value - a.value);



        // --- Financial Sankey Flow Breakdown ---
        const totalGrossRevenue = sales.reduce((acc, s) => acc + (s.valor_venda_final || 0) + (s.valor_frete || 0), 0);
        const totalProductionCost = sales.reduce((acc, s) => acc + (s.custo_producao_snapshot || 0), 0);
        const totalPainterCost = sales.reduce((acc, s) => acc + (s.valor_pago_pintor || 0), 0);
        const totalCommission = sales.reduce((acc, s) => acc + (s.comissao_vendedor || 0), 0);
        const totalFreight = sales.reduce((acc, s) => acc + (s.valor_frete || 0), 0);
        const totalNetProfit = sales.reduce((acc, s) => acc + (s.lucro_real || 0), 0);

        const financialFlow = {
            grossRevenue: totalGrossRevenue,
            netProfit: Math.max(0, totalNetProfit),
            painterCost: totalPainterCost,
            productionCost: totalProductionCost,
            commissionCost: totalCommission,
            freightCost: totalFreight,
        };

        // --- Catalog Flow (Studios -> Series -> Revenue) ---
        const studioSeriesFlowMap: { [studio: string]: { [series: string]: number } } = {};
        sales.forEach(sale => {
            // @ts-ignore
            const figure = sale.figuras;
            // @ts-ignore
            let studioName = figure?.studios?.nome || 'Outros';
            // @ts-ignore
            if (Array.isArray(figure?.studios)) studioName = figure?.studios[0]?.nome || 'Outros';
            // @ts-ignore
            const seriesName = figure?.series?.nome || 'Outros';
            const rev = (sale.valor_venda_final || 0);
            if (rev > 0) {
                if (!studioSeriesFlowMap[studioName]) studioSeriesFlowMap[studioName] = {};
                studioSeriesFlowMap[studioName][seriesName] = (studioSeriesFlowMap[studioName][seriesName] || 0) + rev;
            }
        });

        const catalogFlow: Array<{ studio: string; series: string; value: number }> = [];
        Object.entries(studioSeriesFlowMap).forEach(([studio, seriesMap]) => {
            Object.entries(seriesMap).forEach(([series, value]) => {
                catalogFlow.push({ studio, series, value });
            });
        });
        catalogFlow.sort((a, b) => b.value - a.value);

        // --- Matriz Estratégica de Estúdios (Faturamento vs Margem vs Volume) ---
        const studioMatrix = Object.entries(studioSalesMap)
            .filter(([_, d]) => d.revenue > 0)
            .map(([studio, d]) => ({
                name: studio,
                revenue: d.revenue,
                profit: d.profit,
                margin: d.revenue > 0 ? (d.profit / d.revenue) * 100 : 0,
                itemsSold: d.itemsSold
            }))
            .sort((a, b) => b.revenue - a.revenue);

        return NextResponse.json({
            kpis: {
                totalRevenue: currentKPIs.revenue,
                totalProfit: currentKPIs.profit,
                totalPaidSalesCount: currentKPIs.paidSalesCount,
                totalItemsMade: currentKPIs.totalItems,
                averageTicket: currentKPIs.paidSalesCount > 0 ? currentKPIs.revenue / currentKPIs.paidSalesCount : 0,
                totalFixedCost,
                totalInventoryCount,
                trends,
                profitMargin,
                revenueCoverage,
                resinStock,
                resinRequired: totalResinRequired,
                comparisonLabel,
                totalOutstanding: currentKPIs.outstanding
            },
            charts: {
                revenueByStudio,
                profitByStudio,
                soldByStudio,
                inventoryByStudio,
                salesByCategory,
                salesBySeries,
                revenueVsCost,
                inventoryBySeries,
                inventoryByScale,
                resourcesByStudio,
                costByStudio,
                // New Charts
                avgPriceByStudio,
                priceDistribution,
                totalPortfolioValue,
                totalPortfolioBasic,
                salesBySeller,
                financialFlow,
                catalogFlow,
                studioMatrix,
            },
            lists: {
                topProducts,
                topCustomers,
                recentActivity
            }
        });

    } catch (error: any) {
        console.error('Dashboard API Error:', error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
