'use client';

import { useState, useEffect, Suspense } from 'react';
import { toast } from 'sonner';
import { useRouter, useSearchParams } from 'next/navigation';
import { Save, Loader2, ArrowLeft, Search, DollarSign, Package, Calendar, Trash2, Plus, Minus, AlertTriangle, CheckCircle2, User, Copy, RefreshCw, UserCheck, Sparkles, ArrowRight, MessageCircle, ExternalLink, Sliders, X } from 'lucide-react';
import Link from 'next/link';
import { usePermission } from '@/hooks/usePermission';
import { generatePixPayload } from '@/lib/pix';
import { isRodrigoPintor } from '@/lib/painters';
import { calculateDirectProductionCost } from '@/lib/pricing';

interface CatalogItem {
    id: number;
    Figura: string;
    codigo?: string;
    pronta_entrega?: boolean;
    studio: string;
    categoria?: string;
    categoria_id?: number | null;
    is_outros?: boolean;
    "Estilizado (R$)": number;
    "Colorido (R$)": number;
    resina_kg: number;
    horas_impressao?: number;
    horas_pintura: number;
    custo_producao: number;
    is_campanha?: boolean;
    preco_fixo_campanha?: number;
    desconto_campanha?: number;
}

interface CartItem extends CatalogItem {
    quantidade: number;
    valor_final: number; // Valor Total selecionado (já com markup se for crédito)
    selectedTier: 'estilizado' | 'colorido';
    material?: 'Resina' | 'PLA';
    original_resina_kg?: number;
    original_custo_producao?: number;
    altura_cm?: number;
    largura_cm?: number;
    profundidade_cm?: number;
    custom_cost_configured?: boolean;
    custom_unit_pix_price?: number;
}

function NewSaleContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { user } = usePermission();
    const [items, setItems] = useState<CatalogItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [estoqueResina, setEstoqueResina] = useState(0);
    const [settings, setSettings] = useState<any>(null);

    const [vendedores, setVendedores] = useState<{ email: string; nome?: string; roles?: string[] }[]>([]);
    const [vendedorSelecionado, setVendedorSelecionado] = useState('');
    const [submitting, setSubmitting] = useState(false);

    // Cart and Form
    const [cart, setCart] = useState<CartItem[]>([]);
    const [cliente, setCliente] = useState('');
    const [clienteContato, setClienteContato] = useState('');
    const [dataVenda, setDataVenda] = useState(new Date().toISOString().split('T')[0]);
    const [canal, setCanal] = useState('Whatsapp');
    const [pinturaFreelancer, setPinturaFreelancer] = useState(false);
    const [pintorNome, setPintorNome] = useState('');
    const [observacao, setObservacao] = useState('');

    // Entrega/Frete
    const [metodoEntrega, setMetodoEntrega] = useState<'retirada' | 'envio'>('retirada');
    const [valorFrete, setValorFrete] = useState<string>('');
    const [cepDestino, setCepDestino] = useState('');
    const [isCalculatingShipping, setIsCalculatingShipping] = useState(false);
    const [shippingQuotes, setShippingQuotes] = useState<any[]>([]);

    const [showPaymentOptions, setShowPaymentOptions] = useState(false);
    const [paymentMethod, setPaymentMethod] = useState<'pix' | 'credit'>('pix');
    const [completedSaleData, setCompletedSaleData] = useState<{
        id: number;
        access_token?: string;
        link_pagamento: string | null;
        total: number;
        method: 'pix' | 'credit';
        checkout_id?: string;
        data_venda?: string;
        metodo_entrega?: 'retirada' | 'envio';
        items?: { nome: string; quantidade: number; pronta_entrega?: boolean }[];
    } | null>(null);

    // Coupon States
    const [cupomCodigo, setCupomCodigo] = useState('');
    const [cupomAplicado, setCupomAplicado] = useState<any>(null);
    const [cupomErro, setCupomErro] = useState('');
    const [isValidatingCupom, setIsValidatingCupom] = useState(false);

    const [isMounted, setIsMounted] = useState(false);

    // CRM / Clientes States
    const [clienteId, setClienteId] = useState<string | null>(null);
    const [customerSuggestions, setCustomerSuggestions] = useState<any[]>([]);
    const [isSearchingCustomers, setIsSearchingCustomers] = useState(false);

    // Address & Tax states for NF-e billing in manual sales
    const [cpf, setCpf] = useState('');
    const [cep, setCep] = useState('');
    const [logradouro, setLogradouro] = useState('');
    const [numero, setNumero] = useState('');
    const [bairro, setBairro] = useState('');
    const [cidade, setCidade] = useState('');
    const [uf, setUf] = useState('');
    const [showBilling, setShowBilling] = useState(false);

    // Auto-fill address details only when user types an 8-digit CEP (prevents overwriting CRM addresses on general CEPs)
    const handleCepChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const cleanCep = e.target.value.replace(/\D/g, '').substring(0, 8);
        setCep(cleanCep);
        if (cleanCep.length === 8) {
            fetch(`https://viacep.com.br/ws/${cleanCep}/json/`)
                .then(res => res.json())
                .then(data => {
                    if (data && !data.erro) {
                        if (data.logradouro) setLogradouro(data.logradouro);
                        if (data.bairro) setBairro(data.bairro);
                        if (data.localidade) setCidade(data.localidade);
                        if (data.uf) setUf(data.uf);
                    }
                })
                .catch(err => console.error('Erro ao buscar CEP:', err));
        }
    };

    const handleCpfChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        let value = e.target.value.replace(/\D/g, '');
        if (value.length <= 11) {
            // CPF Mask
            value = value
                .replace(/(\d{3})(\d)/, '$1.$2')
                .replace(/(\d{3})(\d)/, '$1.$2')
                .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
        } else {
            // CNPJ Mask
            value = value.substring(0, 14)
                .replace(/^(\d{2})(\d)/, '$1.$2')
                .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
                .replace(/\.(\d{3})(\d)/, '.$1/$2')
                .replace(/(\d{4})(\d)/, '$1-$2');
        }
        setCpf(value);
    };

    const isFinanceOrAdmin = user?.roles?.some(r => r === 'admin' || r === 'finance');

    useEffect(() => {
        setIsMounted(true);
        fetchSettings();
        if (isFinanceOrAdmin) {
            fetchVendedores();
        }

        // Prepopulate from search params if duplicating/adding to a sale
        const paramClienteNome = searchParams.get('cliente_nome');
        const paramClienteContato = searchParams.get('cliente_contato');
        const paramClienteId = searchParams.get('cliente_id');
        const paramVendedor = searchParams.get('vendedor');
        const paramCanal = searchParams.get('canal');
        const paramMetodoEntrega = searchParams.get('metodo_entrega');
        const paramDataVenda = searchParams.get('data_venda');

        if (paramClienteNome) setCliente(paramClienteNome);
        if (paramClienteContato) setClienteContato(paramClienteContato);
        if (paramClienteId) setClienteId(paramClienteId);
        if (paramVendedor) setVendedorSelecionado(paramVendedor);
        if (paramCanal) setCanal(paramCanal);
        if (paramMetodoEntrega === 'retirada' || paramMetodoEntrega === 'envio') {
            setMetodoEntrega(paramMetodoEntrega);
        }
        if (paramDataVenda) setDataVenda(paramDataVenda);
    }, [user, isFinanceOrAdmin, searchParams]);

    useEffect(() => {
        if (user?.email && !vendedorSelecionado) {
            setVendedorSelecionado(user.email);
        }
    }, [user, vendedorSelecionado]);

    useEffect(() => {
        const timer = setTimeout(() => {
            fetchCatalog(search);
        }, 300);
        return () => clearTimeout(timer);
    }, [search]);

    const fetchCustomerSuggestions = async (query: string) => {
        setIsSearchingCustomers(true);
        try {
            const res = await fetch(`/api/admin/customers?q=${encodeURIComponent(query)}`);
            const data = await res.json();
            setCustomerSuggestions(data);
        } catch (err) {
            console.error('Erro ao buscar sugestões de clientes:', err);
        } finally {
            setIsSearchingCustomers(false);
        }
    };

    useEffect(() => {
        if (cliente.length > 2 && !clienteId) {
            const delayDebounceFn = setTimeout(() => {
                fetchCustomerSuggestions(cliente);
            }, 300);
            return () => clearTimeout(delayDebounceFn);
        } else {
            setCustomerSuggestions([]);
        }
    }, [cliente, clienteId]);

    const fetchSettings = async () => {
        try {
            const res = await fetch('/api/admin/settings');
            const data = await res.json();
            if (res.ok) {
                setSettings(data);
                setEstoqueResina(data.estoque_resina_kg || 0);
            }
        } catch (err) {
            console.error('Erro ao buscar estoque:', err);
        }
    };

    const fetchVendedores = async () => {
        try {
            const res = await fetch('/api/admin/users');
            if (res.ok) {
                const data = await res.json();
                setVendedores(data);
            }
        } catch (err) {
            console.error('Erro ao buscar vendedores:', err);
        }
    };

    const fetchCatalog = async (query = '') => {
        setLoading(true);
        try {
            const url = query ? `/api/admin/catalog-prices?search=${encodeURIComponent(query)}` : '/api/admin/catalog-prices';
            const res = await fetch(url);
            const data = await res.json();
            if (res.ok) setItems(data);
        } catch (err) {
            toast.error('Erro ao carregar catálogo');
        } finally {
            setLoading(false);
        }
    };

    const isOutrosCatalogItem = (item: CatalogItem | CartItem) => Boolean(
        item.is_outros ||
        (item.categoria && item.categoria.toLowerCase() === 'outros') ||
        item.categoria_id === 0 ||
        (item.studio && (item.studio.toLowerCase() === 'outros' || item.studio.toLowerCase() === 'custom')) ||
        Number(item.id) <= 0
    );

    // Estados do Modal de Custos Exclusivos de Produção (Categoria Outros / Custom)
    const [customCostModalItem, setCustomCostModalItem] = useState<CatalogItem | CartItem | null>(null);
    const [customCostIsEditingCart, setCustomCostIsEditingCart] = useState(false);
    const [customModalQty, setCustomModalQty] = useState<number>(1);
    const [customModalTier, setCustomModalTier] = useState<'estilizado' | 'colorido'>('colorido');
    const [customModalUnitPrice, setCustomModalUnitPrice] = useState<string>('');
    const [customModalResinaKg, setCustomModalResinaKg] = useState<string>('0');
    const [customModalHorasImp, setCustomModalHorasImp] = useState<string>('0');
    const [customModalHorasPint, setCustomModalHorasPint] = useState<string>('0');
    const [customModalDirectCost, setCustomModalDirectCost] = useState<string>('');
    const [customModalMaterial, setCustomModalMaterial] = useState<'Resina' | 'PLA'>('Resina');

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && customCostModalItem) {
                setCustomCostModalItem(null);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [customCostModalItem]);

    const openCustomCostModal = (item: CatalogItem | CartItem, isEditingExistingCart = false) => {
        const existingInCart = cart.find(c => c.id === item.id);
        const source = isEditingExistingCart && existingInCart ? existingInCart : item;
        const isOutros = isOutrosCatalogItem(source);
        const alreadyConfigured = Boolean((source as CartItem).custom_cost_configured);

        const defaultTier: 'estilizado' | 'colorido' = (source as CartItem).selectedTier || 'colorido';
        const qty = (source as CartItem).quantidade || 1;
        const baseUnitPix = (source as CartItem).custom_unit_pix_price !== undefined
            ? (source as CartItem).custom_unit_pix_price!
            : (isEditingExistingCart && existingInCart
                ? Number(((existingInCart.valor_final || 0) / qty).toFixed(2))
                : (defaultTier === 'estilizado' ? (source["Estilizado (R$)"] || 0) : (source["Colorido (R$)"] || source["Estilizado (R$)"] || 0)));

        const sourceMaterial: 'Resina' | 'PLA' = (source as CartItem).material || 'Resina';
        setCustomCostModalItem(source);
        setCustomCostIsEditingCart(isEditingExistingCart || !!existingInCart);
        setCustomModalQty(qty);
        setCustomModalTier(defaultTier);
        setCustomModalMaterial(sourceMaterial);
        setCustomModalUnitPrice(baseUnitPix > 0 ? String(baseUnitPix) : '');

        // Para itens da categoria Outros ainda não configurados na venda, iniciamos zerados (0 kg / 0h) para nunca sujar o dashboard com metadados antigos do catálogo
        if (isOutros && !alreadyConfigured) {
            setCustomModalResinaKg('0');
            setCustomModalHorasImp('0');
            setCustomModalHorasPint('0');
            setCustomModalDirectCost('');
        } else {
            setCustomModalResinaKg(sourceMaterial === 'PLA' ? '0' : String(source.resina_kg ?? 0));
            setCustomModalHorasImp(String(source.horas_impressao ?? 0));
            setCustomModalHorasPint(String(source.horas_pintura ?? 0));
            const effectiveResinaForCheck = sourceMaterial === 'PLA' ? 0 : (Number(source.resina_kg) || 0);
            const effectiveHorasForCheck = Number(source.horas_impressao) || 0;
            const calcFromParams = sourceMaterial === 'PLA'
                ? Math.ceil(effectiveHorasForCheck * (Number(settings?.custo_h_impressao) || 2.5))
                : (settings
                    ? calculateDirectProductionCost(effectiveResinaForCheck, effectiveHorasForCheck, settings)
                    : Math.ceil(effectiveResinaForCheck * 190 + effectiveHorasForCheck * 2.5));
            if (alreadyConfigured && source.custo_producao !== calcFromParams) {
                setCustomModalDirectCost(String(source.custo_producao || 0));
            } else {
                setCustomModalDirectCost('');
            }
        }
    };

    const handleConfirmCustomCostModal = () => {
        if (!customCostModalItem) return;

        const qty = Math.max(1, Number(customModalQty) || 1);
        const unitPixPrice = Number(String(customModalUnitPrice).replace(',', '.')) || 0;
        const resinaKg = customModalMaterial === 'PLA' ? 0 : Math.max(0, Number(String(customModalResinaKg).replace(',', '.')) || 0);
        const horasImp = Math.max(0, Number(String(customModalHorasImp).replace(',', '.')) || 0);
        const horasPint = Math.max(0, Number(String(customModalHorasPint).replace(',', '.')) || 0);

        const autoCalcCost = customModalMaterial === 'PLA'
            ? Math.ceil(horasImp * (Number(settings?.custo_h_impressao) || 2.5))
            : (settings
                ? calculateDirectProductionCost(resinaKg, horasImp, settings)
                : Math.ceil(resinaKg * 190 + horasImp * 2.5));
        const hasDirectCost = customModalDirectCost.trim() !== '';
        const unitProductionCost = hasDirectCost
            ? Math.max(0, Number(String(customModalDirectCost).replace(',', '.')) || 0)
            : autoCalcCost;

        const taxaCard = settings?.taxa_cartao || 1.15;
        const isOutros = isOutrosCatalogItem(customCostModalItem);
        const finalUnitPrice = paymentMethod === 'credit' && !isOutros
            ? Number((unitPixPrice * taxaCard).toFixed(2))
            : unitPixPrice;

        const origResina = customModalMaterial === 'PLA'
            ? ((customCostModalItem as CartItem).original_resina_kg ?? customCostModalItem.resina_kg)
            : resinaKg;
        const origCusto = customModalMaterial === 'PLA'
            ? ((customCostModalItem as CartItem).original_custo_producao ?? customCostModalItem.custo_producao)
            : unitProductionCost;

        const updatedCartItem: CartItem = {
            ...customCostModalItem,
            quantidade: qty,
            selectedTier: customModalTier,
            material: customModalMaterial,
            original_resina_kg: origResina,
            original_custo_producao: origCusto,
            resina_kg: resinaKg,
            horas_impressao: horasImp,
            horas_pintura: horasPint,
            custo_producao: unitProductionCost,
            custom_cost_configured: true,
            custom_unit_pix_price: unitPixPrice,
            valor_final: Number((finalUnitPrice * qty).toFixed(2))
        };

        setCart(prev => {
            const exists = prev.some(i => i.id === customCostModalItem.id);
            if (exists) {
                return prev.map(i => i.id === customCostModalItem.id ? updatedCartItem : i);
            }
            return [...prev, updatedCartItem];
        });

        setSearch('');
        setShippingQuotes([]);
        setCustomCostModalItem(null);
        toast.success(`Custos exclusivos de "${customCostModalItem.Figura}" aplicados para esta venda!`);
    };

    const getItemUnitPrice = (item: CatalogItem | CartItem, tier: 'estilizado' | 'colorido', method = paymentMethod) => {
        const taxaCard = settings?.taxa_cartao || 1.15;
        if ((item as CartItem).custom_cost_configured && (item as CartItem).custom_unit_pix_price !== undefined) {
            const customBase = (item as CartItem).custom_unit_pix_price!;
            const isOutros = isOutrosCatalogItem(item);
            return method === 'credit' ? (isOutros ? customBase : Number((customBase * taxaCard).toFixed(2))) : customBase;
        }
        const tierPrice = tier === 'estilizado' ? (item["Estilizado (R$)"] || 0) : (item["Colorido (R$)"] || item["Estilizado (R$)"] || 0);
        const isOutros = isOutrosCatalogItem(item);
        return method === 'credit' ? (isOutros ? tierPrice : Number((tierPrice * taxaCard).toFixed(2))) : tierPrice;
    };

    const addToCart = (item: CatalogItem) => {
        // Se for item da categoria Outros / Custom, abre o modal para digitar os custos exclusivos desta venda
        if (isOutrosCatalogItem(item)) {
            openCustomCostModal(item, false);
            return;
        }

        if (cart.find(i => i.id === item.id)) {
            updateItemQuantity(item.id, cart.find(i => i.id === item.id)!.quantidade + 1);
        } else {
            const defaultTier: 'estilizado' | 'colorido' = 'colorido';
            const unitPrice = getItemUnitPrice(item, defaultTier);
            
            setCart([...cart, { 
                ...item, 
                quantidade: 1, 
                selectedTier: defaultTier,
                material: 'Resina',
                original_resina_kg: item.resina_kg,
                original_custo_producao: item.custo_producao,
                valor_final: Number((unitPrice * 1).toFixed(2)) 
            }]);
        }
        setSearch('');
        setShippingQuotes([]);
        toast.success(`${item.Figura} adicionado ao carrinho`);
    };

    // Efeito para sincronizar todos os itens do carrinho quando mudar o método global de pagamento
    useEffect(() => {
        if (cart.length === 0) return;
        
        setCart(prev => prev.map(i => {
            const unitPrice = getItemUnitPrice(i, i.selectedTier);
            return { ...i, valor_final: Number((unitPrice * i.quantidade).toFixed(2)) };
        }));
    }, [paymentMethod, settings?.taxa_cartao]);

    const removeFromCart = (id: number) => {
        setCart(cart.filter(i => i.id !== id));
        setShippingQuotes([]);
    };

    const updateItemQuantity = (id: number, qty: number) => {
        if (qty < 1) return;
        setCart(cart.map(i => {
            if (i.id === id) {
                const unitPrice = getItemUnitPrice(i, i.selectedTier);
                return { ...i, quantidade: qty, valor_final: Number((unitPrice * qty).toFixed(2)) };
            }
            return i;
        }));
        setShippingQuotes([]);
    };

    const updateItemTier = (id: number, tier: 'estilizado' | 'colorido') => {
        setCart(cart.map(i => {
            if (i.id === id) {
                const unitPrice = getItemUnitPrice(i, tier);
                return { ...i, selectedTier: tier, valor_final: Number((unitPrice * i.quantidade).toFixed(2)) };
            }
            return i;
        }));
    };

    const updateItemMaterial = (id: number, material: 'Resina' | 'PLA') => {
        setCart(cart.map(i => {
            if (i.id !== id) return i;
            const origResina = i.original_resina_kg ?? i.resina_kg;
            const origCusto = i.original_custo_producao ?? i.custo_producao;
            if (material === 'PLA') {
                const custoImpressaoOnly = Math.ceil((Number(i.horas_impressao) || 0) * (Number(settings?.custo_h_impressao) || 1));
                return {
                    ...i,
                    material: 'PLA',
                    original_resina_kg: origResina,
                    original_custo_producao: origCusto,
                    resina_kg: 0,
                    custo_producao: custoImpressaoOnly
                };
            }
            const restoredResina = origResina ?? 0;
            const restoredHorasImp = Number(i.horas_impressao) || 0;
            const restoredCusto = origCusto ?? (settings
                ? calculateDirectProductionCost(restoredResina, restoredHorasImp, settings)
                : Math.ceil(restoredResina * 190 + restoredHorasImp * 2.5));
            return {
                ...i,
                material: 'Resina',
                resina_kg: restoredResina,
                custo_producao: restoredCusto
            };
        }));
    };

    const updateItemPrice = (id: number, price: number) => {
        setCart(cart.map(i => i.id === id ? { ...i, valor_final: price } : i));
    };

    const updateItemCost = (id: number, unitCost: number) => {
        const safeCost = Math.max(0, Number.isFinite(unitCost) ? unitCost : 0);
        setCart(cart.map(i => i.id === id ? { ...i, custo_producao: safeCost, custom_cost_configured: true } : i));
    };

    const getDescontoTotal = () => {
        if (!cupomAplicado) return 0;
        let totalElegivel = 0;
        cart.forEach(item => { if (!item.is_campanha) totalElegivel += item.valor_final; });
        if (totalElegivel === 0) return 0;
        
        // Verifica valor minimo
        if (cupomAplicado.valor_minimo && totalElegivel < cupomAplicado.valor_minimo) return 0;

        if (cupomAplicado.tipo === 'porcentagem') {
            let desconto = totalElegivel * (cupomAplicado.valor / 100);
            if (cupomAplicado.desconto_maximo) {
                desconto = Math.min(desconto, cupomAplicado.desconto_maximo);
            }
            return desconto;
        }
        return Math.min(cupomAplicado.valor, totalElegivel);
    };

    const descontoDaVenda = getDescontoTotal();
    const totalCartSum = cart.reduce((acc, i) => acc + (i.valor_final || 0), 0) - descontoDaVenda;
    const taxaMarkup = settings?.taxa_cartao || 1.15;
    
    // Para fins de comissão e lucro real, se for crédito, removemos a taxa do cartão do montante
    const totalVendaBase = paymentMethod === 'credit' ? (totalCartSum / taxaMarkup) : totalCartSum;

    const freteSomar = metodoEntrega === 'envio' ? (Number(valorFrete.replace(',', '.')) || 0) : 0;
    const totalVenda = totalCartSum + freteSomar;

    const totalResinaNecessaria = cart.reduce((acc, i) => acc + (i.resina_kg * i.quantidade), 0);
    const temEstoqueSuficiente = totalResinaNecessaria <= estoqueResina;

    // Novos cálculos dinâmicos de lucro e custos
    const totalCustoProducao = cart.reduce((acc, i) => acc + ((i.custo_producao || 0) * i.quantidade), 0);
    const totalFreelancer = pinturaFreelancer ? cart.reduce((acc, i) => {
        const hPinturaEfetiva = i.selectedTier === 'estilizado' ? 0.33 : (i.horas_pintura || 0);
        return acc + (Math.ceil(hPinturaEfetiva * (settings?.custo_h_pintura || 50)) * i.quantidade);
    }, 0) : 0;
    const OWNER_EMAIL = 'rcssposito@gmail.com';
    const emailComissao = vendedorSelecionado || user?.email;
    const rawVendedor = vendedores.find(v => v.email === emailComissao)?.nome || emailComissao || '';
    const nomeVendedorComissao = rawVendedor.toLowerCase().includes('rodrigo') ? '@frangatoys' : rawVendedor;
    const totalComissao = (emailComissao && emailComissao.toLowerCase() !== OWNER_EMAIL.toLowerCase()) ? Math.round(totalVendaBase * 0.15) : 0;
    const lucroEstimado = totalVendaBase - totalCustoProducao - totalFreelancer - totalComissao;

    const fetchShippingQuotes = async () => {
        if (!cepDestino || cepDestino.replace(/\D/g, '').length !== 8) {
            toast.error('Informe um CEP válido');
            return;
        }
        if (cart.length === 0) {
            toast.error('Carrinho vazio');
            return;
        }

        setIsCalculatingShipping(true);
        try {
            // Geolocalização no cliente (browser) para evitar erro 429 de IP compartilhado na nuvem
            let destLat: number | undefined;
            let destLng: number | undefined;
            try {
                const cleanCep = cepDestino.replace(/\D/g, '');
                const geoRes = await fetch(`https://cep.awesomeapi.com.br/json/${cleanCep}`);
                if (geoRes.ok) {
                    const geoData = await geoRes.json();
                    if (geoData.lat && geoData.lng) {
                        destLat = parseFloat(geoData.lat);
                        destLng = parseFloat(geoData.lng);
                    }
                }
            } catch (geoErr) {
                console.error('Erro de geolocalização no cliente (admin):', geoErr);
            }

            // Volume Simples (Somando cubagem simulada)
            const nVlPeso = cart.reduce((acc, i) => acc + ((i.original_resina_kg || i.resina_kg || 0.1) * i.quantidade), 0);
            const nVlComprimento = Math.max(...cart.map(i => i.profundidade_cm || 15));
            const nVlAltura = cart.reduce((acc, i) => acc + ((i.altura_cm || 2) * i.quantidade), 0);
            const nVlLargura = Math.max(...cart.map(i => i.largura_cm || 10));

            const res = await fetch('/api/admin/shipping/quote', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    sCepDestino: cepDestino,
                    nVlPeso,
                    nVlComprimento,
                    nVlAltura,
                    nVlLargura,
                    destLat,
                    destLng
                })
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Falha ao cotar');

            setShippingQuotes(data);
            toast.success('Cotações recebidas!');
        } catch (error: any) {
            toast.error(error.message);
        } finally {
            setIsCalculatingShipping(false);
        }
    };

    const handleApplyCoupon = async () => {
        if (!cupomCodigo.trim()) return;
        setIsValidatingCupom(true);
        setCupomErro('');
        try {
            const res = await fetch('/api/public/checkout/coupon', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ codigo: cupomCodigo })
            });
            const data = await res.json();
            if (data.error) {
                setCupomErro(data.error);
                setCupomAplicado(null);
            } else {
                const cupom = data.cupom;
                // Validação imediata do valor mínimo no frontend
                let totalElegivelAtual = 0;
                cart.forEach(item => { if (!item.is_campanha) totalElegivelAtual += item.valor_final; });

                if (cupom.valor_minimo && totalElegivelAtual < cupom.valor_minimo) {
                    setCupomErro(`Este cupom exige compras acima de R$ ${cupom.valor_minimo.toFixed(2)} em produtos elegíveis.`);
                    setCupomAplicado(null);
                } else {
                    setCupomAplicado(cupom);
                    setCupomErro('');
                    toast.success(`Cupom ${cupom.codigo} aplicado!`);
                }
            }
        } catch (error: any) {
            setCupomErro('Erro ao validar cupom');
        } finally {
            setIsValidatingCupom(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (cart.length === 0) {
            toast.error('O carrinho está vazio');
            return;
        }

        setSubmitting(true);
        try {
            const checkoutId = crypto.randomUUID();
            let mpLink = null;

            let finalClienteId = clienteId;

            // Se o cliente não existe (não tem ID vinculado), criamos um novo cadastro automático
            if (!finalClienteId && cliente && clienteContato) {
                try {
                    const customerRes = await fetch('/api/admin/customers', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            nome: cliente,
                            telefone: clienteContato,
                            cpf: cpf || null,
                            cep: cep || null,
                            logradouro: logradouro || null,
                            numero: numero || null,
                            bairro: bairro || null,
                            cidade: cidade || null,
                            uf: uf || null
                        })
                    });
                    const customerData = await customerRes.json();
                    if (customerData.id) {
                        finalClienteId = customerData.id;
                        setClienteId(finalClienteId);
                    }
                } catch (err) {
                    console.error('Falha ao registrar novo cliente no CRM:', err);
                }
            }

            const cartComDesconto = cart.map(item => {
                if (cupomAplicado && !item.is_campanha && descontoDaVenda > 0) {
                    const totalElegivel = cart.filter(i => !i.is_campanha).reduce((acc, i) => acc + i.valor_final, 0);
                    const proporcao = item.valor_final / totalElegivel;
                    const itemDesconto = descontoDaVenda * proporcao;
                    return { ...item, valor_final: Number((item.valor_final - itemDesconto).toFixed(2)) };
                }
                return item;
            });

            // Se for crédito, primeiro criamos a Sessão no Mercado Pago
            if (paymentMethod === 'credit') {
                const mpRes = await fetch('/api/admin/checkout/mp', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        carrinho: cartComDesconto.map(i => ({
                            ...i,
                            valor_final: i.valor_final
                        })),
                        cliente_nome: cliente,
                        reference_id: checkoutId,
                        valor_frete: freteSomar
                    })
                });

                if (mpRes.ok) {
                    const mpData = await mpRes.json();
                    mpLink = mpData.init_point || '';
                } else {
                    toast.error('Não foi possível gerar o link de cartão no MP, mas a venda será registrada.');
                }
            }

            const res = await fetch('/api/admin/sales', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    carrinho: cartComDesconto.map(i => {
                        const valorFinalItem = i.valor_final;
                        
                        return {
                            id: i.id,
                            nome: i.Figura,
                            quantidade: i.quantidade,
                            valor_final: valorFinalItem,
                            resina_kg: i.resina_kg,
                            horas_impressao: i.horas_impressao,
                            horas_pintura: i.horas_pintura,
                            custo_producao_unitario: i.custo_producao,
                            custom_cost_configured: !!i.custom_cost_configured,
                            material: i.material || 'Resina'
                        };
                    }),
                    cliente_nome: cliente,
                    cliente_contato: clienteContato,
                    canal_venda: canal,
                    data_venda: dataVenda,
                    pintura_freelancer: pinturaFreelancer,
                    pintor_nome: pintorNome || null,
                    valor_frete: freteSomar,
                    vendedor: vendedorSelecionado || user?.email || '',
                    observacao,
                    link_pagamento: mpLink,
                    checkout_id: checkoutId,
                    cliente_id: finalClienteId,
                    metodo_entrega: metodoEntrega,
                    cupom_codigo: cupomAplicado?.codigo,
                    cpf: cpf || null,
                    cep: cep || null,
                    logradouro: logradouro || null,
                    numero: numero || null,
                    bairro: bairro || null,
                    cidade: cidade || null,
                    uf: uf || null
                }),
            });

            if (!res.ok) {
                const errData = await res.json();
                throw new Error(errData.error || 'Erro ao registrar');
            }

            const insertedSales = await res.json();
            const firstSaleId = insertedSales[0]?.id;

            toast.success('Venda registrada com sucesso!');

            // Exibe a UI de sucesso localmente com botão do recibo:
            setCompletedSaleData({
                id: firstSaleId,
                access_token: insertedSales[0]?.access_token,
                link_pagamento: mpLink || null,
                total: totalVenda,
                method: paymentMethod,
                checkout_id: checkoutId,
                data_venda: dataVenda,
                metodo_entrega: metodoEntrega,
                items: cart.map(i => ({
                    nome: i.Figura,
                    quantidade: i.quantidade,
                    pronta_entrega: Boolean(i.pronta_entrega),
                })),
            });

        } catch (err: any) {
            toast.error(err.message || 'Erro ao salvar venda');
        } finally {
            setSubmitting(false);
        }
    };

    if (completedSaleData) {
        const pixCode = completedSaleData.method === 'pix' ? generatePixPayload("contato@frangatoys.com.br", "Bianca Machado Mastrocollo", completedSaleData.total, completedSaleData.checkout_id) : null;

        const handleCopy = (text: string, type: string) => {
            navigator.clipboard.writeText(text);
            toast.success(`${type} copiado para a área de transferência!`);
        };

        const handleSendWhatsAppClient = () => {
            const clientWhatsApp = clienteContato.replace(/\D/g, '');
            if (!clientWhatsApp || clientWhatsApp.length < 10) {
                toast.error('O número de contato do cliente parece inválido.');
                return;
            }
            const waPhone = (clientWhatsApp.length === 10 || clientWhatsApp.length === 11)
                ? `55${clientWhatsApp}`
                : clientWhatsApp;
            const trackingIdentifier = completedSaleData?.access_token || clientWhatsApp;
            const primeiroNome = cliente ? cliente.trim().split(' ')[0] : 'Cliente';

            const saleItems = completedSaleData.items || [];
            const itemSummary = saleItems.length > 0
                ? saleItems.map(i => `• ${i.quantidade}x ${i.nome}`).join('\n')
                : '';

            const isAllProntaEntrega = saleItems.length > 0 && saleItems.every(i => Boolean(i.pronta_entrega));
            let textoPrevisaoEntrega: string;
            let textoRodape: string;

            if (isAllProntaEntrega) {
                textoPrevisaoEntrega = completedSaleData.metodo_entrega === 'retirada'
                    ? '*Previsão de entrega:* Pronta entrega — disponível para retirada em até 24h úteis após a confirmação do pagamento'
                    : '*Previsão de entrega:* Pronta entrega — envio em até 24h úteis após a confirmação do pagamento';
                textoRodape = 'Sua peça já está pronta em nosso estoque. Agradecemos a preferência!';
            } else {
                const rawDateStr = (completedSaleData.data_venda || dataVenda || '').trim();
                const dateOnlyMatch = rawDateStr.match(/^(\d{4}-\d{2}-\d{2})(?:$|[T ]00:00:00(?:\.0+)?(?:Z|\+00(?::?00)?)?$)/);
                const dataBase = dateOnlyMatch
                    ? new Date(`${dateOnlyMatch[1]}T12:00:00Z`)
                    : (rawDateStr ? new Date(rawDateStr) : new Date());
                const dataEntrega = new Date(dataBase);
                dataEntrega.setDate(dataEntrega.getDate() + 45);
                const dataEntregaFormatada = dataEntrega.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
                textoPrevisaoEntrega = `*Previsão de entrega:* até ${dataEntregaFormatada} (prazo de até 45 dias)`;
                textoRodape = 'Seu pedido já entrou na nossa fila de produção. Agradecemos a preferência!';
            }

            const msgCliente =
                `Olá, ${primeiroNome}! Seu pedido na Franga Toys foi recebido com sucesso! 🐥\n\n` +
                (itemSummary ? `*Resumo do Pedido #${completedSaleData.id}:*\n${itemSummary}\n\n` : `*Pedido #${completedSaleData.id}*\n\n`) +
                `*Total:* R$ ${(completedSaleData.total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}\n` +
                `${textoPrevisaoEntrega}\n\n` +
                `Você pode acompanhar o status do seu pedido e o pagamento no seu painel:\n${window.location.origin}/rastreio/${trackingIdentifier}\n\n` +
                `Recibo oficial:\n${window.location.origin}/recibo/${trackingIdentifier}\n\n` +
                textoRodape;

            const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
            const baseUrl = isMobile ? 'https://api.whatsapp.com/send' : 'https://web.whatsapp.com/send';
            const waClientLink = `${baseUrl}?phone=${waPhone}&text=${encodeURIComponent(msgCliente)}`;
            window.open(waClientLink, '_blank');
        };

        return (
            <div className="min-h-screen bg-black text-white p-4 md:p-8 flex items-center justify-center relative overflow-hidden">
                <div className="absolute inset-0 pointer-events-none opacity-20 z-0">
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[60%] h-[60%] bg-emerald-900/10 rounded-full blur-[200px]" />
                </div>
                
                <div className="relative z-10 bg-zinc-950/80 backdrop-blur-md border border-emerald-500/30 p-8 rounded-3xl max-w-md w-full text-center space-y-6 shadow-xl">
                    <div className="w-20 h-20 bg-zinc-900 text-emerald-400 rounded-full flex items-center justify-center mx-auto mb-4 border border-emerald-500/30 shadow-sm">
                        <CheckCircle2 size={40} />
                    </div>
                    <div className="space-y-1">
                        <h2 className="text-3xl font-black tracking-tight text-emerald-400">Venda Registrada!</h2>
                        <p className="text-emerald-500/70 text-sm font-medium">Enviada ao Kanban (Aguardando Pagamento).</p>
                    </div>

                    {completedSaleData?.method === 'pix' && pixCode && (
                        <div className="bg-black/60 border border-emerald-500/30 p-5 rounded-2xl text-left space-y-3 shadow-inner">
                            <div className="flex justify-between items-center">
                                <label className="text-[11px] font-black text-emerald-500 tracking-widest uppercase">PIX COPIA E COLA</label>
                                <span className="text-base font-black text-white tracking-tight">R$ {(completedSaleData?.total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                            </div>
                            <div className="flex gap-2">
                                <input
                                    readOnly
                                    value={pixCode}
                                    className="w-full bg-zinc-950 border border-emerald-500/20 rounded-xl px-4 py-3 text-xs text-emerald-400 font-mono outline-none shadow-inner cursor-text"
                                />
                                <button
                                    onClick={() => handleCopy(pixCode, 'PIX')}
                                    className="bg-emerald-600 hover:bg-emerald-500 p-3 rounded-xl text-black transition-colors flex-shrink-0 shadow-sm active:scale-95"
                                    title="Copiar PIX"
                                >
                                    <Copy size={20} />
                                </button>
                            </div>
                        </div>
                    )}

                    {completedSaleData?.method === 'credit' && completedSaleData?.link_pagamento && (
                        <div className="bg-black/60 border border-blue-500/30 p-5 rounded-2xl text-left space-y-3 shadow-inner">
                            <label className="text-[11px] font-black text-blue-400 tracking-widest uppercase">LINK MERCADO PAGO</label>
                            <div className="flex gap-2">
                                <input
                                    readOnly
                                    value={completedSaleData?.link_pagamento}
                                    className="w-full bg-zinc-950 border border-blue-500/20 rounded-xl px-4 py-3 text-xs text-blue-400 font-mono outline-none shadow-inner"
                                />
                                <button
                                    onClick={() => handleCopy(completedSaleData?.link_pagamento as string, 'Link')}
                                    className="bg-blue-600 hover:bg-blue-500 p-3 rounded-xl text-black transition-colors flex-shrink-0 shadow-sm active:scale-95"
                                    title="Copiar Link"
                                >
                                    <Copy size={20} />
                                </button>
                            </div>
                        </div>
                    )}

                    <div className="pt-6 flex flex-col gap-3">
                        <button
                            onClick={handleSendWhatsAppClient}
                            className="w-full bg-emerald-600 hover:bg-emerald-500 text-black font-black py-4 rounded-full flex items-center justify-center gap-2 transition-all shadow-sm uppercase tracking-widest active:scale-95"
                        >
                            <MessageCircle size={22} className="opacity-80" />
                            Enviar para Cliente (WPP)
                        </button>
                        <a
                            href={`/recibo/${completedSaleData?.access_token || completedSaleData?.id}`}
                            target="_blank"
                            className="w-full bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-700 font-black py-4 rounded-full flex items-center justify-center gap-2 transition-all shadow-sm uppercase tracking-widest active:scale-95"
                        >
                            <DollarSign size={22} className="opacity-80" />
                            Ver Imagem (Cartão)
                        </a>
                        <button
                            onClick={() => handleCopy(`${window.location.origin}/rastreio/${completedSaleData?.access_token || clienteContato.replace(/\D/g, '')}`, 'Link de Rastreio')}
                            className="w-full bg-zinc-900/50 hover:bg-zinc-800 text-zinc-400 border border-zinc-800/50 font-bold py-3 rounded-full flex items-center justify-center gap-2 transition-all active:scale-95 text-[10px] uppercase tracking-widest"
                        >
                            <ExternalLink size={16} />
                            Copiar Link de Rastreio
                        </button>
                        <Link
                            href="/admin/kanban"
                            className="w-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 font-bold py-4 rounded-full flex items-center justify-center transition-all uppercase tracking-widest active:scale-95"
                        >
                            Ir para o Kanban
                        </Link>
                        <button
                            onClick={() => {
                                setCompletedSaleData(null);
                                setCart([]);
                                setCliente('');
                                setClienteContato('');
                                setObservacao('');
                                setShowPaymentOptions(false);
                                setCupomAplicado(null);
                                setCupomCodigo('');
                            }}
                            className="w-full bg-transparent hover:text-white text-zinc-500 font-bold py-3 mt-2 flex items-center justify-center transition-colors uppercase text-xs"
                        >
                            <ArrowLeft size={14} className="mr-2" /> Vender Novamente
                        </button>
                    </div>
                </div>
            </div>
        )
    }

    return (
        <div className="min-h-screen bg-[#09090b] text-zinc-100 p-4 md:p-8 relative overflow-hidden selection:bg-orange-500/30 selection:text-orange-200">
            {/* Subtle ambient sheen */}
            <div className="absolute inset-x-0 top-0 h-96 bg-gradient-to-b from-orange-500/[0.03] via-transparent to-transparent pointer-events-none" />

            <div className="max-w-6xl mx-auto relative z-10">
                <div className="flex items-center gap-4 mb-8">
                    <Link href="/admin/sales" className="p-2.5 bg-zinc-900/80 border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 rounded-xl transition-all shadow-sm">
                        <ArrowLeft size={18} />
                    </Link>
                    <div>
                        <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-zinc-100 flex items-center gap-3">
                            Check-Out & Nova Venda
                        </h1>
                        <p className="text-zinc-400 text-xs sm:text-sm mt-0.5">Gere novos orçamentos, calcule cubagem de caixas e registre pedidos do Ateliê.</p>
                    </div>
                </div>

                <div className="grid lg:grid-cols-3 gap-6">

                    {/* COLUNA 1: Seleção de Produtos */}
                    <div className="lg:col-span-1 space-y-6">
                        <div className="bg-zinc-900/40 backdrop-blur-xl border border-zinc-800/60 rounded-2xl p-6 shadow-xl shadow-black/20 relative overflow-hidden">
                            <h2 className="text-xs font-bold uppercase tracking-wider mb-4 flex items-center gap-2.5 text-zinc-100">
                                <Search size={16} className="text-orange-500" /> 1. Buscar Modelos
                            </h2>
                            <div className="relative mb-4">
                                <input
                                    type="text"
                                    placeholder="Nome da figura..."
                                    value={search}
                                    onChange={e => setSearch(e.target.value)}
                                    className="w-full bg-zinc-900/80 border border-zinc-800 hover:border-zinc-700 rounded-xl p-3 pl-4 outline-none focus:border-zinc-600 transition-colors text-xs font-medium text-zinc-100 placeholder-zinc-500"
                                />
                                {loading && <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 animate-spin text-orange-500" size={16} />}
                            </div>

                            <div className="max-h-[500px] overflow-y-auto space-y-2.5 pr-1 custom-scrollbar">
                                {items.length === 0 && !loading && <div className="text-center py-8 text-zinc-600 font-bold text-xs uppercase tracking-widest">Nenhum resultado</div>}
                                {items.slice(0, 30).map(item => (
                                    <button
                                        key={item.id}
                                        onClick={() => addToCart(item)}
                                        className="w-full text-left p-3.5 rounded-2xl bg-zinc-900/30 border border-zinc-800/40 hover:bg-zinc-900/80 hover:border-cyan-500/40 hover:-translate-y-0.5 hover:shadow-lg flex justify-between items-center group transition-all"
                                    >
                                        <div className="flex flex-col gap-1">
                                            <span className="font-bold text-sm text-zinc-300 group-hover:text-cyan-300 transition-colors leading-tight line-clamp-1">{item.Figura}</span>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[10px] text-zinc-500 font-mono bg-zinc-950 px-1.5 py-0.5 rounded shadow-inner">{item.codigo || '--'}</span>
                                                <span className="text-[10px] text-cyan-500/70 font-black tracking-widest uppercase">{item.studio}</span>
                                            </div>
                                        </div>
                                        <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-zinc-950 border border-zinc-800 text-emerald-400 group-hover:border-emerald-500/40 group-hover:bg-emerald-500/10 transition-colors shadow-inner flex-shrink-0">
                                            <Plus size={16} />
                                        </div>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* COLUNA 2 & 3: Carrinho e Dados */}
                    <div className="lg:col-span-2 space-y-6">

                        {/* Status de Resina */}
                        <div className={`p-4 rounded-xl border flex items-center justify-between transition-all backdrop-blur-md ${temEstoqueSuficiente ? 'bg-zinc-900/50 border-emerald-500/20 text-emerald-400' : 'bg-zinc-900/50 border-red-500/20 text-red-400'}`}>
                            <div className="flex items-center gap-4">
                                {temEstoqueSuficiente ? <CheckCircle2 size={24} /> : <AlertTriangle size={24} className="text-red-500 animate-pulse" />}
                                <div>
                                    <div className="text-[10px] uppercase font-black tracking-widest opacity-80 mb-0.5 flex items-center gap-2">
                                        <span>Nível de Resina no Tanque</span>
                                        {cart.some(i => i.material === 'PLA') && (
                                            <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-400 border border-teal-500/30">
                                                Itens em PLA não descontam resina
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-sm font-bold flex gap-2">
                                        <span>Consumo: {totalResinaNecessaria.toFixed(3)}kg</span>
                                        <span className="opacity-50">/</span>
                                        <span>Disponível: {estoqueResina.toFixed(3)}kg</span>
                                    </div>
                                </div>
                            </div>
                            {!temEstoqueSuficiente && (
                                <div className="text-[10px] font-black tracking-widest bg-red-600 text-white px-3 py-1.5 rounded-lg shadow-sm">ESTOQUE INSUFICIENTE</div>
                            )}
                        </div>

                        {/* Carrinho */}
                        <div className="bg-zinc-900/40 backdrop-blur-xl border border-zinc-800/60 rounded-2xl overflow-hidden shadow-xl shadow-black/20 relative">
                            <div className="p-5 border-b border-zinc-800/60 bg-zinc-950/60 flex justify-between items-center">
                                <h3 className="font-bold flex items-center gap-2.5 tracking-wide text-zinc-100 uppercase text-xs">
                                    <Package size={16} className="text-orange-500" /> Carrinho ({cart.length})
                                </h3>
                                {cart.length > 0 && <button onClick={() => setCart([])} className="text-xs font-bold text-zinc-500 hover:text-red-400 transition-colors uppercase tracking-widest bg-zinc-900/50 px-3 py-1 rounded-lg">Limpar</button>}
                            </div>

                            <div className="min-h-[200px] max-h-[400px] overflow-auto divide-y divide-zinc-800/50 custom-scrollbar">
                                {cart.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center p-12 text-zinc-700">
                                        <Package size={48} className="mb-4 text-cyan-500/10" />
                                        <p className="text-xs uppercase font-black tracking-widest">Aguardando Produtos</p>
                                    </div>
                                ) : (
                                    cart.map((item) => {
                                        const baseTierPrice = getItemUnitPrice(item, item.selectedTier, 'pix');
                                        const suggestedUnit = getItemUnitPrice(item, item.selectedTier);
                                        const suggestedTotal = Number((suggestedUnit * item.quantidade).toFixed(2));
                                        const isSynced = Math.abs((item.valor_final || 0) - suggestedTotal) < 0.1;

                                        return (
                                            <div key={item.id} className="p-5 hover:bg-zinc-900/40 transition-colors group">
                                                <div className="flex justify-between items-start mb-3">
                                                    <div className="flex flex-col gap-0.5">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <div className="font-black text-sm text-zinc-200 group-hover:text-cyan-400 transition-colors">{item.Figura}</div>
                                                            {item.material === 'PLA' && (
                                                                <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-400 border border-teal-500/30">
                                                                    PLA • 0g resina
                                                                </span>
                                                            )}
                                                            {(isOutrosCatalogItem(item) || item.custom_cost_configured) && (
                                                                <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-400 border border-orange-500/30">
                                                                    Custo Exclusivo: R$ {((item.custo_producao || 0) * item.quantidade).toFixed(0)} ({(item.resina_kg * item.quantidade).toFixed(3)}kg)
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-[10px] text-zinc-500 font-bold uppercase tracking-tight">{item.studio} {item.categoria ? `• ${item.categoria}` : ''}</div>
                                                    </div>
                                                    <div className="flex items-center gap-1.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => openCustomCostModal(item, true)}
                                                            className={`px-2.5 py-1.5 rounded text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 border transition-all cursor-pointer shadow-sm ${
                                                                isOutrosCatalogItem(item) || item.custom_cost_configured
                                                                    ? 'bg-orange-500/15 hover:bg-orange-500/25 text-orange-400 border-orange-500/30'
                                                                    : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border-zinc-800'
                                                            }`}
                                                            title="Configurar custos de produção e consumo de material exclusivos para esta venda"
                                                        >
                                                            <Sliders size={12} />
                                                            <span>Custos da Venda</span>
                                                        </button>
                                                        <button type="button" onClick={() => removeFromCart(item.id)} className="text-zinc-600 hover:text-red-500 p-1.5 bg-zinc-900 rounded border border-zinc-800 transition-colors shadow-sm">
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </div>
                                                </div>
                                                
                                                <div className="flex flex-wrap gap-2 mb-3 items-center">
                                                    <div className="flex bg-zinc-950/50 p-1 rounded-xl border border-zinc-800/50 flex-1 relative">
                                                        {(['estilizado', 'colorido'] as const).map((tier) => {
                                                            const tierLabel = tier === 'estilizado' ? 'Sem Pintura' : 'Colorido';
                                                            return (
                                                                <button
                                                                    key={tier}
                                                                    type="button"
                                                                    onClick={() => updateItemTier(item.id, tier)}
                                                                    className={`flex-1 py-1.5 text-[9px] font-black uppercase tracking-tighter rounded-lg transition-all ${
                                                                        item.selectedTier === tier 
                                                                        ? 'bg-zinc-800 text-cyan-400 shadow-sm border border-cyan-500/20' 
                                                                        : 'text-zinc-600 hover:text-zinc-400'
                                                                    }`}
                                                                >
                                                                    {tierLabel}
                                                                </button>
                                                            );
                                                        })}
                                                        {item.is_campanha && (
                                                            <div className="absolute -top-2 -right-2">
                                                                <span className="bg-purple-600 text-white text-[8px] font-black px-2 py-0.5 rounded-full shadow-lg border border-purple-400">OFERTA</span>
                                                            </div>
                                                        )}
                                                    </div>

                                                    <div className="flex bg-zinc-950/50 p-1 rounded-xl border border-zinc-800/50 shrink-0" title="Material de impressão (PLA não desconta do estoque de resina)">
                                                        {(['Resina', 'PLA'] as const).map((mat) => {
                                                            const activeMat = (item.material || 'Resina') === mat;
                                                            return (
                                                                <button
                                                                    key={mat}
                                                                    type="button"
                                                                    onClick={() => updateItemMaterial(item.id, mat)}
                                                                    className={`px-2.5 py-1.5 text-[9px] font-black uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                                                                        activeMat
                                                                            ? (mat === 'PLA'
                                                                                ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40 shadow-sm'
                                                                                : 'bg-zinc-800 text-zinc-200 border border-zinc-700/80 shadow-sm')
                                                                            : 'text-zinc-600 hover:text-zinc-400'
                                                                    }`}
                                                                >
                                                                    {mat}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>

                                                {item.material === 'PLA' ? (
                                                    <div className="space-y-3">
                                                        <div className="flex items-center justify-between gap-3">
                                                            <div className="flex items-center gap-1 bg-zinc-950 p-1.5 rounded-lg border border-zinc-800 w-fit shadow-inner">
                                                                <button type="button" onClick={() => updateItemQuantity(item.id, item.quantidade - 1)} className="p-1.5 rounded bg-zinc-900 text-zinc-400 hover:text-cyan-400 transition-colors"><Minus size={14} /></button>
                                                                <span className="w-10 text-center font-black text-sm text-zinc-200">{item.quantidade}</span>
                                                                <button type="button" onClick={() => updateItemQuantity(item.id, item.quantidade + 1)} className="p-1.5 rounded bg-zinc-900 text-zinc-400 hover:text-cyan-400 transition-colors"><Plus size={14} /></button>
                                                            </div>
                                                            <div className="text-right">
                                                                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
                                                                    Lucro do item
                                                                </span>
                                                                <span className={`text-sm font-black font-mono ${(item.valor_final - (item.custo_producao || 0) * item.quantidade) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                                                    R$ {(item.valor_final - (item.custo_producao || 0) * item.quantidade).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </span>
                                                            </div>
                                                        </div>

                                                        <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-teal-950/20 border border-teal-500/25">
                                                            <div>
                                                                <label className="block text-[9px] font-black uppercase tracking-widest text-teal-400 mb-1">
                                                                    Custo Produção (R$/un)
                                                                </label>
                                                                <input
                                                                    type="number"
                                                                    step="0.01"
                                                                    min="0"
                                                                    value={item.custo_producao ?? 0}
                                                                    onChange={(e) => updateItemCost(item.id, parseFloat(e.target.value) || 0)}
                                                                    className="w-full bg-zinc-950 border border-zinc-800 focus:border-teal-500 rounded-xl py-2 px-3 text-right text-sm font-bold text-amber-400 outline-none transition-all shadow-inner"
                                                                />
                                                                {item.quantidade > 1 && (
                                                                    <span className="text-[9px] text-zinc-500 font-mono block text-right mt-1">
                                                                        Total ({item.quantidade}x): R$ {((item.custo_producao || 0) * item.quantidade).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div>
                                                                <label className="block text-[9px] font-black uppercase tracking-widest text-cyan-400 mb-1">
                                                                    Valor Final (R$)
                                                                </label>
                                                                <input
                                                                    type="number"
                                                                    step="0.01"
                                                                    min="0"
                                                                    value={item.valor_final}
                                                                    onChange={(e) => updateItemPrice(item.id, parseFloat(e.target.value) || 0)}
                                                                    className={`w-full bg-zinc-950 border ${isSynced ? 'border-zinc-800' : 'border-orange-500/30'} focus:border-cyan-500 rounded-xl py-2 px-3 text-right text-sm font-bold text-white outline-none transition-all shadow-inner`}
                                                                />
                                                                <span className="text-[9px] text-zinc-500 font-bold tracking-wider uppercase block text-right mt-1">
                                                                    Sugerido: R$ {suggestedTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                ) : (
                                                <div className="grid grid-cols-2 gap-4 items-center">
                                                    <div className="flex items-center gap-1 bg-zinc-950 p-1.5 rounded-lg border border-zinc-800 w-fit shadow-inner">
                                                        <button onClick={() => updateItemQuantity(item.id, item.quantidade - 1)} className="p-1.5 rounded bg-zinc-900 text-zinc-400 hover:text-cyan-400 transition-colors"><Minus size={14} /></button>
                                                        <span className="w-10 text-center font-black text-sm text-zinc-200">{item.quantidade}</span>
                                                        <button onClick={() => updateItemQuantity(item.id, item.quantidade + 1)} className="p-1.5 rounded bg-zinc-900 text-zinc-400 hover:text-cyan-400 transition-colors"><Plus size={14} /></button>
                                                    </div>

                                                    <div className="flex flex-col gap-1.5 items-end w-full">
                                                        <div className="relative w-full">
                                                            <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
                                                                <span className="text-cyan-600 font-black tracking-widest text-[10px]">TOTAL</span>
                                                                {isSynced ? (
                                                                    <CheckCircle2 size={12} className="text-emerald-500" />
                                                                ) : (
                                                                    <div className="flex items-center gap-1">
                                                                        <AlertTriangle size={12} className="text-orange-500" />
                                                                        <button 
                                                                            onClick={() => updateItemPrice(item.id, suggestedTotal)}
                                                                            className="p-1 bg-zinc-800 rounded hover:bg-zinc-700 text-zinc-400 hover:text-white transition-all"
                                                                            title="Restaurar Preço Sugerido"
                                                                        >
                                                                            <RefreshCw size={10} />
                                                                        </button>
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <input
                                                                type="text"
                                                                value={item.valor_final}
                                                                onChange={(e) => updateItemPrice(item.id, parseFloat(e.target.value) || 0)}
                                                                className={`w-full bg-zinc-950 border ${isSynced ? 'border-zinc-800' : 'border-orange-500/30'} rounded-xl py-2 pl-16 pr-3 text-right text-sm font-bold text-white focus:border-cyan-500 outline-none transition-all shadow-inner`}
                                                            />
                                                        </div>
                                                        <div className="flex flex-col items-end">
                                                            <span className="text-[10px] text-zinc-500 font-bold tracking-widest uppercase">
                                                                Sugerido: R$ {suggestedTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                            </span>
                                                            <span className="text-[9px] text-emerald-500/80 font-black tracking-tight uppercase">
                                                                Base PIX: R$ {(baseTierPrice * item.quantidade).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                                )}
                                            </div>
                                        );
                                    })

                                )}
                            </div>

                            {cart.length > 0 && (
                                <div className="p-5 bg-zinc-950/80 border-t border-zinc-800/80 flex flex-col gap-2.5 text-sm shadow-inner relative">
                                    <div className="flex gap-2 mb-2 items-center">
                                        <input 
                                            type="text" 
                                            placeholder="Cupom de Desconto" 
                                            value={cupomCodigo}
                                            onChange={(e) => setCupomCodigo(e.target.value.toUpperCase())}
                                            disabled={!!cupomAplicado}
                                            className="bg-zinc-900 border border-zinc-800 text-white rounded-xl px-3 py-1.5 outline-none focus:border-cyan-500 transition-all font-bold placeholder-zinc-700 text-xs uppercase w-40"
                                        />
                                        {!cupomAplicado ? (
                                            <button 
                                                onClick={handleApplyCoupon}
                                                disabled={isValidatingCupom || !cupomCodigo.trim()}
                                                className="bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-black px-3 py-1.5 rounded-xl font-black transition-all text-xs"
                                            >
                                                {isValidatingCupom ? <Loader2 size={14} className="animate-spin" /> : 'Aplicar'}
                                            </button>
                                        ) : (
                                            <button 
                                                onClick={() => { setCupomAplicado(null); setCupomCodigo(''); setCupomErro(''); }}
                                                className="bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 px-3 py-1.5 rounded-xl font-black transition-all text-xs"
                                            >
                                                Remover
                                            </button>
                                        )}
                                        {cupomErro && <span className="text-red-500 text-[10px] font-bold uppercase tracking-widest">{cupomErro}</span>}
                                        {cupomAplicado && <span className="text-emerald-500 text-[10px] font-bold uppercase tracking-widest">Ativo</span>}
                                    </div>
                                    <div className="flex justify-between items-center text-zinc-400 font-bold border-b border-zinc-800/50 pb-2 mb-1">
                                        <span>Subtotal Produtos:</span>
                                        <span className="text-zinc-200 uppercase text-[10px] tracking-widest bg-zinc-900 px-2 py-0.5 rounded border border-zinc-800">R$ {(totalCartSum + descontoDaVenda).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                    </div>
                                    {descontoDaVenda > 0 && (
                                        <div className="flex justify-between items-center text-emerald-400 font-bold text-xs border-b border-zinc-800/50 pb-2 mb-1">
                                            <span>(-) Desconto ({cupomAplicado?.codigo}):</span>
                                            <span>- R$ {descontoDaVenda.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                        </div>
                                    )}
                                    {metodoEntrega === 'envio' && freteSomar > 0 && (
                                        <div className="flex justify-between items-center text-cyan-400 font-bold text-xs border-b border-zinc-800/50 pb-2 mb-1">
                                            <span title="Custo de Envio (Correios/Transportadora)">(+) Valor do Frete (Envio):</span>
                                            <span>+ R$ {freteSomar.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between items-center text-red-500/90 font-mono text-xs pt-1">
                                        <span title="Resina gasta + Horas rodando a impressora">(-) Custo Produção (Material):</span>
                                        <span>- R$ {totalCustoProducao.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                    </div>
                                    {pinturaFreelancer && totalFreelancer > 0 && (
                                        <div className="flex justify-between items-center text-orange-500/90 font-mono text-xs">
                                            <span title="Pagamento de terceiros">(-) Pintura Freelancer:</span>
                                            <span>- R$ {totalFreelancer.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                        </div>
                                    )}
                                    {totalComissao > 0 && (
                                        <div className="flex justify-between items-center text-purple-400/90 font-mono text-xs">
                                            <span title="Comissão do vendedor">(-) Comissão {nomeVendedorComissao} (15%):</span>
                                            <span>- R$ {totalComissao.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between items-center pt-3 border-t border-zinc-800/80 mt-2 pb-1 relative">
                                        <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-emerald-500/20 to-transparent"></div>
                                        <span className="text-zinc-500 font-black uppercase tracking-widest text-[10px]">Lucro Líquido Real</span>
                                        <span className="font-black text-emerald-400 tracking-tight text-sm">R$ {Number(lucroEstimado.toFixed(2)).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Dados da Venda */}
                        <div className="bg-zinc-900/40 backdrop-blur-xl border border-zinc-800/60 rounded-2xl p-6 sm:p-8 space-y-5 shadow-xl shadow-black/20 relative overflow-hidden">
                            <div className="mb-5">
                                <label className="block text-[10px] text-zinc-500 uppercase font-black mb-3 tracking-widest">Método de Pagamento</label>
                                <div className="grid grid-cols-2 gap-4">
                                    <button
                                        type="button"
                                        onClick={() => setPaymentMethod('pix')}
                                        className={`p-4 rounded-2xl border font-black text-xs flex items-center justify-center gap-3 transition-all ${paymentMethod === 'pix' ? 'bg-emerald-500/10 border-emerald-500/50 text-emerald-400' : 'bg-zinc-900/50 border-zinc-800/50 text-zinc-500 hover:border-zinc-700 hover:bg-zinc-900'}`}
                                    >
                                        <svg viewBox="0 0 512 512" className="w-4 h-4 fill-current"><path d="M119.2 386.5L34.6 302c-15.6-15.6-15.6-40.9 0-56.6l84.6-84.5c15.6-15.6 40.9-15.6 56.6 0l212.1 212.1c15.6 15.6 15.6 40.9 0 56.6l-84.6 84.5c-15.6 15.6-40.9 15.6-56.6 0L119.2 386.5zm358.2-141.1l-84.6-84.5c-15.6-15.6-40.9-15.6-56.6 0L124.1 373c-15.6 15.6-15.6 40.9 0 56.6l84.6 84.5c15.6 15.6 40.9 15.6 56.6 0l212.1-212.1c15.6-15.6 15.6-40.8 0-56.6zM256 312c-30.9 0-56-25.1-56-56s25.1-56 56-56 56 25.1 56 56-25.1 56-56 56z" /></svg>
                                        PIX
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPaymentMethod('credit')}
                                        className={`p-4 rounded-2xl border font-black text-xs flex items-center justify-center gap-3 transition-all ${paymentMethod === 'credit' ? 'bg-blue-500/10 border-blue-500/50 text-blue-400' : 'bg-zinc-900/50 border-zinc-800/50 text-zinc-500 hover:border-zinc-700 hover:bg-zinc-900'}`}
                                    >
                                        <svg viewBox="0 0 24 24" className="w-5 h-5 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"></rect><line x1="1" y1="10" x2="23" y2="10"></line></svg>
                                        CARTÃO
                                    </button>
                                </div>
                            </div>

                            <form onSubmit={handleSubmit} className="space-y-4">
                            {isFinanceOrAdmin && vendedores.length > 0 ? (
                                <div className="space-y-1 mb-4">
                                    <label className="block text-[10px] text-zinc-500 uppercase font-black ml-1">Selecionar Vendedor</label>
                                    <div className="flex items-center gap-2 p-1 bg-zinc-950/50 border border-zinc-800/50 rounded-lg">
                                        <div className="p-2 bg-zinc-900 rounded-md text-zinc-400">
                                            <User size={16} />
                                        </div>
                                        <select
                                            value={vendedorSelecionado}
                                            onChange={e => setVendedorSelecionado(e.target.value)}
                                            className="flex-1 bg-transparent border-none outline-none text-sm font-semibold text-zinc-100 py-2 pr-4 cursor-pointer"
                                        >
                                            <option value="" disabled className="bg-zinc-900">Selecione o vendedor</option>
                                            {vendedores.map(v => (
                                                <option key={v.email} value={v.email} className="bg-zinc-900">
                                                    {v.nome || v.email}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                            ) : (
                                user?.email && (
                                    <div className="flex items-center gap-2 mb-4 p-3 bg-zinc-950/50 border border-zinc-800/50 rounded-lg text-sm text-zinc-400">
                                        <User size={16} className="text-zinc-500" />
                                        <span>Vendedor Atual:</span>
                                        <span className="font-semibold text-zinc-200">{user.email}</span>
                                    </div>
                                )
                            )}
                            <div className="grid md:grid-cols-2 gap-5">
                                <div className="grid grid-cols-2 gap-4">
                                    <div className="col-span-1 relative">
                                        <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 tracking-widest pl-1">Cliente {clienteId && <span className="text-emerald-500">● CRM</span>}</label>
                                        <input
                                            required
                                            autoComplete="new-password"
                                            value={cliente}
                                            onChange={e => {
                                                setCliente(e.target.value);
                                                if (clienteId) setClienteId(null);
                                            }}
                                            className={`w-full bg-zinc-900 border rounded-xl p-3.5 outline-none transition-all text-sm ${clienteId ? 'border-emerald-500 text-emerald-400 font-bold' : 'border-zinc-800 text-zinc-200 focus:border-cyan-500'}`}
                                            placeholder="Digite o nome..."
                                        />
                                        
                                        {/* Suggestions Dropdown */}
                                        {customerSuggestions.length > 0 && (
                                            <div className="absolute left-0 mt-3 w-[320px] sm:w-[400px] bg-zinc-950/95 backdrop-blur-xl border border-zinc-800/80 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.5)] z-50 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-300">
                                                <div className="px-4 py-2 bg-zinc-900/80 border-b border-zinc-800/50 flex justify-between items-center">
                                                    <span className="text-[9px] font-black text-zinc-500 uppercase tracking-widest">Encontrados no CRM</span>
                                                    <Sparkles size={10} className="text-cyan-500 animate-pulse" />
                                                </div>
                                                <div className="max-h-60 overflow-auto divide-y divide-zinc-900">
                                                    {customerSuggestions.map((c) => (
                                                        <button
                                                            key={c.id}
                                                            type="button"
                                                            onClick={() => {
                                                                setCliente(c.nome);
                                                                setClienteContato(c.telefone || '');
                                                                setClienteId(c.id);
                                                                setCpf(c.cpf || '');
                                                                setCep(c.cep || '');
                                                                setLogradouro(c.logradouro || '');
                                                                setNumero(c.numero || '');
                                                                setBairro(c.bairro || '');
                                                                setCidade(c.cidade || '');
                                                                setUf(c.uf || '');
                                                                if (c.cpf || c.cep) {
                                                                    setShowBilling(true);
                                                                }
                                                                setCustomerSuggestions([]);
                                                                toast.success(`Perfil de ${c.nome.split(' ')[0]} vinculado!`, {
                                                                    icon: <UserCheck size={16} className="text-emerald-500" />
                                                                });
                                                            }}
                                                            className="w-full flex items-center gap-4 px-4 py-4 hover:bg-zinc-800/60 transition-all text-left group"
                                                        >
                                                            <div className="w-10 h-10 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-500 font-bold group-hover:border-cyan-500/50 group-hover:text-cyan-400 transition-all shrink-0">
                                                                {c.nome[0].toUpperCase()}
                                                            </div>
                                                            <div className="flex flex-col flex-1 truncate">
                                                                <span className="text-sm font-bold text-zinc-200 group-hover:text-white transition-colors">{c.nome}</span>
                                                                <span className="text-[10px] text-zinc-500 font-mono tracking-tighter truncate opacity-70">
                                                                    {c.telefone} {c.instagram ? `• @${c.instagram}` : ''}
                                                                </span>
                                                            </div>
                                                            <div className="opacity-0 group-hover:opacity-100 transition-opacity pr-2">
                                                                <ArrowRight size={14} className="text-cyan-500" />
                                                            </div>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    <div className="col-span-1">
                                        <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 tracking-widest pl-1">Telefone / Whats</label>
                                        <input
                                            value={clienteContato}
                                            onChange={e => setClienteContato(e.target.value)}
                                            className="w-full bg-zinc-900/50 backdrop-blur-sm border border-zinc-800/80 rounded-xl p-3.5 outline-none focus:border-cyan-500 text-sm transition-all text-zinc-300"
                                            placeholder="(11) 99999-9999"
                                        />
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 tracking-widest pl-1">Data</label>
                                        <input
                                            type="date"
                                            required
                                            value={dataVenda}
                                            onChange={e => setDataVenda(e.target.value)}
                                            className="w-full bg-zinc-900/50 backdrop-blur-sm border border-zinc-800/80 rounded-xl p-3.5 outline-none focus:border-cyan-500 text-xs transition-all scheme-dark font-mono text-zinc-300"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 tracking-widest pl-1">Canal</label>
                                        <select
                                            value={canal}
                                            onChange={e => setCanal(e.target.value)}
                                            className="w-full bg-zinc-900/50 backdrop-blur-sm border border-zinc-800/80 rounded-xl p-3.5 outline-none focus:border-cyan-500 text-xs transition-all text-zinc-300"
                                        >
                                            <option>Whatsapp</option>
                                            <option>Instagram</option>
                                            <option>Indicação</option>
                                        </select>
                                    </div>
                                </div>
                            </div>

                            {/* Dados de Faturamento / NF-e Collapsible */}
                            <div className="bg-zinc-950/60 border border-zinc-800/80 rounded-2xl p-4 mt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowBilling(!showBilling)}
                                    className="w-full flex items-center justify-between text-xs font-black uppercase tracking-wider text-zinc-400 hover:text-white transition-colors"
                                >
                                    <span>🧾 Dados de Faturamento / NF-e {showBilling ? '▲' : '▼'}</span>
                                    {cpf && <span className="text-[10px] text-emerald-500 font-bold font-mono">CPF Preenchido</span>}
                                </button>
                                
                                {showBilling && (
                                    <div className="mt-4 space-y-4 border-t border-zinc-900 pt-4 animate-in fade-in slide-in-from-top-2 duration-300">
                                        <div className="grid grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 pl-1">CPF ou CNPJ</label>
                                                <input
                                                    type="text"
                                                    value={cpf}
                                                    onChange={handleCpfChange}
                                                    placeholder="000.000.000-00"
                                                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2.5 outline-none focus:border-cyan-500 text-sm transition-all"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 pl-1">CEP</label>
                                                <input
                                                    type="text"
                                                    value={cep}
                                                    onChange={handleCepChange}
                                                    placeholder="00000-000"
                                                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2.5 outline-none focus:border-cyan-500 text-sm transition-all"
                                                />
                                            </div>
                                        </div>

                                        <div>
                                            <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 pl-1">Logradouro (Rua, Avenida)</label>
                                            <input
                                                type="text"
                                                value={logradouro}
                                                onChange={(e) => setLogradouro(e.target.value)}
                                                placeholder="Rua..."
                                                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2.5 outline-none focus:border-cyan-500 text-sm transition-all"
                                            />
                                        </div>

                                        <div className="grid grid-cols-3 gap-4">
                                            <div className="col-span-1">
                                                <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 pl-1">Número</label>
                                                <input
                                                    type="text"
                                                    value={numero}
                                                    onChange={(e) => setNumero(e.target.value)}
                                                    placeholder="123"
                                                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2.5 outline-none focus:border-cyan-500 text-sm transition-all"
                                                />
                                            </div>
                                            <div className="col-span-2">
                                                <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 pl-1">Bairro</label>
                                                <input
                                                    type="text"
                                                    value={bairro}
                                                    onChange={(e) => setBairro(e.target.value)}
                                                    placeholder="Bairro..."
                                                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2.5 outline-none focus:border-cyan-500 text-sm transition-all"
                                                />
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-3 gap-4">
                                            <div className="col-span-2">
                                                <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 pl-1">Cidade</label>
                                                <input
                                                    type="text"
                                                    value={cidade}
                                                    onChange={(e) => setCidade(e.target.value)}
                                                    placeholder="Cidade..."
                                                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2.5 outline-none focus:border-cyan-500 text-sm transition-all"
                                                />
                                            </div>
                                            <div className="col-span-1">
                                                <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 pl-1 text-center">UF</label>
                                                <input
                                                    type="text"
                                                    value={uf}
                                                    onChange={(e) => setUf(e.target.value.toUpperCase().substring(0, 2))}
                                                    placeholder="SP"
                                                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2.5 outline-none focus:border-cyan-500 text-sm text-center transition-all"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="flex flex-col gap-1 bg-zinc-950 border border-zinc-800 p-3 rounded-lg">
                                <label className="text-xs font-bold text-zinc-500 uppercase flex items-center gap-2">
                                    Mão de Obra de Pintura (Opcional)
                                </label>
                                <select
                                    className="w-full bg-transparent outline-none text-sm font-semibold text-zinc-200 py-1 cursor-pointer"
                                    value={pintorNome}
                                    onChange={(e) => {
                                        const valor = e.target.value;
                                        setPintorNome(valor);
                                        const isRodrigo = isRodrigoPintor(valor);
                                        setPinturaFreelancer(valor !== '' && !isRodrigo);
                                    }}
                                >
                                    <option value="" className="bg-zinc-900 text-zinc-400">Pintura Interna (Sem atribuição)</option>
                                    <option value="Rodrigo Sposito" className="bg-zinc-900 text-purple-400 font-bold">
                                        Rodrigo Sposito
                                    </option>
                                    <optgroup label="Freelancers / Equipe" className="bg-zinc-900">
                                        {vendedores.filter(v => v.roles?.includes('painter') && !isRodrigoPintor(v.nome || v.email)).map(pintor => (
                                            <option key={pintor.email} value={pintor.nome || pintor.email} className="text-orange-400 font-bold">
                                                {pintor.nome || pintor.email} (-R$ 50/h)
                                            </option>
                                        ))}
                                    </optgroup>
                                </select>
                            </div>

                            <div className="flex flex-col gap-3 bg-zinc-950 border border-zinc-800 p-3 rounded-lg mt-2">
                                <label className="text-xs font-bold text-zinc-500 uppercase flex items-center gap-2">
                                    MÉTODO DE ENTREGA
                                </label>
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => { setMetodoEntrega('retirada'); setValorFrete(''); }}
                                        className={`py-2 px-3 items-center justify-center text-xs font-bold rounded-lg transition-all border ${metodoEntrega === 'retirada' ? 'bg-emerald-500/10 border-emerald-500/50 text-emerald-400' : 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:border-zinc-700'}`}
                                    >
                                        📍 Retirada na Loja
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setMetodoEntrega('envio')}
                                        className={`py-2 px-3 items-center justify-center text-xs font-bold rounded-lg transition-all border ${metodoEntrega === 'envio' ? 'bg-cyan-500/10 border-cyan-500/50 text-cyan-400' : 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:border-zinc-700'}`}
                                    >
                                        📦 Frete (Melhor Envio)
                                    </button>
                                </div>
                                {metodoEntrega === 'envio' && (
                                    <div className="mt-2 animate-in fade-in slide-in-from-top-2 border-t border-zinc-900 pt-3">
                                        <div className="flex items-end gap-2 mb-3">
                                            <div className="flex-1">
                                                <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 ml-1">CEP de Destino:</label>
                                                <input
                                                    type="text"
                                                    value={cepDestino}
                                                    onChange={(e) => setCepDestino(e.target.value.replace(/\D/g, '').replace(/(\d{5})(\d)/, '$1-$2').slice(0, 9))}
                                                    placeholder="00000-000"
                                                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2.5 outline-none focus:border-cyan-500 text-sm transition-all"
                                                />
                                            </div>
                                            <button
                                                type="button"
                                                onClick={fetchShippingQuotes}
                                                disabled={isCalculatingShipping || cepDestino.length < 8}
                                                className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-4 p-2.5 rounded-lg text-sm font-bold transition-colors disabled:opacity-50"
                                            >
                                                {isCalculatingShipping ? <Loader2 size={18} className="animate-spin" /> : 'Cotar'}
                                            </button>
                                        </div>

                                        {shippingQuotes.length > 0 && (
                                            <div className="grid grid-cols-2 gap-2 mb-3">
                                                {shippingQuotes.map((quote: any, idx: number) => {
                                                    const isSedex = quote.Codigo === '04014';
                                                    const isPac = quote.Codigo === '04510';
                                                    const displayName = quote.Nome || (isSedex ? 'SEDEX' : isPac ? 'PAC' : `Serviço ${quote.Codigo}`);
                                                    const displayCompany = quote.Empresa || 'Correios';
                                                    const color = isSedex ? 'text-amber-500' : isPac ? 'text-blue-500' : 'text-cyan-500';

                                                    return (
                                                        <button
                                                            key={idx}
                                                            type="button"
                                                            onClick={() => setValorFrete(String(quote.Valor).replace('.', ','))}
                                                            className="flex flex-col items-center justify-center p-2 rounded bg-zinc-900 border border-zinc-800 hover:border-cyan-500 transition-colors gap-1 text-center"
                                                        >
                                                            <span className={`text-[9px] uppercase font-black tracking-wide ${color}`}>
                                                                {displayCompany} {displayName}
                                                            </span>
                                                            <span className="text-[10px] text-zinc-500 font-medium">
                                                                ({quote.PrazoEntrega === 0 ? 'Retirada' : `${quote.PrazoEntrega} ${quote.PrazoEntrega === 1 ? 'dia' : 'dias'}`})
                                                            </span>
                                                            <span className="text-sm font-bold text-zinc-200">R$ {quote.Valor}</span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}

                                        <label className="block text-[10px] text-cyan-500 uppercase font-black mb-1.5 ml-1">Valor Final do Frete (R$):</label>
                                        <div className="relative">
                                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-cyan-600 font-black text-sm">R$</span>
                                            <input
                                                type="text"
                                                value={valorFrete}
                                                onChange={(e) => setValorFrete(e.target.value.replace(/[^0-9,.]/g, ''))}
                                                placeholder="0,00"
                                                className="w-full bg-zinc-950/50 border border-cyan-500/30 rounded-lg p-2.5 pl-9 outline-none focus:border-cyan-500 text-sm font-bold transition-all text-cyan-400"
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div>
                                <label className="block text-[10px] text-zinc-500 uppercase font-black mb-1.5 tracking-widest pl-1">Anotações / Notas / Endereço</label>
                                <textarea
                                    value={observacao}
                                    onChange={e => setObservacao(e.target.value)}
                                    className="w-full bg-zinc-900/50 backdrop-blur-sm border border-zinc-800/80 rounded-xl p-3.5 outline-none focus:border-cyan-500 h-20 resize-none text-sm transition-all text-zinc-200"
                                    placeholder="Ex: Pagamento via Pix. O cliente pediu pra envernizar extra forte."
                                />
                            </div>

                            <div className="pt-6 flex flex-col gap-4">
                                {!showPaymentOptions ? (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => setShowPaymentOptions(true)}
                                            disabled={!isMounted || submitting || cart.length === 0}
                                            className="w-full font-black py-4 rounded-2xl transition-all flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm active:scale-[0.98] disabled:bg-zinc-800 disabled:text-zinc-500 disabled:shadow-none disabled:cursor-not-allowed uppercase tracking-widest"
                                        >
                                            Confirmar e Gerar Pedido
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <div className="bg-zinc-950/80 backdrop-blur-md border border-emerald-500/50 p-6 rounded-3xl space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-300 shadow-md relative">
                                            <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-emerald-500/50 to-transparent"></div>
                                            <div className="flex justify-between items-center mb-2">
                                                <span className="font-black text-sm text-emerald-400 flex items-center gap-2 uppercase tracking-widest">Atenção</span>
                                                <button type="button" onClick={() => setShowPaymentOptions(false)} className="text-[10px] font-bold text-zinc-500 hover:text-white uppercase tracking-widest bg-zinc-900 px-3 py-1.5 rounded-lg">Voltar</button>
                                            </div>

                                            {paymentMethod === 'pix' ? (
                                                <div className="bg-emerald-500/10 border border-emerald-500/30 p-5 rounded-2xl flex flex-col justify-center items-center gap-2 text-center">
                                                    <p className="text-sm font-black text-emerald-400 tracking-widest">PAGAMENTO VIA PIX</p>
                                                    <p className="text-xs text-zinc-400 font-medium">Você irá visualizar o QRCode/Cartão na próxima tela.</p>
                                                </div>
                                            ) : (
                                                <div className="bg-blue-500/10 border border-blue-500/30 p-5 rounded-2xl flex flex-col justify-center items-center gap-2 text-center">
                                                    <p className="text-sm font-black text-blue-400 tracking-widest">MERCADO PAGO CARTÃO</p>
                                                    <p className="text-xs text-zinc-400 font-medium">Link será gerado na próxima tela (3x s/ Juros).</p>
                                                </div>
                                            )}

                                            <button
                                                type="submit"
                                                disabled={submitting}
                                                className="w-full font-black py-4 rounded-2xl transition-all flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm active:scale-[0.98] mt-2 uppercase tracking-widest"
                                            >
                                                {submitting ? <Loader2 className="animate-spin" /> : 'CONFIRMAR VENDA OFICIAL'}
                                            </button>
                                        </div>
                                    </>
                                )}
                            </div>
                        </form>
                    </div>

                        {/* Total a Pagar em Destaque (Sempre Visível no Final, Grande) */}
                        {cart.length > 0 && (
                            <div className="p-6 bg-zinc-950 border border-zinc-800 rounded-3xl shadow-lg relative overflow-hidden group">
                                <div className={`absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${paymentMethod === 'credit' ? 'from-transparent via-blue-500 to-transparent' : 'from-transparent via-emerald-500 to-transparent'}`}></div>
                                
                                <div className="flex justify-between items-center relative z-10">
                                    <div className="flex flex-col">
                                        <span className="text-zinc-400 font-black uppercase tracking-widest text-[11px] mb-1">Fechar Total do Pedido</span>
                                        <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded w-fit ${paymentMethod === 'credit' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'}`}>
                                            {paymentMethod === 'credit' ? 'Mercado Pago (Cartão)' : 'PAGAMENTO VIA PIX'}
                                        </span>
                                    </div>
                                    <div className={`flex items-baseline gap-1.5 ${paymentMethod === 'credit' ? 'text-blue-400' : 'text-emerald-400'}`}>
                                        <span className="text-sm font-black opacity-60">R$</span>
                                        <span className="text-4xl lg:text-5xl font-black tracking-tighter">
                                            {Number(totalVenda.toFixed(2)).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Modal de Custos de Produção Exclusivos para a Venda (Categoria Outros / Custom) */}
            {customCostModalItem && (() => {
                const modalResina = customModalMaterial === 'PLA' ? 0 : Math.max(0, Number(String(customModalResinaKg).replace(',', '.')) || 0);
                const modalHorasImp = Math.max(0, Number(String(customModalHorasImp).replace(',', '.')) || 0);
                const modalHorasPint = Math.max(0, Number(String(customModalHorasPint).replace(',', '.')) || 0);
                const modalQty = Math.max(1, Number(customModalQty) || 1);
                const modalUnitPrice = Math.max(0, Number(String(customModalUnitPrice).replace(',', '.')) || 0);

                const autoUnitCost = customModalMaterial === 'PLA'
                    ? Math.ceil(modalHorasImp * (Number(settings?.custo_h_impressao) || 2.5))
                    : (settings
                        ? calculateDirectProductionCost(modalResina, modalHorasImp, settings)
                        : Math.ceil(modalResina * 190 + modalHorasImp * 2.5));
                const effectiveUnitCost = customModalDirectCost.trim() !== ''
                    ? Math.max(0, Number(String(customModalDirectCost).replace(',', '.')) || 0)
                    : autoUnitCost;

                const totalItemSale = modalUnitPrice * modalQty;
                const totalItemProdCost = effectiveUnitCost * modalQty;
                const totalItemPainterCost = pinturaFreelancer
                    ? Math.ceil(modalHorasPint * (settings?.custo_h_pintura || 50)) * modalQty
                    : 0;
                const estimatedItemProfit = totalItemSale - totalItemProdCost - totalItemPainterCost;

                return (
                    <div
                        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200"
                        onClick={() => setCustomCostModalItem(null)}
                    >
                        <div
                            className="relative max-w-lg w-full bg-zinc-950 border border-orange-500/30 rounded-3xl p-6 sm:p-7 shadow-2xl space-y-5"
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="flex items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
                                <div>
                                    <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-orange-500/15 text-orange-400 border border-orange-500/30 mb-1.5">
                                        <Sliders size={11} />
                                        Custo Exclusivo Desta Venda
                                    </span>
                                    <h3 className="text-lg font-black text-white leading-tight">
                                        {customCostModalItem.Figura}
                                    </h3>
                                    <p className="text-xs text-zinc-400 mt-0.5">
                                        Os valores abaixo valem <strong className="text-zinc-200">apenas para este pedido</strong> e não alteram o catálogo nem sujam o estoque do Dashboard.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setCustomCostModalItem(null)}
                                    className="p-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white rounded-full transition-colors cursor-pointer"
                                    title="Fechar (Esc)"
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            <div className="space-y-4">
                                {/* Preço de Venda & Quantidade */}
                                <div className="grid grid-cols-3 gap-3">
                                    <div className="col-span-2">
                                        <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                            Valor de Venda Unitário (R$ Base PIX)
                                        </label>
                                        <input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            autoFocus
                                            value={customModalUnitPrice}
                                            onChange={e => setCustomModalUnitPrice(e.target.value)}
                                            placeholder="Ex: 250.00"
                                            className="w-full bg-zinc-900 border border-zinc-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm font-black text-emerald-400 outline-none transition-colors"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                                            Quantidade
                                        </label>
                                        <input
                                            type="number"
                                            min="1"
                                            value={customModalQty}
                                            onChange={e => setCustomModalQty(Math.max(1, parseInt(e.target.value) || 1))}
                                            className="w-full bg-zinc-900 border border-zinc-800 focus:border-orange-500 rounded-xl px-3.5 py-2.5 text-sm font-black text-white text-center outline-none transition-colors"
                                        />
                                    </div>
                                </div>

                                {/* Consumo de Material Real da Peça */}
                                <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-2xl p-4 space-y-3">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[10px] font-black uppercase tracking-widest text-orange-400">
                                            Consumo Real de Produção (Por Unidade)
                                        </span>
                                        <div className="flex bg-zinc-950 p-0.5 rounded-lg border border-zinc-800">
                                            {(['Resina', 'PLA'] as const).map((mat) => (
                                                <button
                                                    key={mat}
                                                    type="button"
                                                    onClick={() => {
                                                        setCustomModalMaterial(mat);
                                                        if (mat === 'PLA') {
                                                            setCustomModalResinaKg('0');
                                                        } else {
                                                            const orig = (customCostModalItem as CartItem).original_resina_kg ?? customCostModalItem.resina_kg ?? 0;
                                                            if ((Number(String(customModalResinaKg).replace(',', '.')) || 0) === 0 && orig > 0) {
                                                                setCustomModalResinaKg(String(orig));
                                                            }
                                                        }
                                                    }}
                                                    className={`px-2.5 py-1 text-[9px] font-black uppercase tracking-wider rounded-md transition-all cursor-pointer ${
                                                        customModalMaterial === mat
                                                            ? (mat === 'PLA'
                                                                ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                                                                : 'bg-zinc-800 text-zinc-200')
                                                            : 'text-zinc-500 hover:text-zinc-300'
                                                    }`}
                                                >
                                                    {mat}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {customModalMaterial === 'PLA' && (
                                        <p className="text-[10px] text-teal-400 font-semibold">
                                            PLA selecionado: não consome resina do tanque e não soma custo de resina.
                                        </p>
                                    )}

                                    <div className="grid grid-cols-3 gap-3">
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                                                Resina (kg)
                                            </label>
                                            <input
                                                type="number"
                                                step="0.001"
                                                min="0"
                                                disabled={customModalMaterial === 'PLA'}
                                                value={customModalMaterial === 'PLA' ? '0' : customModalResinaKg}
                                                onChange={e => setCustomModalResinaKg(e.target.value)}
                                                placeholder="0.000"
                                                className="w-full bg-zinc-950 border border-zinc-800 focus:border-orange-500 rounded-xl px-3 py-2 text-xs font-bold text-white outline-none disabled:opacity-40 disabled:cursor-not-allowed"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                                                H. Impressão
                                            </label>
                                            <input
                                                type="number"
                                                step="0.5"
                                                min="0"
                                                value={customModalHorasImp}
                                                onChange={e => setCustomModalHorasImp(e.target.value)}
                                                placeholder="0"
                                                className="w-full bg-zinc-950 border border-zinc-800 focus:border-orange-500 rounded-xl px-3 py-2 text-xs font-bold text-white outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                                                H. Pintura
                                            </label>
                                            <input
                                                type="number"
                                                step="0.5"
                                                min="0"
                                                value={customModalHorasPint}
                                                onChange={e => setCustomModalHorasPint(e.target.value)}
                                                placeholder="0"
                                                className="w-full bg-zinc-950 border border-zinc-800 focus:border-orange-500 rounded-xl px-3 py-2 text-xs font-bold text-white outline-none"
                                            />
                                        </div>
                                    </div>

                                    {/* Custo Direto Opcional */}
                                    <div className="pt-2 border-t border-zinc-800/60">
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="text-[10px] font-bold uppercase text-zinc-400">
                                                Ou Custo de Produção Fixo / Insumo Externo (R$/un)
                                            </label>
                                            <span className="text-[10px] font-mono text-zinc-500">
                                                Auto (Resina+Imp): R$ {autoUnitCost.toFixed(2)}
                                            </span>
                                        </div>
                                        <input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            value={customModalDirectCost}
                                            onChange={e => setCustomModalDirectCost(e.target.value)}
                                            placeholder={`Vazio = usar cálculo automático (R$ ${autoUnitCost.toFixed(2)})`}
                                            className="w-full bg-zinc-950 border border-zinc-800 focus:border-orange-500 rounded-xl px-3 py-2 text-xs font-bold text-amber-400 placeholder-zinc-600 outline-none"
                                        />
                                    </div>
                                </div>

                                {/* Preview do Resultado da Venda */}
                                <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-3.5 space-y-1.5 text-xs">
                                    <div className="flex justify-between text-zinc-400">
                                        <span>Receita Total do Item ({modalQty}x):</span>
                                        <strong className="text-zinc-100">R$ {totalItemSale.toFixed(2)}</strong>
                                    </div>
                                    <div className="flex justify-between text-red-400/90 font-mono text-[11px]">
                                        <span>(-) Custo Produção Snapshot ({(modalResina * modalQty).toFixed(3)}kg resina):</span>
                                        <span>- R$ {totalItemProdCost.toFixed(2)}</span>
                                    </div>
                                    {totalItemPainterCost > 0 && (
                                        <div className="flex justify-between text-orange-400 font-mono text-[11px]">
                                            <span>(-) Pintura Freelancer ({(modalHorasPint * modalQty).toFixed(1)}h):</span>
                                            <span>- R$ {totalItemPainterCost.toFixed(2)}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between pt-2 border-t border-zinc-800 font-black">
                                        <span className="text-zinc-400 uppercase text-[10px] tracking-wider">Margem Direta desta Venda:</span>
                                        <span className={estimatedItemProfit >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                                            R$ {estimatedItemProfit.toFixed(2)}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            <div className="flex gap-3 pt-1">
                                <button
                                    type="button"
                                    onClick={() => setCustomCostModalItem(null)}
                                    className="flex-1 py-3 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 rounded-xl text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={handleConfirmCustomCostModal}
                                    className="flex-1 py-3 bg-orange-500 hover:bg-orange-600 text-black rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-lg shadow-orange-500/20 cursor-pointer"
                                >
                                    {customCostIsEditingCart ? 'Atualizar Custos' : 'Adicionar ao Carrinho'}
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
}

export default function NewSalePage() {
    return (
        <Suspense fallback={
            <div className="p-8 flex flex-col items-center justify-center min-h-screen gap-4">
                <Loader2 className="animate-spin text-orange-500" size={40} />
                <p className="text-xs font-black uppercase tracking-widest text-zinc-500">Carregando Nova Venda...</p>
            </div>
        }>
            <NewSaleContent />
        </Suspense>
    );
}
