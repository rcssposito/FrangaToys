'use client';

import { useState, useEffect, useMemo, Suspense } from 'react';
import { toast } from 'sonner';
import { 
    Plus, 
    Loader2, 
    ArrowLeft, 
    TrendingUp, 
    Calendar, 
    Trash2, 
    Package, 
    PackageOpen,
    Paintbrush, 
    DollarSign, 
    RotateCcw, 
    Receipt, 
    Edit3, 
    X, 
    Save, 
    ShoppingCart,
    UserCheck,
    Sparkles,
    ArrowRight,
    Search,
    ChevronDown,
    ChevronUp,
    Filter,
    CreditCard,
    QrCode,
    Copy,
    ExternalLink,
    MessageCircle,
    CheckCircle2,
    RotateCw,
    BarChart3,
    Award,
    Archive,
    Building2,
    Layers,
    Trophy,
    Eye,
    Clock
} from 'lucide-react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { usePermission } from '@/hooks/usePermission';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import Link from 'next/link';
import { generatePixPayload } from '@/lib/pix';
import { isRodrigoPintor } from '@/lib/painters';
import { DreView } from '@/app/admin/dre/page';

interface Sale {
    id: number;
    data_venda: string;
    cliente_nome: string;
    valor_venda_final: number;
    lucro_real: number;
    custo_producao_snapshot?: number;
    quantidade: number;
    vendedor?: string;
    vendedor_nome?: string;
    comissao_vendedor?: number;
    observacao?: string;
    status?: string;
    canal_venda?: string;
    pintura_freelancer?: boolean;
    pintor_nome?: string;
    valor_pago_pintor?: number;
    status_pagamento?: string;
    figura_id?: number;
    figuras: {
        nome: string;
        studios: { nome: string } | { nome: string }[];
    };
    link_pagamento?: string;
    checkout_id?: string;
    cliente_contato?: string;
    cliente_id?: string;
    metodo_entrega?: string;
    access_token?: string;
    material?: 'Resina' | 'PLA';
    resina_kg_snapshot?: number | null;
}

interface MonthGroup {
    label: string;
    totalVenda: number;
    totalLucro: number;
    sales: Sale[];
}
export default function SalesPage() {
    return (
        <Suspense fallback={
            <div className="p-8 flex flex-col items-center justify-center min-h-screen gap-4">
                <Loader2 className="animate-spin text-orange-500" size={40} />
                <p className="text-xs font-black uppercase tracking-widest text-zinc-500">Carregando Histórico...</p>
            </div>
        }>
            <SalesContent />
        </Suspense>
    );
}

function SalesContent() {
    const [loading, setLoading] = useState(true);
    const [allSales, setAllSales] = useState<Sale[]>([]);
    // groups is now derived via useMemo below
    const [editingSale, setEditingSale] = useState<Sale | null>(null);
    const [editPaymentMethod, setEditPaymentMethod] = useState<'pix' | 'credit'>('pix');
    const [editCostManuallyEdited, setEditCostManuallyEdited] = useState(false);
    const [isGeneratingLink, setIsGeneratingLink] = useState(false);
    const [settings, setSettings] = useState<any>(null);
    const [postEditResult, setPostEditResult] = useState<{
        id: number;
        type: 'pix' | 'credit';
        link?: string | null;
        pixCode?: string | null;
        amount: number;
        clientName?: string;
        clientPhone?: string;
        tokenOrId: string;
    } | null>(null);
    const [vendedores, setVendedores] = useState<any[]>([]);
    const [isUpdating, setIsUpdating] = useState(false);

    // Temporal Filter States (Pedidos & Vendas)
    const [vendasPeriod, setVendasPeriod] = useState<'month' | '30d' | '90d' | 'year' | 'all'>('month');
    const [vendasMonth, setVendasMonth] = useState<string>(new Date().getMonth().toString());
    const [vendasYear, setVendasYear] = useState<string>(new Date().getFullYear().toString());
    const [vendasSearch, setVendasSearch] = useState<string>('');

    const searchParams = useSearchParams();
    const router = useRouter();
    const customerFilter = searchParams.get('cliente_id');
    const tabParam = searchParams.get('tab');
    type SalesTabType = 'vendas' | 'dre' | 'comissoes' | 'kpis';
    const [viewTab, setViewTab] = useState<SalesTabType>(() => {
        if (tabParam === 'dre') return 'dre';
        if (tabParam === 'comissoes') return 'comissoes';
        if (tabParam === 'kpis') return 'kpis';
        return 'vendas';
    });

    useEffect(() => {
        const tab = searchParams.get('tab');
        if (tab === 'carrinhos') {
            router.replace('/admin/marketing?tab=carrinhos');
        } else if (tab === 'dre' || tab === 'comissoes' || tab === 'kpis') {
            setViewTab(tab);
        } else if (!tab) {
            setViewTab('vendas');
        }
    }, [searchParams, router]);

    // KPIs & Matriz de Decisão States (3ª Aba)
    const [kpiData, setKpiData] = useState<any>(null);
    const [loadingKpis, setLoadingKpis] = useState(false);
    const [kpiSegment, setKpiSegment] = useState<'series' | 'studios' | 'categorias' | 'figuras'>('series');
    const [kpiTimeMode, setKpiTimeMode] = useState<'mensal' | 'anual'>('mensal');
    const [kpiSelectedMonth, setKpiSelectedMonth] = useState<string>(new Date().getMonth().toString());
    const [kpiSelectedYear, setKpiSelectedYear] = useState<string>(new Date().getFullYear().toString());
    const [kpiFilterStatus, setKpiFilterStatus] = useState<'todos' | 'manter' | 'observar' | 'descartar'>('todos');
    const [kpiSearch, setKpiSearch] = useState('');
    const [kpiSort, setKpiSort] = useState<'faturamento' | 'vendas' | 'share' | 'modelos'>('faturamento');

    const fetchKpis = async (overrideMode?: 'mensal' | 'anual', overrideMonth?: string, overrideYear?: string) => {
        setLoadingKpis(true);
        try {
            const mode = overrideMode ?? kpiTimeMode;
            const month = overrideMonth ?? kpiSelectedMonth;
            const year = overrideYear ?? kpiSelectedYear;

            const params = new URLSearchParams();
            params.set('range', mode);
            params.set('year', year);
            if (mode === 'mensal') {
                params.set('month', month);
            }

            const res = await fetch(`/api/admin/sales/kpis?${params.toString()}`);
            if (!res.ok) throw new Error('Falha ao obter KPIs');
            const data = await res.json();
            setKpiData(data);
        } catch (err) {
            console.error(err);
            toast.error('Erro ao processar inteligência de portfólio');
        } finally {
            setLoadingKpis(false);
        }
    };

    useEffect(() => {
        if (viewTab === 'kpis') {
            fetchKpis();
        }
    }, [viewTab]);

    // Comissões States
    const [comissaoMonth, setComissaoMonth] = useState<string>(new Date().getMonth().toString());
    const [comissaoYear, setComissaoYear] = useState<string>(new Date().getFullYear().toString());
    const [comissaoVendedorId, setComissaoVendedorId] = useState<string>('all');
    const [expandedSeller, setExpandedSeller] = useState<string | null>(null);

    const months = [
        { value: '0', label: 'Janeiro' },
        { value: '1', label: 'Fevereiro' },
        { value: '2', label: 'Março' },
        { value: '3', label: 'Abril' },
        { value: '4', label: 'Maio' },
        { value: '5', label: 'Junho' },
        { value: '6', label: 'Julho' },
        { value: '7', label: 'Agosto' },
        { value: '8', label: 'Setembro' },
        { value: '9', label: 'Outubro' },
        { value: '10', label: 'Novembro' },
        { value: '11', label: 'Dezembro' },
    ];

    const groups = useMemo<MonthGroup[]>(() => {
        const grouped: { [key: string]: MonthGroup } = {};
        const order: string[] = [];

        let filtered = customerFilter
            ? allSales.filter(s => s.cliente_id === customerFilter)
            : allSales;

        if (vendasSearch && vendasSearch.trim()) {
            const term = vendasSearch.toLowerCase().trim();
            filtered = filtered.filter(s =>
                (s.cliente_nome && s.cliente_nome.toLowerCase().includes(term)) ||
                (s.figuras?.nome && s.figuras.nome.toLowerCase().includes(term)) ||
                (s.vendedor_nome && s.vendedor_nome.toLowerCase().includes(term)) ||
                (s.vendedor && s.vendedor.toLowerCase().includes(term)) ||
                (s.observacao && s.observacao.toLowerCase().includes(term))
            );
        }

        filtered.forEach(sale => {
            const date = new Date(sale.data_venda);
            let label = format(date, 'MMMM yyyy', { locale: ptBR });
            label = label.charAt(0).toUpperCase() + label.slice(1);

            if (!grouped[label]) {
                grouped[label] = {
                    label,
                    totalVenda: 0,
                    totalLucro: 0,
                    sales: []
                };
                order.push(label);
            }

            grouped[label].sales.push(sale);
            grouped[label].totalVenda += (sale.valor_venda_final || 0);
            grouped[label].totalLucro += (sale.lucro_real || 0);
        });

        return order.map(key => grouped[key]);
    }, [allSales, customerFilter, vendasSearch]);

    const filteredSalesCount = useMemo(() => {
        return groups.reduce((acc, g) => acc + g.sales.length, 0);
    }, [groups]);

    const totalFilteredVenda = useMemo(() => {
        return groups.reduce((acc, g) => acc + g.totalVenda, 0);
    }, [groups]);

    const totalFilteredLucro = useMemo(() => {
        return groups.reduce((acc, g) => acc + g.totalLucro, 0);
    }, [groups]);

    const periodSummaryLabel = useMemo(() => {
        if (vendasPeriod === '30d') return 'Últimos 30 Dias';
        if (vendasPeriod === '90d') return 'Últimos 90 Dias';
        if (vendasPeriod === 'all') return 'Todo o Histórico';
        if (vendasPeriod === 'year') return `Ano de ${vendasYear}`;
        const mLabel = months.find(m => m.value === vendasMonth)?.label || '';
        return `${mLabel} de ${vendasYear}`;
    }, [vendasPeriod, vendasMonth, vendasYear]);

    const commissionsBySeller = useMemo(() => {
        let filtered = allSales.filter(s => {
            const d = new Date(s.data_venda);
            return d.getMonth().toString() === comissaoMonth && d.getFullYear().toString() === comissaoYear;
        });

        if (comissaoVendedorId !== 'all') {
            filtered = filtered.filter(s => s.vendedor === comissaoVendedorId);
        }

        const acc: Record<string, any> = {};

        const processAllocation = (userName: string, displayName: string, amount: number, type: 'venda' | 'pintura', sale: Sale) => {
            if (amount <= 0) return;

            const key = userName.toLowerCase();
            if (!acc[key]) {
                acc[key] = {
                    email: userName,
                    nome: displayName || userName,
                    totalVendas: 0,
                    totalBruto: 0,
                    totalComissao: 0,
                    totalPintura: 0,
                    vendas: []
                };
            }

            if (type === 'venda') {
                acc[key].totalVendas += 1;
                acc[key].totalBruto += (sale.valor_venda_final || 0);
                acc[key].totalComissao += amount;
            } else {
                acc[key].totalPintura += amount;
            }

            acc[key].vendas.push({
                id: sale.id,
                data: sale.data_venda,
                cliente: sale.cliente_nome || 'Não informado',
                produto: sale.figuras?.nome || `Item ID: ${sale.figura_id}`,
                valor: sale.valor_venda_final || 0,
                ganho: amount,
                tipo: type,
                status: sale.status_pagamento || sale.status
            });
        };

        filtered.forEach(sale => {
            // 1. Comissão de Vendedor (15% ou comissao_vendedor)
            processAllocation(
                sale.vendedor || 'Loja',
                sale.vendedor_nome || (sale.vendedor ? sale.vendedor.split('@')[0] : 'Loja'),
                sale.comissao_vendedor || 0,
                'venda',
                sale
            );

            // 2. Pagamento de Pintura (Freelancer)
            if (sale.pintura_freelancer && (sale.valor_pago_pintor || 0) > 0 && sale.pintor_nome) {
                processAllocation(
                    sale.pintor_nome,
                    sale.pintor_nome.split('@')[0],
                    sale.valor_pago_pintor || 0,
                    'pintura',
                    sale
                );
            }
        });

        return acc;
    }, [allSales, comissaoMonth, comissaoYear, comissaoVendedorId]);

    const totalComissoesGeral = useMemo(() => {
        return Object.values(commissionsBySeller).reduce((sum: number, item: any) => {
            return sum + (item.totalComissao || 0) + (item.totalPintura || 0);
        }, 0);
    }, [commissionsBySeller]);

    const totalVendasComissionadas = useMemo(() => {
        return Object.values(commissionsBySeller).reduce((sum: number, item: any) => {
            return sum + (item.totalVendas || 0);
        }, 0);
    }, [commissionsBySeller]);

    const filteredKpiItems = useMemo(() => {
        if (!kpiData) return [];
        let list: any[] = [];
        if (kpiSegment === 'series') list = kpiData.series || [];
        else if (kpiSegment === 'studios') list = kpiData.studios || [];
        else if (kpiSegment === 'categorias') list = kpiData.categorias || [];
        else if (kpiSegment === 'figuras') list = kpiData.figurasVendidas || kpiData.topFiguras || [];

        // Busca textual
        if (kpiSearch.trim()) {
            const q = kpiSearch.toLowerCase();
            list = list.filter((item: any) => 
                (item.nome || '').toLowerCase().includes(q) ||
                (item.serieNome || '').toLowerCase().includes(q) ||
                (item.studioNome || '').toLowerCase().includes(q) ||
                (item.extra?.categoriaNome || '').toLowerCase().includes(q)
            );
        }

        // Filtro por status de decisão (para series, studios, categorias)
        if ((kpiSegment === 'series' || kpiSegment === 'studios' || kpiSegment === 'categorias') && kpiFilterStatus !== 'todos') {
            list = list.filter((item: any) => item.statusDecisao === kpiFilterStatus);
        }

        // Ordenação
        if (kpiSegment === 'series' || kpiSegment === 'studios' || kpiSegment === 'categorias') {
            list = [...list].sort((a: any, b: any) => {
                if (kpiSort === 'vendas') return (b.unidadesVendidas || 0) - (a.unidadesVendidas || 0);
                if (kpiSort === 'share') return (b.shareReceita || 0) - (a.shareReceita || 0);
                if (kpiSort === 'modelos') return (b.totalModelos || 0) - (a.totalModelos || 0);
                return (b.faturamentoTotal || 0) - (a.faturamentoTotal || 0);
            });
        } else if (kpiSegment === 'figuras') {
            list = [...list].sort((a: any, b: any) => {
                if (kpiSort === 'vendas') return (b.unidadesVendidas || 0) - (a.unidadesVendidas || 0);
                return (b.faturamentoTotal || 0) - (a.faturamentoTotal || 0);
            });
        }

        return list;
    }, [kpiData, kpiSegment, kpiSearch, kpiFilterStatus, kpiSort]);

    const handleSendWhatsAppComissao = (sellerData: any) => {
        const foundUser = vendedores.find(v => (v.email || '').toLowerCase() === (sellerData.email || '').toLowerCase());
        const phone = (foundUser?.telefone || '').replace(/\D/g, '');
        const mesNome = months.find(m => m.value === comissaoMonth)?.label || 'Mês';
        const totalVendaFmt = sellerData.totalComissao.toLocaleString('pt-BR', { minimumFractionDigits: 2 });
        const totalPinturaFmt = sellerData.totalPintura.toLocaleString('pt-BR', { minimumFractionDigits: 2 });
        const totalGeralFmt = (sellerData.totalComissao + sellerData.totalPintura).toLocaleString('pt-BR', { minimumFractionDigits: 2 });

        const msg = `💰 *Extrato de Fechamento - Franga Toys (${mesNome}/${comissaoYear})*\n\n` +
            `Olá, *${sellerData.nome}*!\n\n` +
            `Aqui está o resumo dos seus repasses deste mês:\n` +
            `📦 *Vendas Realizadas:* ${sellerData.totalVendas}\n` +
            `💵 *Comissão de Vendas:* R$ ${totalVendaFmt}\n` +
            (sellerData.totalPintura > 0 ? `🎨 *Serviços de Pintura:* R$ ${totalPinturaFmt}\n` : '') +
            `✨ *Total Líquido a Receber:* R$ ${totalGeralFmt}\n\n` +
            `Qualquer dúvida ou conferência de pedidos, me avise por aqui!`;

        if (phone) {
            const rawPhone = phone.replace(/\D/g, '');
            const phoneWithCountry = (rawPhone.length === 10 || rawPhone.length === 11 || !rawPhone.startsWith('55'))
                ? `55${rawPhone}`
                : rawPhone;
            const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
            const baseUrl = isMobile ? 'https://api.whatsapp.com/send' : 'https://web.whatsapp.com/send';
            window.open(`${baseUrl}?phone=${phoneWithCountry}&text=${encodeURIComponent(msg)}`, '_blank');
        } else {
            navigator.clipboard.writeText(msg);
            toast.success(`Extrato de ${sellerData.nome} copiado para envio no WhatsApp!`);
        }
    };

    // CRM States for Editing
    const [customerSuggestions, setCustomerSuggestions] = useState<any[]>([]);
    const [isSearchingCustomers, setIsSearchingCustomers] = useState(false);

    // Catalog States for Editing
    const [catalogItems, setCatalogItems] = useState<any[]>([]);
    const [figureSearch, setFigureSearch] = useState('');

    const { hasRole } = usePermission();
    const canSeeValues = hasRole('finance');

    useEffect(() => {
        fetchSales();
        fetchVendedores();
        // fetchCatalogItems is lazy-loaded when editingSale opens
        fetchSettings();
    }, []);

    const fetchSettings = async () => {
        try {
            const res = await fetch('/api/admin/settings');
            if (res.ok) setSettings(await res.json());
        } catch (err) {
            console.error('Erro ao buscar configurações:', err);
        }
    };

    const fetchCatalogItems = async () => {
        try {
            const res = await fetch('/api/admin/catalog-prices');
            if (res.ok) setCatalogItems(await res.json());
        } catch (err) {
            console.error('Erro ao buscar catálogo');
        }
    };

    // CRM Search Logic for Edit Modal
    useEffect(() => {
        if (!editingSale || !editingSale.cliente_nome || editingSale.cliente_nome.length <= 2 || editingSale.cliente_id) {
            setCustomerSuggestions([]);
            return;
        }

        const timer = setTimeout(() => {
            fetchCustomerSuggestions(editingSale.cliente_nome);
        }, 400);

        return () => clearTimeout(timer);
    }, [editingSale?.cliente_nome, editingSale?.cliente_id]);

    const fetchCustomerSuggestions = async (query: string) => {
        setIsSearchingCustomers(true);
        try {
            const res = await fetch(`/api/admin/customers?q=${encodeURIComponent(query)}`);
            const data = await res.json();
            setCustomerSuggestions(data);
        } catch (err) {
            console.error('Erro ao buscar sugestões:', err);
        } finally {
            setIsSearchingCustomers(false);
        }
    };

    const fetchVendedores = async () => {
        try {
            const res = await fetch('/api/admin/users');
            if (res.ok) setVendedores(await res.json());
        } catch (err) {
            console.error('Erro ao buscar vendedores');
        }
    };

    const fetchSales = async (override?: { 
        period?: 'month' | '30d' | '90d' | 'year' | 'all'; 
        month?: string; 
        year?: string; 
        tab?: SalesTabType;
    }) => {
        setLoading(true);
        try {
            const currentTab = override?.tab ?? viewTab;
            const params = new URLSearchParams();

            if (currentTab === 'comissoes') {
                const y = override?.year ?? comissaoYear;
                const m = override?.month ?? comissaoMonth;
                if (y && y !== 'all') params.set('year', y);
                if (m && m !== 'all') params.set('month', m);
            } else {
                const p = override?.period ?? vendasPeriod;
                const y = override?.year ?? vendasYear;
                const m = override?.month ?? vendasMonth;

                if (p === '30d') {
                    const d = new Date();
                    d.setDate(d.getDate() - 30);
                    params.set('startDate', d.toISOString());
                } else if (p === '90d') {
                    const d = new Date();
                    d.setDate(d.getDate() - 90);
                    params.set('startDate', d.toISOString());
                } else if (p === 'year') {
                    if (y && y !== 'all') params.set('year', y);
                } else if (p === 'month') {
                    if (y && y !== 'all') params.set('year', y);
                    if (m && m !== 'all') params.set('month', m);
                }
            }

            const url = `/api/admin/sales${params.toString() ? `?${params.toString()}` : ''}`;
            const res = await fetch(url);
            const data: Sale[] = await res.json();

            if (res.ok) {
                setAllSales(data);
                // groups derived via useMemo
            }
        } catch (err) {
            toast.error('Erro ao carregar vendas');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (editingSale && catalogItems.length === 0) {
            fetchCatalogItems();
        }
    }, [editingSale, catalogItems.length]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (!isUpdating) setEditingSale(null);
                setPostEditResult(null);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isUpdating]);

    useEffect(() => {
        // noop placeholder
    }, [allSales, customerFilter, vendasSearch]);

    const processGroups = (data: Sale[], searchFilter = '') => {
        const grouped: { [key: string]: MonthGroup } = {};
        const order: string[] = [];

        // Aplicar filtro de cliente se existir
        let filtered = customerFilter 
            ? data.filter(s => s.cliente_id === customerFilter)
            : data;

        if (searchFilter && searchFilter.trim()) {
            const term = searchFilter.toLowerCase().trim();
            filtered = filtered.filter(s => 
                (s.cliente_nome && s.cliente_nome.toLowerCase().includes(term)) ||
                (s.figuras?.nome && s.figuras.nome.toLowerCase().includes(term)) ||
                (s.vendedor_nome && s.vendedor_nome.toLowerCase().includes(term)) ||
                (s.vendedor && s.vendedor.toLowerCase().includes(term)) ||
                (s.observacao && s.observacao.toLowerCase().includes(term))
            );
        }

        filtered.forEach(sale => {
            const date = new Date(sale.data_venda);
            let label = format(date, 'MMMM yyyy', { locale: ptBR });
            label = label.charAt(0).toUpperCase() + label.slice(1);

            if (!grouped[label]) {
                grouped[label] = {
                    label,
                    totalVenda: 0,
                    totalLucro: 0,
                    sales: []
                };
                order.push(label);
            }

            grouped[label].sales.push(sale);
            grouped[label].totalVenda += (sale.valor_venda_final || 0);
            grouped[label].totalLucro += (sale.lucro_real || 0);
        });

        const result = order.map(key => grouped[key]);
        return result;
    };

    const _groupsMovedAbove = null;

    const _unused = () => {
    };

    const handleDelete = async (id: number) => {
        if (!confirm('Tem certeza que deseja cancelar esta venda?')) return;

        try {
            const res = await fetch('/api/admin/kanban', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, status: 'Cancelada' }),
            });

            if (!res.ok) throw new Error('Erro ao cancelar');

            toast.success('Venda cancelada');
            // Refresh list
            fetchSales();
        } catch (err) {
            toast.error('Erro ao cancelar venda');
        }
    };

    const handleSendToKanban = async (id: number) => {
        if (!confirm('Deseja reenviar esta venda para a Fila de Impressão do Kanban?')) return;

        try {
            const res = await fetch('/api/admin/kanban', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, status: 'Fila de Impressão' })
            });

            if (!res.ok) throw new Error('Erro ao atualizar status');

            toast.success('Enviado para o Kanban!');
            fetchSales();
        } catch (err) {
            toast.error('Erro ao reenviar para o Kanban');
        }
    };

    const handleStartEdit = (sale: Sale) => {
        setEditingSale({ ...sale });
        setEditPaymentMethod(sale.link_pagamento ? 'credit' : 'pix');
        setEditCostManuallyEdited(false);
    };

    const handleSwitchPaymentMethod = (newMethod: 'pix' | 'credit') => {
        if (!editingSale || newMethod === editPaymentMethod) return;

        const taxa = Number(settings?.taxa_cartao || 1.15);

        if (newMethod === 'credit') {
            // PIX -> Crédito: adiciona taxa de cartão
            const newPrice = Number((editingSale.valor_venda_final * taxa).toFixed(2));
            setEditingSale({
                ...editingSale,
                valor_venda_final: newPrice
            });
            setEditPaymentMethod('credit');
            toast.info(`Forma alterada para Crédito (+${((taxa - 1) * 100).toFixed(0)}% taxa aplicada)`);
        } else {
            // Crédito -> PIX: remove taxa de cartão
            const newPrice = Number((editingSale.valor_venda_final / taxa).toFixed(2));
            setEditingSale({
                ...editingSale,
                valor_venda_final: newPrice,
                link_pagamento: undefined
            });
            setEditPaymentMethod('pix');
            toast.info('Forma alterada para PIX (taxa de cartão removida)');
        }
    };

    const handleGenerateMpLink = async (targetSale = editingSale) => {
        if (!targetSale) return null;
        setIsGeneratingLink(true);
        try {
            const checkoutId = targetSale.checkout_id || crypto.randomUUID();
            const res = await fetch('/api/admin/checkout/mp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    carrinho: [{
                        id: String(targetSale.figura_id || targetSale.id),
                        nome: targetSale.figuras?.nome || 'Action Figure Sob Encomenda',
                        quantidade: targetSale.quantidade || 1,
                        valor_final: targetSale.valor_venda_final
                    }],
                    cliente_nome: targetSale.cliente_nome || 'Cliente Franga Toys',
                    reference_id: checkoutId,
                    valor_frete: 0
                })
            });

            if (!res.ok) {
                const errData = await res.json();
                throw new Error(errData.error || 'Erro ao gerar link no Mercado Pago');
            }

            const data = await res.json();
            const newLink = data.init_point;
            setEditingSale(prev => prev ? ({ ...prev, link_pagamento: newLink, checkout_id: checkoutId }) : null);
            toast.success('Novo link Mercado Pago gerado com sucesso!');
            return { newLink, checkoutId };
        } catch (err: any) {
            toast.error(err.message || 'Erro ao gerar link no Mercado Pago');
            return null;
        } finally {
            setIsGeneratingLink(false);
        }
    };

    const handleUpdate = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingSale) return;

        setIsUpdating(true);
        try {
            let updatedSale = { ...editingSale };

            // Se for crédito e não tiver link de pagamento ainda gerado, gera agora
            if (editPaymentMethod === 'credit' && !updatedSale.link_pagamento) {
                const genResult = await handleGenerateMpLink(updatedSale);
                if (!genResult?.newLink) {
                    setIsUpdating(false);
                    return;
                }
                updatedSale.link_pagamento = genResult.newLink;
                updatedSale.checkout_id = genResult.checkoutId;
            } else if (editPaymentMethod === 'pix') {
                // Ao salvar como PIX, desvincula o link do Mercado Pago
                updatedSale.link_pagamento = null as any;
            }

            const res = await fetch('/api/admin/sales', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...updatedSale,
                    custo_producao_manual: editCostManuallyEdited
                })
            });

            if (!res.ok) throw new Error('Erro ao atualizar venda');

            toast.success('Venda atualizada com sucesso!');

            const tokenOrId = updatedSale.access_token || (updatedSale.cliente_contato ? updatedSale.cliente_contato.replace(/\D/g, '') : String(updatedSale.id));
            const pixCode = editPaymentMethod === 'pix'
                ? generatePixPayload(
                    "contato@frangatoys.com.br",
                    "Bianca Machado Mastrocollo",
                    updatedSale.valor_venda_final,
                    updatedSale.checkout_id || String(updatedSale.id)
                )
                : undefined;

            setPostEditResult({
                id: updatedSale.id,
                type: editPaymentMethod,
                link: updatedSale.link_pagamento || null,
                pixCode: pixCode || null,
                amount: updatedSale.valor_venda_final,
                clientName: updatedSale.cliente_nome,
                clientPhone: updatedSale.cliente_contato,
                tokenOrId
            });

            setEditingSale(null);
            fetchSales();
        } catch (err) {
            toast.error('Erro ao salvar alterações');
        } finally {
            setIsUpdating(false);
        }
    };

    const getStudioName = (figura: Sale['figuras']) => {
        if (!figura?.studios) return '-';
        if (Array.isArray(figura.studios)) return figura.studios[0]?.nome || '-';
        // @ts-ignore
        return figura.studios.nome || '-';
    };

    return (
        <div className="w-full min-h-screen text-zinc-100 relative overflow-x-hidden selection:bg-orange-500/30 selection:text-orange-200">
            {/* Ambient luxury subtle glow */}
            <div className="absolute inset-x-0 top-0 h-96 bg-gradient-to-b from-orange-500/[0.03] via-transparent to-transparent pointer-events-none" />

            <div className="w-full relative z-10 transition-colors duration-300">

                {/* Header */}
                <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-8 mt-2">
                    <div className="flex items-center gap-3.5">
                        <Link 
                            href="/admin" 
                            className="p-2.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700 rounded-xl transition-colors text-zinc-400 hover:text-zinc-100 shadow-sm group"
                            title="Voltar ao Painel"
                        >
                            <ArrowLeft size={18} className="group-hover:-translate-x-0.5 transition-transform" />
                        </Link>
                        <div>
                            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-zinc-100 flex items-center gap-3">
                                {viewTab === 'kpis' ? 'KPIs de Vendas' : 
                                 viewTab === 'comissoes' ? 'Acertos & Comissões' : 
                                                                  viewTab === 'dre' ? 'DRE & Fechamento Financeiro' :
                                 (customerFilter ? 'Vendas do Cliente' : 'Vendas & Livro Caixa')}
                                {customerFilter && (
                                    <button 
                                        onClick={() => router.push('/admin/sales')}
                                        className="text-[10px] bg-orange-500/10 border border-orange-500/40 text-orange-400 px-2.5 py-0.5 rounded-full flex items-center gap-1.5 hover:bg-orange-500 hover:text-zinc-950 font-bold transition-all"
                                    >
                                        <X size={10} /> REMOVER FILTRO
                                    </button>
                                )}
                            </h1>
                            <p className="text-zinc-400 text-xs sm:text-sm mt-0.5">
                                {viewTab === 'kpis' ? 'Faturamento, volume e desempenho por segmento de catálogo' : 
                                 viewTab === 'comissoes' ? 'Fechamentos mensais e repasses para vendedores e pintores' : 
                                                                  viewTab === 'dre' ? 'Demonstrativo do Resultado do Exercício consolidado com resina, estúdios e lucro real' :
                                 'Livro Caixa Tático de Receitas e Pedidos.'}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 w-full xl:w-auto justify-between xl:justify-end">
                        {/* Tab Switcher */}
                        <div className="inline-flex flex-wrap items-center bg-zinc-950/80 border border-zinc-800/90 p-1.5 rounded-xl gap-1">
                            <button
                                onClick={() => {
                                    setViewTab('vendas');
                                    const url = new URL(window.location.href);
                                    url.searchParams.delete('tab');
                                    window.history.replaceState({}, '', url.toString());
                                    fetchSales({ tab: 'vendas' });
                                }}
                                className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer ${
                                    viewTab === 'vendas'
                                        ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/60'
                                }`}
                            >
                                <ShoppingCart size={14} className={viewTab === 'vendas' ? 'text-zinc-950' : 'text-zinc-500'} />
                                Pedidos & Vendas ({allSales.length})
                            </button>
                            <button
                                onClick={() => {
                                    setViewTab('dre');
                                    const url = new URL(window.location.href);
                                    url.searchParams.set('tab', 'dre');
                                    window.history.replaceState({}, '', url.toString());
                                }}
                                className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer ${
                                    viewTab === 'dre'
                                        ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/60'
                                }`}
                            >
                                <TrendingUp size={14} className={viewTab === 'dre' ? 'text-zinc-950' : 'text-zinc-500'} />
                                DRE & Fechamento
                            </button>
                            <button
                                onClick={() => {
                                    setViewTab('comissoes');
                                    const url = new URL(window.location.href);
                                    url.searchParams.set('tab', 'comissoes');
                                    window.history.replaceState({}, '', url.toString());
                                    fetchSales({ tab: 'comissoes' });
                                }}
                                className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer ${
                                    viewTab === 'comissoes'
                                        ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/60'
                                }`}
                            >
                                <DollarSign size={14} className={viewTab === 'comissoes' ? 'text-zinc-950' : 'text-zinc-500'} />
                                Acertos & Comissões
                            </button>
                            <button
                                onClick={() => {
                                    setViewTab('kpis');
                                    const url = new URL(window.location.href);
                                    url.searchParams.set('tab', 'kpis');
                                    window.history.replaceState({}, '', url.toString());
                                }}
                                className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer ${
                                    viewTab === 'kpis'
                                        ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/60'
                                }`}
                            >
                                <BarChart3 size={14} className={viewTab === 'kpis' ? 'text-zinc-950' : 'text-zinc-500'} />
                                KPIs de Vendas
                            </button>
                        </div>

                        {viewTab === 'vendas' && (
                            <Link 
                                href="/admin/sales/new" 
                                className="bg-orange-500 hover:bg-orange-400 text-zinc-950 px-4 py-2 rounded-xl font-bold flex items-center gap-2 transition-all shadow-md shadow-orange-500/20 active:scale-95 uppercase tracking-wider text-xs"
                            >
                                <Plus size={15} strokeWidth={2.5} /> Nova Venda
                            </Link>
                        )}
                    </div>
                </div>

                {/* ABA 1: LISTA AGRUPADA DE VENDAS */}
                {viewTab === 'vendas' && (
                    <div className="space-y-6">
                        {/* Barra de Filtros Temporais & Pesquisa Rápida */}
                        <div className="bg-zinc-900/40 backdrop-blur-xl border border-zinc-800/60 rounded-2xl p-4 sm:p-5 shadow-xl shadow-black/20 space-y-4">
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                {/* Presets Rápidos */}
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider mr-1">
                                        Período:
                                    </span>
                                    <button
                                        onClick={() => {
                                            setVendasPeriod('month');
                                            fetchSales({ period: 'month', month: vendasMonth, year: vendasYear });
                                        }}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                                            vendasPeriod === 'month'
                                                ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                                : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 border border-zinc-800'
                                        }`}
                                    >
                                        Mês
                                    </button>
                                    <button
                                        onClick={() => {
                                            setVendasPeriod('30d');
                                            fetchSales({ period: '30d' });
                                        }}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                                            vendasPeriod === '30d'
                                                ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                                : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 border border-zinc-800'
                                        }`}
                                    >
                                        Últimos 30 Dias
                                    </button>
                                    <button
                                        onClick={() => {
                                            setVendasPeriod('90d');
                                            fetchSales({ period: '90d' });
                                        }}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                                            vendasPeriod === '90d'
                                                ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                                : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 border border-zinc-800'
                                        }`}
                                    >
                                        Últimos 90 Dias
                                    </button>
                                    <button
                                        onClick={() => {
                                            setVendasPeriod('year');
                                            fetchSales({ period: 'year', year: vendasYear });
                                        }}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                                            vendasPeriod === 'year'
                                                ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                                : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 border border-zinc-800'
                                        }`}
                                    >
                                        Ano ({vendasYear})
                                    </button>
                                    <button
                                        onClick={() => {
                                            setVendasPeriod('all');
                                            fetchSales({ period: 'all' });
                                        }}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                                            vendasPeriod === 'all'
                                                ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                                : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 border border-zinc-800'
                                        }`}
                                    >
                                        Histórico Completo
                                    </button>
                                </div>

                                {/* Seletores Específicos Mês / Ano + Busca */}
                                <div className="flex flex-wrap items-center gap-2">
                                    {vendasPeriod === 'month' && (
                                        <select
                                            value={vendasMonth}
                                            onChange={(e) => {
                                                setVendasMonth(e.target.value);
                                                fetchSales({ period: 'month', month: e.target.value, year: vendasYear });
                                            }}
                                            className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold rounded-lg px-3 py-1.5 outline-none focus:border-zinc-600 cursor-pointer transition-colors"
                                        >
                                            {months.map(m => (
                                                <option key={m.value} value={m.value}>{m.label}</option>
                                            ))}
                                        </select>
                                    )}

                                    {(vendasPeriod === 'month' || vendasPeriod === 'year') && (
                                        <select
                                            value={vendasYear}
                                            onChange={(e) => {
                                                setVendasYear(e.target.value);
                                                fetchSales({ period: vendasPeriod, month: vendasMonth, year: e.target.value });
                                            }}
                                            className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold rounded-lg px-3 py-1.5 outline-none focus:border-zinc-600 cursor-pointer transition-colors"
                                        >
                                            <option value="2027">2027</option>
                                            <option value="2026">2026</option>
                                            <option value="2025">2025</option>
                                            <option value="2024">2024</option>
                                        </select>
                                    )}

                                    {/* Input de Busca Rápida */}
                                    <div className="relative min-w-[200px] flex-1 sm:flex-none">
                                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                                        <input
                                            type="text"
                                            placeholder="Buscar cliente, figura..."
                                            value={vendasSearch}
                                            onChange={(e) => setVendasSearch(e.target.value)}
                                            className="w-full bg-zinc-900/80 border border-zinc-800 hover:border-zinc-700 rounded-lg pl-8 pr-7 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-zinc-600 transition-colors"
                                        />
                                        {vendasSearch && (
                                            <button
                                                onClick={() => setVendasSearch('')}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
                                            >
                                                <X size={12} />
                                            </button>
                                        )}
                                    </div>

                                    <button
                                        onClick={() => fetchSales()}
                                        disabled={loading}
                                        className="p-1.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-800 rounded-lg transition-all cursor-pointer disabled:opacity-50"
                                        title="Atualizar Pedidos"
                                    >
                                        <RotateCw size={13} className={loading ? 'animate-spin text-orange-500' : ''} />
                                    </button>
                                </div>
                            </div>

                            {/* Resumo do Período Filtrado */}
                            <div className="pt-3 border-t border-zinc-800/60 flex flex-wrap items-center justify-between gap-4 text-xs">
                                <div className="flex items-center gap-2 text-zinc-400">
                                    <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                                    <span>Exibindo: <strong className="text-zinc-200">{periodSummaryLabel}</strong></span>
                                    <span className="text-zinc-600">•</span>
                                    <span className="text-zinc-400 font-mono"><strong className="text-zinc-200 font-bold">{filteredSalesCount}</strong> {filteredSalesCount === 1 ? 'pedido' : 'pedidos'}</span>
                                    {vendasSearch && (
                                        <span className="text-zinc-500 text-[11px]">(filtrado por &ldquo;{vendasSearch}&rdquo;)</span>
                                    )}
                                </div>

                                {canSeeValues && (
                                    <div className="flex items-center gap-5 text-xs">
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-zinc-500 uppercase text-[10px] font-bold">Faturamento:</span>
                                            <span className="font-mono font-bold text-zinc-100">R$ {totalFilteredVenda.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                        </div>
                                        <div className="flex items-center gap-1.5 border-l border-zinc-800/80 pl-5">
                                            <span className="text-zinc-500 uppercase text-[10px] font-bold">Lucro Real:</span>
                                            <span className="font-mono font-bold text-emerald-400">R$ {totalFilteredLucro.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Conteúdo: Loading / Empty / Grupos de Vendas */}
                        {loading ? (
                            <div className="p-24 flex justify-center"><Loader2 className="animate-spin text-orange-500 w-10 h-10" /></div>
                        ) : groups.length === 0 ? (
                            <div className="p-12 text-center text-zinc-400 bg-zinc-900/40 backdrop-blur-xl rounded-2xl border border-zinc-800/60 shadow-xl space-y-3">
                                <p className="font-bold tracking-wider uppercase text-xs">
                                    {vendasSearch 
                                        ? `Nenhum pedido encontrado para a busca "${vendasSearch}".` 
                                        : `Nenhuma venda registrada em ${periodSummaryLabel}.`}
                                </p>
                                {vendasSearch ? (
                                    <button 
                                        onClick={() => setVendasSearch('')}
                                        className="text-xs text-orange-400 hover:text-orange-300 font-bold underline cursor-pointer"
                                    >
                                        Limpar termo de busca
                                    </button>
                                ) : vendasPeriod !== 'all' ? (
                                    <button 
                                        onClick={() => {
                                            setVendasPeriod('all');
                                            fetchSales({ period: 'all' });
                                        }}
                                        className="text-xs text-orange-400 hover:text-orange-300 font-bold underline cursor-pointer"
                                    >
                                        Ver histórico completo
                                    </button>
                                ) : null}
                            </div>
                        ) : (
                            <div className="space-y-6">
                        {groups.map((group) => (
                            <div key={group.label} className="bg-zinc-900/40 backdrop-blur-xl border border-zinc-800/60 rounded-2xl overflow-hidden shadow-xl shadow-black/20 relative">
                                {/* Group Header */}
                                <div className="bg-zinc-950/60 px-6 py-4 flex flex-wrap justify-between items-center gap-4 border-b border-zinc-800/60">
                                    <h2 className="text-base font-bold text-zinc-100 flex items-center gap-2.5">
                                        <Calendar size={18} className="text-zinc-400" />
                                        {group.label}
                                    </h2>
                                    {canSeeValues && (
                                        <div className="flex items-center gap-6 text-sm">
                                            <div className="flex flex-col items-end">
                                                <span className="text-zinc-500 text-[10px] uppercase font-bold tracking-wider">Total Vendas</span>
                                                <span className="font-mono font-bold text-zinc-100 text-base">R$ {group.totalVenda.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                            </div>
                                            <div className="flex flex-col items-end border-l border-zinc-800/80 pl-6">
                                                <span className="text-zinc-500 text-[10px] uppercase font-bold tracking-wider">Lucro Real</span>
                                                <span className="font-mono font-bold text-emerald-400 text-base">R$ {group.totalLucro.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Grid de Vendas */}
                                <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
                                    {group.sales.map(sale => (
                                        <div key={sale.id} className="bg-zinc-950/60 backdrop-blur-md border border-zinc-800/60 rounded-xl p-5 flex flex-col justify-between relative group hover:border-zinc-700/80 hover:bg-zinc-900/40 transition-all shadow-sm">
                                            <div>
                                                {/* Header do Card */}
                                                <div className="flex items-start justify-between gap-2 mb-3">
                                                    <div className="flex flex-col min-w-0">
                                                        <div className="font-bold text-zinc-100 text-base leading-snug truncate" title={sale.figuras?.nome || 'Desconhecida'}>
                                                            {sale.figuras?.nome || 'Desconhecida'}
                                                            {sale.material === 'PLA' && (
                                                                <span className="inline-block ml-1.5 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider rounded bg-teal-500/15 text-teal-400 border border-teal-500/30 align-middle">
                                                                    PLA
                                                                </span>
                                                            )}
                                                            {sale.pintura_freelancer && (
                                                                <span title="Pintura Terceirizada" className="inline-block ml-1.5 text-orange-400 align-middle">
                                                                    <Paintbrush size={13} />
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-[10px] text-zinc-500 uppercase font-semibold tracking-wider mt-0.5 truncate">
                                                            {getStudioName(sale.figuras)}
                                                        </div>
                                                    </div>
                                                    {sale.quantidade > 1 && (
                                                        <span className="bg-zinc-800 text-zinc-200 border border-zinc-700/80 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold shrink-0">
                                                            {sale.quantidade}x
                                                        </span>
                                                    )}
                                                </div>

                                                {/* Info de Cliente e Data */}
                                                <div className="space-y-1.5 mb-4">
                                                    <div className="text-xs text-zinc-400 font-medium truncate">
                                                        <span className="text-zinc-500 font-semibold mr-1">Cli:</span> {sale.cliente_nome}
                                                    </div>
                                                    <div className="text-xs text-zinc-400 font-medium flex justify-between items-center">
                                                        <span className="truncate">
                                                            <span className="text-zinc-500 font-semibold mr-1">Ven:</span> {(() => {
                                                                const raw = sale.vendedor ? (sale.vendedor_nome || sale.vendedor.split('@')[0]) : 'Loja';
                                                                return raw.toLowerCase().includes('rodrigo') ? '@frangatoys' : raw;
                                                            })()}
                                                        </span>
                                                        <span className="font-mono text-[10px] bg-zinc-900/80 border border-zinc-800/80 px-2 py-0.5 rounded text-zinc-400 shrink-0">
                                                            {new Date(sale.data_venda).toLocaleDateString('pt-BR')}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Financeiro */}
                                            <div className="pt-3.5 border-t border-zinc-800/60 flex justify-between items-end">
                                                <div className="flex flex-col">
                                                    <span className="font-mono font-bold text-zinc-100 text-lg tracking-tight">
                                                        R$ {canSeeValues ? sale.valor_venda_final.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '***'}
                                                    </span>
                                                    <span className={`w-fit text-[9px] font-mono font-semibold px-2 py-0.5 rounded uppercase tracking-wider mt-1 border ${
                                                        sale.link_pagamento 
                                                            ? 'bg-zinc-800/80 text-zinc-300 border-zinc-700/80' 
                                                            : 'bg-emerald-950/40 text-emerald-400 border-emerald-500/30'
                                                    }`}>
                                                        {sale.link_pagamento ? 'Cartão' : 'PIX'}
                                                    </span>
                                                </div>
                                                
                                                {(hasRole('admin') || hasRole('finance')) && (
                                                    <div className="text-right">
                                                        <div className="text-[10px] text-zinc-500 line-through font-mono" title="Custo Base - Material e Impressão">
                                                            R$ {(sale.custo_producao_snapshot || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                        </div>
                                                        <div className="text-emerald-400 font-mono font-bold text-sm tracking-tight" title="Lucro Líquido Real">
                                                            R$ {sale.lucro_real?.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Ações Hover */}
                                            <div className="absolute top-3 right-3 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity bg-zinc-950/90 p-1 rounded-xl backdrop-blur-md border border-zinc-800/80 shadow-xl">
                                                {sale.status === 'Concluída' && (
                                                    <button onClick={() => handleSendToKanban(sale.id)} className="p-1.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-zinc-100 transition-colors" title="Reativar no Kanban">
                                                        <RotateCcw size={14} />
                                                    </button>
                                                )}
                                                <Link href={`/api/admin/kanban/os/${sale.id}`} target="_blank" className="p-1.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-zinc-100 transition-colors" title="Gerar OS">
                                                    <Receipt size={14} />
                                                </Link>
                                                {hasRole('admin') && (
                                                    <>
                                                        <Link 
                                                            href={`/admin/sales/new?cliente_nome=${encodeURIComponent(sale.cliente_nome)}&cliente_contato=${encodeURIComponent(sale.cliente_contato || '')}&cliente_id=${encodeURIComponent(sale.cliente_id || '')}&vendedor=${encodeURIComponent(sale.vendedor || '')}&canal=${encodeURIComponent(sale.canal_venda || '')}&metodo_entrega=${encodeURIComponent(sale.metodo_entrega || '')}&data_venda=${encodeURIComponent(sale.data_venda ? sale.data_venda.split('T')[0] : '')}`}
                                                            className="p-1.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-zinc-100 transition-colors" 
                                                            title="Adicionar Novo Item (Duplicar dados do Cliente)"
                                                        >
                                                            <Plus size={14} />
                                                        </Link>
                                                        {sale.link_pagamento ? (
                                                            <button
                                                                onClick={() => {
                                                                    navigator.clipboard.writeText(sale.link_pagamento!);
                                                                    toast.success('Link Mercado Pago copiado!');
                                                                }}
                                                                className="p-1.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-zinc-100 transition-colors"
                                                                title="Copiar Link Mercado Pago (Cartão)"
                                                            >
                                                                <CreditCard size={14} />
                                                            </button>
                                                        ) : (
                                                            <button
                                                                onClick={() => {
                                                                    const pix = generatePixPayload(
                                                                        "contato@frangatoys.com.br",
                                                                        "Bianca Machado Mastrocollo",
                                                                        sale.valor_venda_final,
                                                                        sale.checkout_id || String(sale.id)
                                                                    );
                                                                    navigator.clipboard.writeText(pix);
                                                                    toast.success('Código PIX copiado!');
                                                                }}
                                                                className="p-1.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-emerald-400 transition-colors"
                                                                title="Copiar PIX Copia e Cola"
                                                            >
                                                                <QrCode size={14} />
                                                            </button>
                                                        )}
                                                        <button onClick={() => handleStartEdit(sale)} className="p-1.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-amber-400 transition-colors" title="Editar Venda">
                                                            <Edit3 size={14} />
                                                        </button>
                                                        <button onClick={() => handleDelete(sale.id)} className="p-1.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-rose-400 transition-colors" title="Excluir Venda">
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                            </div>
                        )}
                    </div>
                )}


                {/* ABA: DRE & FECHAMENTO */}
                {viewTab === 'dre' && (
                    <div className="space-y-6 animate-in fade-in duration-300">
                        <DreView />
                    </div>
                )}

                {/* ABA: ACERTOS & COMISSÕES */}
                {viewTab === 'comissoes' && (
                    <div className="space-y-6 animate-in fade-in duration-300">
                        {/* Barra de Filtros de Comissões & Métricas Rápidas */}
                        <div className="bg-zinc-900/40 backdrop-blur-xl border border-zinc-800/60 rounded-2xl p-6 space-y-6 shadow-xl shadow-black/20">
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                <div>
                                    <h2 className="text-lg font-bold text-zinc-100 flex items-center gap-2.5">
                                        <DollarSign className="text-emerald-400" size={20} />
                                        Fechamento de Comissões e Repasses
                                    </h2>
                                    <p className="text-xs text-zinc-400 mt-1">
                                        Cálculo consolidado de comissões para vendedores e valores de pintura freelancer.
                                    </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 bg-zinc-950/80 p-1.5 rounded-xl border border-zinc-800/80">
                                    <div className="flex items-center gap-1.5 text-zinc-500 text-xs px-2 font-bold">
                                        <Filter size={13} /> Filtros:
                                    </div>

                                    {vendedores.length > 0 && (
                                        <select
                                            value={comissaoVendedorId}
                                            onChange={(e) => setComissaoVendedorId(e.target.value)}
                                            className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold rounded-lg px-3 py-1.5 outline-none focus:border-zinc-600 cursor-pointer transition-colors"
                                        >
                                            <option value="all">Todos os Vendedores</option>
                                            {vendedores.map(v => (
                                                <option key={v.email} value={v.email}>{v.nome || v.email}</option>
                                            ))}
                                        </select>
                                    )}

                                    <select
                                        value={comissaoMonth}
                                        onChange={(e) => {
                                            setComissaoMonth(e.target.value);
                                            fetchSales({ tab: 'comissoes', month: e.target.value, year: comissaoYear });
                                        }}
                                        className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold rounded-lg px-3 py-1.5 outline-none focus:border-zinc-600 cursor-pointer transition-colors"
                                    >
                                        {months.map(m => (
                                            <option key={m.value} value={m.value}>{m.label}</option>
                                        ))}
                                    </select>

                                    <select
                                        value={comissaoYear}
                                        onChange={(e) => {
                                            setComissaoYear(e.target.value);
                                            fetchSales({ tab: 'comissoes', month: comissaoMonth, year: e.target.value });
                                        }}
                                        className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold rounded-lg px-3 py-1.5 outline-none focus:border-zinc-600 cursor-pointer transition-colors"
                                    >
                                        <option value="2024">2024</option>
                                        <option value="2025">2025</option>
                                        <option value="2026">2026</option>
                                        <option value="2027">2027</option>
                                    </select>
                                </div>
                            </div>

                            {/* Cards de Resumo */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                                <div className="p-5 bg-zinc-950/60 border border-zinc-800/60 rounded-xl">
                                    <span className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider block mb-1">
                                        Total a Pagar no Período
                                    </span>
                                    <span className="text-2xl font-mono font-bold text-emerald-400">
                                        R$ {totalComissoesGeral.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                    </span>
                                </div>
                                <div className="p-5 bg-zinc-950/60 border border-zinc-800/60 rounded-xl">
                                    <span className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider block mb-1">
                                        Profissionais com Repasse
                                    </span>
                                    <span className="text-2xl font-mono font-bold text-zinc-100">
                                        {Object.keys(commissionsBySeller).length}
                                    </span>
                                </div>
                                <div className="p-5 bg-zinc-950/60 border border-zinc-800/60 rounded-xl">
                                    <span className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider block mb-1">
                                        Vendas Comissionadas
                                    </span>
                                    <span className="text-2xl font-mono font-bold text-zinc-100">
                                        {totalVendasComissionadas}
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Lista de Vendedores e Pintores */}
                        {loading ? (
                            <div className="p-20 flex justify-center"><Loader2 className="animate-spin text-emerald-500 w-10 h-10" /></div>
                        ) : Object.keys(commissionsBySeller).length === 0 ? (
                            <div className="text-center py-20 bg-zinc-950/60 border border-zinc-800/80 rounded-3xl space-y-3">
                                <Calendar size={48} className="mx-auto text-zinc-700" />
                                <p className="text-zinc-500 font-bold uppercase tracking-widest text-xs">
                                    Nenhuma comissão ou repasse registrado em {months.find(m => m.value === comissaoMonth)?.label} de {comissaoYear}.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {Object.entries(commissionsBySeller).map(([emailKey, data]: any) => {
                                    const isExpanded = expandedSeller === emailKey;
                                    const totalSeller = data.totalComissao + data.totalPintura;

                                    return (
                                        <div key={emailKey} className="bg-zinc-900/40 backdrop-blur-xl border border-zinc-800/60 rounded-2xl overflow-hidden shadow-xl shadow-black/20 transition-all">
                                            {/* Header do Vendedor */}
                                            <div
                                                onClick={() => setExpandedSeller(isExpanded ? null : emailKey)}
                                                className="p-5 cursor-pointer hover:bg-zinc-900/40 transition-colors flex flex-col md:flex-row justify-between items-start md:items-center gap-4"
                                            >
                                                <div className="flex items-center gap-3.5">
                                                    <div className="w-11 h-11 rounded-xl bg-zinc-800/80 text-zinc-200 flex items-center justify-center font-bold text-base border border-zinc-700/60">
                                                        {data.nome.charAt(0).toUpperCase()}
                                                    </div>
                                                    <div>
                                                        <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                                                            {data.nome}
                                                        </h3>
                                                        <p className="text-xs text-zinc-500 font-medium">
                                                            {data.totalVendas} {data.totalVendas === 1 ? 'venda' : 'vendas'} registradas no mês
                                                        </p>
                                                    </div>
                                                </div>

                                                <div className="flex flex-wrap items-center gap-6 self-stretch md:self-auto justify-between md:justify-end">
                                                    <div className="text-right">
                                                        <p className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider">Comissão Venda</p>
                                                        <p className="text-sm font-mono font-bold text-emerald-400">
                                                            R$ {data.totalComissao.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                        </p>
                                                    </div>

                                                    {data.totalPintura > 0 && (
                                                        <div className="text-right border-l border-zinc-800/80 pl-6">
                                                            <p className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider">Pintura Freelancer</p>
                                                            <p className="text-sm font-mono font-bold text-fuchsia-400">
                                                                R$ {data.totalPintura.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                            </p>
                                                        </div>
                                                    )}

                                                    <div className="text-right border-l border-zinc-800/80 pl-6">
                                                        <p className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider">Total a Pagar</p>
                                                        <p className="text-lg font-mono font-bold text-zinc-100">
                                                            R$ {totalSeller.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                        </p>
                                                    </div>

                                                    <div className="flex items-center gap-2 pl-2 border-l border-zinc-800/80">
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleSendWhatsAppComissao(data);
                                                            }}
                                                            className="p-2 bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-400 border border-emerald-500/30 rounded-xl transition-all cursor-pointer"
                                                            title="Enviar Extrato no WhatsApp"
                                                        >
                                                            <MessageCircle size={16} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setExpandedSeller(isExpanded ? null : emailKey);
                                                            }}
                                                            className="p-2 text-zinc-500 hover:text-white transition-colors cursor-pointer"
                                                        >
                                                            {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Tabela de Vendas do Vendedor (Accordion) */}
                                            {isExpanded && (
                                                <div className="border-t border-zinc-800/60 bg-zinc-950/40 p-5 animate-in slide-in-from-top-2 duration-200">
                                                    <div className="overflow-x-auto">
                                                        <table className="w-full text-left text-xs whitespace-nowrap">
                                                            <thead className="bg-zinc-950/60 text-[10px] uppercase font-bold tracking-widest text-zinc-400 border-b border-zinc-800/60">
                                                                <tr>
                                                                    <th className="py-3 px-4">Data</th>
                                                                    <th className="py-3 px-4">Cliente</th>
                                                                    <th className="py-3 px-4">Produto</th>
                                                                    <th className="py-3 px-4">Status</th>
                                                                    <th className="py-3 px-4 text-center">Tipo</th>
                                                                    <th className="py-3 px-4 text-right">Valor Venda</th>
                                                                    <th className="py-3 px-4 text-right">Repasse / Ganho</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody className="divide-y divide-zinc-800/40">
                                                                {data.vendas.map((v: any) => (
                                                                    <tr key={v.id} className="hover:bg-zinc-800/20 transition-colors">
                                                                        <td className="py-3 px-4 font-mono text-zinc-400">
                                                                            {new Date(v.data).toLocaleDateString('pt-BR')}
                                                                        </td>
                                                                        <td className="py-3 px-4 font-medium text-zinc-100">
                                                                            {v.cliente}
                                                                        </td>
                                                                        <td className="py-3 px-4 text-zinc-300 font-medium">
                                                                            {v.produto}
                                                                        </td>
                                                                        <td className="py-3 px-4">
                                                                            <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold tracking-wide uppercase ${
                                                                                v.status === 'Concluída' || v.status === 'Pago'
                                                                                    ? 'bg-emerald-950/40 text-emerald-400 border border-emerald-500/30'
                                                                                    : 'bg-amber-950/40 text-amber-400 border border-amber-500/30'
                                                                            }`}>
                                                                                {v.status || 'Pendente'}
                                                                            </span>
                                                                        </td>
                                                                        <td className="py-3 px-4 text-center">
                                                                            <span className={`text-[10px] font-mono font-semibold uppercase px-2 py-0.5 rounded ${
                                                                                v.tipo === 'venda'
                                                                                    ? 'bg-emerald-950/40 text-emerald-400 border border-emerald-500/30'
                                                                                    : 'bg-fuchsia-950/40 text-fuchsia-400 border border-fuchsia-500/30'
                                                                            }`}>
                                                                                {v.tipo}
                                                                            </span>
                                                                        </td>
                                                                        <td className="py-3 px-4 text-right font-mono text-zinc-400">
                                                                            R$ {v.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                                        </td>
                                                                        <td className={`py-3 px-4 text-right font-mono font-bold ${
                                                                            v.tipo === 'venda' ? 'text-emerald-400' : 'text-fuchsia-400'
                                                                        }`}>
                                                                            R$ {v.ganho.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                                        </td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* ABA 3: INTELIGÊNCIA & PORTFÓLIO (KPIS) - DECISÃO EXECUTIVA (MANTER VS DESCARTAR) */}
                {viewTab === 'kpis' && (
                    <div className="space-y-6 animate-in fade-in duration-300">
                        {/* Resumo por Período */}
                        <div className="bg-zinc-900/40 backdrop-blur-xl border border-zinc-800/60 rounded-2xl p-6 space-y-6 shadow-xl shadow-black/20 relative overflow-hidden">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/60 pb-5 relative z-10">
                                <div>
                                    <h2 className="text-lg font-bold text-zinc-100 flex items-center gap-2.5">
                                        <BarChart3 className="text-orange-500" size={20} />
                                        Desempenho de Vendas
                                    </h2>
                                    <p className="text-xs text-zinc-400 mt-0.5">
                                        Resultados consolidados por período e segmento.
                                    </p>
                                </div>

                                {/* Controles do Filtro de Tempo (Visão Mensal ou Visão do Ano) */}
                                <div className="flex flex-wrap items-center gap-2 bg-zinc-950/80 border border-zinc-800/90 p-1.5 rounded-xl shrink-0">
                                    <div className="inline-flex items-center bg-zinc-900 p-1 rounded-lg border border-zinc-800">
                                        <button
                                            onClick={() => {
                                                setKpiTimeMode('mensal');
                                                fetchKpis('mensal', kpiSelectedMonth, kpiSelectedYear);
                                            }}
                                            className={`px-3 py-1.5 rounded-md text-xs font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5 ${
                                                kpiTimeMode === 'mensal'
                                                    ? 'bg-zinc-800 text-zinc-100 border border-zinc-700/80 shadow-xs'
                                                    : 'text-zinc-400 hover:text-zinc-200'
                                            }`}
                                        >
                                            <Calendar size={13} />
                                            Mensal
                                        </button>
                                        <button
                                            onClick={() => {
                                                setKpiTimeMode('anual');
                                                fetchKpis('anual', undefined, kpiSelectedYear);
                                            }}
                                            className={`px-3 py-1.5 rounded-md text-xs font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5 ${
                                                kpiTimeMode === 'anual'
                                                    ? 'bg-zinc-800 text-zinc-100 border border-zinc-700/80 shadow-xs'
                                                    : 'text-zinc-400 hover:text-zinc-200'
                                            }`}
                                        >
                                            <Clock size={13} />
                                            Do Ano
                                        </button>
                                    </div>

                                    {kpiTimeMode === 'mensal' && (
                                        <select
                                            value={kpiSelectedMonth}
                                            onChange={(e) => {
                                                setKpiSelectedMonth(e.target.value);
                                                fetchKpis('mensal', e.target.value, kpiSelectedYear);
                                            }}
                                            className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold rounded-lg px-3 py-1.5 outline-none focus:border-zinc-600 cursor-pointer transition-colors"
                                        >
                                            {months.map(m => (
                                                <option key={m.value} value={m.value}>{m.label}</option>
                                            ))}
                                        </select>
                                    )}

                                    <select
                                        value={kpiSelectedYear}
                                        onChange={(e) => {
                                            setKpiSelectedYear(e.target.value);
                                            fetchKpis(kpiTimeMode, kpiSelectedMonth, e.target.value);
                                        }}
                                        className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold rounded-lg px-3 py-1.5 outline-none focus:border-zinc-600 cursor-pointer transition-colors"
                                    >
                                        <option value="2024">2024</option>
                                        <option value="2025">2025</option>
                                        <option value="2026">2026</option>
                                        <option value="2027">2027</option>
                                    </select>

                                    <button
                                        onClick={() => fetchKpis()}
                                        disabled={loadingKpis}
                                        className="p-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-800 rounded-lg transition-all cursor-pointer disabled:opacity-50"
                                        title="Atualizar Indicadores"
                                    >
                                        <RotateCw size={13} className={loadingKpis ? 'animate-spin text-orange-500' : ''} />
                                    </button>
                                </div>
                            </div>

                            {/* KPI Cards Superiores */}
                            {loadingKpis ? (
                                <div className="p-16 flex justify-center items-center gap-3 text-zinc-500 text-xs font-bold uppercase tracking-widest">
                                    <Loader2 className="animate-spin text-orange-500 w-8 h-8" />
                                    Atualizando indicadores...
                                </div>
                            ) : kpiData?.summary && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 relative z-10">
                                    {/* Card 1: Faturamento */}
                                    <div className="p-5 bg-zinc-950/60 border border-zinc-800/60 rounded-xl relative overflow-hidden group hover:border-zinc-700/80 transition-all shadow-sm">
                                        <span className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider block mb-1">
                                            Faturamento ({kpiData.summary.periodLabel || 'Período'})
                                        </span>
                                        <div className="text-2xl font-mono font-bold text-zinc-100">
                                            R$ {(kpiData.summary.totalFaturamento || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                        </div>
                                        <div className="text-[11px] text-zinc-400 mt-1.5 flex items-center gap-1.5 font-medium">
                                            <span>Lucro:</span>
                                            <span className="text-emerald-400 font-mono font-bold">
                                                R$ {(kpiData.summary.totalLucro || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                            </span>
                                            <span className="text-zinc-500 font-normal">
                                                ({kpiData.summary.margemMediaPct.toFixed(1)}%)
                                            </span>
                                        </div>
                                    </div>

                                    {/* Card 2: Volume & Ticket */}
                                    <div className="p-5 bg-zinc-950/60 border border-zinc-800/60 rounded-xl relative overflow-hidden group hover:border-zinc-700/80 transition-all shadow-sm">
                                        <span className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider block mb-1">
                                            Peças Vendidas & Ticket Médio
                                        </span>
                                        <div className="text-2xl font-mono font-bold text-zinc-100">
                                            {kpiData.summary.totalUnidades || 0} {kpiData.summary.totalUnidades === 1 ? 'peça' : 'peças'}
                                        </div>
                                        <div className="text-[11px] text-zinc-400 mt-1.5 flex items-center gap-1.5 font-medium">
                                            <span>Ticket Médio:</span>
                                            <span className="text-zinc-200 font-mono font-bold">
                                                R$ {(kpiData.summary.ticketMedio || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Card 3: Top Drivers */}
                                    <div className="p-5 bg-zinc-950/60 border border-zinc-800/60 rounded-xl relative overflow-hidden group hover:border-zinc-700/80 transition-all shadow-sm">
                                        <span className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider block mb-1 flex items-center gap-1.5">
                                            <Award size={12} className="text-orange-400" /> Série Líder
                                        </span>
                                        <div className="text-base font-bold text-zinc-100 truncate" title={kpiData.summary.topSerie?.nome}>
                                            {kpiData.summary.topSerie?.nome || 'Sem vendas'}
                                        </div>
                                        <div className="text-[11px] text-zinc-400 font-medium mt-1 truncate">
                                            {kpiData.summary.topStudio?.nome ? `Estúdio: ${kpiData.summary.topStudio.nome}` : ''}
                                        </div>
                                    </div>

                                    {/* Card 4: Matriz de Estúdios */}
                                    <div className="p-5 bg-zinc-950/60 border border-zinc-800/60 rounded-xl relative overflow-hidden group hover:border-zinc-700/80 transition-all shadow-sm">
                                        <span className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider block mb-1 flex items-center gap-1.5">
                                            <Building2 size={12} className="text-zinc-400" /> Estúdios Parceiros
                                        </span>
                                        <div className="flex items-center gap-3 mt-1">
                                            <div className="flex items-center gap-1.5">
                                                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                                                <span className="text-xs font-bold text-zinc-200">
                                                    {kpiData.summary.contadores?.studios?.manter || 0} Ativos
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <span className="w-2 h-2 rounded-full bg-amber-400" />
                                                <span className="text-xs font-bold text-zinc-300">
                                                    {kpiData.summary.contadores?.studios?.observar || 0} Atenção
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <span className="w-2 h-2 rounded-full bg-rose-400" />
                                                <span className="text-xs font-bold text-rose-400">
                                                    {kpiData.summary.contadores?.studios?.descartar || 0} Sem Vendas
                                                </span>
                                            </div>
                                        </div>
                                        <div className="text-[10px] text-zinc-500 font-medium mt-2">
                                            {kpiData.summary.contadores?.studios?.descartar || 0} com assinatura e sem vendas no período
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Barra de Sub-abas (Segmentos) + Filtros + Busca */}
                        <div className="bg-zinc-900/40 backdrop-blur-xl border border-zinc-800/60 rounded-2xl p-5 space-y-4 shadow-xl shadow-black/20">
                            {/* Seletor de Segmento */}
                            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/60 pb-4">
                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        onClick={() => setKpiSegment('series')}
                                        className={`px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer ${
                                            kpiSegment === 'series'
                                                ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                                : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-200 border border-zinc-800/80'
                                        }`}
                                    >
                                        <Layers size={13} className={kpiSegment === 'series' ? 'text-zinc-950' : 'text-zinc-500'} />
                                        Séries ({kpiData?.series?.length || 0})
                                    </button>
                                    <button
                                        onClick={() => setKpiSegment('studios')}
                                        className={`px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer ${
                                            kpiSegment === 'studios'
                                                ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                                : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-200 border border-zinc-800/80'
                                        }`}
                                    >
                                        <Building2 size={13} className={kpiSegment === 'studios' ? 'text-zinc-950' : 'text-zinc-500'} />
                                        Estúdios ({kpiData?.studios?.length || 0})
                                    </button>
                                    <button
                                        onClick={() => setKpiSegment('categorias')}
                                        className={`px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer ${
                                            kpiSegment === 'categorias'
                                                ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                                : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-200 border border-zinc-800/80'
                                        }`}
                                    >
                                        <Package size={13} className={kpiSegment === 'categorias' ? 'text-zinc-950' : 'text-zinc-500'} />
                                        Categorias ({kpiData?.categorias?.length || 0})
                                    </button>
                                    <button
                                        onClick={() => setKpiSegment('figuras')}
                                        className={`px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer ${
                                            kpiSegment === 'figuras'
                                                ? 'bg-orange-500 text-zinc-950 font-black shadow-sm shadow-orange-500/20'
                                                : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-200 border border-zinc-800/80'
                                        }`}
                                    >
                                        <Trophy size={13} className={kpiSegment === 'figuras' ? 'text-zinc-950' : 'text-zinc-500'} />
                                        Figuras Vendidas ({kpiData?.figurasVendidas?.length || 0})
                                    </button>
                                </div>

                                {/* Ordenação */}
                                <div className="flex items-center gap-2 text-xs">
                                    <span className="text-zinc-500 font-bold uppercase tracking-wider text-[10px]">Ordenar por:</span>
                                    <select
                                        value={kpiSort}
                                        onChange={(e: any) => setKpiSort(e.target.value)}
                                        className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold rounded-lg px-3 py-1.5 outline-none focus:border-zinc-600 cursor-pointer transition-colors"
                                    >
                                        <option value="faturamento">Maior Faturamento (R$)</option>
                                        <option value="vendas">Mais Peças Vendidas</option>
                                        {kpiSegment !== 'figuras' && (
                                            <>
                                                <option value="share">Maior Participação (%)</option>
                                                <option value="modelos">Mais Modelos no Acervo</option>
                                            </>
                                        )}
                                    </select>
                                </div>
                            </div>

                            {/* Linha de Busca & Filtros de Status */}
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                                {/* Busca */}
                                <div className="relative flex-1 max-w-md">
                                    <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                                    <input
                                        type="text"
                                        placeholder="Buscar por nome, estúdio ou categoria..."
                                        value={kpiSearch}
                                        onChange={(e) => setKpiSearch(e.target.value)}
                                        className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-4 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-amber-500/50"
                                    />
                                    {kpiSearch && (
                                        <button
                                            onClick={() => setKpiSearch('')}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
                                        >
                                            <X size={13} />
                                        </button>
                                    )}
                                </div>

                                {/* Filtro por Status */}
                                {kpiSegment === 'studios' && (
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-zinc-500 text-[10px] font-black uppercase tracking-wider mr-1">
                                            Status:
                                        </span>
                                        <button
                                            onClick={() => setKpiFilterStatus('todos')}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                                kpiFilterStatus === 'todos'
                                                    ? 'bg-zinc-200 text-black'
                                                    : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                                            }`}
                                        >
                                            Todos
                                        </button>
                                        <button
                                            onClick={() => setKpiFilterStatus('manter')}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                                kpiFilterStatus === 'manter'
                                                    ? 'bg-emerald-500 text-black font-black shadow-sm shadow-emerald-500/20'
                                                    : 'bg-zinc-900 text-emerald-400/80 hover:text-emerald-400 border border-zinc-800'
                                            }`}
                                        >
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                            Ativos / Sem Custo
                                        </button>
                                        <button
                                            onClick={() => setKpiFilterStatus('observar')}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                                kpiFilterStatus === 'observar'
                                                    ? 'bg-amber-500 text-black font-black shadow-sm shadow-amber-500/20'
                                                    : 'bg-zinc-900 text-amber-400/80 hover:text-amber-400 border border-zinc-800'
                                            }`}
                                        >
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                                            Em Observação
                                        </button>
                                        <button
                                            onClick={() => setKpiFilterStatus('descartar')}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                                kpiFilterStatus === 'descartar'
                                                    ? 'bg-rose-500 text-white font-black shadow-sm shadow-rose-500/20'
                                                    : 'bg-zinc-900 text-rose-400/80 hover:text-rose-400 border border-zinc-800'
                                            }`}
                                        >
                                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                                            Sem Vendas
                                        </button>
                                    </div>
                                )}
                                {kpiSegment === 'series' && (
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-zinc-500 text-[10px] font-black uppercase tracking-wider mr-1">
                                            Status:
                                        </span>
                                        <button
                                            onClick={() => setKpiFilterStatus('todos')}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                                kpiFilterStatus === 'todos'
                                                    ? 'bg-zinc-200 text-black'
                                                    : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                                            }`}
                                        >
                                            Todas
                                        </button>
                                        <button
                                            onClick={() => setKpiFilterStatus('manter')}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                                kpiFilterStatus === 'manter'
                                                    ? 'bg-emerald-500 text-black font-black shadow-sm shadow-emerald-500/20'
                                                    : 'bg-zinc-900 text-emerald-400/80 hover:text-emerald-400 border border-zinc-800'
                                            }`}
                                        >
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                            Top Sellers
                                        </button>
                                        <button
                                            onClick={() => setKpiFilterStatus('observar')}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                                kpiFilterStatus === 'observar'
                                                    ? 'bg-amber-500 text-black font-black shadow-sm shadow-amber-500/20'
                                                    : 'bg-zinc-900 text-amber-400/80 hover:text-amber-400 border border-zinc-800'
                                            }`}
                                        >
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                                            Em Observação
                                        </button>
                                    </div>
                                )}
                                {kpiSegment === 'categorias' && (
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-zinc-500 text-[10px] font-black uppercase tracking-wider mr-1">
                                            Status:
                                        </span>
                                        <button
                                            onClick={() => setKpiFilterStatus('todos')}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                                kpiFilterStatus === 'todos'
                                                    ? 'bg-zinc-200 text-black'
                                                    : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                                            }`}
                                        >
                                            Todas
                                        </button>
                                        <button
                                            onClick={() => setKpiFilterStatus('manter')}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                                kpiFilterStatus === 'manter'
                                                    ? 'bg-emerald-500 text-black font-black shadow-sm shadow-emerald-500/20'
                                                    : 'bg-zinc-900 text-emerald-400/80 hover:text-emerald-400 border border-zinc-800'
                                            }`}
                                        >
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                            Destaques
                                        </button>
                                        <button
                                            onClick={() => setKpiFilterStatus('observar')}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                                kpiFilterStatus === 'observar'
                                                    ? 'bg-amber-500 text-black font-black shadow-sm shadow-amber-500/20'
                                                    : 'bg-zinc-900 text-amber-400/80 hover:text-amber-400 border border-zinc-800'
                                            }`}
                                        >
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                                            Outras
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Listagem de Dados */}
                        {loadingKpis ? (
                            <div className="p-24 flex justify-center">
                                <Loader2 className="animate-spin text-amber-400 w-12 h-12" />
                            </div>
                        ) : filteredKpiItems.length === 0 ? (
                            <div className="text-center py-20 bg-zinc-950/60 border border-zinc-800/80 rounded-3xl space-y-3">
                                <BarChart3 size={48} className="mx-auto text-zinc-700" />
                                <p className="text-zinc-500 font-bold uppercase tracking-widest text-xs">
                                    Nenhum registro encontrado para este filtro ou busca.
                                </p>
                            </div>
                        ) : (kpiSegment === 'series' || kpiSegment === 'studios' || kpiSegment === 'categorias') ? (
                            /* Tabela Principal para Séries, Estúdios e Categorias */
                            <div className="bg-zinc-900/40 backdrop-blur-xl border border-zinc-800/60 rounded-2xl overflow-hidden shadow-xl shadow-black/20">
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left text-xs whitespace-nowrap">
                                        <thead className="bg-zinc-950/80 text-[10px] uppercase font-bold tracking-widest text-zinc-400 border-b border-zinc-800/60">
                                            <tr>
                                                <th className="py-3.5 px-6">Segmento / Nome</th>
                                                <th className="py-3.5 px-4 text-center">Modelos no Acervo</th>
                                                <th className="py-3.5 px-4 text-center">Vendas (Qtd)</th>
                                                <th className="py-3.5 px-4 text-right">Faturamento Total</th>
                                                <th className="py-3.5 px-4 text-right">Lucro</th>
                                                <th className="py-3.5 px-4 text-center">Share (%)</th>
                                                <th className="py-3.5 px-6 text-center">Status</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-zinc-800/60">
                                            {filteredKpiItems.map((item: any) => {
                                                const isManter = item.statusDecisao === 'manter';
                                                const isObservar = item.statusDecisao === 'observar';
                                                const isDescartar = item.statusDecisao === 'descartar';

                                                return (
                                                    <tr key={item.id} className="hover:bg-zinc-900/40 transition-colors">
                                                        {/* Nome e Badges */}
                                                        <td className="py-4 px-6">
                                                            <div className="space-y-1">
                                                                <div className="font-black text-sm text-white flex items-center gap-2">
                                                                    {item.nome}
                                                                    {item.extra?.categoriaNome && (
                                                                        <span className="text-[10px] bg-zinc-800/80 text-zinc-400 px-2 py-0.5 rounded-full font-bold">
                                                                            {item.extra.categoriaNome}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {item.extra?.custoMensal > 0 && (
                                                                    <div className="text-[10px] text-amber-400 font-bold">
                                                                        Custo Assinatura: R$ {item.extra.custoMensal.toFixed(2)}/mês
                                                                    </div>
                                                                )}
                                                                <div className="text-[10px] text-zinc-500">
                                                                    {item.totalViews} visualizações acumuladas
                                                                </div>
                                                            </div>
                                                        </td>

                                                        {/* Modelos no Acervo */}
                                                        <td className="py-4 px-4 text-center font-bold text-zinc-300">
                                                            {item.totalModelos} peças
                                                        </td>

                                                        {/* Vendas (Qtd) */}
                                                        <td className="py-4 px-4 text-center">
                                                            <span className={`font-black text-sm ${item.unidadesVendidas > 0 ? 'text-cyan-400' : 'text-zinc-600'}`}>
                                                                {item.unidadesVendidas} un.
                                                            </span>
                                                            {item.taxaGiro > 0 && (
                                                                <div className="text-[9px] text-zinc-500 font-bold">
                                                                    Giro: {(item.taxaGiro * 100).toFixed(0)}%
                                                                </div>
                                                            )}
                                                        </td>

                                                        {/* Faturamento */}
                                                        <td className="py-4 px-4 text-right">
                                                            <div className={`font-black text-sm ${item.faturamentoTotal > 0 ? 'text-amber-400' : 'text-zinc-600'}`}>
                                                                R$ {(item.faturamentoTotal || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                            </div>
                                                            {item.ticketMedio > 0 && (
                                                                <div className="text-[9px] text-zinc-500">
                                                                    Ticket: R$ {item.ticketMedio.toFixed(0)}
                                                                </div>
                                                            )}
                                                        </td>

                                                        {/* Lucro Real */}
                                                        <td className="py-4 px-4 text-right">
                                                            <div className={`font-black text-sm ${item.lucroTotal > 0 ? 'text-emerald-400' : 'text-zinc-600'}`}>
                                                                R$ {(item.lucroTotal || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                            </div>
                                                        </td>

                                                        {/* Share da Loja */}
                                                        <td className="py-4 px-4 text-center">
                                                            <div className="w-24 mx-auto space-y-1">
                                                                <div className="text-[11px] font-black text-zinc-300">
                                                                    {(item.shareReceita || 0).toFixed(1)}%
                                                                </div>
                                                                <div className="w-full bg-zinc-800 h-1.5 rounded-full overflow-hidden">
                                                                    <div 
                                                                        className={`h-full rounded-full ${isManter ? 'bg-emerald-400' : isObservar ? 'bg-amber-400' : 'bg-rose-500'}`}
                                                                        style={{ width: `${Math.min(item.shareReceita || 0, 100)}%` }}
                                                                    />
                                                                </div>
                                                            </div>
                                                        </td>

                                                        {/* Decisão Executiva */}
                                                        <td className="py-4 px-6 text-center">
                                                            <div className="space-y-1.5 max-w-xs mx-auto">
                                                                <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider ${
                                                                    isManter 
                                                                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                                                                        : isObservar
                                                                        ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                                                                        : isDescartar
                                                                        ? 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                                                                        : 'bg-zinc-850 text-zinc-400 border border-zinc-700/60'
                                                                }`}>
                                                                    <span className={`w-1.5 h-1.5 rounded-full ${
                                                                        isManter ? 'bg-emerald-400 animate-pulse' : isObservar ? 'bg-amber-400' : isDescartar ? 'bg-rose-400' : 'bg-zinc-500'
                                                                    }`} />
                                                                    {item.statusLabel}
                                                                </span>
                                                                <div className="text-[10px] text-zinc-400 leading-tight">
                                                                    {item.motivo}
                                                                </div>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        ) : (
                            /* Grid para Figuras que Venderam */
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {filteredKpiItems.map((fig: any) => (
                                    <div 
                                        key={fig.id} 
                                        className="bg-zinc-950/70 border border-zinc-800/80 rounded-2xl p-4 flex gap-4 items-start group hover:border-emerald-500/40 transition-all shadow-lg"
                                    >
                                        {fig.imagem_url ? (
                                            <img 
                                                src={fig.imagem_url} 
                                                alt={fig.nome} 
                                                className="w-20 h-24 object-cover rounded-xl border border-zinc-800 shrink-0 bg-zinc-900" 
                                            />
                                        ) : (
                                            <div className="w-20 h-24 rounded-xl border border-zinc-800 bg-zinc-900 flex items-center justify-center shrink-0 text-zinc-600">
                                                <Package size={24} />
                                            </div>
                                        )}

                                        <div className="space-y-1.5 flex-1 min-w-0">
                                            <div className="font-black text-sm text-white truncate" title={fig.nome}>
                                                {fig.nome}
                                            </div>
                                            <div className="text-[10px] text-zinc-400 flex flex-wrap gap-1 font-bold">
                                                <span className="bg-zinc-900 px-2 py-0.5 rounded border border-zinc-800 truncate max-w-[120px]">
                                                    {fig.serieNome}
                                                </span>
                                                <span className="bg-zinc-900 px-2 py-0.5 rounded border border-zinc-800 truncate max-w-[120px]">
                                                    {fig.studioNome}
                                                </span>
                                            </div>

                                            <div className="pt-2 border-t border-zinc-800/60 flex items-center justify-between text-xs">
                                                <div>
                                                    <span className="text-[9px] uppercase font-black text-zinc-500 block">Vendas:</span>
                                                    <span className="font-black text-cyan-400">
                                                        {fig.unidadesVendidas} un.
                                                    </span>
                                                </div>
                                                <div className="text-right">
                                                    <span className="text-[9px] uppercase font-black text-zinc-500 block">Faturamento:</span>
                                                    <span className="font-black text-amber-400">
                                                        R$ {(fig.faturamentoTotal || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                    </span>
                                                </div>
                                            </div>

                                            {fig.lucroTotal > 0 && (
                                                <div className="text-[11px] font-bold text-emerald-400">
                                                    Lucro Real: R$ {fig.lucroTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                </div>
                                            )}

                                            <div className="text-[10px] text-zinc-500 flex items-center gap-1">
                                                <Eye size={11} /> {fig.views || 0} visualizações acumuladas
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Slide-over Modal de Edição */}
            {editingSale && (
                <div className="fixed inset-0 z-50 flex justify-end">
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setEditingSale(null)}></div>
                    <div className="relative w-full max-w-md bg-zinc-950 border-l border-zinc-800 h-full p-8 overflow-y-auto shadow-2xl animate-in slide-in-from-right duration-300">
                        <div className="flex justify-between items-center mb-6 pb-4 border-b border-zinc-800/60">
                            <h2 className="text-lg font-bold flex items-center gap-2.5 text-zinc-100">
                                <Edit3 size={18} className="text-orange-500" />
                                Edição de Venda #{editingSale.id}
                            </h2>
                            <button onClick={() => setEditingSale(null)} className="text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 p-2 rounded-xl transition-colors">
                                <X size={16} />
                            </button>
                        </div>

                        <form onSubmit={handleUpdate} className="space-y-6">
                            <div className="space-y-4">
                                <div className="grid grid-cols-2 gap-4">
                                    <div className="col-span-1 relative">
                                        <label className="text-[10px] uppercase font-black text-zinc-500 tracking-widest ml-1">Cliente {editingSale.cliente_id && <span className="text-emerald-500">● CRM</span>}</label>
                                        <input
                                            type="text"
                                            autoComplete="off"
                                            value={editingSale.cliente_nome || ''}
                                            onChange={e => setEditingSale({ ...editingSale, cliente_nome: e.target.value, cliente_id: undefined })}
                                            className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 text-sm focus:border-cyan-500/50 outline-none transition-all font-bold text-zinc-200"
                                            placeholder="Nome do Cliente"
                                            required
                                        />

                                        {/* Suggestions Dropdown */}
                                        {customerSuggestions.length > 0 && (
                                            <div className="absolute left-0 mt-2 w-[320px] bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl z-50 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200 divide-y divide-zinc-900">
                                                {customerSuggestions.map((c) => (
                                                    <button
                                                        key={c.id}
                                                        type="button"
                                                        onClick={() => {
                                                            setEditingSale({ 
                                                                ...editingSale, 
                                                                cliente_nome: c.nome, 
                                                                cliente_contato: c.telefone,
                                                                cliente_id: c.id 
                                                            });
                                                            setCustomerSuggestions([]);
                                                            toast.success('Cliente vinculado via CRM');
                                                        }}
                                                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-zinc-900 transition-all text-left group"
                                                    >
                                                        <div className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-[10px] font-bold text-zinc-500 group-hover:text-cyan-400">
                                                            {c.nome[0].toUpperCase()}
                                                        </div>
                                                        <div className="flex flex-col flex-1 truncate">
                                                            <span className="text-xs font-bold text-zinc-200 group-hover:text-white">{c.nome}</span>
                                                            <span className="text-[10px] text-zinc-500 font-mono">{c.telefone}</span>
                                                        </div>
                                                        <ArrowRight size={12} className="text-zinc-700 group-hover:text-cyan-500" />
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    <div className="col-span-1">
                                        <label className="text-[10px] uppercase font-black text-zinc-500 tracking-widest ml-1">Telefone / Whats</label>
                                        <input
                                            type="text"
                                            value={editingSale.cliente_contato || ''}
                                            onChange={e => setEditingSale({ ...editingSale, cliente_contato: e.target.value })}
                                            className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 text-sm focus:border-cyan-500/50 outline-none transition-all font-bold text-zinc-200"
                                            placeholder="(11) 99999-9999"
                                        />
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] uppercase font-black text-zinc-500 tracking-widest ml-1">Vendedor</label>
                                    <select
                                        value={editingSale.vendedor || ''}
                                        onChange={e => setEditingSale({ ...editingSale, vendedor: e.target.value })}
                                        className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 text-sm focus:border-cyan-500/50 outline-none transition-all font-black text-zinc-200 appearance-none cursor-pointer"
                                    >
                                        <option value="">Loja Direta</option>
                                        {vendedores.map(v => (
                                            <option key={v.email} value={v.email} className="bg-zinc-900">{v.nome || v.email}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="space-y-2 relative">
                                    <label className="text-[10px] uppercase font-black text-zinc-500 tracking-widest ml-1">Figura / Peça: <span className="text-cyan-400 font-bold">{editingSale.figuras?.nome || 'Desconhecida'}</span></label>
                                    <input
                                        type="text"
                                        value={figureSearch}
                                        onChange={e => setFigureSearch(e.target.value)}
                                        placeholder="Trocar figura do pedido..."
                                        className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 text-sm focus:border-cyan-500/50 outline-none transition-all font-bold text-zinc-200"
                                    />
                                    {figureSearch && (
                                        <div className="absolute left-0 right-0 mt-1 bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl z-50 max-h-48 overflow-y-auto divide-y divide-zinc-900">
                                            {catalogItems
                                                .filter(item => item.Figura.toLowerCase().includes(figureSearch.toLowerCase()))
                                                .slice(0, 5)
                                                .map(item => (
                                                    <button
                                                        key={item.id}
                                                        type="button"
                                                        onClick={() => {
                                                            setEditingSale({
                                                                ...editingSale,
                                                                figura_id: item.id,
                                                                figuras: { ...editingSale.figuras, nome: item.Figura }
                                                            });
                                                            setFigureSearch('');
                                                            toast.success(`Peça alterada para: ${item.Figura}`);
                                                        }}
                                                        className="w-full text-left px-4 py-3 hover:bg-zinc-900 text-xs font-bold text-zinc-300 block"
                                                    >
                                                        {item.Figura} ({item.studio})
                                                    </button>
                                                ))
                                            }
                                        </div>
                                    )}
                                </div>
                                {/* Material de Impressão (Resina vs PLA) */}
                                <div className="space-y-2 p-4 bg-zinc-900/70 border border-zinc-800/80 rounded-2xl">
                                    <div className="flex items-center justify-between">
                                        <label className="text-[10px] uppercase font-black text-zinc-400 tracking-widest">
                                            Material de Impressão
                                        </label>
                                        <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded tracking-wider ${
                                            editingSale.material === 'PLA'
                                                ? 'bg-teal-500/15 text-teal-400 border border-teal-500/30'
                                                : 'bg-zinc-800 text-zinc-300 border border-zinc-700'
                                        }`}>
                                            {editingSale.material === 'PLA' ? 'PLA (Sem Resina)' : 'Resina'}
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        {(['Resina', 'PLA'] as const).map((mat) => {
                                            const active = (editingSale.material || 'Resina') === mat;
                                            return (
                                                <button
                                                    key={mat}
                                                    type="button"
                                                    onClick={() => setEditingSale({
                                                        ...editingSale,
                                                        material: mat,
                                                        resina_kg_snapshot: undefined,
                                                        custo_producao_snapshot: editCostManuallyEdited
                                                            ? editingSale.custo_producao_snapshot
                                                            : (mat === 'PLA' ? 0 : undefined)
                                                    })}
                                                    className={`p-3 rounded-xl border font-black text-xs transition-all cursor-pointer ${
                                                        active
                                                            ? (mat === 'PLA'
                                                                ? 'bg-teal-500/15 border-teal-500/50 text-teal-300'
                                                                : 'bg-zinc-800 border-cyan-500/50 text-cyan-400')
                                                            : 'bg-zinc-950/60 border-zinc-800/80 text-zinc-500 hover:border-zinc-700 hover:text-zinc-300'
                                                    }`}
                                                >
                                                    {mat}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    {editingSale.material === 'PLA' && (
                                        <p className="text-[10px] text-teal-400/90 font-medium leading-relaxed">
                                            Não desconta do estoque de resina; se já passou pela impressão, a resina será estornada automaticamente.
                                        </p>
                                    )}
                                </div>
                                {/* Seletor de Forma de Pagamento */}
                                <div className="space-y-3 p-4 bg-zinc-900/70 border border-zinc-800/80 rounded-2xl">
                                    <div className="flex items-center justify-between">
                                        <label className="text-[10px] uppercase font-black text-zinc-400 tracking-widest flex items-center gap-2">
                                            Forma de Pagamento
                                        </label>
                                        <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded tracking-wider ${editPaymentMethod === 'credit' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'}`}>
                                            {editPaymentMethod === 'credit' ? `Taxa Cartão: ${(((Number(settings?.taxa_cartao || 1.15)) - 1) * 100).toFixed(0)}%` : 'À Vista / Sem Taxa'}
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <button
                                            type="button"
                                            onClick={() => handleSwitchPaymentMethod('pix')}
                                            className={`p-3.5 rounded-xl border font-black text-xs flex items-center justify-center gap-2.5 transition-all ${
                                                editPaymentMethod === 'pix'
                                                    ? 'bg-emerald-500/10 border-emerald-500/50 text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.15)]'
                                                    : 'bg-zinc-950/60 border-zinc-800/80 text-zinc-500 hover:border-zinc-700 hover:text-zinc-300'
                                            }`}
                                        >
                                            <QrCode size={16} />
                                            PIX
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => handleSwitchPaymentMethod('credit')}
                                            className={`p-3.5 rounded-xl border font-black text-xs flex items-center justify-center gap-2.5 transition-all ${
                                                editPaymentMethod === 'credit'
                                                    ? 'bg-blue-500/10 border-blue-500/50 text-blue-400 shadow-[0_0_15px_rgba(59,130,246,0.15)]'
                                                    : 'bg-zinc-950/60 border-zinc-800/80 text-zinc-500 hover:border-zinc-700 hover:text-zinc-300'
                                            }`}
                                        >
                                            <CreditCard size={16} />
                                            CRÉDITO (MP)
                                        </button>
                                    </div>

                                    {/* Seletor Crédito - Informações de Link */}
                                    {editPaymentMethod === 'credit' && (
                                        <div className="space-y-2 pt-2 border-t border-zinc-800/60 animate-in fade-in duration-200">
                                            <div className="flex items-center justify-between">
                                                <span className="text-[10px] font-black uppercase text-blue-400/80 tracking-widest">
                                                    Link Mercado Pago
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => handleGenerateMpLink()}
                                                    disabled={isGeneratingLink}
                                                    className="text-[10px] font-black uppercase flex items-center gap-1.5 text-blue-400 hover:text-blue-300 transition-colors disabled:opacity-50"
                                                >
                                                    <RotateCw size={11} className={isGeneratingLink ? 'animate-spin' : ''} />
                                                    {editingSale.link_pagamento ? 'Regerar Novo Link' : 'Gerar Link'}
                                                </button>
                                            </div>

                                            {editingSale.link_pagamento ? (
                                                <div className="flex gap-2 items-center">
                                                    <input
                                                        readOnly
                                                        value={editingSale.link_pagamento}
                                                        className="w-full bg-zinc-950 border border-blue-500/30 rounded-xl px-3 py-2 text-xs text-blue-400 font-mono outline-none truncate"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            navigator.clipboard.writeText(editingSale.link_pagamento!);
                                                            toast.success('Link do Mercado Pago copiado!');
                                                        }}
                                                        className="p-2.5 bg-blue-600 hover:bg-blue-500 text-black rounded-xl transition-all shrink-0 active:scale-95"
                                                        title="Copiar Link"
                                                    >
                                                        <Copy size={16} />
                                                    </button>
                                                    <a
                                                        href={editingSale.link_pagamento}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="p-2.5 bg-zinc-950 border border-zinc-800 hover:border-blue-500/50 text-blue-400 rounded-xl transition-all shrink-0 active:scale-95"
                                                        title="Abrir Link"
                                                    >
                                                        <ExternalLink size={16} />
                                                    </a>
                                                </div>
                                            ) : (
                                                <div className="flex items-center justify-between p-2.5 bg-zinc-950/80 border border-dashed border-blue-500/30 rounded-xl text-xs">
                                                    <span className="text-zinc-500 text-[11px]">Nenhum link ativo gerado ainda.</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleGenerateMpLink()}
                                                        disabled={isGeneratingLink}
                                                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-black font-black text-[10px] uppercase rounded-lg transition-all flex items-center gap-1.5 disabled:opacity-50"
                                                    >
                                                        {isGeneratingLink ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                                                        Gerar Link Agora
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Seletor PIX - Informações de PIX Copia e Cola */}
                                    {editPaymentMethod === 'pix' && (
                                        <div className="space-y-2 pt-2 border-t border-zinc-800/60 animate-in fade-in duration-200">
                                            <span className="text-[10px] font-black uppercase text-emerald-400/80 tracking-widest block">
                                                PIX Copia e Cola (Atualizado)
                                            </span>
                                            {(() => {
                                                const pix = generatePixPayload(
                                                    "contato@frangatoys.com.br",
                                                    "Bianca Machado Mastrocollo",
                                                    editingSale.valor_venda_final,
                                                    editingSale.checkout_id || String(editingSale.id)
                                                );
                                                return (
                                                    <div className="flex gap-2 items-center">
                                                        <input
                                                            readOnly
                                                            value={pix}
                                                            className="w-full bg-zinc-950 border border-emerald-500/30 rounded-xl px-3 py-2 text-xs text-emerald-400 font-mono outline-none truncate"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                navigator.clipboard.writeText(pix);
                                                                toast.success('Código PIX copiado!');
                                                            }}
                                                            className="p-2.5 bg-emerald-600 hover:bg-emerald-500 text-black rounded-xl transition-all shrink-0 active:scale-95"
                                                            title="Copiar PIX"
                                                        >
                                                            <Copy size={16} />
                                                        </button>
                                                    </div>
                                                );
                                            })()}
                                            {editingSale.link_pagamento && (
                                                <p className="text-[10px] text-amber-500/80 font-medium">
                                                    ⚠️ Ao salvar como PIX, o link anterior do Mercado Pago será desvinculado.
                                                </p>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-3">
                                    <div className="grid grid-cols-3 gap-3">
                                        <div className="col-span-1">
                                            <label className="text-[10px] uppercase font-black text-zinc-500 tracking-widest ml-1">Quantidade</label>
                                            <input
                                                type="number"
                                                value={editingSale.quantidade}
                                                onChange={e => setEditingSale({ ...editingSale, quantidade: Math.max(1, Number(e.target.value)) })}
                                                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 text-sm focus:border-cyan-500/50 outline-none transition-all font-bold text-zinc-200"
                                                required
                                            />
                                        </div>
                                        <div className="col-span-1">
                                            <label className="text-[10px] uppercase font-black text-amber-400/90 tracking-widest ml-1">Custo Prod. (R$)</label>
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                value={editingSale.custo_producao_snapshot ?? 0}
                                                onChange={e => {
                                                    setEditCostManuallyEdited(true);
                                                    setEditingSale({ ...editingSale, custo_producao_snapshot: Math.max(0, Number(e.target.value) || 0) });
                                                }}
                                                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 text-sm focus:border-amber-500/50 outline-none transition-all font-bold text-amber-400"
                                            />
                                        </div>
                                        <div className="col-span-1">
                                            <label className="text-[10px] uppercase font-black text-zinc-500 tracking-widest ml-1">Valor Final (R$)</label>
                                            <input
                                                type="number"
                                                step="0.01"
                                                value={editingSale.valor_venda_final}
                                                onChange={e => setEditingSale({ ...editingSale, valor_venda_final: Number(e.target.value) })}
                                                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 text-sm focus:border-cyan-500/50 outline-none transition-all font-bold text-zinc-200"
                                                required
                                            />
                                        </div>
                                    </div>
                                    {(() => {
                                        const estProfit = (Number(editingSale.valor_venda_final) || 0) - (Number(editingSale.custo_producao_snapshot) || 0) - (Number(editingSale.valor_pago_pintor) || 0) - (Number(editingSale.comissao_vendedor) || 0);
                                        return (
                                            <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-zinc-900/60 border border-zinc-800/80 text-xs">
                                                <span className="text-[10px] font-black uppercase tracking-widest text-zinc-400">Lucro Estimado</span>
                                                <span className={`font-mono font-bold ${estProfit >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                                    R$ {estProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                            </div>
                                        );
                                    })()}
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] uppercase font-black text-zinc-500 tracking-widest ml-1">Status Logístico</label>
                                    <div className="relative">
                                        <select
                                            value={editingSale.status || 'Aguardando Pagamento'}
                                            onChange={e => setEditingSale({ ...editingSale, status: e.target.value })}
                                            className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 text-sm focus:border-cyan-500/50 outline-none transition-all font-black text-zinc-200 appearance-none cursor-pointer"
                                        >
                                            <option value="Aguardando Pagamento">Aguardando Pagamento (PDV)</option>
                                            <option value="Fila de Impressão">Fila de Impressão</option>
                                            <option value="Imprimindo">Imprimindo</option>
                                            <option value="Lavagem e Cura">Cura e Limpeza</option>
                                            <option value="Pintura Secagem">Pintura</option>
                                            <option value="Pronto p/ Entrega">Pronto p/ Entrega</option>
                                            <option value="Concluída">Pedido Concluído</option>
                                            <option value="Cancelada">Pedido Cancelado</option>
                                        </select>
                                        <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-zinc-500">
                                            <ChevronDown size={14} />
                                        </div>
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] uppercase font-black text-zinc-500 tracking-widest ml-1">Canal</label>
                                    <input
                                        type="text"
                                        value={editingSale.canal_venda || ''}
                                        onChange={e => setEditingSale({ ...editingSale, canal_venda: e.target.value })}
                                        className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 text-sm focus:border-cyan-500/50 outline-none transition-all font-bold text-zinc-200"
                                        placeholder="Ex: WhatsApp, Instagram"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] uppercase font-black text-zinc-500 tracking-widest ml-1">Método de Entrega</label>
                                    <div className="relative">
                                        <select
                                            value={editingSale.metodo_entrega || 'retirada'}
                                            onChange={e => setEditingSale({ ...editingSale, metodo_entrega: e.target.value })}
                                            className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 text-sm focus:border-cyan-500/50 outline-none transition-all font-black text-zinc-200 appearance-none cursor-pointer"
                                        >
                                            <option value="retirada">Retirada no Ateliê</option>
                                            <option value="envio">Envio (Correios/Transportadora)</option>
                                        </select>
                                        <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-zinc-500">
                                            <ChevronDown size={14} />
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-zinc-900 border border-zinc-800 rounded-2xl">
                                <div className="flex items-center gap-3 cursor-pointer" onClick={() => setEditingSale({ ...editingSale, pintura_freelancer: !editingSale.pintura_freelancer })}>
                                    <div className={`w-5 h-5 rounded flex items-center justify-center border transition-all ${editingSale.pintura_freelancer ? 'bg-cyan-500 border-cyan-500 text-black' : 'bg-zinc-950 border-zinc-700'}`}>
                                        {editingSale.pintura_freelancer && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>}
                                    </div>
                                    <label className="text-sm font-black text-zinc-200 cursor-pointer pointer-events-none">
                                        Pintura Terc.
                                    </label>
                                </div>
                                {editingSale.pintura_freelancer && (
                                    <div className="space-y-2">
                                        <select
                                            value={editingSale.pintor_nome || ''}
                                            onChange={e => {
                                                const val = e.target.value;
                                                const isRodrigo = isRodrigoPintor(val);
                                                setEditingSale({ 
                                                    ...editingSale, 
                                                    pintor_nome: val,
                                                    pintura_freelancer: !isRodrigo && val !== ''
                                                });
                                            }}
                                            className="w-full bg-zinc-950 border border-cyan-500/30 rounded-xl px-3 py-2 text-sm outline-none font-black appearance-none cursor-pointer text-cyan-200"
                                        >
                                            <option value="">Pintor Interno (Sem atribuição)</option>
                                            <option value="Rodrigo Sposito" className="text-purple-400 font-bold">
                                                Rodrigo Sposito
                                            </option>
                                            {vendedores.filter(v => (v.roles && v.roles.includes('painter')) && !isRodrigoPintor(v.nome || v.email)).map(v => (
                                                <option key={v.email} value={v.nome || v.email}>{v.nome || v.email} (-R$ 50/h)</option>
                                            ))}
                                        </select>
                                    </div>
                                )}
                            </div>

                            <div className="space-y-2">
                                <label className="text-[10px] uppercase font-black text-zinc-500 tracking-widest ml-1">Observações Internas</label>
                                <textarea
                                    value={editingSale.observacao || ''}
                                    onChange={e => setEditingSale({ ...editingSale, observacao: e.target.value })}
                                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 text-sm focus:border-cyan-500/50 outline-none transition-all font-medium min-h-[100px] resize-none text-zinc-200"
                                />
                            </div>

                            <div className="pt-4 flex">
                                <button
                                    type="submit"
                                    disabled={isUpdating}
                                    className="w-full bg-orange-500 hover:bg-orange-400 text-zinc-950 font-bold py-3.5 rounded-xl flex items-center justify-center gap-2 transition-all shadow-md shadow-orange-500/20 active:scale-[0.98] disabled:opacity-50 uppercase tracking-wider text-xs"
                                >
                                    {isUpdating ? <Loader2 size={16} className="animate-spin text-zinc-950" /> : <Save size={16} />}
                                    SALVAR ALTERAÇÕES
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal de Conclusão / Compartilhamento de Pagamento */}
            {postEditResult && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
                    <div className="relative w-full max-w-md bg-zinc-950 border border-zinc-800 p-6 md:p-8 rounded-3xl text-center space-y-5 shadow-2xl">
                        <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto border ${postEditResult.type === 'credit' ? 'bg-blue-500/10 text-blue-400 border-blue-500/30' : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'}`}>
                            <CheckCircle2 size={36} />
                        </div>

                        <div>
                            <h3 className="text-xl font-black text-white">Venda #{postEditResult.id} Atualizada!</h3>
                            <p className="text-zinc-500 text-xs mt-1">Forma de pagamento atualizada para <strong className={postEditResult.type === 'credit' ? 'text-blue-400' : 'text-emerald-400'}>{postEditResult.type === 'credit' ? 'Crédito (Mercado Pago)' : 'PIX'}</strong>.</p>
                            <div className="mt-2 text-2xl font-black text-white">
                                R$ {postEditResult.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            </div>
                        </div>

                        {postEditResult.type === 'credit' && postEditResult.link && (
                            <div className="bg-black/60 border border-blue-500/30 p-4 rounded-2xl text-left space-y-2">
                                <label className="text-[10px] font-black text-blue-400 tracking-widest uppercase">Link Mercado Pago</label>
                                <div className="flex gap-2">
                                    <input
                                        readOnly
                                        value={postEditResult.link}
                                        className="w-full bg-zinc-950 border border-blue-500/20 rounded-xl px-3 py-2.5 text-xs text-blue-400 font-mono outline-none"
                                    />
                                    <button
                                        onClick={() => {
                                            navigator.clipboard.writeText(postEditResult.link!);
                                            toast.success('Link copiado!');
                                        }}
                                        className="bg-blue-600 hover:bg-blue-500 p-2.5 rounded-xl text-black transition-colors shrink-0 active:scale-95"
                                        title="Copiar Link"
                                    >
                                        <Copy size={18} />
                                    </button>
                                </div>
                            </div>
                        )}

                        {postEditResult.type === 'pix' && postEditResult.pixCode && (
                            <div className="bg-black/60 border border-emerald-500/30 p-4 rounded-2xl text-left space-y-2">
                                <label className="text-[10px] font-black text-emerald-400 tracking-widest uppercase">PIX Copia e Cola</label>
                                <div className="flex gap-2">
                                    <input
                                        readOnly
                                        value={postEditResult.pixCode}
                                        className="w-full bg-zinc-950 border border-emerald-500/20 rounded-xl px-3 py-2.5 text-xs text-emerald-400 font-mono outline-none"
                                    />
                                    <button
                                        onClick={() => {
                                            navigator.clipboard.writeText(postEditResult.pixCode!);
                                            toast.success('PIX copiado!');
                                        }}
                                        className="bg-emerald-600 hover:bg-emerald-500 p-2.5 rounded-xl text-black transition-colors shrink-0 active:scale-95"
                                        title="Copiar PIX"
                                    >
                                        <Copy size={18} />
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="pt-2 flex flex-col gap-2.5">
                            <button
                                onClick={() => {
                                    const cleanPhone = (postEditResult.clientPhone || '').replace(/\D/g, '');
                                    if (!cleanPhone || cleanPhone.length < 10) {
                                        toast.error('Telefone do cliente não cadastrado ou inválido');
                                        return;
                                    }
                                    const firstName = postEditResult.clientName ? postEditResult.clientName.trim().split(' ')[0] : 'Cliente';
                                    let msg = `Olá ${firstName}, tudo bem? Aqui é da Franga Toys! 🐥\n\n`;
                                    if (postEditResult.type === 'credit' && postEditResult.link) {
                                        msg += `Segue o link atualizado para pagamento via Cartão de Crédito:\n${postEditResult.link}\n\n`;
                                    } else if (postEditResult.type === 'pix' && postEditResult.pixCode) {
                                        msg += `Segue a chave PIX atualizada para pagamento:\n${postEditResult.pixCode}\n\n`;
                                    }
                                    msg += `Valor Total: R$ ${postEditResult.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}\n\n`;
                                    msg += `Acompanhe seu pedido pelo painel:\n${window.location.origin}/rastreio/${postEditResult.tokenOrId}`;

                                    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
                                    const baseUrl = isMobile ? 'https://api.whatsapp.com/send' : 'https://web.whatsapp.com/send';
                                    window.open(`${baseUrl}?phone=55${cleanPhone}&text=${encodeURIComponent(msg)}`, '_blank');
                                }}
                                className="w-full bg-emerald-600 hover:bg-emerald-500 text-black font-black py-3.5 rounded-2xl flex items-center justify-center gap-2 transition-all shadow-sm uppercase tracking-widest text-xs active:scale-95"
                            >
                                <MessageCircle size={18} />
                                Enviar WhatsApp para Cliente
                            </button>

                            <button
                                onClick={() => setPostEditResult(null)}
                                className="w-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-bold py-3 rounded-2xl transition-all text-xs uppercase tracking-widest"
                            >
                                Concluir e Fechar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
