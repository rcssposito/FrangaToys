'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
    Calculator,
    RefreshCw,
    CheckCircle2,
    Search,
    Layers,
    AlertTriangle,
    EyeOff,
    Loader2,
    ChevronDown,
    ChevronUp,
    Sparkles,
    Check,
    Ruler
} from 'lucide-react';
import { toast } from 'sonner';
import { calculateFigurePrices, type PricingParams } from '@/lib/pricing';

interface PendingPricingItem {
    id: number;
    nome: string;
    slug: string;
    imagem_url: string;
    disponivel: boolean;
    serie: string;
    categoria: string;
    studio: string;
    studio_merchant: boolean;
    is_naruto: boolean;
    meta: {
        altura_cm: number;
        largura_cm: number;
        profundidade_cm: number;
        resina_kg: number;
        horas_impressao: number;
        horas_pintura: number;
        escala: number;
    } | null;
}

interface GooFileEntry {
    name: string;
    fullPath: string;
    sizeMb: string;
    modifiedAt: string;
}

interface QuickPricingSectionProps {
    refreshSignal?: number;
    onLog?: (msg: string) => void;
    onPriced?: () => void;
}

interface DraftForm {
    altura_cm: string;
    largura_cm: string;
    profundidade_cm: string;
    resina_kg: string;
    horas_impressao: string;
    horas_pintura: string;
    publishToStorefront: boolean;
}

function defaultSearchFromName(nome: string): string {
    const afterDash = nome.includes(' - ') ? nome.split(' - ').slice(1).join(' - ') : nome;
    return afterDash.replace(/\s+v\d+\s*$/i, '').trim();
}

export default function QuickPricingSection({
    refreshSignal = 0,
    onLog,
    onPriced,
}: QuickPricingSectionProps) {
    const [loading, setLoading] = useState(true);
    const [items, setItems] = useState<PendingPricingItem[]>([]);
    const [pricingParams, setPricingParams] = useState<PricingParams | null>(null);
    const [expandedId, setExpandedId] = useState<number | null>(null);
    const [forms, setForms] = useState<Record<number, DraftForm>>({});
    const [savingId, setSavingId] = useState<number | null>(null);

    // Estado da busca/cálculo de arquivos .goo por item
    const [gooSearch, setGooSearch] = useState<Record<number, string>>({});
    const [gooFiles, setGooFiles] = useState<Record<number, GooFileEntry[]>>({});
    const [gooSelected, setGooSelected] = useState<Record<number, string[]>>({});
    const [gooLoading, setGooLoading] = useState<Record<number, boolean>>({});
    const [gooCalculating, setGooCalculating] = useState<Record<number, boolean>>({});

    // Leitura de medidas por imagem (Gemini Vision) no card expandido
    const [readingDimsId, setReadingDimsId] = useState<number | null>(null);
    const dimFileInputRef = useRef<HTMLInputElement>(null);
    const dimTargetIdRef = useRef<number | null>(null);

    const loadPendingPricing = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/admin/automation/pending-pricing');
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Erro ao carregar fila de precificação');

            const list: PendingPricingItem[] = data.items || [];
            setItems(list);
            setPricingParams(data.pricingParams || null);

            setForms(prev => {
                const next = { ...prev };
                for (const item of list) {
                    if (!next[item.id]) {
                        next[item.id] = {
                            altura_cm: item.meta?.altura_cm ? String(item.meta.altura_cm) : '',
                            largura_cm: item.meta?.largura_cm ? String(item.meta.largura_cm) : '',
                            profundidade_cm: item.meta?.profundidade_cm ? String(item.meta.profundidade_cm) : '',
                            resina_kg: item.meta?.resina_kg ? String(item.meta.resina_kg) : '',
                            horas_impressao: item.meta?.horas_impressao ? String(item.meta.horas_impressao) : '',
                            horas_pintura: item.meta?.horas_pintura ? String(item.meta.horas_pintura) : '',
                            publishToStorefront: !item.is_naruto,
                        };
                    }
                }
                return next;
            });

            setGooSearch(prev => {
                const next = { ...prev };
                for (const item of list) {
                    if (next[item.id] === undefined) {
                        next[item.id] = defaultSearchFromName(item.nome);
                    }
                }
                return next;
            });

            if (list.length > 0 && list.length <= 3) {
                setExpandedId(prev => (prev && list.some(i => i.id === prev) ? prev : list[0].id));
            }
        } catch (err: any) {
            toast.error(err.message || 'Falha ao carregar precificação pendente');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadPendingPricing();
    }, [loadPendingPricing, refreshSignal]);

    const updateFormField = (id: number, field: keyof DraftForm, value: string | boolean) => {
        setForms(prev => ({
            ...prev,
            [id]: {
                ...prev[id],
                [field]: value,
            },
        }));
    };

    const handleSearchGoo = async (id: number) => {
        const q = (gooSearch[id] || '').trim();
        setGooLoading(prev => ({ ...prev, [id]: true }));
        try {
            const res = await fetch(`/api/admin/goo?search=${encodeURIComponent(q)}`);
            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.error || 'Erro ao buscar arquivos .goo');
            }
            const files: GooFileEntry[] = data.files || [];
            setGooFiles(prev => ({ ...prev, [id]: files }));
            setGooSelected(prev => ({ ...prev, [id]: files.map(f => f.fullPath) }));

            if (files.length === 0) {
                toast.info('Nenhum arquivo .goo encontrado para essa busca em 2 - Meta.');
            } else {
                toast.success(`${files.length} arquivo(s) .goo encontrado(s)!`);
            }
        } catch (err: any) {
            toast.error(err.message || 'Falha ao buscar .goo');
        } finally {
            setGooLoading(prev => ({ ...prev, [id]: false }));
        }
    };

    const toggleGooSelect = (id: number, fullPath: string) => {
        setGooSelected(prev => {
            const curr = prev[id] || [];
            const next = curr.includes(fullPath)
                ? curr.filter(p => p !== fullPath)
                : [...curr, fullPath];
            return { ...prev, [id]: next };
        });
    };

    const toggleAllGoo = (id: number) => {
        const files = gooFiles[id] || [];
        const curr = gooSelected[id] || [];
        const allSelected = files.length > 0 && curr.length === files.length;
        setGooSelected(prev => ({
            ...prev,
            [id]: allSelected ? [] : files.map(f => f.fullPath),
        }));
    };

    const handleCalculateGoo = async (item: PendingPricingItem) => {
        const filePaths = gooSelected[item.id] || [];
        if (filePaths.length === 0) {
            toast.error('Selecione pelo menos 1 arquivo .goo.');
            return;
        }
        setGooCalculating(prev => ({ ...prev, [item.id]: true }));
        try {
            const res = await fetch('/api/admin/goo', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ filePaths }),
            });
            const data = await res.json();
            if (!res.ok || !data.success || !data.summary) {
                throw new Error(data.error || 'Erro ao calcular .goo');
            }
            const s = data.summary;
            setForms(prev => ({
                ...prev,
                [item.id]: {
                    ...prev[item.id],
                    resina_kg: String(s.resinaKg),
                    horas_impressao: String(s.horasImpressao),
                },
            }));

            const logMsg = `[OK] .goo (${item.nome}): ${s.totalMesas} mesa(s), ${s.pesoBrutoG}g bruto ➔ ${s.resinaKg}kg resina, ${s.horasImpressao}h imp. (real fatiador: ${s.tempoRealFatiadorFormatted})`;
            onLog?.(logMsg);
            toast.success(`${s.totalMesas} mesa(s): ${s.resinaKg}kg resina • ${s.horasImpressao}h imp.`);
        } catch (err: any) {
            toast.error(err.message || 'Falha ao ler cabeçalho .goo');
        } finally {
            setGooCalculating(prev => ({ ...prev, [item.id]: false }));
        }
    };

    const handleSavePricing = async (item: PendingPricingItem) => {
        const form = forms[item.id];
        if (!form) return;

        const parseVal = (v: string | undefined) => {
            const n = Number(String(v || '0').replace(',', '.'));
            return Number.isFinite(n) && n > 0 ? n : 0;
        };

        const altura_cm = parseVal(form.altura_cm);
        const largura_cm = parseVal(form.largura_cm);
        const profundidade_cm = parseVal(form.profundidade_cm);
        const resina_kg = parseVal(form.resina_kg);
        const horas_impressao = parseVal(form.horas_impressao);
        const horas_pintura = parseVal(form.horas_pintura);

        const hasAnyValue =
            altura_cm > 0 ||
            largura_cm > 0 ||
            profundidade_cm > 0 ||
            resina_kg > 0 ||
            horas_impressao > 0 ||
            horas_pintura > 0;

        if (!hasAnyValue) {
            toast.error('Preencha pelo menos uma medida ou dado de produção para salvar.');
            return;
        }

        const isComplete =
            altura_cm > 0 &&
            resina_kg > 0 &&
            horas_impressao > 0 &&
            horas_pintura > 0;

        setSavingId(item.id);
        try {
            const res = await fetch('/api/admin/automation/pending-pricing', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: item.id,
                    altura_cm,
                    largura_cm,
                    profundidade_cm,
                    resina_kg,
                    horas_impressao,
                    horas_pintura,
                    escala: item.meta?.escala || 100,
                    publishToStorefront: isComplete && !item.is_naruto ? form.publishToStorefront : false,
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Erro ao salvar precificação');

            if (data.isComplete) {
                const statusStr = data.disponivel ? 'Ativa na vitrine' : 'Salva como rascunho';
                onLog?.(`[OK] Precificada #${item.id} (${item.nome}): ${altura_cm}cm, ${resina_kg}kg, ${horas_impressao}h imp, ${horas_pintura}h pint ➔ ${statusStr}`);
                toast.success(`#${item.id} precificada! ${statusStr}.`);

                setItems(prev => {
                    const remaining = prev.filter(p => p.id !== item.id);
                    if (expandedId === item.id) {
                        setExpandedId(remaining[0]?.id ?? null);
                    }
                    return remaining;
                });
                onPriced?.();
            } else {
                setItems(prev =>
                    prev.map(p => (p.id === item.id ? { ...p, meta: data.meta || p.meta } : p))
                );
                onLog?.(`[OK] Rascunho parcial #${item.id} (${item.nome}): dados salvos sem ativar na vitrine`);
                toast.success(`Rascunho parcial de #${item.id} salvo! Continua na fila até completar peso/horas.`);
            }
        } catch (err: any) {
            onLog?.(`[FALHA] Precificação #${item.id}: ${err.message}`);
            toast.error(err.message || 'Falha ao salvar precificação');
        } finally {
            setSavingId(null);
        }
    };

    const readDimensionsFromFile = useCallback(async (targetId: number, file: File) => {
        if (!file.type.startsWith('image/')) {
            toast.error('Envie ou cole um arquivo de imagem válido.');
            return;
        }
        setReadingDimsId(targetId);
        const toastId = toast.loading('Lendo dimensões com Gemini Vision...');
        try {
            const dataUrl = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Falha ao ler arquivo'));
                reader.onerror = () => reject(new Error('Falha ao ler arquivo'));
                reader.readAsDataURL(file);
            });

            const res = await fetch('/api/admin/automation/extract-dimensions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    externalImageBase64: dataUrl,
                    saveToMeta: false,
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Erro ao extrair medidas');

            setForms(prev => ({
                ...prev,
                [targetId]: {
                    ...prev[targetId],
                    altura_cm: String(data.altura_cm || ''),
                    largura_cm: String(data.largura_cm || ''),
                    profundidade_cm: String(data.profundidade_cm || ''),
                },
            }));
            onLog?.(`[OK] Medidas Vision (#${targetId}): ${data.altura_cm} × ${data.largura_cm} × ${data.profundidade_cm} cm (${data.raw_dimensions || ''})`);
            toast.success(`Medidas lidas: ${data.altura_cm} × ${data.largura_cm} × ${data.profundidade_cm} cm!`, { id: toastId });
        } catch (err: any) {
            toast.error(err.message || 'Falha ao ler medidas', { id: toastId });
        } finally {
            setReadingDimsId(null);
        }
    }, [onLog]);

    useEffect(() => {
        if (!expandedId) return;
        const handlePaste = (e: ClipboardEvent) => {
            const tag = (e.target as HTMLElement)?.tagName;
            if (tag === 'TEXTAREA') return;
            const clipItems = e.clipboardData?.items;
            if (!clipItems) return;
            for (const clipItem of Array.from(clipItems)) {
                if (clipItem.type.startsWith('image/')) {
                    const file = clipItem.getAsFile();
                    if (file) {
                        e.preventDefault();
                        readDimensionsFromFile(expandedId, file);
                        break;
                    }
                }
            }
        };
        window.addEventListener('paste', handlePaste);
        return () => window.removeEventListener('paste', handlePaste);
    }, [expandedId, readDimensionsFromFile]);

    return (
        <div className="bg-zinc-900/40 border border-zinc-800/80 rounded-2xl p-5 shadow-sm space-y-4 relative z-10">
            <input
                ref={dimFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file && dimTargetIdRef.current) {
                        readDimensionsFromFile(dimTargetIdRef.current, file);
                    }
                    e.target.value = '';
                }}
            />
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-wrap">
                    <Calculator className="w-4 h-4 text-zinc-400" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                        4. Precificação Rápida (.goo + Medidas ➔ Vitrine)
                    </h3>
                    <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded-md border ${
                            items.length > 0
                                ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                                : 'bg-zinc-950 border-zinc-800 text-emerald-400'
                        }`}
                    >
                        {items.length} {items.length === 1 ? 'pendente' : 'pendentes'}
                    </span>
                </div>

                <button
                    type="button"
                    onClick={loadPendingPricing}
                    disabled={loading}
                    className="p-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white transition-all cursor-pointer self-start sm:self-auto"
                    title="Atualizar fila de precificação"
                >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
            </div>

            {loading ? (
                <div className="flex items-center justify-center p-6 text-zinc-500 text-xs gap-2 font-mono">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Verificando figuras sem precificação no Supabase...
                </div>
            ) : items.length === 0 ? (
                <div className="p-5 text-center rounded-xl bg-zinc-950/60 border border-zinc-800/80 text-xs text-zinc-400 flex items-center justify-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>100% do catálogo está com dimensões, resina, impressão e pintura precificados.</span>
                </div>
            ) : (
                <div className="space-y-2.5">
                    {items.map((item) => {
                        const isExpanded = expandedId === item.id;
                        const form = forms[item.id] || {
                            altura_cm: '',
                            largura_cm: '',
                            profundidade_cm: '',
                            resina_kg: '',
                            horas_impressao: '',
                            horas_pintura: '',
                            publishToStorefront: !item.is_naruto,
                        };
                        const foundGoos = gooFiles[item.id] || [];
                        const selectedGoos = gooSelected[item.id] || [];

                        const formAltura = Number(String(form.altura_cm).replace(',', '.')) || 0;
                        const formLargura = Number(String(form.largura_cm).replace(',', '.')) || 0;
                        const formProf = Number(String(form.profundidade_cm).replace(',', '.')) || 0;
                        const formResina = Number(String(form.resina_kg).replace(',', '.')) || 0;
                        const formHorasImp = Number(String(form.horas_impressao).replace(',', '.')) || 0;
                        const formHorasPint = Number(String(form.horas_pintura).replace(',', '.')) || 0;

                        const hasAnyValue =
                            formAltura > 0 ||
                            formLargura > 0 ||
                            formProf > 0 ||
                            formResina > 0 ||
                            formHorasImp > 0 ||
                            formHorasPint > 0;
                        const isComplete =
                            formAltura > 0 &&
                            formResina > 0 &&
                            formHorasImp > 0 &&
                            formHorasPint > 0;

                        const previewPrice = pricingParams
                            ? calculateFigurePrices(
                                  {
                                      resina_kg: formResina,
                                      horas_impressao: formHorasImp,
                                      horas_pintura: formHorasPint,
                                  },
                                  pricingParams
                              )
                            : null;

                        return (
                            <div
                                key={item.id}
                                className={`rounded-xl border transition-all overflow-hidden ${
                                    isExpanded
                                        ? 'bg-zinc-950/90 border-zinc-700'
                                        : 'bg-zinc-950/60 border-zinc-850 hover:border-zinc-700'
                                }`}
                            >
                                {/* Cabeçalho do Item */}
                                <div
                                    onClick={() => setExpandedId(isExpanded ? null : item.id)}
                                    className="p-3 flex items-center justify-between gap-3 cursor-pointer select-none"
                                >
                                    <div className="flex items-center gap-3 min-w-0">
                                        {item.imagem_url ? (
                                            /* eslint-disable-next-line @next/next/no-img-element */
                                            <img
                                                src={item.imagem_url}
                                                alt={item.nome}
                                                className="w-10 h-10 rounded-lg object-cover border border-zinc-800 bg-zinc-900 shrink-0"
                                            />
                                        ) : (
                                            <div className="w-10 h-10 rounded-lg border border-zinc-800 bg-zinc-900 flex items-center justify-center text-zinc-600 shrink-0">
                                                <Layers className="w-4 h-4" />
                                            </div>
                                        )}

                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="text-[10px] font-mono text-zinc-500">#{item.id}</span>
                                                <span className="text-xs font-bold text-zinc-100 truncate">{item.nome}</span>
                                                {item.disponivel ? (
                                                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 flex items-center gap-1">
                                                        <AlertTriangle className="w-2.5 h-2.5" />
                                                        Visível sem preço
                                                    </span>
                                                ) : (
                                                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 flex items-center gap-1">
                                                        <EyeOff className="w-2.5 h-2.5" />
                                                        Rascunho (oculta)
                                                    </span>
                                                )}
                                                {item.meta && item.meta.altura_cm > 0 && (
                                                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 flex items-center gap-1">
                                                        <Ruler className="w-2.5 h-2.5" />
                                                        Medidas OK ({item.meta.altura_cm}cm)
                                                    </span>
                                                )}
                                                {item.meta && item.meta.resina_kg > 0 && item.meta.horas_impressao > 0 && (
                                                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 flex items-center gap-1">
                                                        <Sparkles className="w-2.5 h-2.5" />
                                                        .goo OK
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-[10px] font-mono text-zinc-500 truncate mt-0.5">
                                                {item.categoria} • {item.serie || 'Sem série'} • {item.studio || 'Sem studio'}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                        <span className="text-[11px] font-semibold text-zinc-300 px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center gap-1">
                                            <span>{isExpanded ? 'Fechar' : 'Precificar'}</span>
                                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                        </span>
                                    </div>
                                </div>

                                {/* Formulário Expandido */}
                                {isExpanded && (
                                    <div className="p-4 pt-3 border-t border-zinc-900 space-y-4">
                                        {/* Bloco .goo */}
                                        <div className="p-3 rounded-xl bg-zinc-900/50 border border-zinc-800/80 space-y-2.5">
                                            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                                <div className="relative flex-1">
                                                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                                                    <input
                                                        type="text"
                                                        value={gooSearch[item.id] ?? ''}
                                                        onChange={(e) => setGooSearch(prev => ({ ...prev, [item.id]: e.target.value }))}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') {
                                                                e.preventDefault();
                                                                handleSearchGoo(item.id);
                                                            }
                                                        }}
                                                        placeholder="Buscar arquivo .goo em 2 - Meta..."
                                                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-3 py-1.5 text-xs font-mono text-zinc-200 outline-none focus:border-zinc-600"
                                                    />
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={() => handleSearchGoo(item.id)}
                                                    disabled={gooLoading[item.id]}
                                                    className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                                                >
                                                    {gooLoading[item.id] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                                                    <span>Buscar .goo</span>
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        dimTargetIdRef.current = item.id;
                                                        dimFileInputRef.current?.click();
                                                    }}
                                                    disabled={readingDimsId === item.id}
                                                    className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                                                    title="Subir imagem de escala ou colar print direto com Ctrl+V para preencher Altura, Largura e Profundidade"
                                                >
                                                    {readingDimsId === item.id ? (
                                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                    ) : (
                                                        <Ruler className="w-3.5 h-3.5" />
                                                    )}
                                                    <span>{readingDimsId === item.id ? 'Lendo...' : 'Ler Medidas (Img / Ctrl+V)'}</span>
                                                </button>
                                            </div>

                                            {foundGoos.length > 0 && (
                                                <div className="space-y-2 pt-1">
                                                    <div className="flex items-center justify-between text-[11px]">
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleAllGoo(item.id)}
                                                            className="text-zinc-300 hover:text-white font-semibold underline cursor-pointer"
                                                        >
                                                            {selectedGoos.length === foundGoos.length
                                                                ? `Desmarcar Todos (${foundGoos.length})`
                                                                : `Selecionar Todos (${foundGoos.length})`}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleCalculateGoo(item)}
                                                            disabled={gooCalculating[item.id] || selectedGoos.length === 0}
                                                            className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                                                        >
                                                            {gooCalculating[item.id] ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                                                            <span>Calcular Resina & Horas ({selectedGoos.length})</span>
                                                        </button>
                                                    </div>

                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-1 custom-scrollbar">
                                                        {foundGoos.map((gf) => {
                                                            const checked = selectedGoos.includes(gf.fullPath);
                                                            return (
                                                                <label
                                                                    key={gf.fullPath}
                                                                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono cursor-pointer ${
                                                                        checked
                                                                            ? 'bg-emerald-500/10 border-emerald-500/30 text-zinc-100'
                                                                            : 'bg-zinc-950/60 border-zinc-850 text-zinc-400'
                                                                    }`}
                                                                >
                                                                    <div className="flex items-center gap-2 min-w-0">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={checked}
                                                                            onChange={() => toggleGooSelect(item.id, gf.fullPath)}
                                                                            className="rounded border-zinc-700 bg-zinc-900 shrink-0"
                                                                        />
                                                                        <span className="truncate" title={gf.name}>{gf.name}</span>
                                                                    </div>
                                                                    <span className="text-[10px] text-zinc-500 shrink-0">{gf.sizeMb}MB</span>
                                                                </label>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* Campos de Medidas & Produção */}
                                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                                            {[
                                                { key: 'altura_cm', label: 'Altura (cm) *', step: '0.5', placeholder: 'ex: 25' },
                                                { key: 'largura_cm', label: 'Largura (cm)', step: '0.5', placeholder: 'ex: 15' },
                                                { key: 'profundidade_cm', label: 'Prof. (cm)', step: '0.5', placeholder: 'ex: 14' },
                                                { key: 'resina_kg', label: 'Resina (kg) *', step: '0.05', placeholder: 'ex: 0.45' },
                                                { key: 'horas_impressao', label: 'Impressão (h) *', step: '1', placeholder: 'ex: 15' },
                                                { key: 'horas_pintura', label: 'Pintura (h) *', step: '0.5', placeholder: 'ex: 4' },
                                            ].map((field) => (
                                                <div key={field.key} className="space-y-1">
                                                    <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 block">
                                                        {field.label}
                                                    </label>
                                                    <input
                                                        type="number"
                                                        step={field.step}
                                                        min="0"
                                                        value={String(form[field.key as keyof DraftForm] ?? '')}
                                                        onChange={(e) => updateFormField(item.id, field.key as keyof DraftForm, e.target.value)}
                                                        placeholder={field.placeholder}
                                                        className="w-full bg-zinc-900 border border-zinc-800 focus:border-zinc-600 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-100 outline-none"
                                                    />
                                                </div>
                                            ))}
                                        </div>

                                        {/* Prévia de Preço ao Vivo + Ação de Salvar */}
                                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-zinc-900">
                                            {previewPrice && Number(form.resina_kg) > 0 && Number(form.horas_impressao) > 0 ? (
                                                <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
                                                    <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300">
                                                        Custo Direto: <strong className="text-white">R$ {previewPrice.custo_producao}</strong>
                                                    </span>
                                                    <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300">
                                                        Estilizado: <strong className="text-amber-300">R$ {previewPrice.pix_estilizado}</strong> PIX / R$ {previewPrice.estilizado}
                                                    </span>
                                                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                                                        Colorido: <strong>R$ {previewPrice.pix_colorido}</strong> PIX / R$ {previewPrice.colorido}
                                                    </span>
                                                </div>
                                            ) : (
                                                <span className="text-[11px] font-mono text-zinc-500">
                                                    Preencha resina, horas e pintura para simular o preço ao vivo.
                                                </span>
                                            )}

                                            <div className="flex items-center gap-3 flex-wrap justify-end">
                                                <label
                                                    className={`flex items-center gap-1.5 text-xs select-none ${
                                                        item.is_naruto || !isComplete ? 'text-zinc-500 cursor-not-allowed' : 'text-zinc-300 cursor-pointer'
                                                    }`}
                                                    title={
                                                        item.is_naruto
                                                            ? 'Regra de catálogo: Naruto permanece oculto na vitrine.'
                                                            : !isComplete
                                                            ? 'Preencha Altura, Resina, Impressão e Pintura para liberar a ativação na vitrine.'
                                                            : 'Deixar visível para venda na loja'
                                                    }
                                                >
                                                    <input
                                                        type="checkbox"
                                                        disabled={item.is_naruto || !isComplete}
                                                        checked={item.is_naruto || !isComplete ? false : form.publishToStorefront}
                                                        onChange={(e) => updateFormField(item.id, 'publishToStorefront', e.target.checked)}
                                                        className="rounded border-zinc-700 bg-zinc-900"
                                                    />
                                                    <span>
                                                        {item.is_naruto
                                                            ? 'Naruto bloqueado (mantém oculto)'
                                                            : !isComplete
                                                            ? 'Complete medidas, resina, impressão e pintura para ativar'
                                                            : 'Ativar na vitrine ao salvar'}
                                                    </span>
                                                </label>

                                                <button
                                                    type="button"
                                                    onClick={() => handleSavePricing(item)}
                                                    disabled={savingId === item.id || !hasAnyValue}
                                                    className={`px-4 py-2 rounded-xl text-white font-bold text-xs flex items-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer ${
                                                        isComplete && !item.is_naruto && form.publishToStorefront
                                                            ? 'bg-emerald-600 hover:bg-emerald-500'
                                                            : 'bg-amber-600 hover:bg-amber-500'
                                                    }`}
                                                >
                                                    {savingId === item.id ? (
                                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                    ) : (
                                                        <Check className="w-3.5 h-3.5" />
                                                    )}
                                                    <span>
                                                        {savingId === item.id
                                                            ? 'Salvando...'
                                                            : !isComplete
                                                            ? 'Salvar Parcial (Rascunho)'
                                                            : (!item.is_naruto && form.publishToStorefront)
                                                            ? 'Salvar & Ativar na Vitrine'
                                                            : 'Salvar Rascunho'}
                                                    </span>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
