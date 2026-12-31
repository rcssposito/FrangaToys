'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { 
    ArrowLeft,
    Sparkles, 
    FolderSearch, 
    CheckCircle2, 
    RefreshCw, 
    ArrowRight, 
    Terminal, 
    Trash2, 
    Copy, 
    FileArchive, 
    Check, 
    Eye,
    Wand2,
    UploadCloud,
    Search,
    Play,
    Box,
    Layers,
    HardDrive,
    Database,
    FileSpreadsheet,
    Brain,
    Rocket,
    Pencil,
    Disc,
    Cpu,
    ShieldCheck,
    Loader2,
    Activity,
    Pause,
    RotateCcw,
    ChevronDown,
    ChevronUp
} from 'lucide-react';
import { clsx } from 'clsx';
import { toast } from 'sonner';
import ArchivePreviewModal from '@/components/Admin/ArchivePreviewModal';
import HealthCheckPanel from '@/components/Admin/HealthCheckPanel';
import QuickPricingSection from '@/components/Admin/QuickPricingSection';

const BaseArtGenerator = dynamic(
    () => import('@/components/Admin/BaseArtGenerator/BaseArtGenerator'),
    {
        ssr: false,
        loading: () => (
            <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
                <Loader2 className="w-8 h-8 text-orange-500 animate-spin" />
                <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">
                    Carregando Gerador de Arte para Base...
                </p>
            </div>
        )
    }
);

interface ScannedFile {
    name: string;
    size: number;
    sizeFormatted: string;
    extension: string;
    path: string;
}

interface AnalyzedItem {
    originalFile: string;
    proposedName: string;
    targetFolder: string;
    confidence?: number;
    confianca?: number;
    studio?: string;
    serie?: string;
    categoria?: string;
    rationale?: string;
    selected: boolean;
}

interface PendingPublishItem {
    figureName: string;
    category: string;
    serie: string;
    studio: string;
    folderPath: string;
    coverFile: string;
    hoverFile: string | null;
    extraFiles?: string[];
    hasMetaFile: boolean;
    altura_cm?: number | null;
    largura_cm?: number | null;
    profundidade_cm?: number | null;
    selected: boolean;
}

function AutomationPageContent() {
    const searchParams = useSearchParams();
    const [currentTab, setCurrentTab] = useState<'automation' | 'base' | 'health'>(() => {
        const t = searchParams?.get('tab');
        if (t === 'base') return 'base';
        if (t === 'health') return 'health';
        return 'automation';
    });

    useEffect(() => {
        const tab = searchParams?.get('tab');
        if (tab === 'base') {
            setCurrentTab('base');
        } else if (tab === 'health') {
            setCurrentTab('health');
        } else if (tab === 'automation') {
            setCurrentTab('automation');
        }
    }, [searchParams]);

    const [baseFolder, setBaseFolder] = useState('D:\\rcssp\\Downloads\\3d\\3 - Com suporte');
    const [loadingScan, setLoadingScan] = useState(false);
    const [loadingAnalyze, setLoadingAnalyze] = useState(false);
    const [loadingExecute, setLoadingExecute] = useState(false);
    
    const [scannedFiles, setScannedFiles] = useState<ScannedFile[]>([]);
    const [categoryFolders, setCategoryFolders] = useState<string[]>([]);
    const [analyzedItems, setAnalyzedItems] = useState<AnalyzedItem[]>([]);
    const [moveToCategory, setMoveToCategory] = useState(true);

    // Modal de Preview de Compactados (50ms Stream RAM)
    const [previewModalOpen, setPreviewModalOpen] = useState(false);
    const [previewArchive, setPreviewArchive] = useState<{ path: string; name: string; category?: string } | null>(null);
    const [organizedArchives, setOrganizedArchives] = useState<any[]>([]);
    const [loadingOrganized, setLoadingOrganized] = useState(false);
    const [searchFilter, setSearchFilter] = useState('');
    const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('all');
    const [showOnlyPending, setShowOnlyPending] = useState(true);

    // Publicação Direta & Espelho Google Sheets
    const [officialStudios, setOfficialStudios] = useState<string[]>([]);
    const [pendingPublish, setPendingPublish] = useState<PendingPublishItem[]>([]);
    const [loadingPendingPublish, setLoadingPendingPublish] = useState(false);
    const [isPublishingNew, setIsPublishingNew] = useState(false);
    const [isMirroringSheets, setIsMirroringSheets] = useState(false);
    const [showLegacyScripts, setShowLegacyScripts] = useState(false);
    const [pricingRefreshSignal, setPricingRefreshSignal] = useState(0);

    const fetchOrganizedArchives = async () => {
        setLoadingOrganized(true);
        try {
            const res = await fetch('/api/admin/automation/list-organized-archives');
            const data = await res.json();
            if (data.archives) setOrganizedArchives(data.archives);
        } catch (e) {
            console.error('Erro ao buscar pacotes organizados:', e);
        } finally {
            setLoadingOrganized(false);
        }
    };

    const fetchPendingPublish = async () => {
        setLoadingPendingPublish(true);
        try {
            const res = await fetch(`/api/admin/automation/publish-new?folderPath=${encodeURIComponent(baseFolder)}`);
            const data = await res.json();
            if (res.ok) {
                if (Array.isArray(data.studios)) setOfficialStudios(data.studios);
                const list: PendingPublishItem[] = (data.pending || []).map((p: any) => ({
                    ...p,
                    selected: true,
                }));
                setPendingPublish(list);
            }
        } catch (e) {
            console.error('Erro ao buscar pacotes prontos para publicar:', e);
        } finally {
            setLoadingPendingPublish(false);
        }
    };

    // Terminal de logs
    const [logs, setLogs] = useState<string[]>([]);
    const [runningScript, setRunningScript] = useState<string | null>(null);
    const [autoScroll, setAutoScroll] = useState(true);
    const terminalContainerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        fetchOrganizedArchives();
        fetchPendingPublish();
    }, []);

    useEffect(() => {
        // Rola apenas dentro da caixinha do terminal se autoScroll estiver ativado
        if (autoScroll && terminalContainerRef.current) {
            terminalContainerRef.current.scrollTop = terminalContainerRef.current.scrollHeight;
        }
    }, [logs, autoScroll]);

    const addLog = (msg: string) => {
        setLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] ${msg}`]);
    };

    const renderLogLine = (log: string, index: number) => {
        const timeMatch = log.match(/^(\[\d{1,2}:\d{2}:\d{2}\s?(?:AM|PM)?\])\s*(.*)/i);
        let time = '';
        let body = log;
        if (timeMatch) {
            time = timeMatch[1];
            body = timeMatch[2];
        }

        const isOk = body.includes('[OK]') || body.includes('concluído') || body.includes('sucesso') || body.includes('prontas');
        const isError = body.includes('[FALHA]') || body.includes('Erro:') || body.includes('Error:') || body.includes('Falha');
        const isRunning = body.includes('Executando:') || body.includes('Iniciando') || body.includes('Analisando');

        return (
            <div key={index} className="leading-relaxed break-all flex items-start gap-2">
                {time && <span className="text-zinc-600 select-none shrink-0 font-mono text-[10px]">{time}</span>}
                <span className={clsx(
                    "font-mono text-[11px]",
                    isOk && "text-emerald-400 font-medium",
                    isError && "text-rose-400 font-medium",
                    isRunning && "text-orange-400 font-medium",
                    !isOk && !isError && !isRunning && "text-zinc-300"
                )}>
                    {body}
                </span>
            </div>
        );
    };

    // 1. Escanear pasta local
    const handleScan = async () => {
        setLoadingScan(true);
        setAnalyzedItems([]);
        addLog(`Varredura iniciada em: ${baseFolder}`);
        try {
            const res = await fetch(`/api/admin/automation/scan?folderPath=${encodeURIComponent(baseFolder)}`);
            const data = await res.json();

            if (!res.ok) throw new Error(data.error || 'Erro ao escanear pasta');

            setScannedFiles(data.files || []);
            setCategoryFolders(data.categoryFolders || []);
            addLog(`Varredura concluída: ${data.totalFiles} arquivos encontrados.`);
            toast.success(`${data.totalFiles} arquivos encontrados.`);
        } catch (err: any) {
            addLog(`Erro: ${err.message}`);
            toast.error(err.message || 'Falha ao escanear');
        } finally {
            setLoadingScan(false);
        }
    };

    // 2. Analisar com IA
    const handleAnalyze = async () => {
        if (!scannedFiles.length) {
            toast.error('Escaneie a pasta primeiro.');
            return;
        }

        setLoadingAnalyze(true);
        addLog(`Analisando ${scannedFiles.length} arquivos com Gemini Flash...`);
        try {
            const res = await fetch('/api/admin/automation/analyze', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ files: scannedFiles.map(f => f.name) })
            });
            const data = await res.json();

            if (!res.ok) throw new Error(data.error || 'Erro na análise de IA');

            const items: AnalyzedItem[] = (data.results || []).map((r: any) => ({
                ...r,
                selected: true
            }));

            if (Array.isArray(data.studiosList)) {
                setOfficialStudios(data.studiosList);
            }

            setAnalyzedItems(items);
            addLog(`Análise concluída para ${items.length} itens (Modelo: ${data.modelUsed || 'Gemini'}).`);
            toast.success('Propostas geradas!');
        } catch (err: any) {
            addLog(`Erro na análise: ${err.message}`);
            toast.error(err.message || 'Falha na análise');
        } finally {
            setLoadingAnalyze(false);
        }
    };

    // 3. Executar Renomeação
    const handleExecute = async () => {
        const selected = analyzedItems.filter(i => i.selected);
        if (!selected.length) {
            toast.error('Nenhum arquivo selecionado.');
            return;
        }

        setLoadingExecute(true);
        addLog(`Renomeando ${selected.length} arquivos...`);

        try {
            const res = await fetch('/api/admin/automation/execute', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    baseFolder,
                    items: selected.map(i => ({
                        originalName: i.originalFile,
                        newName: i.proposedName,
                        targetFolder: i.targetFolder,
                        moveToCategory,
                        studio: i.studio || '',
                        serie: extractSerieFromName(i.proposedName) || i.serie || '',
                        categoria: extractCategoryFromFolder(i.targetFolder) || i.categoria || ''
                    }))
                })
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Erro na execução');

            data.logs?.forEach((l: any) => {
                if (l.success) {
                    addLog(`[OK] ${l.original} ➔ ${l.final}`);
                } else {
                    addLog(`[FALHA] ${l.original}: ${l.error}`);
                }
            });

            toast.success(`${data.successCount} arquivos organizados com sucesso.`);
            await handleScan();
            await fetchOrganizedArchives();
            await fetchPendingPublish();
        } catch (err: any) {
            addLog(`Erro: ${err.message}`);
            toast.error(err.message || 'Falha ao executar');
        } finally {
            setLoadingExecute(false);
        }
    };

    // 4. Executar script local
    const handleRunScript = async (scriptType: string, scriptLabel: string) => {
        setRunningScript(scriptType);
        addLog(`Executando: ${scriptLabel}...`);

        try {
            const response = await fetch('/api/admin/automation/run-script', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ scriptType })
            });

            if (!response.body) throw new Error('Streaming não suportado.');

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let done = false;

            while (!done) {
                const { value, done: streamDone } = await reader.read();
                done = streamDone;
                if (value) {
                    const chunk = decoder.decode(value, { stream: true });
                    const lines = chunk.split('\n');
                    for (const line of lines) {
                        if (line.startsWith('data: ')) {
                            const dataStr = line.replace('data: ', '').trim();
                            if (!dataStr) continue;
                            try {
                                const parsed = JSON.parse(dataStr);
                                if (parsed.text) addLog(parsed.text);
                                if (parsed.done) {
                                    if (parsed.code === 0) {
                                        toast.success(`${scriptLabel} concluído!`);
                                        fetchOrganizedArchives();
                                    } else {
                                        toast.error(`${scriptLabel} finalizou com avisos.`);
                                    }
                                }
                            } catch {
                                addLog(dataStr);
                            }
                        }
                    }
                }
            }
        } catch (err: any) {
            addLog(`Erro: ${err.message}`);
            toast.error(err.message || 'Falha ao rodar script');
        } finally {
            setRunningScript(null);
        }
    };

    const extractSerieFromName = (name: string): string => {
        const clean = name.trim().replace(/\.(rar|zip|7z)$/i, '').trim();
        const sepIdx = clean.indexOf(' - ');
        return sepIdx > 0 ? clean.slice(0, sepIdx).trim() : '';
    };

    const extractCategoryFromFolder = (folder?: string): string => {
        return (folder || '').replace(/^\d+\s*-\s*/, '').trim();
    };

    const toggleSelect = (idx: number) => {
        setAnalyzedItems(prev => prev.map((item, i) => i === idx ? { ...item, selected: !item.selected } : item));
    };

    const updateProposedName = (idx: number, newName: string) => {
        const derivedSerie = extractSerieFromName(newName);
        setAnalyzedItems(prev => prev.map((item, i) => i === idx ? {
            ...item,
            proposedName: newName,
            ...(derivedSerie ? { serie: derivedSerie } : {})
        } : item));
    };

    const updateTargetFolder = (idx: number, newFolder: string) => {
        const derivedCategory = extractCategoryFromFolder(newFolder);
        setAnalyzedItems(prev => prev.map((item, i) => i === idx ? {
            ...item,
            targetFolder: newFolder,
            ...(derivedCategory ? { categoria: derivedCategory } : {})
        } : item));
    };

    const updateAnalyzedStudio = (idx: number, newStudio: string) => {
        setAnalyzedItems(prev => prev.map((item, i) => i === idx ? { ...item, studio: newStudio } : item));
    };

    const togglePublishSelect = (idx: number) => {
        setPendingPublish(prev => prev.map((item, i) => i === idx ? { ...item, selected: !item.selected } : item));
    };

    const toggleAllPublishSelect = (checked: boolean) => {
        setPendingPublish(prev => prev.map(item => ({ ...item, selected: checked })));
    };

    const updatePublishStudio = (idx: number, studio: string) => {
        setPendingPublish(prev => prev.map((item, i) => i === idx ? { ...item, studio } : item));
    };

    const updatePublishSerie = (idx: number, serie: string) => {
        setPendingPublish(prev => prev.map((item, i) => i === idx ? { ...item, serie } : item));
    };

    const handlePublishSelected = async () => {
        const selected = pendingPublish.filter(i => i.selected);
        if (selected.length === 0) {
            toast.error('Selecione pelo menos uma figura para publicar.');
            return;
        }

        setIsPublishingNew(true);
        setRunningScript('publish_new');
        addLog(`Iniciando publicação unificada de ${selected.length} figura(s) (R2 + Supabase + Sinônimos + Sheets)...`);
        try {
            const res = await fetch('/api/admin/automation/publish-new', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items: selected })
            });
            if (!res.ok) {
                const errText = await res.text();
                let errMsg = 'Erro ao publicar figuras';
                try {
                    const errJson = JSON.parse(errText);
                    if (errJson?.error) errMsg = errJson.error;
                } catch {
                    if (errText) errMsg = errText;
                }
                throw new Error(errMsg);
            }

            let finalData: any = null;
            const contentType = res.headers.get('content-type') || '';

            if (contentType.includes('text/event-stream') && res.body) {
                const reader = res.body.getReader();
                const decoder = new TextDecoder('utf-8');
                let buffer = '';

                const processEventBlock = (block: string) => {
                    const dataLines = block
                        .split('\n')
                        .map((l) => l.trim())
                        .filter((l) => l.startsWith('data:'));
                    for (const line of dataLines) {
                        const rawJson = line.slice(5).trim();
                        if (!rawJson) continue;
                        let evt: any;
                        try {
                            evt = JSON.parse(rawJson);
                        } catch {
                            continue;
                        }
                        if (evt.type === 'log' && evt.message) {
                            addLog(evt.message);
                        } else if (evt.type === 'done') {
                            finalData = evt;
                        } else if (evt.type === 'error') {
                            throw new Error(evt.error || 'Erro ao publicar figuras');
                        }
                    }
                };

                while (true) {
                    const { value, done } = await reader.read();
                    if (done) break;
                    buffer += decoder.decode(value, { stream: true });
                    const parts = buffer.split('\n\n');
                    buffer = parts.pop() || '';
                    for (const part of parts) {
                        processEventBlock(part);
                    }
                }

                buffer += decoder.decode();
                if (buffer.trim()) {
                    processEventBlock(buffer);
                }
            } else {
                const data = await res.json();
                finalData = data;

                (data.results || []).forEach((r: any) => {
                    if (r.success) {
                        addLog(`[OK] Publicado #${r.id}: ${r.figureName} ➔ ${r.imagem_url}`);
                    } else {
                        addLog(`[FALHA] ${r.figureName}: ${r.error}`);
                    }
                });

                if (data.synonymsGenerated > 0) {
                    addLog(`[OK] Sinônimos IA gerados em lote para ${data.synonymsGenerated} figura(s).`);
                }
                if (data.sheetMirror?.success) {
                    addLog(`[OK] Planilha espelhada (${data.sheetMirror.totalFigures} figuras em ${data.sheetMirror.durationMs}ms).`);
                } else if (data.sheetMirror?.error) {
                    addLog(`[FALHA] Espelho Sheets: ${data.sheetMirror.error}`);
                }
            }

            toast.success(`${finalData?.publishedCount ?? 0} figura(s) publicada(s) com sucesso!`);
            await fetchPendingPublish();
            setPricingRefreshSignal(prev => prev + 1);
        } catch (err: any) {
            addLog(`Erro: ${err.message}`);
            toast.error(err.message || 'Falha na publicação');
        } finally {
            setIsPublishingNew(false);
            setRunningScript(null);
        }
    };

    const handleMirrorSheets = async () => {
        setIsMirroringSheets(true);
        setRunningScript('mirror_sheets');
        addLog('Iniciando espelhamento unidirecional Supabase ➔ Google Sheets...');
        try {
            const res = await fetch('/api/admin/automation/mirror-sheets', { method: 'POST' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Erro ao espelhar planilha');

            addLog(`[OK] Espelho concluído: ${data.totalFigures} figuras sincronizadas em ${data.durationMs}ms (unmerged=${data.unmergedCount}).`);
            toast.success(`Planilha atualizada com ${data.totalFigures} figuras!`);
        } catch (err: any) {
            addLog(`Erro: ${err.message}`);
            toast.error(err.message || 'Falha ao espelhar planilha');
        } finally {
            setIsMirroringSheets(false);
            setRunningScript(null);
        }
    };

    const uniqueCategories = Array.from(new Set(organizedArchives.map(a => a.category))).filter(Boolean);
    const readyCoversCount = organizedArchives.filter(a => a.hasWebpCover).length;
    const pendingCoversCount = organizedArchives.length - readyCoversCount;

    // Fila de pacotes pendentes de capa (respeitando filtro de categoria/busca atual se aplicável)
    const pendingArchivesQueue = organizedArchives.filter(arc => !arc.hasWebpCover);
    const currentPreviewPendingIdx = previewArchive
        ? pendingArchivesQueue.findIndex(arc => arc.fullPath === previewArchive.path)
        : -1;
    const nextPendingArchive = currentPreviewPendingIdx >= 0
        ? pendingArchivesQueue[currentPreviewPendingIdx + 1] || null
        : (pendingArchivesQueue.find(arc => arc.fullPath !== previewArchive?.path) || null);
    const previewQueuePosition = currentPreviewPendingIdx >= 0
        ? { current: currentPreviewPendingIdx + 1, total: pendingArchivesQueue.length }
        : null;

    // Filtro dos pacotes organizados
    const filteredOrganized = organizedArchives.filter(arc => {
        if (showOnlyPending && arc.hasWebpCover) return false;
        const matchesCategory = selectedCategoryFilter === 'all' || arc.category === selectedCategoryFilter;
        const matchesSearch = !searchFilter || 
            arc.figureName.toLowerCase().includes(searchFilter.toLowerCase()) ||
            arc.name.toLowerCase().includes(searchFilter.toLowerCase());
        return matchesCategory && matchesSearch;
    });

    return (
        <div className="w-full text-zinc-100 relative space-y-6 pb-12">
            {/* Modal de Preview de Compactados (50ms Stream RAM) */}
            {previewArchive && (
                <ArchivePreviewModal
                    isOpen={previewModalOpen}
                    onClose={() => {
                        setPreviewModalOpen(false);
                        setPreviewArchive(null);
                    }}
                    archivePath={previewArchive.path}
                    figureName={previewArchive.name}
                    categoryName={previewArchive.category}
                    hasNext={Boolean(nextPendingArchive)}
                    queuePosition={previewQueuePosition}
                    onSaveAndNext={() => {
                        if (nextPendingArchive) {
                            setPreviewArchive({
                                path: nextPendingArchive.fullPath,
                                name: nextPendingArchive.figureName,
                                category: nextPendingArchive.category
                            });
                            setPreviewModalOpen(true);
                        } else {
                            setPreviewModalOpen(false);
                            setPreviewArchive(null);
                        }
                    }}
                    onSaved={() => {
                        fetchOrganizedArchives();
                        fetchPendingPublish();
                    }}
                />
            )}

            {/* Cabeçalho no padrão Dark Matte Luxury */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
                <div className="flex items-center gap-3.5 flex-wrap">
                    <Link 
                        href="/admin" 
                        className="p-2.5 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 hover:text-white rounded-xl transition-all text-zinc-400 group"
                    >
                        <ArrowLeft size={18} className="group-hover:-translate-x-0.5 transition-transform" />
                    </Link>
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight text-zinc-100">
                            {currentTab === 'base' ? 'Gerador de Base 1:1' :
                             currentTab === 'health' ? 'Health Check & Diagnóstico' :
                             'Automação de Catálogo'}
                        </h1>
                        <p className="text-xs text-zinc-400 mt-0.5">
                            {currentTab === 'base'
                                ? 'Recorte milimétrico de arte e silhueta STL para adesivo de base 1:1.'
                                : currentTab === 'health'
                                ? 'Radar de vulnerabilidades CVE, status ao vivo dos modelos de IA e diagnóstico da esteira.'
                                : 'Triagem local, prévia de compactados e sincronização do acervo.'}
                        </p>
                    </div>
                </div>

                {/* Segmented Control Abas Superiores */}
                <div className="flex items-center gap-1 p-1 bg-zinc-950 border border-zinc-800/80 rounded-xl w-fit flex-wrap">
                    <button
                        type="button"
                        onClick={() => setCurrentTab('automation')}
                        className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            currentTab === 'automation'
                                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/50'
                        }`}
                    >
                        <Cpu size={14} />
                        <span>Automação & IA</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setCurrentTab('base')}
                        className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            currentTab === 'base'
                                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/50'
                        }`}
                    >
                        <Disc size={14} />
                        <span>Gerador de Base</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setCurrentTab('health')}
                        className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            currentTab === 'health'
                                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/50'
                        }`}
                    >
                        <ShieldCheck size={14} />
                        <span>Health Check</span>
                    </button>
                </div>
            </div>

            {/* 4 Cards Executivos de Status da Esteira */}
            {currentTab === 'automation' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {/* Card 1: Pacotes no HD */}
                    <div className="bg-zinc-900/40 border border-zinc-800/80 rounded-2xl p-4 flex flex-col justify-between hover:border-zinc-700/80 transition-all">
                        <div className="flex items-center justify-between text-zinc-400 mb-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Pacotes no HD Local</span>
                            <HardDrive size={16} className="text-zinc-500" />
                        </div>
                        <div>
                            <div className="text-xl font-bold font-mono tracking-tight text-zinc-100">
                                {organizedArchives.length} <span className="text-xs font-normal text-zinc-400 font-sans">pacotes</span>
                            </div>
                            <div className="text-[11px] text-zinc-400 mt-1">
                                {uniqueCategories.length} categorias estruturadas
                            </div>
                        </div>
                    </div>

                    {/* Card 2: Saúde das Capas */}
                    <div className="bg-zinc-900/40 border border-zinc-800/80 rounded-2xl p-4 flex flex-col justify-between hover:border-zinc-700/80 transition-all">
                        <div className="flex items-center justify-between text-zinc-400 mb-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Saúde das Capas WebP</span>
                            <Eye size={16} className="text-zinc-500" />
                        </div>
                        <div>
                            <div className="text-xl font-bold font-mono tracking-tight text-zinc-100">
                                {readyCoversCount} <span className="text-xs font-normal text-zinc-500 font-mono">/ {organizedArchives.length}</span>
                            </div>
                            <div className="text-[11px] font-mono mt-1">
                                {pendingCoversCount === 0 ? (
                                    <span className="text-emerald-400 font-semibold">100% com foto WebP</span>
                                ) : (
                                    <span className="text-amber-400">{pendingCoversCount} pendentes de foto</span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Card 3: Fila de Entrada */}
                    <div className="bg-zinc-900/40 border border-zinc-800/80 rounded-2xl p-4 flex flex-col justify-between hover:border-zinc-700/80 transition-all">
                        <div className="flex items-center justify-between text-zinc-400 mb-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Fila de Entrada</span>
                            <FolderSearch size={16} className="text-zinc-500" />
                        </div>
                        <div>
                            <div className="text-xl font-bold font-mono tracking-tight text-zinc-100">
                                {scannedFiles.length} <span className="text-xs font-normal text-zinc-400 font-sans">arquivos</span>
                            </div>
                            <div className="text-[11px] text-zinc-400 mt-1">
                                {analyzedItems.length > 0 
                                    ? `${analyzedItems.filter(i => i.selected).length} propostas IA prontas` 
                                    : 'Aguardando varredura/análise'}
                            </div>
                        </div>
                    </div>

                    {/* Card 4: Status da Esteira */}
                    <div className="bg-zinc-900/40 border border-zinc-800/80 rounded-2xl p-4 flex flex-col justify-between hover:border-zinc-700/80 transition-all">
                        <div className="flex items-center justify-between text-zinc-400 mb-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Status da Esteira</span>
                            <Activity size={16} className={runningScript ? "text-emerald-400 animate-pulse" : "text-zinc-500"} />
                        </div>
                        <div>
                            <div className="text-base font-bold font-mono tracking-tight truncate text-zinc-100">
                                {runningScript ? (
                                    <span className="text-emerald-400 flex items-center gap-1.5">
                                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping inline-block" />
                                        Rodando: {runningScript}
                                    </span>
                                ) : (
                                    <span className="text-zinc-300">Ociosa / Pronta</span>
                                )}
                            </div>
                            <div className="text-[11px] text-zinc-400 mt-1">
                                {runningScript ? 'Processando operação em andamento' : 'Esteira direta R2 ➔ Supabase ➔ Sheets'}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {currentTab === 'base' ? (
                <div className="relative z-10 pt-2 animate-in fade-in duration-200">
                    <BaseArtGenerator />
                </div>
            ) : currentTab === 'health' ? (
                <div className="relative z-10 pt-2">
                    <HealthCheckPanel />
                </div>
            ) : (
                <>

            {/* SEÇÃO 1: TRIAGEM DE ARQUIVOS BRUTOS */}
            <div className="bg-zinc-900/40 border border-zinc-800/80 rounded-2xl p-5 shadow-sm space-y-4 relative z-10">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <FolderSearch className="w-4 h-4 text-zinc-400" />
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            1. Triagem de Downloads & Nomenclatura IA
                        </h3>
                    </div>

                    <label className="text-xs text-zinc-400 flex items-center gap-2 cursor-pointer select-none">
                        <input 
                            type="checkbox" 
                            checked={moveToCategory} 
                            onChange={(e) => setMoveToCategory(e.target.checked)}
                            className="rounded text-zinc-100 focus:ring-zinc-500 border-zinc-700 bg-zinc-900"
                        />
                        <span className="font-medium">Mover para pasta de categoria</span>
                    </label>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                    <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 focus-within:border-zinc-600 transition-all">
                        <FolderSearch className="w-4 h-4 text-zinc-500 shrink-0" />
                        <input
                            type="text"
                            value={baseFolder}
                            onChange={(e) => setBaseFolder(e.target.value)}
                            placeholder="Caminho da pasta local..."
                            className="bg-transparent border-none text-xs font-mono w-full focus:outline-none text-zinc-200 placeholder:text-zinc-600"
                        />
                        {baseFolder !== 'D:\\rcssp\\Downloads\\3d\\3 - Com suporte' && (
                            <button
                                type="button"
                                onClick={() => setBaseFolder('D:\\rcssp\\Downloads\\3d\\3 - Com suporte')}
                                className="p-1 rounded text-zinc-500 hover:text-zinc-300 transition-colors"
                                title="Restaurar pasta padrão"
                            >
                                <RotateCcw size={13} />
                            </button>
                        )}
                    </div>

                    <button
                        onClick={handleScan}
                        disabled={loadingScan}
                        className="py-2 px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loadingScan ? 'animate-spin' : ''}`} />
                        {loadingScan ? 'Escaneando...' : 'Escanear Pasta'}
                    </button>

                    <button
                        onClick={handleAnalyze}
                        disabled={loadingAnalyze || scannedFiles.length === 0}
                        className="py-2 px-3.5 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm disabled:opacity-40 cursor-pointer"
                    >
                        <Sparkles className={`w-3.5 h-3.5 ${loadingAnalyze ? 'animate-spin' : ''}`} />
                        {loadingAnalyze ? 'Analisando...' : 'Analisar com IA'}
                    </button>
                </div>

                {/* Resultados da Varredura */}
                {scannedFiles.length > 0 && analyzedItems.length === 0 && (
                    <div className="space-y-2 pt-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                            {scannedFiles.length} arquivos soltos encontrados no diretório:
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 max-h-44 overflow-y-auto p-1 custom-scrollbar">
                            {scannedFiles.map((file, i) => (
                                <div key={i} className="flex items-center justify-between p-2 rounded-xl bg-zinc-950 border border-zinc-850 text-xs font-mono">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <FileArchive className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                        <span className="truncate text-zinc-300" title={file.name}>{file.name}</span>
                                    </div>
                                    <span className="text-zinc-500 text-[10px] ml-2 shrink-0">{file.sizeFormatted}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Propostas da IA */}
                {analyzedItems.length > 0 && (
                    <div className="space-y-3 pt-2">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                                Propostas Geradas ({analyzedItems.filter(i => i.selected).length}/{analyzedItems.length}):
                            </span>
                            <button
                                onClick={handleExecute}
                                disabled={loadingExecute}
                                className="py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 transition-all shadow-sm disabled:opacity-50 cursor-pointer"
                            >
                                <Check className="w-3.5 h-3.5" />
                                {loadingExecute ? 'Executando...' : 'Aplicar Renomeação'}
                            </button>
                        </div>

                        <div className="space-y-2 max-h-80 overflow-y-auto p-1 custom-scrollbar">
                            {analyzedItems.map((item, idx) => (
                                <div 
                                    key={idx} 
                                    className={`p-3 rounded-xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs ${
                                        item.selected 
                                            ? 'bg-zinc-950/90 border-zinc-700/80 text-white' 
                                            : 'bg-zinc-950/40 border-zinc-900 text-zinc-500 opacity-50'
                                    }`}
                                >
                                    {/* Arquivo Original + Checkbox */}
                                    <div 
                                        onClick={() => toggleSelect(idx)}
                                        className="flex items-center gap-2.5 min-w-0 md:w-1/3 cursor-pointer select-none group"
                                        title="Clique para alternar seleção"
                                    >
                                        <input 
                                            type="checkbox" 
                                            checked={item.selected} 
                                            onChange={() => toggleSelect(idx)}
                                            onClick={(e) => e.stopPropagation()}
                                            className="rounded text-zinc-100 focus:ring-zinc-600 border-zinc-700 bg-zinc-900 shrink-0 cursor-pointer"
                                        />
                                        <span className="text-zinc-400 font-mono text-[11px] truncate group-hover:text-zinc-200 transition-colors" title={item.originalFile}>
                                            {item.originalFile}
                                        </span>
                                    </div>

                                    {/* Seta + Nome Proposto Editável */}
                                    <div className="flex items-center gap-2 flex-1 min-w-0">
                                        <ArrowRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                                        <div className="relative flex-1 group">
                                            <input
                                                type="text"
                                                value={item.proposedName}
                                                onChange={(e) => updateProposedName(idx, e.target.value)}
                                                onClick={(e) => e.stopPropagation()}
                                                placeholder="Nome final (ex: Categoria - Franquia - Personagem.zip)"
                                                className="w-full bg-zinc-900/80 border border-zinc-800 hover:border-zinc-700 focus:border-zinc-600 rounded-lg pl-7 pr-3 py-1 font-mono text-xs text-zinc-100 font-medium transition-all outline-none"
                                            />
                                            <Pencil className="w-3 h-3 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                        </div>
                                    </div>

                                    {/* Pasta de Destino + Estúdio + Confiança */}
                                    <div className="flex items-center gap-2 shrink-0 justify-end flex-wrap">
                                        {categoryFolders && categoryFolders.length > 0 ? (
                                            <select
                                                value={item.targetFolder}
                                                onChange={(e) => updateTargetFolder(idx, e.target.value)}
                                                onClick={(e) => e.stopPropagation()}
                                                className="bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 focus:border-zinc-600 text-[11px] font-mono text-zinc-300 rounded-lg px-2.5 py-1 outline-none transition-colors cursor-pointer"
                                            >
                                                {categoryFolders.map(cf => (
                                                    <option key={cf} value={cf}>➔ {cf}</option>
                                                ))}
                                            </select>
                                        ) : (
                                            <span className="px-2 py-1 rounded bg-zinc-900 border border-zinc-800 text-[10px] font-mono text-zinc-400">
                                                ➔ {item.targetFolder}
                                            </span>
                                        )}

                                        <select
                                            value={item.studio || ''}
                                            onChange={(e) => updateAnalyzedStudio(idx, e.target.value)}
                                            onClick={(e) => e.stopPropagation()}
                                            className="bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 focus:border-zinc-600 text-[11px] font-mono text-zinc-300 rounded-lg px-2.5 py-1 outline-none transition-colors cursor-pointer max-w-[155px]"
                                            title="Estúdio modelador"
                                        >
                                            <option value="">Studio (selecione)</option>
                                            {item.studio && !officialStudios.includes(item.studio) && (
                                                <option value={item.studio}>{item.studio} (novo)</option>
                                            )}
                                            {officialStudios.map(st => (
                                                <option key={st} value={st}>{st}</option>
                                            ))}
                                        </select>

                                        <span className="text-[10px] font-mono font-bold text-zinc-400 shrink-0 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800">
                                            {item.confianca ?? Math.round((item.confidence || 0.95) * 100)}%
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* SEÇÃO 2: PACOTES ORGANIZADOS & CAPAS */}
            <div className="bg-zinc-900/40 border border-zinc-800/80 rounded-2xl p-5 shadow-sm space-y-4 relative z-10">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                        <Box className="w-4 h-4 text-zinc-400" />
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            2. Capas dos Pacotes (Extração RAM 50ms)
                        </h3>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-zinc-950 border border-zinc-800 text-zinc-400">
                            {readyCoversCount}/{organizedArchives.length} prontas
                        </span>
                    </div>

                    <div className="flex items-center gap-2">
                        {/* Segmented Control Sem Capa / Todas */}
                        <div className="flex items-center gap-1 p-1 bg-zinc-950 border border-zinc-800/80 rounded-xl">
                            <button
                                type="button"
                                onClick={() => setShowOnlyPending(true)}
                                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                                    showOnlyPending 
                                        ? 'bg-zinc-800 text-zinc-100 shadow-sm' 
                                        : 'text-zinc-400 hover:text-zinc-200'
                                }`}
                            >
                                Sem Capa ({pendingCoversCount})
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowOnlyPending(false)}
                                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                                    !showOnlyPending 
                                        ? 'bg-zinc-800 text-zinc-100 shadow-sm' 
                                        : 'text-zinc-400 hover:text-zinc-200'
                                }`}
                            >
                                Todas ({organizedArchives.length})
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={fetchOrganizedArchives}
                            disabled={loadingOrganized}
                            className="p-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white transition-all cursor-pointer"
                            title="Atualizar lista"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${loadingOrganized ? 'animate-spin' : ''}`} />
                        </button>
                    </div>
                </div>

                {/* Filtros de Categoria & Busca */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 custom-scrollbar">
                        <button
                            type="button"
                            onClick={() => setSelectedCategoryFilter('all')}
                            className={`px-3 py-1 rounded-xl text-xs font-semibold transition-all shrink-0 cursor-pointer ${
                                selectedCategoryFilter === 'all'
                                    ? 'bg-zinc-100 text-zinc-900 shadow-sm'
                                    : 'bg-zinc-950 text-zinc-400 hover:text-zinc-200 border border-zinc-800/80'
                            }`}
                        >
                            Todas {showOnlyPending ? `(${pendingCoversCount})` : `(${organizedArchives.length})`}
                        </button>
                        {uniqueCategories.map(cat => {
                            const count = organizedArchives.filter(a => a.category === cat && (!showOnlyPending || !a.hasWebpCover)).length;
                            return (
                                <button
                                    type="button"
                                    key={cat}
                                    onClick={() => setSelectedCategoryFilter(cat)}
                                    className={`px-3 py-1 rounded-xl text-xs font-semibold transition-all shrink-0 cursor-pointer ${
                                        selectedCategoryFilter === cat
                                            ? 'bg-zinc-100 text-zinc-900 shadow-sm'
                                            : 'bg-zinc-950 text-zinc-400 hover:text-zinc-200 border border-zinc-800/80'
                                    }`}
                                >
                                    {cat} ({count})
                                </button>
                            );
                        })}
                    </div>

                    <div className="relative w-full sm:w-64">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" size={13} />
                        <input
                            type="text"
                            value={searchFilter}
                            onChange={(e) => setSearchFilter(e.target.value)}
                            placeholder="Buscar figura..."
                            className="w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-zinc-200 outline-none focus:border-zinc-600 placeholder:text-zinc-600 transition-all font-mono"
                        />
                    </div>
                </div>

                {/* Grade de Cards das Figuras */}
                {loadingOrganized ? (
                    <div className="flex items-center justify-center p-12 text-zinc-500 text-xs gap-2 font-mono">
                        <RefreshCw className="w-4 h-4 animate-spin text-zinc-400" />
                        Carregando pacotes do HD...
                    </div>
                ) : filteredOrganized.length === 0 ? (
                    <div className="p-8 text-center rounded-xl bg-zinc-950/60 border border-zinc-800/80 text-xs flex flex-col items-center justify-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center justify-center shadow-sm">
                            <CheckCircle2 className="w-4 h-4" />
                        </div>
                        <div>
                            <span className="font-bold text-zinc-100 text-sm">Tudo pronto!</span>
                            <p className="text-zinc-500 mt-0.5">
                                {showOnlyPending 
                                    ? 'Nenhum pacote pendente de capa nesta categoria.' 
                                    : 'Nenhum pacote encontrado com os filtros atuais.'}
                            </p>
                        </div>
                        {showOnlyPending && organizedArchives.length > 0 && (
                            <button 
                                type="button"
                                onClick={() => setShowOnlyPending(false)}
                                className="text-zinc-400 hover:text-zinc-200 font-semibold text-xs mt-1 underline cursor-pointer"
                            >
                                Exibir todas as {organizedArchives.length} figuras já com foto ➔
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                        {filteredOrganized.map((arc, i) => (
                            <div 
                                key={i}
                                className="p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-850 hover:border-zinc-700 transition-all flex flex-col justify-between gap-3 group"
                            >
                                <div className="space-y-1">
                                    <div className="flex items-center justify-between gap-1.5">
                                        <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider font-semibold truncate">
                                            {arc.category}
                                        </span>
                                        {arc.hasWebpCover ? (
                                            <span className="text-[10px] text-emerald-400 font-bold flex items-center gap-1 shrink-0 font-mono">
                                                <CheckCircle2 className="w-3 h-3" />
                                                OK
                                            </span>
                                        ) : (
                                            <span className="text-[10px] text-amber-400 font-medium shrink-0 font-mono">
                                                Sem Foto
                                            </span>
                                        )}
                                    </div>

                                    <h4 className="text-xs font-bold text-zinc-100 truncate" title={arc.figureName}>
                                        {arc.figureName}
                                    </h4>
                                    <p className="text-[10px] text-zinc-500 truncate font-mono" title={arc.name}>
                                        {arc.name}
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => {
                                        setPreviewArchive({
                                            path: arc.fullPath,
                                            name: arc.figureName,
                                            category: arc.category
                                        });
                                        setPreviewModalOpen(true);
                                    }}
                                    className="w-full py-1.5 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-800 font-semibold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
                                >
                                    <Eye className="w-3.5 h-3.5 text-zinc-400" />
                                    <span>Inspecionar (50ms)</span>
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* SEÇÃO 3: PUBLICAÇÃO DIRETA & ESTEIRA UNIFICADA */}
            <div className="space-y-4 relative z-10">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-zinc-900">
                    <div>
                        <h2 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
                            <Rocket className="w-4 h-4 text-zinc-400" />
                            <span>3. Publicação Direta (R2 + Supabase + Espelho Planilha + IA)</span>
                        </h2>
                        <p className="text-xs text-zinc-400 mt-0.5">
                            Publica figuras novas direto no catálogo (R2 sanitizado + Supabase + sinônimos IA em lote) e espelha a planilha como guia visual.
                        </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={fetchPendingPublish}
                            disabled={loadingPendingPublish || isPublishingNew}
                            className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white transition-all cursor-pointer"
                            title="Reescanear pacotes prontos para publicar"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${loadingPendingPublish ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                            type="button"
                            onClick={handlePublishSelected}
                            disabled={runningScript !== null || pendingPublish.filter(i => i.selected).length === 0}
                            className="py-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2 transition-all shadow-sm disabled:opacity-40 cursor-pointer"
                        >
                            <UploadCloud className={`w-3.5 h-3.5 ${isPublishingNew ? 'animate-pulse' : ''}`} />
                            <span>
                                {isPublishingNew
                                    ? 'Publicando...'
                                    : `Publicar Selecionadas (${pendingPublish.filter(i => i.selected).length})`}
                            </span>
                        </button>
                    </div>
                </div>

                {/* Lista de Figuras Prontas (Com capa e ausentes do Supabase) */}
                <div className="bg-zinc-900/40 border border-zinc-800/80 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                                Prontas para Publicar ({pendingPublish.length})
                            </span>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-400">
                                R2 sanitizado + Supabase + Sinônimos + Sheets
                            </span>
                        </div>

                        {pendingPublish.length > 0 && (
                            <label className="text-[11px] text-zinc-400 flex items-center gap-1.5 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={pendingPublish.every(i => i.selected)}
                                    onChange={(e) => toggleAllPublishSelect(e.target.checked)}
                                    className="rounded border-zinc-700 bg-zinc-900 text-zinc-100"
                                />
                                <span>Selecionar todas</span>
                            </label>
                        )}
                    </div>

                    {loadingPendingPublish ? (
                        <div className="flex items-center justify-center p-6 text-zinc-500 text-xs gap-2 font-mono">
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Conferindo pastas locais vs. Supabase...
                        </div>
                    ) : pendingPublish.length === 0 ? (
                        <div className="p-5 text-center rounded-xl bg-zinc-950/60 border border-zinc-800/80 text-xs text-zinc-400 flex items-center justify-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            <span>Todas as figuras com capa em <code className="font-mono text-zinc-300">{baseFolder}</code> já estão publicadas no Supabase.</span>
                        </div>
                    ) : (
                        <div className="space-y-2 max-h-80 overflow-y-auto pr-1 custom-scrollbar">
                            {pendingPublish.map((item, idx) => (
                                <div
                                    key={`${item.category}-${item.figureName}`}
                                    className={`p-3 rounded-xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs ${
                                        item.selected
                                            ? 'bg-zinc-950/90 border-zinc-700/80 text-zinc-100'
                                            : 'bg-zinc-950/40 border-zinc-900 text-zinc-500 opacity-55'
                                    }`}
                                >
                                    <div
                                        onClick={() => togglePublishSelect(idx)}
                                        className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer select-none"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={item.selected}
                                            onChange={() => togglePublishSelect(idx)}
                                            onClick={(e) => e.stopPropagation()}
                                            className="rounded border-zinc-700 bg-zinc-900 shrink-0 cursor-pointer"
                                        />
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="font-bold text-zinc-100 truncate">{item.figureName}</span>
                                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">
                                                    {item.category}
                                                </span>
                                                {item.hasMetaFile && (
                                                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                                                        IA Meta
                                                    </span>
                                                )}
                                                {item.altura_cm && item.altura_cm > 0 && (
                                                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                                                        📏 {item.altura_cm}×{item.largura_cm || 0}×{item.profundidade_cm || 0}cm
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-[10px] font-mono text-zinc-500 truncate mt-0.5">
                                                Série: {item.serie} • Capa: {item.coverFile}
                                                {item.hoverFile || (item.extraFiles && item.extraFiles.length > 0)
                                                    ? ` (${[
                                                        item.hoverFile ? '+ Hover' : '',
                                                        item.extraFiles && item.extraFiles.length > 0
                                                            ? `+ ${item.extraFiles.length} ${item.extraFiles.length === 1 ? 'extra' : 'extras'}`
                                                            : '',
                                                    ]
                                                        .filter(Boolean)
                                                        .join(' ')})`
                                                    : ''}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                                        <input
                                            type="text"
                                            value={item.serie || ''}
                                            onChange={(e) => updatePublishSerie(idx, e.target.value)}
                                            onClick={(e) => e.stopPropagation()}
                                            placeholder="Série..."
                                            title="Série (editável antes de publicar)"
                                            className={`bg-zinc-900 hover:bg-zinc-850 border text-[11px] font-mono rounded-lg px-2.5 py-1.5 outline-none transition-colors w-[155px] ${
                                                item.serie
                                                    ? 'border-zinc-700 text-zinc-200 focus:border-zinc-500'
                                                    : 'border-amber-500/40 text-amber-300 focus:border-amber-400'
                                            }`}
                                        />
                                        <select
                                            value={item.studio || ''}
                                            onChange={(e) => updatePublishStudio(idx, e.target.value)}
                                            onClick={(e) => e.stopPropagation()}
                                            className={`bg-zinc-900 hover:bg-zinc-850 border text-[11px] font-mono rounded-lg px-2.5 py-1.5 outline-none transition-colors cursor-pointer min-w-[175px] ${
                                                item.studio
                                                    ? 'border-zinc-700 text-zinc-200'
                                                    : 'border-amber-500/40 text-amber-300'
                                            }`}
                                            title="Estúdio modelador"
                                        >
                                            <option value="">Sem Studio / Selecione</option>
                                            {item.studio && !officialStudios.includes(item.studio) && (
                                                <option value={item.studio}>{item.studio} (novo)</option>
                                            )}
                                            {officialStudios.map(st => (
                                                <option key={st} value={st}>{st}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Ação Rápida: Espelhar Supabase -> Planilha */}
                <div className={clsx(
                    "p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all",
                    isMirroringSheets
                        ? "bg-zinc-900 border-emerald-500/50 shadow-sm"
                        : "bg-zinc-900/40 border-zinc-850 hover:border-zinc-700/80"
                )}>
                    <div>
                        <div className="flex items-center gap-2 text-xs font-bold text-zinc-100 mb-1">
                            <FileSpreadsheet size={14} className="text-emerald-400" />
                            <span>Espelhar Supabase ➔ Planilha</span>
                            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-400 font-normal">Unidirecional</span>
                        </div>
                        <p className="text-[11px] text-zinc-400">
                            Atualiza a planilha Lojinha3D como guia visual limpo (~3s), sem células mescladas.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={handleMirrorSheets}
                        disabled={runningScript !== null}
                        className="py-2 px-4 rounded-lg bg-zinc-950 hover:bg-zinc-850 border border-zinc-800 text-zinc-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition-all shrink-0 disabled:opacity-50 cursor-pointer"
                    >
                        <RefreshCw className={`w-3 h-3 ${isMirroringSheets ? 'animate-spin' : ''}`} />
                        <span>{isMirroringSheets ? 'Espelhando...' : 'Espelhar Supabase ➔ Planilha'}</span>
                    </button>
                </div>

                {/* Acordeão recolhido por padrão: Scripts Legados (PowerShell / Python) */}
                <div className="rounded-xl border border-zinc-850 bg-zinc-950/50 overflow-hidden">
                    <button
                        type="button"
                        onClick={() => setShowLegacyScripts(prev => !prev)}
                        className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/40 transition-colors cursor-pointer"
                    >
                        <span className="flex items-center gap-2 font-mono">
                            <Terminal size={13} />
                            Scripts Legados (PowerShell / Python)
                        </span>
                        {showLegacyScripts ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>

                    {showLegacyScripts && (
                        <div className="p-4 pt-2 border-t border-zinc-900 space-y-3">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <p className="text-[11px] text-zinc-500">
                                    Ferramentas pontuais herdadas (ex.: gerar WebP/ícones em lote ou rodar pipeline antigo).
                                </p>
                                <button
                                    type="button"
                                    onClick={() => handleRunScript('lojinha3d', 'Pipeline Legado Completo (lojinha3d.bat)')}
                                    disabled={runningScript !== null}
                                    className="py-1.5 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 font-semibold text-[11px] flex items-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer"
                                >
                                    <Play className={`w-3 h-3 ${runningScript === 'lojinha3d' ? 'animate-spin' : ''}`} />
                                    <span>Executar lojinha3d.bat</span>
                                </button>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => handleRunScript('powershell_imagens', 'Legado: WebP e Ícones (Script.ps1)')}
                                    disabled={runningScript !== null}
                                    className="p-2.5 rounded-lg bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800 text-left text-xs text-zinc-300 flex items-center justify-between transition-all disabled:opacity-50 cursor-pointer"
                                >
                                    <span>WebP & Ícones (Script.ps1)</span>
                                    <Play className="w-3 h-3 text-zinc-500" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleRunScript('upload', 'Legado: Upload Cloudflare (upload.py)')}
                                    disabled={runningScript !== null}
                                    className="p-2.5 rounded-lg bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800 text-left text-xs text-zinc-300 flex items-center justify-between transition-all disabled:opacity-50 cursor-pointer"
                                >
                                    <span>Upload R2 (upload.py)</span>
                                    <Play className="w-3 h-3 text-zinc-500" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleRunScript('importar', 'Legado: Planilha ➔ Supabase (importar.py)')}
                                    disabled={runningScript !== null}
                                    className="p-2.5 rounded-lg bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800 text-left text-xs text-zinc-300 flex items-center justify-between transition-all disabled:opacity-50 cursor-pointer"
                                >
                                    <span>Importar Sheets (importar.py)</span>
                                    <Play className="w-3 h-3 text-zinc-500" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleRunScript('atualizar', 'Legado: IDs Supabase ➔ Sheets (atualizar.py)')}
                                    disabled={runningScript !== null}
                                    className="p-2.5 rounded-lg bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800 text-left text-xs text-zinc-300 flex items-center justify-between transition-all disabled:opacity-50 cursor-pointer"
                                >
                                    <span>Atualizar IDs (atualizar.py)</span>
                                    <Play className="w-3 h-3 text-zinc-500" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleRunScript('gen_sinonimos', 'Legado: Sinônimos IA (gen_sinonimos.py)')}
                                    disabled={runningScript !== null}
                                    className="p-2.5 rounded-lg bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800 text-left text-xs text-zinc-300 flex items-center justify-between transition-all disabled:opacity-50 cursor-pointer"
                                >
                                    <span>Sinônimos IA (gen_sinonimos.py)</span>
                                    <Play className="w-3 h-3 text-zinc-500" />
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* SEÇÃO 4: PRECIFICAÇÃO RÁPIDA (.GOO + MEDIDAS -> VITRINE) */}
            <QuickPricingSection
                refreshSignal={pricingRefreshSignal}
                onLog={addLog}
            />

            {/* CONSOLE TERMINAL DE LOGS */}
            <div className="bg-zinc-950 border border-zinc-850 rounded-2xl p-4 shadow-sm space-y-3 relative z-10">
                <div className="flex items-center justify-between pb-1 border-b border-zinc-900">
                    <div className="flex items-center gap-2">
                        <Terminal className="w-3.5 h-3.5 text-zinc-400" />
                        <span className="text-xs font-mono font-bold text-zinc-200">
                            Terminal de Execução
                        </span>
                        {runningScript && (
                            <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 text-[10px] font-mono border border-emerald-500/20">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                {runningScript}
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setAutoScroll(!autoScroll)}
                            className={clsx(
                                "px-2 py-1 rounded-lg text-[10px] font-mono font-semibold transition-colors border",
                                autoScroll 
                                    ? "bg-zinc-900 border-zinc-800 text-zinc-300" 
                                    : "bg-zinc-950 border-zinc-850 text-zinc-500"
                            )}
                            title="Alternar rolagem automática para o final"
                        >
                            Auto-scroll: {autoScroll ? 'ON' : 'OFF'}
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                navigator.clipboard.writeText(logs.join('\n'));
                                toast.success('Logs copiados para a área de transferência!');
                            }}
                            className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 text-zinc-400 hover:text-white text-xs transition-colors cursor-pointer"
                            title="Copiar logs"
                        >
                            <Copy className="w-3 h-3" />
                        </button>
                        <button
                            type="button"
                            onClick={() => setLogs([])}
                            className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 text-zinc-400 hover:text-rose-400 text-xs transition-colors cursor-pointer"
                            title="Limpar logs"
                        >
                            <Trash2 className="w-3 h-3" />
                        </button>
                    </div>
                </div>

                <div 
                    ref={terminalContainerRef}
                    className="h-80 md:h-96 overflow-y-auto font-mono text-[11px] text-zinc-300 space-y-1 custom-scrollbar pr-1 select-text bg-black/60 rounded-xl p-3 border border-zinc-900"
                >
                    {logs.length === 0 ? (
                        <div className="h-full flex items-center justify-center text-zinc-600 text-xs italic">
                            Aguardando comandos da esteira...
                        </div>
                    ) : (
                        logs.map((log, i) => renderLogLine(log, i))
                    )}
                </div>
            </div>
            </>
            )}
        </div>
    );
}

export default function AutomationPage() {
    return (
        <Suspense fallback={
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
                <Loader2 className="w-8 h-8 text-orange-500 animate-spin" />
                <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">
                    Carregando Automação...
                </p>
            </div>
        }>
            <AutomationPageContent />
        </Suspense>
    );
}
