'use client';

import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
    Wallet,
    TrendingUp,
    DollarSign,
    Printer,
    RefreshCw,
    ChevronLeft,
    ChevronRight,
    Layers,
    Building2,
    CheckCircle2,
    Clock,
    Sparkles,
    ShoppingBag,
    FileText,
    ArrowUpRight,
    ArrowDownRight,
    Loader2,
    Plus,
    Trash2,
    Edit3,
    Repeat,
    X,
    MessageCircle,
    ArrowDownCircle,
    ArrowUpCircle,
    Info,
    Receipt,
    Users,
    Cpu,
    ShieldCheck,
    AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
    ComposedChart,
    Bar,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    Legend,
} from 'recharts';

const MESES = [
    { value: 1, label: 'Janeiro' },
    { value: 2, label: 'Fevereiro' },
    { value: 3, label: 'Março' },
    { value: 4, label: 'Abril' },
    { value: 5, label: 'Maio' },
    { value: 6, label: 'Junho' },
    { value: 7, label: 'Julho' },
    { value: 8, label: 'Agosto' },
    { value: 9, label: 'Setembro' },
    { value: 10, label: 'Outubro' },
    { value: 11, label: 'Novembro' },
    { value: 12, label: 'Dezembro' },
];

type TipoContabil =
    | 'despesa_operacional'
    | 'imposto'
    | 'compra_insumo'
    | 'capex'
    | 'depreciacao'
    | 'aporte_pessoal'
    | 'retirada_prolabore'
    | 'receita_extra';

interface CategoryPreset {
    categoria: string;
    tipo_contabil: TipoContabil;
    badge: string;
    helper: string;
}

const CATEGORY_PRESETS: CategoryPreset[] = [
    {
        categoria: 'Energia & Internet',
        tipo_contabil: 'despesa_operacional',
        badge: 'DRE + Caixa',
        helper: 'Entra como Despesa Operacional no DRE e como saída no Fluxo de Caixa.',
    },
    {
        categoria: 'Embalagens & Envio',
        tipo_contabil: 'despesa_operacional',
        badge: 'DRE + Caixa',
        helper: 'Caixas, plástico-bolha, etiquetas ou fretes extras entram no DRE e no Caixa.',
    },
    {
        categoria: 'Tintas, Verniz & Pós-processo',
        tipo_contabil: 'despesa_operacional',
        badge: 'DRE + Caixa',
        helper: 'Insumos de acabamento/álcool/luvas entram no DRE e no Caixa.',
    },
    {
        categoria: 'Peças & Manutenção',
        tipo_contabil: 'despesa_operacional',
        badge: 'DRE + Caixa',
        helper: 'FEP, NFEP, telas LCD, bicos e reparos entram no DRE e no Caixa.',
    },
    {
        categoria: 'Marketing & Anúncios',
        tipo_contabil: 'despesa_operacional',
        badge: 'DRE + Caixa',
        helper: 'Tráfego pago e promoções entram no DRE e no Caixa.',
    },
    {
        categoria: 'Software & Infra',
        tipo_contabil: 'despesa_operacional',
        badge: 'DRE + Caixa',
        helper: 'Ferramentas, hospedagem e assinaturas de software entram no DRE e no Caixa.',
    },
    {
        categoria: 'Estúdio / Licença Avulsa',
        tipo_contabil: 'despesa_operacional',
        badge: 'DRE + Caixa',
        helper: 'Compra avulsa de STL ou licença fora da mensalidade fixa.',
    },
    {
        categoria: 'Outras Despesas',
        tipo_contabil: 'despesa_operacional',
        badge: 'DRE + Caixa',
        helper: 'Despesa operacional geral que abate do lucro no DRE e sai do Caixa.',
    },
    {
        categoria: 'Impostos / DAS MEI',
        tipo_contabil: 'imposto',
        badge: 'DRE (Dedução) + Caixa',
        helper: 'Abate da Receita Bruta no DRE como dedução/imposto e sai do Caixa.',
    },
    {
        categoria: 'Compra de Resina (Estoque)',
        tipo_contabil: 'compra_insumo',
        badge: 'Só Caixa (Estoque)',
        helper: 'Entra apenas no Fluxo de Caixa. No DRE já vale o consumo por peça vendida (não conta 2x).',
    },
    {
        categoria: 'Compra de Filamento PLA (Estoque)',
        tipo_contabil: 'compra_insumo',
        badge: 'Só Caixa (Estoque)',
        helper: 'Entra apenas no Fluxo de Caixa. No DRE vale o custo por venda em PLA (não conta 2x).',
    },
    {
        categoria: 'CAPEX / Equipamentos',
        tipo_contabil: 'capex',
        badge: 'Só Caixa (CAPEX)',
        helper: 'Compra de impressora, wash & cure ou ativo. Sai do Caixa; no DRE entra via Depreciação.',
    },
    {
        categoria: 'Aporte Pessoal (Capital Próprio)',
        tipo_contabil: 'aporte_pessoal',
        badge: 'Só Caixa (+)',
        helper: 'Dinheiro próprio investido na empresa. Entra no Caixa sem inflar faturamento ou lucro do DRE.',
    },
    {
        categoria: 'Depreciação Manual',
        tipo_contabil: 'depreciacao',
        badge: 'Só DRE (Não-Caixa)',
        helper: 'Desgaste mensal lançado manualmente no DRE sem saída de dinheiro do Caixa.',
    },
    {
        categoria: 'Pró-labore / Retirada',
        tipo_contabil: 'retirada_prolabore',
        badge: 'Pós-Lucro + Caixa',
        helper: 'Aparece abaixo do Resultado Líquido no DRE (Lucro Retido) e como saída no Caixa.',
    },
    {
        categoria: 'Receita Extra',
        tipo_contabil: 'receita_extra',
        badge: 'DRE (+) + Caixa (+)',
        helper: 'Entradas não ligadas a figuras do catálogo (serviços, ajustes, estornos).',
    },
];

const TIPO_LABEL: Record<string, { label: string; impact: string; className: string }> = {
    despesa_operacional: {
        label: 'Operacional',
        impact: 'DRE + Caixa',
        className: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    },
    imposto: {
        label: 'Imposto',
        impact: 'DRE + Caixa',
        className: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
    },
    compra_insumo: {
        label: 'Estoque/Insumo',
        impact: 'Só Caixa',
        className: 'bg-teal-500/15 text-teal-400 border-teal-500/30',
    },
    capex: {
        label: 'CAPEX',
        impact: 'Só Caixa (CAPEX)',
        className: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
    },
    depreciacao: {
        label: 'Depreciação',
        impact: 'Só DRE (Não-Caixa)',
        className: 'bg-zinc-700/40 text-zinc-300 border-zinc-600/50',
    },
    aporte_pessoal: {
        label: 'Aporte Pessoal',
        impact: 'Só Caixa (+)',
        className: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
    },
    retirada_prolabore: {
        label: 'Pró-labore',
        impact: 'Pós-Lucro + Caixa',
        className: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
    },
    receita_extra: {
        label: 'Receita Extra',
        impact: 'DRE (+) + Caixa (+)',
        className: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    },
};

function FinanceiroContent() {
    const searchParams = useSearchParams();
    const initialTab = searchParams.get('tab');
    const validTab =
        initialTab === 'despesas' || initialTab === 'caixa' || initialTab === 'detalhes' || initialTab === 'equipamentos'
            ? initialTab
            : 'dre';

    const now = new Date();
    const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);
    const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
    const [scope, setScope] = useState<'mensal' | 'anual'>('mensal');
    const [regime, setRegime] = useState<'competencia' | 'caixa'>('competencia');
    const [depMode, setDepMode] = useState<'uso' | 'linear' | 'off'>('uso');
    const [activeTab, setActiveTab] = useState<'dre' | 'despesas' | 'caixa' | 'equipamentos' | 'detalhes'>(validTab);

    const [loading, setLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [dreData, setDreData] = useState<any>(null);
    const [expensesData, setExpensesData] = useState<any>(null);
    const [equipmentData, setEquipmentData] = useState<any>(null);

    // Modal de Equipamento (CAPEX / Depreciação)
    const [equipModalOpen, setEquipModalOpen] = useState(false);
    const [eqNome, setEqNome] = useState('');
    const [eqCategoria, setEqCategoria] = useState('Impressora 3D Resina');
    const [eqValor, setEqValor] = useState('');
    const [eqResidual, setEqResidual] = useState('0');
    const [eqVidaUtil, setEqVidaUtil] = useState('36');
    const [eqDataAquisicao, setEqDataAquisicao] = useState(now.toISOString().split('T')[0]);
    const [eqObservacao, setEqObservacao] = useState('');
    const [eqRegistrarCapex, setEqRegistrarCapex] = useState(true);
    const [savingEquip, setSavingEquip] = useState(false);

    // Filtros da aba Despesas
    const [filterTipo, setFilterTipo] = useState<string>('all');
    const [filterStatus, setFilterStatus] = useState<string>('all');
    const [isCopyingRecurring, setIsCopyingRecurring] = useState(false);

    // Modal de Lançamento
    const [modalOpen, setModalOpen] = useState(false);
    const [editingEntry, setEditingEntry] = useState<any | null>(null);
    const [formDescricao, setFormDescricao] = useState('');
    const [formCategoria, setFormCategoria] = useState(CATEGORY_PRESETS[0].categoria);
    const [formTipoContabil, setFormTipoContabil] = useState<TipoContabil>(CATEGORY_PRESETS[0].tipo_contabil);
    const [formValor, setFormValor] = useState('');
    const [formDataCompetencia, setFormDataCompetencia] = useState(now.toISOString().split('T')[0]);
    const [formStatus, setFormStatus] = useState<'pago' | 'pendente'>('pago');
    const [formDataPagamento, setFormDataPagamento] = useState(now.toISOString().split('T')[0]);
    const [formRecorrente, setFormRecorrente] = useState(false);
    const [formFormaPagamento, setFormFormaPagamento] = useState('PIX');
    const [formObservacao, setFormObservacao] = useState('');
    const [savingEntry, setSavingEntry] = useState(false);

    const formatCurrency = (val: number | undefined | null) =>
        (Number(val) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

    const fetchAll = async () => {
        if (dreData !== null) setIsRefreshing(true);
        else setLoading(true);
        try {
            const [dreRes, expRes, eqRes] = await Promise.all([
                fetch(`/api/admin/financial/dre?year=${selectedYear}&month=${selectedMonth}&regime=${regime}&scope=${scope}&dep_mode=${depMode}`),
                fetch(`/api/admin/financial/expenses?year=${selectedYear}&month=${selectedMonth}&scope=${scope}`),
                fetch('/api/admin/financial/equipment'),
            ]);
            const [dreJson, expJson, eqJson] = await Promise.all([dreRes.json(), expRes.json(), eqRes.json()]);
            if (!dreRes.ok) throw new Error(dreJson.error || 'Erro ao carregar DRE');
            if (!expRes.ok) throw new Error(expJson.error || 'Erro ao carregar lançamentos');
            setDreData(dreJson);
            setExpensesData(expJson);
            if (eqRes.ok) setEquipmentData(eqJson);
        } catch (err: any) {
            console.error(err);
            toast.error(err.message || 'Erro ao carregar módulo financeiro');
        } finally {
            setLoading(false);
            setIsRefreshing(false);
        }
    };

    useEffect(() => {
        fetchAll();
    }, [selectedMonth, selectedYear, regime, scope, depMode]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (modalOpen && !savingEntry) setModalOpen(false);
                if (equipModalOpen && !savingEquip) setEquipModalOpen(false);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [modalOpen, savingEntry, equipModalOpen, savingEquip]);

    const handlePrevMonth = () => {
        if (selectedMonth === 1) {
            setSelectedMonth(12);
            setSelectedYear(prev => prev - 1);
        } else {
            setSelectedMonth(prev => prev - 1);
        }
    };

    const handleNextMonth = () => {
        if (selectedMonth === 12) {
            setSelectedMonth(1);
            setSelectedYear(prev => prev + 1);
        } else {
            setSelectedMonth(prev => prev + 1);
        }
    };

    const openCreateModal = () => {
        const pad2 = (n: number) => String(n).padStart(2, '0');
        const defaultDay =
            selectedYear === now.getFullYear() && selectedMonth === now.getMonth() + 1
                ? pad2(now.getDate())
                : '01';
        const defaultDate = `${selectedYear}-${pad2(selectedMonth)}-${defaultDay}`;
        setEditingEntry(null);
        setFormDescricao('');
        setFormCategoria(CATEGORY_PRESETS[0].categoria);
        setFormTipoContabil(CATEGORY_PRESETS[0].tipo_contabil);
        setFormValor('');
        setFormDataCompetencia(defaultDate);
        setFormStatus('pago');
        setFormDataPagamento(defaultDate);
        setFormRecorrente(false);
        setFormFormaPagamento('PIX');
        setFormObservacao('');
        setModalOpen(true);
    };

    const openEditModal = (entry: any) => {
        setEditingEntry(entry);
        setFormDescricao(entry.descricao || '');
        setFormCategoria(entry.categoria || CATEGORY_PRESETS[0].categoria);
        setFormTipoContabil(entry.tipo_contabil || 'despesa_operacional');
        setFormValor(String(entry.valor ?? ''));
        setFormDataCompetencia(entry.data_competencia || now.toISOString().split('T')[0]);
        setFormStatus(entry.status === 'pendente' ? 'pendente' : 'pago');
        setFormDataPagamento(entry.data_pagamento || entry.data_competencia || now.toISOString().split('T')[0]);
        setFormRecorrente(Boolean(entry.recorrente));
        setFormFormaPagamento(entry.forma_pagamento || 'PIX');
        setFormObservacao(entry.observacao || '');
        setModalOpen(true);
    };

    const handleCategoryChange = (catName: string) => {
        setFormCategoria(catName);
        const preset = CATEGORY_PRESETS.find(p => p.categoria === catName);
        if (preset) {
            setFormTipoContabil(preset.tipo_contabil);
        }
    };

    const handleSaveEntry = async (e: React.FormEvent) => {
        e.preventDefault();
        const valorNum = Number(String(formValor).replace(',', '.'));
        if (!formDescricao.trim() || !Number.isFinite(valorNum) || valorNum < 0) {
            toast.error('Informe uma descrição e um valor válido.');
            return;
        }
        setSavingEntry(true);
        try {
            const payload = {
                ...(editingEntry ? { id: editingEntry.id } : {}),
                descricao: formDescricao.trim(),
                categoria: formCategoria,
                tipo_contabil: formTipoContabil,
                valor: valorNum,
                data_competencia: formDataCompetencia,
                status: formStatus,
                data_pagamento: formStatus === 'pago' ? formDataPagamento : null,
                recorrente: formRecorrente,
                forma_pagamento: formFormaPagamento,
                observacao: formObservacao.trim() || null,
            };

            const res = await fetch('/api/admin/financial/expenses', {
                method: editingEntry ? 'PATCH' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Erro ao salvar lançamento');

            toast.success(editingEntry ? 'Lançamento atualizado!' : 'Lançamento registrado!');
            setModalOpen(false);
            await fetchAll();
        } catch (err: any) {
            toast.error(err.message || 'Erro ao salvar');
        } finally {
            setSavingEntry(false);
        }
    };

    const handleToggleStatus = async (entry: any) => {
        const nextStatus = entry.status === 'pago' ? 'pendente' : 'pago';
        try {
            const res = await fetch('/api/admin/financial/expenses', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: entry.id, status: nextStatus }),
            });
            if (!res.ok) throw new Error('Falha ao atualizar status');
            toast.success(nextStatus === 'pago' ? 'Marcado como Pago!' : 'Marcado como Pendente');
            await fetchAll();
        } catch {
            toast.error('Erro ao alterar status do lançamento');
        }
    };

    const handleDeleteEntry = async (entry: any) => {
        if (!confirm(`Excluir "${entry.descricao}" (${formatCurrency(entry.valor)})?`)) return;
        try {
            const res = await fetch(`/api/admin/financial/expenses?id=${encodeURIComponent(entry.id)}`, {
                method: 'DELETE',
            });
            if (!res.ok) throw new Error('Erro ao excluir');
            toast.success('Lançamento removido.');
            await fetchAll();
        } catch {
            toast.error('Erro ao remover lançamento');
        }
    };

    const handleCopyRecurring = async () => {
        setIsCopyingRecurring(true);
        try {
            const res = await fetch('/api/admin/financial/expenses', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'duplicate_recurring',
                    year: selectedYear,
                    month: selectedMonth,
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Erro ao copiar recorrentes');
            if (json.insertedCount > 0) {
                toast.success(`${json.insertedCount} lançamento(s) recorrente(s) copiado(s) como Pendente!`);
                await fetchAll();
            } else {
                toast.info(json.message || 'Nenhum lançamento recorrente pendente para copiar.');
            }
        } catch (err: any) {
            toast.error(err.message || 'Erro ao copiar recorrentes');
        } finally {
            setIsCopyingRecurring(false);
        }
    };

    const openCreateEquipModal = () => {
        setEqNome('');
        setEqCategoria('Impressora 3D Resina');
        setEqValor('');
        setEqResidual('0');
        setEqVidaUtil('36');
        setEqDataAquisicao(now.toISOString().split('T')[0]);
        setEqObservacao('');
        setEqRegistrarCapex(true);
        setEquipModalOpen(true);
    };

    const handleSaveEquipment = async (e: React.FormEvent) => {
        e.preventDefault();
        const valorNum = Number(String(eqValor).replace(',', '.'));
        if (!eqNome.trim() || !Number.isFinite(valorNum) || valorNum < 0) {
            toast.error('Informe o nome e o valor de aquisição.');
            return;
        }
        setSavingEquip(true);
        try {
            const res = await fetch('/api/admin/financial/equipment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    nome: eqNome.trim(),
                    categoria: eqCategoria,
                    valor_aquisicao: valorNum,
                    valor_residual: Number(String(eqResidual).replace(',', '.')) || 0,
                    vida_util_meses: parseInt(eqVidaUtil, 10) || 36,
                    data_aquisicao: eqDataAquisicao,
                    observacao: eqObservacao.trim() || null,
                    registrar_capex: eqRegistrarCapex,
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Erro ao cadastrar equipamento');
            toast.success(
                eqRegistrarCapex
                    ? 'Equipamento cadastrado e CAPEX lançado no Fluxo de Caixa!'
                    : 'Equipamento cadastrado com sucesso!'
            );
            setEquipModalOpen(false);
            await fetchAll();
        } catch (err: any) {
            toast.error(err.message || 'Erro ao salvar equipamento');
        } finally {
            setSavingEquip(false);
        }
    };

    const handleToggleEquipAtivo = async (eq: any) => {
        try {
            const res = await fetch('/api/admin/financial/equipment', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: eq.id, ativo: !eq.ativo }),
            });
            if (!res.ok) throw new Error('Falha ao atualizar equipamento');
            toast.success(!eq.ativo ? 'Equipamento reativado na depreciação!' : 'Depreciação pausada.');
            await fetchAll();
        } catch {
            toast.error('Erro ao alterar status do equipamento');
        }
    };

    const handleDeleteEquipment = async (eq: any) => {
        if (!confirm(`Excluir equipamento "${eq.nome}"?`)) return;
        try {
            const res = await fetch(`/api/admin/financial/equipment?id=${encodeURIComponent(eq.id)}`, {
                method: 'DELETE',
            });
            if (!res.ok) throw new Error('Erro ao excluir');
            toast.success('Equipamento removido.');
            await fetchAll();
        } catch {
            toast.error('Erro ao excluir equipamento');
        }
    };

    const handleWhatsAppCharge = (c: any) => {
        const phone = String(c.cliente_contato || '').replace(/\D/g, '');
        if (!phone || phone.length < 8) {
            toast.error('Telefone do cliente não encontrado.');
            return;
        }
        const primeiroNome = String(c.cliente_nome || 'Cliente').trim().split(' ')[0];
        const msg = `Olá ${primeiroNome}! Tudo bem? Passando para lembrar do saldo restante do seu pedido *${c.figura_nome}* na Franga Toys: *${formatCurrency(c.valor_pendente)}* (de ${formatCurrency(c.valor_total)}, já recebemos ${formatCurrency(c.valor_recebido)}).`;
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
        const baseUrl = isMobile ? 'https://api.whatsapp.com/send' : 'https://web.whatsapp.com/send';
        window.open(`${baseUrl}?phone=55${phone}&text=${encodeURIComponent(msg)}`, '_blank');
    };

    const mesAtualNome = MESES.find(m => m.value === selectedMonth)?.label || '';
    const periodoLabel = scope === 'anual' ? `Ano ${selectedYear}` : `${mesAtualNome} / ${selectedYear}`;
    const selectedPreset = CATEGORY_PRESETS.find(p => p.categoria === formCategoria);

    const lancamentosFiltrados = (expensesData?.lancamentos || []).filter((l: any) => {
        if (filterTipo !== 'all' && l.tipo_contabil !== filterTipo) return false;
        if (filterStatus !== 'all' && l.status !== filterStatus) return false;
        return true;
    });

    return (
        <div className="space-y-8 animate-in fade-in duration-300 pb-12 max-w-[1600px] mx-auto">
            {/* Header & Controles */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-6 border-b border-[var(--card-border)]">
                <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-2xl bg-orange-500/10 border border-orange-500/20 text-orange-500 flex items-center justify-center shrink-0">
                        <Wallet size={22} />
                    </div>
                    <div>
                        <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-[var(--foreground)]">
                            Módulo Financeiro & DRE
                        </h1>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                            DRE completo, despesas do ateliê, compras de insumo (só caixa), fluxo de caixa real e contas a receber.
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 print:hidden">
                    {/* Escopo Mensal / Anual */}
                    <div className="flex items-center bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-1 text-xs font-bold">
                        <button
                            type="button"
                            onClick={() => setScope('mensal')}
                            className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                                scope === 'mensal' ? 'bg-orange-500 text-white' : 'text-[var(--text-muted)] hover:text-white'
                            }`}
                        >
                            Mensal
                        </button>
                        <button
                            type="button"
                            onClick={() => setScope('anual')}
                            className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                                scope === 'anual' ? 'bg-orange-500 text-white' : 'text-[var(--text-muted)] hover:text-white'
                            }`}
                        >
                            Anual
                        </button>
                    </div>

                    {/* Navegador Mês / Ano */}
                    {scope === 'mensal' ? (
                        <div className="flex items-center bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-1">
                            <button
                                type="button"
                                onClick={handlePrevMonth}
                                className="p-2 hover:bg-[var(--input-bg)] rounded-xl text-[var(--text-muted)] hover:text-white transition-colors cursor-pointer"
                            >
                                <ChevronLeft size={16} />
                            </button>
                            <span className="px-3 font-black text-xs uppercase tracking-wider text-orange-500">
                                {mesAtualNome} / {selectedYear}
                            </span>
                            <button
                                type="button"
                                onClick={handleNextMonth}
                                className="p-2 hover:bg-[var(--input-bg)] rounded-xl text-[var(--text-muted)] hover:text-white transition-colors cursor-pointer"
                            >
                                <ChevronRight size={16} />
                            </button>
                        </div>
                    ) : (
                        <select
                            value={selectedYear}
                            onChange={e => setSelectedYear(Number(e.target.value))}
                            className="bg-[var(--card-bg)] border border-[var(--card-border)] text-xs font-black rounded-2xl px-4 py-2.5 outline-none focus:border-orange-500 text-orange-500 cursor-pointer"
                        >
                            {[2025, 2026, 2027].map(y => (
                                <option key={y} value={y}>{y}</option>
                            ))}
                        </select>
                    )}

                    {scope === 'mensal' && (
                        <select
                            value={selectedYear}
                            onChange={e => setSelectedYear(Number(e.target.value))}
                            className="bg-[var(--card-bg)] border border-[var(--card-border)] text-xs font-bold rounded-2xl px-3 py-2.5 outline-none focus:border-orange-500 text-[var(--foreground)] cursor-pointer"
                        >
                            {[2025, 2026, 2027].map(y => (
                                <option key={y} value={y}>{y}</option>
                            ))}
                        </select>
                    )}

                    {/* Regime Competência / Caixa */}
                    <div className="flex items-center bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-1 text-xs font-bold">
                        <button
                            type="button"
                            onClick={() => setRegime('competencia')}
                            className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                                regime === 'competencia' ? 'bg-zinc-800 text-white' : 'text-[var(--text-muted)] hover:text-white'
                            }`}
                            title="Regime de Competência: considera vendas e despesas lançadas no período"
                        >
                            Competência
                        </button>
                        <button
                            type="button"
                            onClick={() => setRegime('caixa')}
                            className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                                regime === 'caixa' ? 'bg-zinc-800 text-white' : 'text-[var(--text-muted)] hover:text-white'
                            }`}
                            title="Regime de Caixa: considera pagamentos recebidos (incluindo sinais) e despesas pagas"
                        >
                            Caixa
                        </button>
                    </div>

                    {/* Modo de Depreciação */}
                    <div
                        className="flex items-center bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-1 text-xs font-bold"
                        title="Como calcular a depreciação dos equipamentos no DRE"
                    >
                        <button
                            type="button"
                            onClick={() => setDepMode('uso')}
                            className={`px-2.5 py-1.5 rounded-xl transition-all cursor-pointer ${
                                depMode === 'uso' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' : 'text-[var(--text-muted)] hover:text-white'
                            }`}
                            title="Depreciação proporcional às horas de impressão, pintura e peças produzidas no período (máquina parada = R$ 0)"
                        >
                            Por Uso
                        </button>
                        <button
                            type="button"
                            onClick={() => setDepMode('linear')}
                            className={`px-2.5 py-1.5 rounded-xl transition-all cursor-pointer ${
                                depMode === 'linear' ? 'bg-zinc-800 text-white' : 'text-[var(--text-muted)] hover:text-white'
                            }`}
                            title="Depreciação contábil fixa mensal (valor / vida útil em meses)"
                        >
                            Linear
                        </button>
                        <button
                            type="button"
                            onClick={() => setDepMode('off')}
                            className={`px-2.5 py-1.5 rounded-xl transition-all cursor-pointer ${
                                depMode === 'off' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'text-[var(--text-muted)] hover:text-white'
                            }`}
                            title="Oculta depreciação contábil para visualizar apenas resultado operacional (EBITDA)"
                        >
                            Off
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={fetchAll}
                        className="p-2.5 bg-[var(--card-bg)] border border-[var(--card-border)] hover:bg-[var(--input-bg)] text-[var(--text-muted)] hover:text-white rounded-2xl transition-all cursor-pointer"
                        title="Atualizar"
                    >
                        <RefreshCw size={16} className={loading || isRefreshing ? 'animate-spin text-orange-500' : ''} />
                    </button>

                    <button
                        type="button"
                        onClick={() => window.print()}
                        className="p-2.5 bg-[var(--card-bg)] border border-[var(--card-border)] hover:border-orange-500/40 text-zinc-300 hover:text-white rounded-2xl transition-all cursor-pointer"
                        title="Imprimir DRE"
                    >
                        <Printer size={16} />
                    </button>

                    <button
                        type="button"
                        onClick={openCreateModal}
                        className="px-4 py-2.5 bg-orange-500 hover:bg-orange-400 text-zinc-950 rounded-2xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all shadow-md shadow-orange-500/20 cursor-pointer active:scale-95"
                    >
                        <Plus size={15} strokeWidth={2.5} />
                        Novo Lançamento
                    </button>
                </div>
            </div>

            {/* Abas do Módulo Financeiro */}
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--card-border)] pb-3 print:hidden">
                {[
                    { id: 'dre', label: 'DRE & Resultado', icon: FileText },
                    { id: 'despesas', label: `Despesas & Lançamentos (${expensesData?.lancamentos?.length || 0})`, icon: Receipt },
                    { id: 'caixa', label: `Fluxo de Caixa & Recebíveis (${dreData?.contas_receber?.length || 0})`, icon: Wallet },
                    { id: 'equipamentos', label: `Equipamentos (${equipmentData?.equipamentos?.length || 0})`, icon: Cpu },
                    { id: 'detalhes', label: `Pedidos & Estúdios (${dreData?.pedidos?.length || 0})`, icon: ShoppingBag },
                ].map((tab) => {
                    const active = activeTab === tab.id;
                    const Icon = tab.icon;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveTab(tab.id as any)}
                            className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all cursor-pointer ${
                                active
                                    ? 'bg-orange-500 text-zinc-950 shadow-md shadow-orange-500/20'
                                    : 'text-[var(--text-muted)] hover:text-white hover:bg-zinc-900/60'
                            }`}
                        >
                            <Icon size={14} />
                            {tab.label}
                        </button>
                    );
                })}
            </div>

            {loading && !dreData ? (
                <div className="min-h-[380px] flex flex-col items-center justify-center gap-3">
                    <Loader2 size={36} className="animate-spin text-orange-500" />
                    <p className="text-xs uppercase font-black tracking-widest text-zinc-500">
                        Consolidando Financeiro de {periodoLabel}...
                    </p>
                </div>
            ) : !dreData ? (
                <div className="bg-zinc-950 border border-zinc-800 rounded-3xl p-12 text-center text-zinc-500">
                    Nenhum dado encontrado.
                </div>
            ) : (
                <div className={`space-y-8 transition-opacity duration-200 ${isRefreshing ? 'opacity-60 pointer-events-none' : 'opacity-100'}`}>

                    {/* ========================================================= */}
                    {/* ABA 1: DRE & RESULTADO                                     */}
                    {/* ========================================================= */}
                    {activeTab === 'dre' && (
                        <>
                            {/* 4 Cards Executivos */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                                <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-3xl p-6 space-y-3 shadow-md">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-black uppercase tracking-widest text-[var(--text-muted)]">
                                            Faturamento Bruto
                                        </span>
                                        <div className="w-8 h-8 rounded-xl bg-orange-500/10 text-orange-500 flex items-center justify-center">
                                            <DollarSign size={16} />
                                        </div>
                                    </div>
                                    <div className="text-2xl sm:text-3xl font-black text-[var(--foreground)] tracking-tight">
                                        {formatCurrency(dreData.kpis?.faturamento_total)}
                                    </div>
                                    <div className="space-y-1 pt-1 border-t border-[var(--card-border)] text-[11px]">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[var(--text-muted)]">Recebido (Caixa/Sinais):</span>
                                            <strong className="text-emerald-400 font-bold">{formatCurrency(dreData.kpis?.faturamento_recebido)}</strong>
                                        </div>
                                        {dreData.kpis?.faturamento_pendente > 0 && (
                                            <div className="flex items-center justify-between">
                                                <span className="text-[var(--text-muted)]">A Receber:</span>
                                                <strong className="text-amber-400 font-bold">{formatCurrency(dreData.kpis?.faturamento_pendente)}</strong>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-3xl p-6 space-y-3 shadow-md">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-black uppercase tracking-widest text-[var(--text-muted)]">
                                            Custos Variáveis (CPV)
                                        </span>
                                        <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center">
                                            <Layers size={16} />
                                        </div>
                                    </div>
                                    <div className="text-2xl sm:text-3xl font-black text-amber-400 tracking-tight">
                                        {formatCurrency(dreData.kpis?.total_custos_producao)}
                                    </div>
                                    <div className="space-y-1 pt-1 border-t border-[var(--card-border)] text-[11px] text-[var(--text-muted)]">
                                        <div className="flex items-center justify-between">
                                            <span>Produção (Resina/PLA/Imp.):</span>
                                            <strong className="text-zinc-300">{formatCurrency(dreData.kpis?.total_custo_impressao_resina)}</strong>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span>Pintores & Comissões:</span>
                                            <strong className="text-zinc-300">{formatCurrency((dreData.kpis?.total_custo_pintores || 0) + (dreData.kpis?.total_comissoes_vendedores || 0))}</strong>
                                        </div>
                                    </div>
                                </div>

                                <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-3xl p-6 space-y-3 shadow-md">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-black uppercase tracking-widest text-[var(--text-muted)]">
                                            Despesas & Estúdios
                                        </span>
                                        <div className="w-8 h-8 rounded-xl bg-purple-500/10 text-purple-400 flex items-center justify-center">
                                            <Building2 size={16} />
                                        </div>
                                    </div>
                                    <div className="text-2xl sm:text-3xl font-black text-purple-400 tracking-tight">
                                        {formatCurrency(dreData.dre?.despesas_fixas?.total)}
                                    </div>
                                    <div className="space-y-1 pt-1 border-t border-[var(--card-border)] text-[11px] text-[var(--text-muted)]">
                                        <div className="flex items-center justify-between">
                                            <span>Estúdios ({dreData.dre?.despesas_fixas?.qtd_estudios || 0}):</span>
                                            <strong className="text-zinc-300">{formatCurrency(dreData.kpis?.total_assinaturas_estudios)}</strong>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span>Despesas + Depreciação:</span>
                                            <strong className="text-zinc-300">{formatCurrency((dreData.kpis?.total_despesas_operacionais || 0) + (dreData.kpis?.total_depreciacao || 0))}</strong>
                                        </div>
                                    </div>
                                </div>

                                <div className={`border rounded-3xl p-6 space-y-3 shadow-lg ${
                                    dreData.kpis?.lucro_liquido_real >= 0
                                        ? 'bg-gradient-to-br from-emerald-950/40 via-zinc-950 to-zinc-950 border-emerald-500/30'
                                        : 'bg-gradient-to-br from-red-950/40 via-zinc-950 to-zinc-950 border-red-500/30'
                                }`}>
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-black uppercase tracking-widest text-emerald-400">
                                            Lucro Líquido Real
                                        </span>
                                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-black">
                                            {dreData.kpis?.margem_liquida_pct}% margem
                                        </span>
                                    </div>
                                    <div className={`text-2xl sm:text-3xl font-black tracking-tight ${
                                        dreData.kpis?.lucro_liquido_real >= 0 ? 'text-emerald-400' : 'text-red-400'
                                    }`}>
                                        {formatCurrency(dreData.kpis?.lucro_liquido_real)}
                                    </div>
                                    <div className="space-y-1 pt-1 border-t border-zinc-800 text-[11px]">
                                        {dreData.kpis?.total_retiradas_prolabore > 0 ? (
                                            <div className="flex items-center justify-between text-zinc-400">
                                                <span>Pós-Pró-labore:</span>
                                                <strong className="text-zinc-200">{formatCurrency(dreData.kpis?.saldo_pos_retiradas)}</strong>
                                            </div>
                                        ) : (
                                            <div className="flex items-center justify-between text-zinc-400">
                                                <span>Margem Contribuição:</span>
                                                <strong className="text-zinc-200">{formatCurrency(dreData.kpis?.lucro_bruto)}</strong>
                                            </div>
                                        )}
                                        <div className="flex items-center justify-between text-zinc-500 text-[10px]">
                                            <span>Vs. período anterior:</span>
                                            <span className={`font-bold flex items-center ${
                                                (dreData.kpis?.comparativo?.diff_lucro_pct || 0) >= 0 ? 'text-emerald-400' : 'text-red-400'
                                            }`}>
                                                {(dreData.kpis?.comparativo?.diff_lucro_pct || 0) >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                                                {Math.abs(dreData.kpis?.comparativo?.diff_lucro_pct || 0)}%
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Termômetro Fiscal MEI */}
                            {dreData.fiscal_mei && (() => {
                                const mei = dreData.fiscal_mei;
                                const pct = Math.min(100, mei.percentual_consumido || 0);
                                const isCrit = mei.status_alerta === 'critico';
                                const isWarn = mei.status_alerta === 'atencao';
                                const barColor = isCrit ? 'bg-red-500' : isWarn ? 'bg-amber-400' : 'bg-emerald-500';
                                const borderTone = isCrit
                                    ? 'border-red-500/40 bg-red-950/15'
                                    : isWarn
                                        ? 'border-amber-500/35 bg-amber-950/15'
                                        : 'border-emerald-500/25 bg-[var(--card-bg)]';

                                return (
                                    <div className={`border rounded-3xl p-5 sm:p-6 shadow-md space-y-3 ${borderTone}`}>
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2.5">
                                                {isCrit ? (
                                                    <AlertTriangle size={18} className="text-red-400 shrink-0" />
                                                ) : (
                                                    <ShieldCheck size={18} className="text-emerald-400 shrink-0" />
                                                )}
                                                <div>
                                                    <h3 className="text-xs sm:text-sm font-black uppercase tracking-wider text-white flex items-center gap-2 flex-wrap">
                                                        <span>Termômetro Fiscal — {mei.teto_label}</span>
                                                        <span className="px-2 py-0.5 rounded-full text-[9px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                                            NF-e XML: CRT 4 OK
                                                        </span>
                                                    </h3>
                                                    <p className="text-[11px] text-zinc-400">
                                                        Acompanhamento de receita bruta acumulada em {mei.ano} vs. limite anual ({formatCurrency(mei.teto_anual)}) • Em 2027 sobe para R$ 110 mil.
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="text-right font-mono">
                                                <div className="text-sm font-black text-white">
                                                    {formatCurrency(mei.faturamento_acumulado_ano)}{' '}
                                                    <span className="text-zinc-500 text-xs">/ {formatCurrency(mei.teto_anual)}</span>
                                                </div>
                                                <div className={`text-[11px] font-black ${isCrit ? 'text-red-400' : isWarn ? 'text-amber-400' : 'text-emerald-400'}`}>
                                                    {mei.percentual_consumido}% consumido
                                                </div>
                                            </div>
                                        </div>

                                        <div className="w-full h-2.5 bg-zinc-900 rounded-full overflow-hidden border border-zinc-800">
                                            <div className={`h-full transition-all duration-500 ${barColor}`} style={{ width: `${pct}%` }} />
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-zinc-400 pt-1">
                                            <div>
                                                Média mensal atual:{' '}
                                                <strong className="text-zinc-200 font-mono">{formatCurrency(mei.media_mensal_atual)}</strong>{' '}
                                                <span className="text-zinc-500">(limite {formatCurrency(mei.media_mensal_limite)}/mês)</span>
                                            </div>
                                            <div>
                                                Saldo disponível no ano:{' '}
                                                <strong className="text-emerald-400 font-mono">{formatCurrency(mei.saldo_disponivel_ano)}</strong>
                                            </div>
                                            <div className="sm:text-right">
                                                Projeção ritmo atual:{' '}
                                                <strong className={`font-mono ${mei.projecao_anual > mei.teto_anual ? 'text-red-400' : 'text-zinc-200'}`}>
                                                    {formatCurrency(mei.projecao_anual)}/ano
                                                </strong>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* Tabela DRE Gerencial */}
                            <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-3xl p-6 sm:p-8 shadow-md space-y-6">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[var(--card-border)]">
                                    <div>
                                        <h3 className="text-lg font-black text-[var(--foreground)]">
                                            Demonstração do Resultado do Exercício (DRE)
                                        </h3>
                                        <p className="text-xs text-[var(--text-muted)]">
                                            {periodoLabel} • Regime: <strong className="text-zinc-200 uppercase">{regime}</strong> • Valores em BRL
                                        </p>
                                    </div>
                                    <div className="text-xs font-bold text-zinc-500">
                                        Resina Base: {formatCurrency(dreData.parametros_utilizados?.custo_resina_kg)}/kg • Impressão: {formatCurrency(dreData.parametros_utilizados?.custo_h_impressao)}/h
                                    </div>
                                </div>

                                <div className="divide-y divide-[var(--card-border)] text-sm">
                                    {/* 1. RECEITA BRUTA */}
                                    <div className="py-3.5 flex items-center justify-between font-black text-white bg-zinc-900/40 px-4 rounded-xl">
                                        <span className="text-emerald-400">(+) 1. RECEITA OPERACIONAL BRUTA</span>
                                        <span className="text-base font-mono text-emerald-400">{formatCurrency(dreData.dre?.receita_bruta?.total)}</span>
                                    </div>
                                    <div className="py-2 px-6 flex items-center justify-between text-xs text-zinc-400">
                                        <span>• Venda de Peças e Colecionáveis</span>
                                        <span className="font-mono">{formatCurrency(dreData.dre?.receita_bruta?.vendas_produtos)}</span>
                                    </div>
                                    <div className="py-2 px-6 flex items-center justify-between text-xs text-zinc-400">
                                        <span>• Fretes Cobrados</span>
                                        <span className="font-mono">{formatCurrency(dreData.dre?.receita_bruta?.fretes)}</span>
                                    </div>
                                    {(dreData.dre?.receita_bruta?.receitas_extras || 0) > 0 && (
                                        <div className="py-2 px-6 flex items-center justify-between text-xs text-emerald-400/90">
                                            <span>• Receitas Extras Lançadas</span>
                                            <span className="font-mono">{formatCurrency(dreData.dre?.receita_bruta?.receitas_extras)}</span>
                                        </div>
                                    )}

                                    {/* 2. DEDUÇÕES */}
                                    <div className="py-3.5 flex items-center justify-between font-bold text-zinc-300 px-4">
                                        <span className="text-rose-400">(-) 2. DEDUÇÕES DA RECEITA (Taxas & Impostos)</span>
                                        <span className="text-rose-400 font-mono">-{formatCurrency(dreData.dre?.deducoes?.total)}</span>
                                    </div>
                                    <div className="py-2 px-6 flex items-center justify-between text-xs text-zinc-400">
                                        <span>• Taxa Estimada de Cartão / Gateway (links Mercado Pago)</span>
                                        <span className="font-mono">-{formatCurrency(dreData.dre?.deducoes?.taxas_cartao)}</span>
                                    </div>
                                    <div className="py-2 px-6 flex items-center justify-between text-xs text-zinc-400">
                                        <span>• Impostos / DAS MEI</span>
                                        <span className="font-mono">-{formatCurrency(dreData.dre?.deducoes?.impostos)}</span>
                                    </div>

                                    {/* 3. RECEITA LÍQUIDA */}
                                    <div className="py-3 flex items-center justify-between font-black text-zinc-100 bg-zinc-900/30 px-4 rounded-xl">
                                        <span>(=) 3. RECEITA OPERACIONAL LÍQUIDA</span>
                                        <span className="font-mono">{formatCurrency(dreData.dre?.receita_liquida)}</span>
                                    </div>

                                    {/* 4. CPV */}
                                    <div className="py-3.5 flex items-center justify-between font-bold text-zinc-300 px-4">
                                        <span className="text-amber-400">(-) 4. CUSTOS VARIÁVEIS DOS PRODUTOS (CPV)</span>
                                        <span className="text-amber-400 font-mono">-{formatCurrency(dreData.dre?.custos_variaveis_cpv?.total)}</span>
                                    </div>
                                    <div className="py-2 px-6 flex items-center justify-between text-xs text-zinc-400">
                                        <span>• Produção & Impressão (Snapshot Resina/PLA por peça)</span>
                                        <span className="font-mono">-{formatCurrency(dreData.dre?.custos_variaveis_cpv?.impressao_e_resina)}</span>
                                    </div>
                                    {(dreData.dre?.custos_variaveis_cpv?.pintores_freelancers || 0) > 0 && (
                                        <div className="py-2 px-6 flex items-center justify-between text-xs text-zinc-400">
                                            <span>• Mão de Obra de Pintores Freelancers</span>
                                            <span className="font-mono">-{formatCurrency(dreData.dre?.custos_variaveis_cpv?.pintores_freelancers)}</span>
                                        </div>
                                    )}
                                    {(dreData.dre?.custos_variaveis_cpv?.comissoes_vendedores || 0) > 0 && (
                                        <div className="py-2 px-6 flex items-center justify-between text-xs text-zinc-400">
                                            <span>• Comissões de Vendedores</span>
                                            <span className="font-mono">-{formatCurrency(dreData.dre?.custos_variaveis_cpv?.comissoes_vendedores)}</span>
                                        </div>
                                    )}

                                    {/* 5. MARGEM DE CONTRIBUIÇÃO */}
                                    <div className="py-3.5 flex items-center justify-between font-black text-white bg-zinc-900/60 px-4 rounded-xl">
                                        <div className="flex items-center gap-2">
                                            <span>(=) 5. MARGEM DE CONTRIBUIÇÃO</span>
                                            <span className="text-[10px] font-mono text-zinc-400 bg-zinc-800 px-2 py-0.5 rounded">
                                                {dreData.dre?.margem_bruta_pct}% s/ rec. líq.
                                            </span>
                                        </div>
                                        <span className="text-base font-mono text-amber-400">{formatCurrency(dreData.dre?.lucro_bruto)}</span>
                                    </div>

                                    {/* 6. DESPESAS OPERACIONAIS FIXAS */}
                                    <div className="py-3.5 flex items-center justify-between font-bold text-zinc-300 px-4">
                                        <span className="text-purple-400">(-) 6. DESPESAS OPERACIONAIS & ESTÚDIOS</span>
                                        <span className="text-purple-400 font-mono">-{formatCurrency(dreData.dre?.despesas_fixas?.total)}</span>
                                    </div>
                                    <div className="py-2 px-6 flex items-center justify-between text-xs text-zinc-400">
                                        <span>• Assinaturas de Estúdios ({dreData.dre?.despesas_fixas?.qtd_estudios || 0} ativos)</span>
                                        <span className="font-mono">-{formatCurrency(dreData.dre?.despesas_fixas?.assinaturas_patreon)}</span>
                                    </div>
                                    {(dreData.dre?.despesas_fixas?.por_categoria || []).map((cat: any) => (
                                        <div key={cat.categoria} className="py-2 px-6 flex items-center justify-between text-xs text-zinc-400">
                                            <span>• {cat.categoria}</span>
                                            <span className="font-mono">-{formatCurrency(cat.total)}</span>
                                        </div>
                                    ))}
                                    {(dreData.dre?.despesas_fixas?.depreciacao || 0) > 0 && (() => {
                                        const depDet = dreData.dre?.despesas_fixas?.depreciacao_detalhe;
                                        const depModo = dreData.dre?.despesas_fixas?.depreciacao_modo || depMode;
                                        const label = depModo === 'uso' && depDet
                                            ? `• Depreciação por Uso (${depDet.horas_impressao}h imp. • ${depDet.horas_pintura}h pint. • ${depDet.pecas} ${depDet.pecas === 1 ? 'peça' : 'peças'} — máquinas paradas = R$ 0)`
                                            : '• Depreciação Linear de Equipamentos (fixa mensal • não-caixa)';
                                        return (
                                            <div className="py-2 px-6 flex items-center justify-between text-xs text-zinc-300 gap-4">
                                                <span>{label}</span>
                                                <span className="font-mono shrink-0">-{formatCurrency(dreData.dre?.despesas_fixas?.depreciacao)}</span>
                                            </div>
                                        );
                                    })()}
                                    {(dreData.dre?.despesas_fixas?.por_categoria || []).length === 0 && (dreData.dre?.despesas_fixas?.depreciacao || 0) === 0 && (
                                        <div className="py-2 px-6 flex items-center justify-between text-xs text-zinc-500 italic">
                                            <span>• Nenhuma despesa operacional extra lançada neste período</span>
                                            <button
                                                type="button"
                                                onClick={openCreateModal}
                                                className="text-orange-400 hover:underline not-italic font-bold cursor-pointer"
                                            >
                                                + Lançar Despesa
                                            </button>
                                        </div>
                                    )}

                                    {/* 7. RESULTADO LÍQUIDO */}
                                    <div className={`py-5 px-5 mt-2 rounded-2xl flex items-center justify-between font-black text-base sm:text-lg border ${
                                        dreData.dre?.lucro_liquido_real >= 0
                                            ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-400'
                                            : 'bg-red-950/40 border-red-500/40 text-red-400'
                                    }`}>
                                        <div className="flex items-center gap-3">
                                            <Sparkles size={20} />
                                            <div>
                                                <div>(=) 7. RESULTADO OPERACIONAL LÍQUIDO (LUCRO REAL)</div>
                                                <div className="text-xs font-medium text-zinc-400 mt-0.5">
                                                    Margem Líquida: <strong className="text-white">{dreData.dre?.margem_liquida_pct}%</strong>
                                                    {(dreData.dre?.despesas_fixas?.depreciacao || 0) > 0 && (
                                                        <span> • EBITDA (antes depreciação): <strong className="text-zinc-200">{formatCurrency(dreData.dre?.ebitda)}</strong></span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                        <div className="text-xl sm:text-2xl font-mono font-black">
                                            {formatCurrency(dreData.dre?.lucro_liquido_real)}
                                        </div>
                                    </div>

                                    {(dreData.dre?.retiradas_prolabore || 0) > 0 && (
                                        <div className="py-3 px-5 mt-2 rounded-xl bg-purple-950/20 border border-purple-500/20 flex items-center justify-between text-xs">
                                            <span className="text-purple-300 font-bold">
                                                (-) Retiradas / Pró-labore: {formatCurrency(dreData.dre?.retiradas_prolabore)} → (=) Lucro Retido na Empresa:
                                            </span>
                                            <span className="font-mono font-black text-sm text-white">
                                                {formatCurrency(dreData.dre?.saldo_pos_retiradas)}
                                            </span>
                                        </div>
                                    )}
                                </div>

                                {((dreData.dre?.compras_insumo_informativo || 0) > 0 || (dreData.dre?.capex_informativo || 0) > 0 || (dreData.dre?.aportes_informativo || 0) > 0) && (
                                    <div className="flex items-start gap-3 p-4 rounded-2xl bg-teal-950/25 border border-teal-500/30 text-xs text-teal-300">
                                        <Info size={16} className="shrink-0 mt-0.5 text-teal-400" />
                                        <div className="space-y-1">
                                            <div>
                                                <strong>Movimentações patrimoniais fora do DRE</strong> (visíveis no{' '}
                                                <button type="button" onClick={() => setActiveTab('caixa')} className="underline font-black cursor-pointer">
                                                    Fluxo de Caixa
                                                </button>
                                                ):
                                            </div>
                                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                                                {(dreData.dre?.compras_insumo_informativo || 0) > 0 && (
                                                    <span>• Estoque/Insumo: <strong className="font-mono">{formatCurrency(dreData.dre.compras_insumo_informativo)}</strong> (no DRE vale o CPV por peça)</span>
                                                )}
                                                {(dreData.dre?.capex_informativo || 0) > 0 && (
                                                    <span>• CAPEX/Equipamentos: <strong className="font-mono">{formatCurrency(dreData.dre.capex_informativo)}</strong> (no DRE entra via Depreciação)</span>
                                                )}
                                                {(dreData.dre?.aportes_informativo || 0) > 0 && (
                                                    <span>• Aportes Pessoais: <strong className="font-mono">{formatCurrency(dreData.dre.aportes_informativo)}</strong> (capital próprio, não é receita)</span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Gráfico Evolução Mensal no Ano */}
                            <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-3xl p-6 sm:p-8 shadow-md space-y-4">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h3 className="text-base font-black text-[var(--foreground)] flex items-center gap-2">
                                            <TrendingUp size={18} className="text-orange-500" />
                                            Evolução Mensal em {selectedYear}
                                        </h3>
                                        <p className="text-xs text-[var(--text-muted)]">
                                            Receita bruta vs. custos/despesas e lucro líquido mês a mês ({regime}).
                                        </p>
                                    </div>
                                </div>
                                <div className="h-[300px] w-full">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <ComposedChart data={dreData.evolucao_mensal || []}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                                            <XAxis dataKey="label" stroke="#a1a1aa" fontSize={12} />
                                            <YAxis stroke="#a1a1aa" fontSize={11} tickFormatter={(v) => `R$${v}`} />
                                            <Tooltip
                                                contentStyle={{ backgroundColor: '#09090b', border: '1px solid #27272a', borderRadius: 12, fontSize: 12 }}
                                                formatter={(value: any) => formatCurrency(Number(value))}
                                            />
                                            <Legend wrapperStyle={{ fontSize: 12 }} />
                                            <Bar dataKey="receita" name="Receita" fill="#f97316" radius={[6, 6, 0, 0]} />
                                            <Bar dataKey="custos_e_despesas" name="Custos + Desp." fill="#71717a" radius={[6, 6, 0, 0]} />
                                            <Line type="monotone" dataKey="lucro_liquido" name="Lucro Líquido" stroke="#10b981" strokeWidth={3} dot={{ r: 4 }} />
                                        </ComposedChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>
                        </>
                    )}

                    {/* ========================================================= */}
                    {/* ABA 2: DESPESAS & LANÇAMENTOS                              */}
                    {/* ========================================================= */}
                    {activeTab === 'despesas' && (
                        <div className="space-y-6">
                            {/* Cards Resumo Lançamentos */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-5">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-amber-400 block mb-1">
                                        Despesas Operacionais (DRE)
                                    </span>
                                    <span className="text-2xl font-black font-mono text-white">
                                        {formatCurrency(expensesData?.resumo?.despesas_operacionais)}
                                    </span>
                                </div>
                                <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-5">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-teal-400 block mb-1">
                                        Compras de Estoque (Só Caixa)
                                    </span>
                                    <span className="text-2xl font-black font-mono text-teal-300">
                                        {formatCurrency(expensesData?.resumo?.compras_insumo)}
                                    </span>
                                </div>
                                <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-5">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-purple-400 block mb-1">
                                        Impostos & Pró-labore
                                    </span>
                                    <span className="text-2xl font-black font-mono text-purple-300">
                                        {formatCurrency((expensesData?.resumo?.impostos || 0) + (expensesData?.resumo?.retiradas_prolabore || 0))}
                                    </span>
                                </div>
                                <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-5">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-rose-400 block mb-1">
                                        Contas a Pagar (Pendentes)
                                    </span>
                                    <span className="text-2xl font-black font-mono text-rose-400">
                                        {formatCurrency(expensesData?.resumo?.total_pendente)}
                                    </span>
                                </div>
                            </div>

                            {/* Barra de Ações & Filtros */}
                            <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-3xl p-6 space-y-5">
                                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {[
                                            { id: 'all', label: 'Todos' },
                                            { id: 'despesa_operacional', label: 'Operacionais' },
                                            { id: 'compra_insumo', label: 'Estoque/Insumo' },
                                            { id: 'capex', label: 'CAPEX' },
                                            { id: 'aporte_pessoal', label: 'Aportes' },
                                            { id: 'depreciacao', label: 'Depreciação' },
                                            { id: 'imposto', label: 'Impostos' },
                                            { id: 'retirada_prolabore', label: 'Pró-labore' },
                                            { id: 'receita_extra', label: 'Receita Extra' },
                                        ].map((f) => (
                                            <button
                                                key={f.id}
                                                type="button"
                                                onClick={() => setFilterTipo(f.id)}
                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                                    filterTipo === f.id
                                                        ? 'bg-orange-500 text-zinc-950 font-black'
                                                        : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                                                }`}
                                            >
                                                {f.label}
                                            </button>
                                        ))}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                        <select
                                            value={filterStatus}
                                            onChange={e => setFilterStatus(e.target.value)}
                                            className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs font-bold text-zinc-200 outline-none cursor-pointer"
                                        >
                                            <option value="all">Status: Todos</option>
                                            <option value="pago">Somente Pagos</option>
                                            <option value="pendente">Somente Pendentes</option>
                                        </select>

                                        {scope === 'mensal' && (
                                            <button
                                                type="button"
                                                onClick={handleCopyRecurring}
                                                disabled={isCopyingRecurring}
                                                className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-zinc-300 hover:text-white flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                                                title="Copia despesas marcadas como recorrentes do mês anterior"
                                            >
                                                <Repeat size={14} className={isCopyingRecurring ? 'animate-spin text-orange-400' : 'text-orange-400'} />
                                                Copiar Recorrentes
                                            </button>
                                        )}

                                        <button
                                            type="button"
                                            onClick={openCreateModal}
                                            className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                                        >
                                            <Plus size={14} /> Novo Lançamento
                                        </button>
                                    </div>
                                </div>

                                {lancamentosFiltrados.length === 0 ? (
                                    <div className="py-14 text-center text-zinc-500 space-y-2 border-2 border-dashed border-zinc-800/80 rounded-2xl">
                                        <Receipt size={36} className="mx-auto text-zinc-700" />
                                        <p className="text-xs font-bold uppercase tracking-widest">
                                            Nenhum lançamento encontrado para {periodoLabel}.
                                        </p>
                                        <button
                                            type="button"
                                            onClick={openCreateModal}
                                            className="text-xs font-black text-orange-400 hover:underline cursor-pointer"
                                        >
                                            + Registrar primeiro lançamento
                                        </button>
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs">
                                            <thead>
                                                <tr className="border-b border-zinc-800 text-[10px] font-black uppercase tracking-wider text-zinc-500">
                                                    <th className="py-3 px-3">Data</th>
                                                    <th className="py-3 px-3">Descrição</th>
                                                    <th className="py-3 px-3">Categoria / Impacto</th>
                                                    <th className="py-3 px-3">Forma</th>
                                                    <th className="py-3 px-3 text-center">Status</th>
                                                    <th className="py-3 px-3 text-right">Valor</th>
                                                    <th className="py-3 px-3 text-right">Ações</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-zinc-800/60">
                                                {lancamentosFiltrados.map((l: any) => {
                                                    const badge = TIPO_LABEL[l.tipo_contabil] || TIPO_LABEL.despesa_operacional;
                                                    const isPago = l.status === 'pago';
                                                    return (
                                                        <tr key={l.id} className="hover:bg-zinc-900/40 transition-colors">
                                                            <td className="py-3 px-3 font-mono text-zinc-400 whitespace-nowrap">
                                                                {String(l.data_competencia).split('-').reverse().join('/')}
                                                            </td>
                                                            <td className="py-3 px-3">
                                                                <div className="font-bold text-white flex items-center gap-1.5">
                                                                    <span>{l.descricao}</span>
                                                                    {l.recorrente && (
                                                                        <span title="Recorrente mensal">
                                                                            <Repeat size={12} className="text-orange-400" />
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {l.observacao && (
                                                                    <div className="text-[10px] text-zinc-500 truncate max-w-[260px]">{l.observacao}</div>
                                                                )}
                                                            </td>
                                                            <td className="py-3 px-3">
                                                                <div className="font-semibold text-zinc-300">{l.categoria}</div>
                                                                <span className={`inline-flex mt-0.5 px-2 py-0.5 rounded-full text-[9px] font-black uppercase border ${badge.className}`}>
                                                                    {badge.impact}
                                                                </span>
                                                            </td>
                                                            <td className="py-3 px-3 text-zinc-400">
                                                                {l.forma_pagamento || '—'}
                                                            </td>
                                                            <td className="py-3 px-3 text-center">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleToggleStatus(l)}
                                                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase border transition-all cursor-pointer ${
                                                                        isPago
                                                                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25'
                                                                            : 'bg-amber-500/15 text-amber-400 border-amber-500/30 hover:bg-amber-500/25'
                                                                    }`}
                                                                    title="Clique para alternar Pago/Pendente"
                                                                >
                                                                    {isPago ? <CheckCircle2 size={11} /> : <Clock size={11} />}
                                                                    {isPago ? 'Pago' : 'Pendente'}
                                                                </button>
                                                            </td>
                                                            <td className={`py-3 px-3 text-right font-mono font-black whitespace-nowrap ${
                                                                (l.tipo_contabil === 'receita_extra' || l.tipo_contabil === 'aporte_pessoal') ? 'text-emerald-400' : 'text-zinc-100'
                                                            }`}>
                                                                {(l.tipo_contabil === 'receita_extra' || l.tipo_contabil === 'aporte_pessoal') ? '+' : '-'}{formatCurrency(l.valor)}
                                                            </td>
                                                            <td className="py-3 px-3 text-right whitespace-nowrap">
                                                                <div className="inline-flex items-center gap-1">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => openEditModal(l)}
                                                                        className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-amber-400 cursor-pointer"
                                                                        title="Editar"
                                                                    >
                                                                        <Edit3 size={13} />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleDeleteEntry(l)}
                                                                        className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-rose-400 cursor-pointer"
                                                                        title="Excluir"
                                                                    >
                                                                        <Trash2 size={13} />
                                                                    </button>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* ========================================================= */}
                    {/* ABA 3: FLUXO DE CAIXA & CONTAS A RECEBER                   */}
                    {/* ========================================================= */}
                    {activeTab === 'caixa' && (
                        <div className="space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                                <div className="bg-[var(--card-bg)] border border-emerald-500/20 rounded-3xl p-6 space-y-2">
                                    <div className="flex items-center justify-between text-emerald-400 text-xs font-black uppercase tracking-widest">
                                        <span>Entradas Reais (Caixa)</span>
                                        <ArrowUpCircle size={18} />
                                    </div>
                                    <div className="text-3xl font-black text-emerald-400 font-mono">
                                        {formatCurrency(dreData.fluxo_caixa?.total_entradas)}
                                    </div>
                                    <p className="text-[11px] text-zinc-400">
                                        Vendas/sinais ({formatCurrency(dreData.fluxo_caixa?.entradas_vendas)}) + Extras ({formatCurrency(dreData.fluxo_caixa?.entradas_extras)}) + Aportes ({formatCurrency(dreData.fluxo_caixa?.entradas_aportes)})
                                    </p>
                                </div>

                                <div className="bg-[var(--card-bg)] border border-rose-500/20 rounded-3xl p-6 space-y-2">
                                    <div className="flex items-center justify-between text-rose-400 text-xs font-black uppercase tracking-widest">
                                        <span>Saídas Reais (Caixa)</span>
                                        <ArrowDownCircle size={18} />
                                    </div>
                                    <div className="text-3xl font-black text-rose-400 font-mono">
                                        {formatCurrency(dreData.fluxo_caixa?.total_saidas)}
                                    </div>
                                    <p className="text-[11px] text-zinc-400">
                                        Inclui estoque ({formatCurrency(dreData.fluxo_caixa?.saidas_compras_insumo)}), CAPEX ({formatCurrency(dreData.fluxo_caixa?.saidas_capex)}) e pró-labore.
                                    </p>
                                </div>

                                <div className={`border rounded-3xl p-6 space-y-2 ${
                                    (dreData.fluxo_caixa?.saldo_caixa || 0) >= 0
                                        ? 'bg-emerald-950/30 border-emerald-500/30'
                                        : 'bg-red-950/30 border-red-500/30'
                                }`}>
                                    <div className="flex items-center justify-between text-xs font-black uppercase tracking-widest text-zinc-300">
                                        <span>Saldo de Caixa do Período</span>
                                        <Wallet size={18} className="text-orange-400" />
                                    </div>
                                    <div className={`text-3xl font-black font-mono ${
                                        (dreData.fluxo_caixa?.saldo_caixa || 0) >= 0 ? 'text-emerald-400' : 'text-red-400'
                                    }`}>
                                        {formatCurrency(dreData.fluxo_caixa?.saldo_caixa)}
                                    </div>
                                    <p className="text-[11px] text-zinc-400">
                                        Diferença líquida do dinheiro que entrou vs. saiu em {periodoLabel}.
                                    </p>
                                </div>
                            </div>

                            {/* Detalhamento Entradas vs Saídas */}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-3xl p-6 space-y-4">
                                    <h3 className="text-sm font-black uppercase tracking-wider text-zinc-200">
                                        Composição do Fluxo de Caixa ({periodoLabel})
                                    </h3>
                                    <div className="divide-y divide-zinc-800/70 text-xs">
                                        <div className="py-2.5 flex justify-between">
                                            <span className="text-zinc-300">(+) Vendas & Sinais Recebidos</span>
                                            <span className="font-mono font-bold text-emerald-400">{formatCurrency(dreData.fluxo_caixa?.entradas_vendas)}</span>
                                        </div>
                                        <div className="py-2.5 flex justify-between">
                                            <span className="text-zinc-300">(+) Receitas Extras Pagas</span>
                                            <span className="font-mono font-bold text-emerald-400">{formatCurrency(dreData.fluxo_caixa?.entradas_extras)}</span>
                                        </div>
                                        <div className="py-2.5 flex justify-between bg-cyan-950/20 px-2 rounded-lg">
                                            <span className="text-cyan-300 font-bold">(+) Aportes Pessoais (Capital Próprio)</span>
                                            <span className="font-mono font-bold text-cyan-300">{formatCurrency(dreData.fluxo_caixa?.entradas_aportes)}</span>
                                        </div>
                                        <div className="py-2.5 flex justify-between">
                                            <span className="text-zinc-300">(-) Despesas Operacionais & Impostos Pagos</span>
                                            <span className="font-mono font-bold text-rose-400">-{formatCurrency(dreData.fluxo_caixa?.saidas_despesas_operacionais)}</span>
                                        </div>
                                        <div className="py-2.5 flex justify-between">
                                            <span className="text-zinc-300">(-) Assinaturas de Estúdios</span>
                                            <span className="font-mono font-bold text-rose-400">-{formatCurrency(dreData.fluxo_caixa?.saidas_estudios)}</span>
                                        </div>
                                        <div className="py-2.5 flex justify-between bg-teal-950/20 px-2 rounded-lg">
                                            <span className="text-teal-300 font-bold">(-) Compras de Resina / PLA (Estoque)</span>
                                            <span className="font-mono font-bold text-teal-300">-{formatCurrency(dreData.fluxo_caixa?.saidas_compras_insumo)}</span>
                                        </div>
                                        <div className="py-2.5 flex justify-between bg-sky-950/20 px-2 rounded-lg">
                                            <span className="text-sky-300 font-bold">(-) CAPEX / Compra de Equipamentos</span>
                                            <span className="font-mono font-bold text-sky-300">-{formatCurrency(dreData.fluxo_caixa?.saidas_capex)}</span>
                                        </div>
                                        <div className="py-2.5 flex justify-between">
                                            <span className="text-zinc-300">(-) Pintores Freelancers & Comissões</span>
                                            <span className="font-mono font-bold text-rose-400">-{formatCurrency(dreData.fluxo_caixa?.saidas_pintores_comissoes)}</span>
                                        </div>
                                        <div className="py-2.5 flex justify-between">
                                            <span className="text-zinc-300">(-) Retiradas / Pró-labore</span>
                                            <span className="font-mono font-bold text-purple-400">-{formatCurrency(dreData.fluxo_caixa?.saidas_retiradas)}</span>
                                        </div>
                                    </div>
                                </div>

                                <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-3xl p-6 space-y-4">
                                    <h3 className="text-sm font-black uppercase tracking-wider text-zinc-200 flex items-center gap-2">
                                        <Info size={16} className="text-orange-400" />
                                        Por que Caixa ≠ Lucro (DRE)?
                                    </h3>
                                    <ul className="space-y-3 text-xs text-zinc-400 leading-relaxed">
                                        <li>
                                            <strong className="text-teal-300">• Compra de Resina/PLA/Equipamentos:</strong> quando você compra 5kg de resina, o dinheiro sai do <strong className="text-zinc-200">Caixa</strong> hoje, mas no <strong className="text-zinc-200">DRE</strong> a resina só vira custo conforme as peças são vendidas.
                                        </li>
                                        <li>
                                            <strong className="text-amber-300">• Sinais & Saldo em Aberto:</strong> se o cliente pagou 50% de sinal, esses 50% já entram no <strong className="text-zinc-200">Caixa</strong> agora; os outros 50% ficam em <strong className="text-zinc-200">Contas a Receber</strong> abaixo.
                                        </li>
                                        <li>
                                            <strong className="text-sky-300">• CAPEX vs. Depreciação:</strong> ao comprar uma impressora (CAPEX), o dinheiro sai integralmente do <strong className="text-zinc-200">Caixa</strong> na hora; no <strong className="text-zinc-200">DRE</strong>, entra apenas a parcela mensal de desgaste (Depreciação).
                                        </li>
                                        <li>
                                            <strong className="text-cyan-300">• Aportes & Pró-labore:</strong> colocar dinheiro do bolso (Aporte) reforça o Caixa sem virar lucro; retirar (Pró-labore) sai do Caixa e aparece só abaixo do Lucro Real no DRE.
                                        </li>
                                    </ul>
                                </div>
                            </div>

                            {/* Contas a Receber */}
                            <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-3xl p-6 space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-800">
                                    <div>
                                        <h3 className="text-base font-black text-white">
                                            Contas a Receber ({dreData.contas_receber?.length || 0} pedidos)
                                        </h3>
                                        <p className="text-xs text-zinc-400">
                                            Pedidos do período com saldo pendente ou sinal parcial em aberto.
                                        </p>
                                    </div>
                                    <div className="text-sm font-black font-mono text-amber-400">
                                        Total a Receber: {formatCurrency(dreData.kpis?.faturamento_pendente)}
                                    </div>
                                </div>

                                {(dreData.contas_receber || []).length === 0 ? (
                                    <p className="text-center py-8 text-xs text-zinc-500">
                                        Nenhum saldo pendente neste período! 🎉
                                    </p>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs">
                                            <thead>
                                                <tr className="border-b border-zinc-800 text-[10px] font-black uppercase tracking-wider text-zinc-500">
                                                    <th className="py-3 px-3">Data</th>
                                                    <th className="py-3 px-3">Cliente</th>
                                                    <th className="py-3 px-3">Figura</th>
                                                    <th className="py-3 px-3 text-right">Total</th>
                                                    <th className="py-3 px-3 text-right">Já Pago (Sinal)</th>
                                                    <th className="py-3 px-3 text-right">Restante</th>
                                                    <th className="py-3 px-3 text-right">Ação</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-zinc-800/60">
                                                {dreData.contas_receber.map((c: any) => (
                                                    <tr key={c.id} className="hover:bg-zinc-900/40">
                                                        <td className="py-3 px-3 font-mono text-zinc-400">
                                                            {new Date(c.data_venda).toLocaleDateString('pt-BR')}
                                                        </td>
                                                        <td className="py-3 px-3 font-bold text-white">{c.cliente_nome}</td>
                                                        <td className="py-3 px-3 text-zinc-300 truncate max-w-[220px]">{c.figura_nome}</td>
                                                        <td className="py-3 px-3 text-right font-mono text-zinc-300">{formatCurrency(c.valor_total)}</td>
                                                        <td className="py-3 px-3 text-right font-mono text-emerald-400">{formatCurrency(c.valor_recebido)}</td>
                                                        <td className="py-3 px-3 text-right font-mono font-black text-amber-400">{formatCurrency(c.valor_pendente)}</td>
                                                        <td className="py-3 px-3 text-right">
                                                            <div className="inline-flex items-center gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleWhatsAppCharge(c)}
                                                                    className="px-2.5 py-1 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 text-emerald-400 text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer"
                                                                >
                                                                    <MessageCircle size={12} /> Cobrar
                                                                </button>
                                                                <Link
                                                                    href="/admin/kanban"
                                                                    className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-[10px] font-bold uppercase"
                                                                >
                                                                    Kanban
                                                                </Link>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* ========================================================= */}
                    {/* ABA 4: EQUIPAMENTOS (CAPEX & DEPRECIAÇÃO)                 */}
                    {/* ========================================================= */}
                    {activeTab === 'equipamentos' && (
                        <div className="space-y-6">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-5">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-sky-400 block mb-1">
                                        Total Investido (CAPEX)
                                    </span>
                                    <span className="text-2xl font-black font-mono text-white">
                                        {formatCurrency(equipmentData?.resumo?.total_investido)}
                                    </span>
                                </div>
                                <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-5">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-amber-400 block mb-1">
                                        Cota Linear Máx. (Ref.)
                                    </span>
                                    <span className="text-2xl font-black font-mono text-amber-400">
                                        {formatCurrency(equipmentData?.resumo?.depreciacao_mensal_ativa)}/mês
                                    </span>
                                </div>
                                <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-5">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400 block mb-1">
                                        Equipamentos Ativos
                                    </span>
                                    <span className="text-2xl font-black font-mono text-emerald-400">
                                        {equipmentData?.resumo?.qtd_ativos || 0}
                                    </span>
                                </div>
                            </div>

                            <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-3xl p-6 space-y-5">
                                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-800">
                                    <div>
                                        <h3 className="text-base font-black text-white flex items-center gap-2">
                                            <Cpu size={18} className="text-sky-400" />
                                            Parque de Equipamentos & Depreciação Automática
                                        </h3>
                                        <p className="text-xs text-zinc-400 mt-0.5">
                                            No modo <strong>Por Uso</strong> (padrão), o DRE aplica depreciação proporcional às horas reais de impressão, pintura e peças produzidas — máquinas paradas (ex.: M7 Max sem peças gigantes) geram R$ 0. A cota linear abaixo serve apenas como referência máxima.
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={openCreateEquipModal}
                                        className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <Plus size={14} /> Cadastrar Equipamento
                                    </button>
                                </div>

                                {(equipmentData?.equipamentos || []).length === 0 ? (
                                    <div className="py-12 text-center text-zinc-500 space-y-2 border-2 border-dashed border-zinc-800/80 rounded-2xl">
                                        <Cpu size={36} className="mx-auto text-zinc-700" />
                                        <p className="text-xs font-bold uppercase tracking-widest">
                                            Nenhum equipamento cadastrado ainda.
                                        </p>
                                        <button
                                            type="button"
                                            onClick={openCreateEquipModal}
                                            className="text-xs font-black text-sky-400 hover:underline cursor-pointer"
                                        >
                                            + Cadastrar primeira impressora / equipamento
                                        </button>
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs">
                                            <thead>
                                                <tr className="border-b border-zinc-800 text-[10px] font-black uppercase tracking-wider text-zinc-500">
                                                    <th className="py-3 px-3">Equipamento</th>
                                                    <th className="py-3 px-3">Aquisição</th>
                                                    <th className="py-3 px-3 text-right">Valor Compra</th>
                                                    <th className="py-3 px-3 text-center">Vida Útil</th>
                                                    <th className="py-3 px-3 text-right">Depreciação / Mês</th>
                                                    <th className="py-3 px-3 text-right">Já Depreciado</th>
                                                    <th className="py-3 px-3 text-right">Valor Contábil</th>
                                                    <th className="py-3 px-3 text-center">Status</th>
                                                    <th className="py-3 px-3 text-right">Ações</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-zinc-800/60">
                                                {equipmentData.equipamentos.map((eq: any) => (
                                                    <tr key={eq.id} className="hover:bg-zinc-900/40">
                                                        <td className="py-3 px-3">
                                                            <div className="font-bold text-white">{eq.nome}</div>
                                                            <div className="text-[10px] text-zinc-500">{eq.categoria}</div>
                                                        </td>
                                                        <td className="py-3 px-3 font-mono text-zinc-400">
                                                            {String(eq.data_aquisicao).split('-').reverse().join('/')}
                                                        </td>
                                                        <td className="py-3 px-3 text-right font-mono text-zinc-200">{formatCurrency(eq.valor_aquisicao)}</td>
                                                        <td className="py-3 px-3 text-center font-mono text-zinc-400">
                                                            {eq.meses_depreciados}/{eq.vida_util_meses}m
                                                        </td>
                                                        <td className="py-3 px-3 text-right font-mono font-bold text-amber-400">
                                                            {formatCurrency(eq.depreciacao_mensal)}
                                                        </td>
                                                        <td className="py-3 px-3 text-right font-mono text-zinc-400">{formatCurrency(eq.valor_depreciado_acumulado)}</td>
                                                        <td className="py-3 px-3 text-right font-mono font-bold text-sky-400">{formatCurrency(eq.valor_contabil_atual)}</td>
                                                        <td className="py-3 px-3 text-center">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleToggleEquipAtivo(eq)}
                                                                className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase border cursor-pointer ${
                                                                    eq.ativo
                                                                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                                                        : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                                                                }`}
                                                            >
                                                                {eq.ativo ? 'Ativo' : 'Pausado'}
                                                            </button>
                                                        </td>
                                                        <td className="py-3 px-3 text-right">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteEquipment(eq)}
                                                                className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-rose-400 cursor-pointer"
                                                                title="Excluir equipamento"
                                                            >
                                                                <Trash2 size={13} />
                                                            </button>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* ========================================================= */}
                    {/* ABA 5: PEDIDOS, ESTÚDIOS & COMISSÕES                       */}
                    {/* ========================================================= */}
                    {activeTab === 'detalhes' && (
                        <div className="space-y-6">
                            {/* Pedidos */}
                            <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-3xl p-6 sm:p-8 space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[var(--card-border)]">
                                    <div>
                                        <h3 className="text-base font-black text-white">
                                            Pedidos do Período ({dreData.pedidos?.length || 0})
                                        </h3>
                                        <p className="text-xs text-zinc-400">Conferência de faturamento, custo snapshot (Resina/PLA) e lucro real por peça.</p>
                                    </div>
                                    <Link
                                        href="/admin/sales?tab=comissoes"
                                        className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-emerald-400 flex items-center gap-2"
                                    >
                                        <Users size={14} /> Abrir Fechamento de Comissões & Pintores
                                    </Link>
                                </div>

                                {(dreData.pedidos || []).length === 0 ? (
                                    <p className="text-center py-8 text-xs text-zinc-500">Nenhum pedido registrado neste período.</p>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs">
                                            <thead>
                                                <tr className="border-b border-zinc-800 text-[10px] font-black uppercase tracking-wider text-zinc-500">
                                                    <th className="py-3 px-3">Data</th>
                                                    <th className="py-3 px-3">Cliente</th>
                                                    <th className="py-3 px-3">Figura / Estúdio</th>
                                                    <th className="py-3 px-3">Pagamento</th>
                                                    <th className="py-3 px-3 text-right">Valor</th>
                                                    <th className="py-3 px-3 text-right">Custo + Pintor/Com.</th>
                                                    <th className="py-3 px-3 text-right">Lucro Real</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-zinc-800/60">
                                                {dreData.pedidos.map((p: any) => (
                                                    <tr key={p.id} className="hover:bg-zinc-900/40">
                                                        <td className="py-3 px-3 font-mono text-zinc-400">
                                                            {new Date(p.data_venda).toLocaleDateString('pt-BR')}
                                                        </td>
                                                        <td className="py-3 px-3 font-bold text-white">{p.cliente_nome}</td>
                                                        <td className="py-3 px-3">
                                                            <div className="font-bold text-zinc-200 flex items-center gap-1.5">
                                                                <span className="truncate max-w-[200px]">{p.figura_nome}</span>
                                                                {p.material === 'PLA' && (
                                                                    <span className="px-1.5 py-0.5 text-[9px] font-black rounded bg-teal-500/15 text-teal-400 border border-teal-500/30">
                                                                        PLA
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="text-[10px] text-zinc-500">{p.studio_nome}</div>
                                                        </td>
                                                        <td className="py-3 px-3">
                                                            <span className={`inline-flex px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                                                                p.status_pagamento === 'Pago' || p.status === 'Concluída'
                                                                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                                                    : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                                                            }`}>
                                                                {p.status_pagamento || p.status}
                                                            </span>
                                                        </td>
                                                        <td className="py-3 px-3 text-right font-mono font-bold text-white">{formatCurrency(p.valor_total)}</td>
                                                        <td className="py-3 px-3 text-right font-mono text-zinc-400">
                                                            {formatCurrency((p.custo_producao || 0) + (p.valor_pintor || 0) + (p.comissao_vendedor || 0))}
                                                        </td>
                                                        <td className="py-3 px-3 text-right font-mono font-bold text-emerald-400">{formatCurrency(p.lucro_real)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>

                            {/* Estúdios */}
                            <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-3xl p-6 sm:p-8 space-y-4">
                                <div className="flex items-center justify-between pb-4 border-b border-[var(--card-border)]">
                                    <div>
                                        <h3 className="text-base font-black text-white">
                                            Assinaturas de Estúdios ({dreData.estudios?.length || 0})
                                        </h3>
                                        <p className="text-xs text-zinc-400">Licenças consideradas no período selecionado.</p>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <span className="text-xs font-black text-purple-400 font-mono">
                                            Total: {formatCurrency(dreData.kpis?.total_assinaturas_estudios)}
                                        </span>
                                        <Link href="/admin/studios" className="text-xs font-bold text-orange-400 hover:underline">
                                            Gerenciar
                                        </Link>
                                    </div>
                                </div>
                                {(dreData.estudios || []).length === 0 ? (
                                    <p className="text-center py-6 text-xs text-zinc-500">Nenhuma assinatura registrada neste período.</p>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                                        {dreData.estudios.map((st: any, idx: number) => (
                                            <div key={idx} className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-3">
                                                <div className="min-w-0">
                                                    <h4 className="text-xs font-black text-white truncate">{st.nome}</h4>
                                                    <p className="text-[10px] text-zinc-500 uppercase font-bold">{st.tier || 'Mensalidade'}</p>
                                                </div>
                                                <div className="text-xs font-black text-purple-400 font-mono shrink-0">{formatCurrency(st.valor)}</div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Modal Criar / Editar Lançamento */}
            {modalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
                    onClick={() => !savingEntry && setModalOpen(false)}
                >
                    <div
                        className="relative max-w-lg w-full bg-zinc-950 border border-zinc-800 rounded-3xl p-6 sm:p-7 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
                            <div>
                                <h3 className="text-lg font-black text-white">
                                    {editingEntry ? 'Editar Lançamento' : 'Novo Lançamento Financeiro'}
                                </h3>
                                <p className="text-xs text-zinc-400">Registre despesas, impostos, compras de estoque ou receitas extras.</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setModalOpen(false)}
                                className="p-2 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveEntry} className="space-y-4">
                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                    Categoria
                                </label>
                                <select
                                    value={formCategoria}
                                    onChange={e => handleCategoryChange(e.target.value)}
                                    className="w-full bg-zinc-900 border border-zinc-800 focus:border-orange-500 rounded-xl px-3.5 py-2.5 text-sm font-bold text-white outline-none"
                                >
                                    {CATEGORY_PRESETS.map(p => (
                                        <option key={p.categoria} value={p.categoria}>
                                            {p.categoria} ({p.badge})
                                        </option>
                                    ))}
                                </select>
                                {selectedPreset && (
                                    <p className="text-[11px] text-zinc-400 mt-1.5 leading-snug">
                                        {selectedPreset.helper}
                                    </p>
                                )}
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                    Descrição
                                </label>
                                <input
                                    type="text"
                                    required
                                    autoFocus
                                    value={formDescricao}
                                    onChange={e => setFormDescricao(e.target.value)}
                                    placeholder="Ex: Conta de Energia Ateliê / 3kg Resina Elegoo"
                                    className="w-full bg-zinc-900 border border-zinc-800 focus:border-orange-500 rounded-xl px-3.5 py-2.5 text-sm font-bold text-white outline-none"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                        Valor (R$)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        required
                                        value={formValor}
                                        onChange={e => setFormValor(e.target.value)}
                                        placeholder="0,00"
                                        className="w-full bg-zinc-900 border border-zinc-800 focus:border-orange-500 rounded-xl px-3.5 py-2.5 text-sm font-black text-amber-400 outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                        Data Competência
                                    </label>
                                    <input
                                        type="date"
                                        required
                                        value={formDataCompetencia}
                                        onChange={e => setFormDataCompetencia(e.target.value)}
                                        className="w-full bg-zinc-900 border border-zinc-800 focus:border-orange-500 rounded-xl px-3.5 py-2.5 text-sm font-mono text-zinc-200 scheme-dark outline-none"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                        Status
                                    </label>
                                    <div className="grid grid-cols-2 gap-2">
                                        {(['pago', 'pendente'] as const).map(st => (
                                            <button
                                                key={st}
                                                type="button"
                                                onClick={() => setFormStatus(st)}
                                                className={`py-2.5 rounded-xl text-xs font-black uppercase border transition-all cursor-pointer ${
                                                    formStatus === st
                                                        ? (st === 'pago'
                                                            ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-400'
                                                            : 'bg-amber-500/15 border-amber-500/50 text-amber-400')
                                                        : 'bg-zinc-900 border-zinc-800 text-zinc-500'
                                                }`}
                                            >
                                                {st === 'pago' ? 'Pago' : 'Pendente'}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                        Forma de Pagamento
                                    </label>
                                    <select
                                        value={formFormaPagamento}
                                        onChange={e => setFormFormaPagamento(e.target.value)}
                                        className="w-full bg-zinc-900 border border-zinc-800 focus:border-orange-500 rounded-xl px-3.5 py-2.5 text-sm font-bold text-zinc-200 outline-none"
                                    >
                                        <option value="PIX">PIX</option>
                                        <option value="Cartão Crédito">Cartão Crédito</option>
                                        <option value="Cartão Débito">Cartão Débito</option>
                                        <option value="Boleto">Boleto</option>
                                        <option value="Transferência">Transferência</option>
                                    </select>
                                </div>
                            </div>

                            {formStatus === 'pago' && (
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                        Data de Pagamento (Caixa)
                                    </label>
                                    <input
                                        type="date"
                                        value={formDataPagamento}
                                        onChange={e => setFormDataPagamento(e.target.value)}
                                        className="w-full bg-zinc-900 border border-zinc-800 focus:border-orange-500 rounded-xl px-3.5 py-2.5 text-sm font-mono text-zinc-200 scheme-dark outline-none"
                                    />
                                </div>
                            )}

                            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-zinc-900/70 border border-zinc-800 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={formRecorrente}
                                    onChange={e => setFormRecorrente(e.target.checked)}
                                    className="w-4 h-4 accent-orange-500"
                                />
                                <span className="text-xs font-bold text-zinc-300">
                                    Despesa recorrente mensal (permite copiar com 1 clique no próximo mês)
                                </span>
                            </label>

                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                    Observação (Opcional)
                                </label>
                                <textarea
                                    value={formObservacao}
                                    onChange={e => setFormObservacao(e.target.value)}
                                    rows={2}
                                    className="w-full bg-zinc-900 border border-zinc-800 focus:border-orange-500 rounded-xl px-3.5 py-2 text-xs text-zinc-200 outline-none resize-none"
                                    placeholder="NF, fornecedor, detalhe..."
                                />
                            </div>

                            <div className="flex gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setModalOpen(false)}
                                    className="flex-1 py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-xs font-bold uppercase text-zinc-300 cursor-pointer"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingEntry}
                                    className="flex-1 py-3 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
                                >
                                    {savingEntry ? 'Salvando...' : editingEntry ? 'Salvar Alterações' : 'Criar Lançamento'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal Cadastrar Equipamento (CAPEX + Depreciação) */}
            {equipModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
                    onClick={() => !savingEquip && setEquipModalOpen(false)}
                >
                    <div
                        className="relative max-w-lg w-full bg-zinc-950 border border-sky-500/30 rounded-3xl p-6 sm:p-7 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
                            <div>
                                <h3 className="text-lg font-black text-white">Cadastrar Equipamento</h3>
                                <p className="text-xs text-zinc-400">Calcula depreciação mensal automática no DRE.</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setEquipModalOpen(false)}
                                className="p-2 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveEquipment} className="space-y-4">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                        Nome do Equipamento
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        autoFocus
                                        value={eqNome}
                                        onChange={e => setEqNome(e.target.value)}
                                        placeholder="Ex: Saturn 4 Ultra #2"
                                        className="w-full bg-zinc-900 border border-zinc-800 focus:border-sky-500 rounded-xl px-3.5 py-2.5 text-sm font-bold text-white outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                        Categoria
                                    </label>
                                    <select
                                        value={eqCategoria}
                                        onChange={e => setEqCategoria(e.target.value)}
                                        className="w-full bg-zinc-900 border border-zinc-800 focus:border-sky-500 rounded-xl px-3.5 py-2.5 text-sm font-bold text-white outline-none"
                                    >
                                        <option>Impressora 3D Resina</option>
                                        <option>Impressora 3D FDM/PLA</option>
                                        <option>Wash &amp; Cure</option>
                                        <option>Aerógrafo / Compressor</option>
                                        <option>Computador / Periféricos</option>
                                        <option>Outro</option>
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                        Valor Compra (R$)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        required
                                        value={eqValor}
                                        onChange={e => setEqValor(e.target.value)}
                                        placeholder="3600.00"
                                        className="w-full bg-zinc-900 border border-zinc-800 focus:border-sky-500 rounded-xl px-3 py-2.5 text-sm font-black text-sky-400 outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                        Residual (R$)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={eqResidual}
                                        onChange={e => setEqResidual(e.target.value)}
                                        className="w-full bg-zinc-900 border border-zinc-800 focus:border-sky-500 rounded-xl px-3 py-2.5 text-sm font-bold text-zinc-200 outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                        Vida Útil (meses)
                                    </label>
                                    <input
                                        type="number"
                                        min="1"
                                        required
                                        value={eqVidaUtil}
                                        onChange={e => setEqVidaUtil(e.target.value)}
                                        className="w-full bg-zinc-900 border border-zinc-800 focus:border-sky-500 rounded-xl px-3 py-2.5 text-sm font-bold text-zinc-200 outline-none"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                    Data de Aquisição
                                </label>
                                <input
                                    type="date"
                                    required
                                    value={eqDataAquisicao}
                                    onChange={e => setEqDataAquisicao(e.target.value)}
                                    className="w-full bg-zinc-900 border border-zinc-800 focus:border-sky-500 rounded-xl px-3.5 py-2.5 text-sm font-mono text-zinc-200 scheme-dark outline-none"
                                />
                            </div>

                            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-sky-950/20 border border-sky-500/25 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={eqRegistrarCapex}
                                    onChange={e => setEqRegistrarCapex(e.target.checked)}
                                    className="w-4 h-4 accent-sky-500"
                                />
                                <span className="text-xs font-bold text-sky-200">
                                    Registrar também como CAPEX (saída) no Fluxo de Caixa desta data
                                </span>
                            </label>

                            {Number(eqValor) > 0 && Number(eqVidaUtil) > 0 && (
                                <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs flex justify-between items-center">
                                    <span className="text-zinc-400">Depreciação automática no DRE:</span>
                                    <strong className="text-amber-400 font-mono">
                                        {formatCurrency(Math.max(0, (Number(eqValor) - (Number(eqResidual) || 0)) / (Number(eqVidaUtil) || 36)))}/mês
                                    </strong>
                                </div>
                            )}

                            <div className="flex gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setEquipModalOpen(false)}
                                    className="flex-1 py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-xs font-bold uppercase text-zinc-300 cursor-pointer"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingEquip}
                                    className="flex-1 py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
                                >
                                    {savingEquip ? 'Salvando...' : 'Cadastrar Equipamento'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function FinanceiroPage() {
    return (
        <Suspense
            fallback={
                <div className="p-12 flex flex-col items-center justify-center min-h-[60vh] gap-3">
                    <Loader2 className="animate-spin text-orange-500" size={36} />
                    <p className="text-xs font-black uppercase tracking-widest text-zinc-500">
                        Carregando Módulo Financeiro...
                    </p>
                </div>
            }
        >
            <FinanceiroContent />
        </Suspense>
    );
}
