'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import {
    X,
    Star,
    Image as ImageIcon,
    Loader2,
    Download,
    Eye,
    Layers,
    ZoomIn,
    ZoomOut,
    Upload,
    ArrowRight,
    ChevronLeft,
    ChevronRight,
    Plus,
    Check,
    Ruler
} from 'lucide-react';
import { toast } from 'sonner';

interface InnerImage {
    innerPath: string;
    fileName: string;
    type: 'render_color' | 'render_grey' | 'dimension' | 'technical' | 'test_print' | 'other';
    score: number;
    isSuggestedCover?: boolean;
    isSuggestedHover?: boolean;
}

interface ExtractedScaleOption {
    label: string;
    altura_cm: number;
    largura_cm: number;
    profundidade_cm: number;
    raw_dimensions: string;
}

interface ExtractedDimensionsResult {
    altura_cm: number;
    largura_cm: number;
    profundidade_cm: number;
    raw_dimensions?: string;
    scale_label?: string;
    studio_detectado?: string;
    scales?: ExtractedScaleOption[];
}

interface GallerySelectionItem {
    id: string;
    source: 'archive' | 'external';
    innerPath?: string;
    dataUrl?: string;
    name: string;
}

interface ArchivePreviewModalProps {
    isOpen: boolean;
    onClose: () => void;
    archivePath: string;
    figureName: string;
    categoryName?: string;
    onSaved?: (coverPath: string, hoverPath?: string) => void;
    hasNext?: boolean;
    onSaveAndNext?: () => void;
    queuePosition?: { current: number; total: number } | null;
}

export default function ArchivePreviewModal({
    isOpen,
    onClose,
    archivePath,
    figureName,
    categoryName,
    onSaved,
    hasNext = false,
    onSaveAndNext,
    queuePosition = null,
}: ArchivePreviewModalProps) {
    const [loading, setLoading] = useState(true);
    const [images, setImages] = useState<InnerImage[]>([]);
    const [filterType, setFilterType] = useState<string>('all');

    // Galeria ordenada selecionada: [0] = Capa (#1), [1] = Hover (#2), [2+] = Extras (#3, #4...)
    const [selectedGallery, setSelectedGallery] = useState<GallerySelectionItem[]>([]);
    const [saving, setSaving] = useState(false);

    // Lightbox com Lupa interativa + navegação ← / →
    const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
    const [externalLightbox, setExternalLightbox] = useState<GallerySelectionItem | null>(null);
    const [zoomLevel, setZoomLevel] = useState<1 | 2 | 3>(1);
    const [panOrigin, setPanOrigin] = useState<{ x: number; y: number }>({ x: 50, y: 50 });

    // Leitura de dimensões com Gemini Vision
    const [extractedDims, setExtractedDims] = useState<ExtractedDimensionsResult | null>(null);
    const [readingDimsKey, setReadingDimsKey] = useState<string | null>(null);

    const fileInputRef = useRef<HTMLInputElement>(null);

    const buildThumbUrl = useCallback(
        (innerPath: string, full = false) =>
            `/api/admin/automation/archive-thumbnail?archivePath=${encodeURIComponent(archivePath)}&innerPath=${encodeURIComponent(innerPath)}${full ? '&full=1' : ''}`,
        [archivePath]
    );

    // Carrega imagens do compactado
    useEffect(() => {
        if (!isOpen || !archivePath) return;

        setLoading(true);
        setSelectedGallery([]);
        setLightboxIndex(null);
        setExternalLightbox(null);
        setZoomLevel(1);
        setFilterType('all');
        setExtractedDims(null);
        setReadingDimsKey(null);

        fetch(`/api/admin/automation/inspect-archive?archivePath=${encodeURIComponent(archivePath)}`)
            .then(res => res.json())
            .then(data => {
                if (data.error) {
                    toast.error(data.error);
                    setImages([]);
                } else {
                    const imgs: InnerImage[] = data.images || [];
                    setImages(imgs);

                    const suggestedCover = imgs.find(i => i.isSuggestedCover);
                    if (suggestedCover) {
                        setSelectedGallery([
                            {
                                id: `archive:${suggestedCover.innerPath}`,
                                source: 'archive',
                                innerPath: suggestedCover.innerPath,
                                name: suggestedCover.fileName,
                            },
                        ]);
                    }
                }
            })
            .catch(err => {
                toast.error('Erro ao inspecionar compactado: ' + err.message);
                setImages([]);
            })
            .finally(() => setLoading(false));
    }, [isOpen, archivePath]);

    // Filtros
    const filteredImages = images.filter(img => {
        if (filterType === 'all') return true;
        if (filterType === 'color') return img.type === 'render_color';
        if (filterType === 'dimension') return img.type === 'dimension';
        if (filterType === 'grey') return img.type === 'render_grey';
        if (filterType === 'print') return img.type === 'test_print';
        if (filterType === 'technical') return img.type === 'technical';
        return true;
    });

    const handleReadDimensions = useCallback(async (item: { key: string; innerPath?: string; dataUrl?: string }) => {
        if (readingDimsKey) return;
        setReadingDimsKey(item.key);
        const toastId = toast.loading('Lendo dimensões com Gemini Vision...');
        try {
            const res = await fetch('/api/admin/automation/extract-dimensions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    archivePath,
                    innerPath: item.innerPath,
                    externalImageBase64: item.dataUrl,
                    saveToMeta: true,
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Erro ao ler dimensões');

            setExtractedDims({
                altura_cm: data.altura_cm,
                largura_cm: data.largura_cm,
                profundidade_cm: data.profundidade_cm,
                raw_dimensions: data.raw_dimensions,
                scale_label: data.scale_label,
                studio_detectado: data.studio_detectado,
                scales: Array.isArray(data.scales) ? data.scales : [],
            });
            toast.success(
                `Medidas lidas e salvas: ${data.altura_cm} × ${data.largura_cm} × ${data.profundidade_cm} cm!`,
                { id: toastId }
            );
            if (onSaved) onSaved('', undefined);
        } catch (err: any) {
            toast.error(err.message || 'Falha ao ler dimensões da imagem', { id: toastId });
        } finally {
            setReadingDimsKey(null);
        }
    }, [archivePath, readingDimsKey, onSaved]);

    const handleSelectScaleOption = useCallback(async (opt: ExtractedScaleOption) => {
        try {
            const res = await fetch('/api/admin/automation/extract-dimensions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    archivePath,
                    applyScaleOnly: {
                        altura_cm: opt.altura_cm,
                        largura_cm: opt.largura_cm,
                        profundidade_cm: opt.profundidade_cm,
                        raw_dimensions: opt.raw_dimensions,
                        scale_label: opt.label,
                    },
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Erro ao trocar escala');

            setExtractedDims(prev => prev ? {
                ...prev,
                altura_cm: opt.altura_cm,
                largura_cm: opt.largura_cm,
                profundidade_cm: opt.profundidade_cm,
                raw_dimensions: opt.raw_dimensions,
                scale_label: opt.label,
            } : null);
            toast.success(`Escala ${opt.label} aplicada: ${opt.altura_cm} × ${opt.largura_cm} × ${opt.profundidade_cm} cm`);
            if (onSaved) onSaved('', undefined);
        } catch (err: any) {
            toast.error(err.message || 'Falha ao aplicar escala');
        }
    }, [archivePath, onSaved]);

    const toggleGalleryItem = useCallback((item: GallerySelectionItem) => {
        setSelectedGallery(prev => {
            const exists = prev.some(g => g.id === item.id);
            if (exists) {
                return prev.filter(g => g.id !== item.id);
            }
            return [...prev, item];
        });
    }, []);

    const promoteToCover = useCallback((item: GallerySelectionItem) => {
        setSelectedGallery(prev => {
            const others = prev.filter(g => g.id !== item.id);
            return [item, ...others];
        });
    }, []);

    const removeFromGallery = useCallback((id: string) => {
        setSelectedGallery(prev => prev.filter(g => g.id !== id));
    }, []);

    const readFileAsExternalItem = useCallback((file: File, label?: string) => {
        if (!file.type.startsWith('image/')) {
            toast.error('Selecione ou cole um arquivo de imagem válido.');
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') {
                const newItem: GallerySelectionItem = {
                    id: `ext:${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                    source: 'external',
                    dataUrl: reader.result,
                    name: label || file.name || 'imagem-colada.png',
                };
                setSelectedGallery(prev => [...prev, newItem]);
                toast.success('Imagem externa adicionada à galeria selecionada!');
            }
        };
        reader.readAsDataURL(file);
    }, []);

    // Listener de Ctrl+V para colar imagem direto da área de transferência
    useEffect(() => {
        if (!isOpen) return;
        const handlePaste = (e: ClipboardEvent) => {
            const items = e.clipboardData?.items;
            if (!items) return;
            for (const item of Array.from(items)) {
                if (item.type.startsWith('image/')) {
                    const file = item.getAsFile();
                    if (file) {
                        e.preventDefault();
                        readFileAsExternalItem(file, 'Imagem colada (Ctrl+V)');
                        break;
                    }
                }
            }
        };
        window.addEventListener('paste', handlePaste);
        return () => window.removeEventListener('paste', handlePaste);
    }, [isOpen, readFileAsExternalItem]);

    // Salvar e extrair todas as fotos da galeria selecionada
    const handleSave = useCallback(async (advanceToNext = false) => {
        if (selectedGallery.length === 0) {
            toast.error('Selecione pelo menos 1 foto para ser a Capa (#1).');
            return;
        }
        if (saving) return;

        setSaving(true);
        try {
            const res = await fetch('/api/admin/automation/extract-chosen', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    archivePath,
                    figureName,
                    categoryName: categoryName || 'Random',
                    selectedImages: selectedGallery.map(g =>
                        g.source === 'external'
                            ? { source: 'external', base64: g.dataUrl }
                            : { source: 'archive', innerPath: g.innerPath }
                    ),
                })
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Erro ao extrair imagens.');

            const total = data.totalExtracted || selectedGallery.length;
            toast.success(
                total > 1
                    ? `${total} fotos WebP e ícone salvos! Figura liberada em Prontas para Publicar.`
                    : 'Capa WebP e ícone aplicados! Figura liberada em Prontas para Publicar.'
            );
            if (onSaved) onSaved(data.coverExtracted, data.hoverExtracted);

            if (advanceToNext && hasNext && onSaveAndNext) {
                onSaveAndNext();
            } else {
                onClose();
            }
        } catch (err: any) {
            toast.error(err.message || 'Falha ao salvar');
        } finally {
            setSaving(false);
        }
    }, [selectedGallery, saving, archivePath, figureName, categoryName, onSaved, hasNext, onSaveAndNext, onClose]);

    const closeLightbox = useCallback(() => {
        setLightboxIndex(null);
        setExternalLightbox(null);
        setZoomLevel(1);
    }, []);

    const isLightboxOpen = lightboxIndex !== null || externalLightbox !== null;

    // Atalhos de teclado: Esc (fecha zoom/modal), ←/→ (navega Lightbox), Enter (salva), Shift+Enter (salva e próxima)
    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (isLightboxOpen) {
                    closeLightbox();
                } else if (!saving) {
                    onClose();
                }
                return;
            }
            if (lightboxIndex !== null && filteredImages.length > 0) {
                if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    setZoomLevel(1);
                    setLightboxIndex((lightboxIndex + 1) % filteredImages.length);
                    return;
                }
                if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    setZoomLevel(1);
                    setLightboxIndex((lightboxIndex - 1 + filteredImages.length) % filteredImages.length);
                    return;
                }
            }
            if (e.key === 'Enter' && !isLightboxOpen && !saving && selectedGallery.length > 0) {
                const tag = (e.target as HTMLElement)?.tagName;
                if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
                e.preventDefault();
                handleSave(Boolean(e.shiftKey && hasNext && onSaveAndNext));
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, isLightboxOpen, lightboxIndex, filteredImages.length, saving, selectedGallery.length, hasNext, onSaveAndNext, closeLightbox, onClose, handleSave]);

    if (!isOpen) return null;

    const canSave = selectedGallery.length > 0;
    const activeLightboxImg = lightboxIndex !== null ? filteredImages[lightboxIndex] || null : null;
    const activeLightboxGalleryItem: GallerySelectionItem | null = activeLightboxImg
        ? {
              id: `archive:${activeLightboxImg.innerPath}`,
              source: 'archive',
              innerPath: activeLightboxImg.innerPath,
              name: activeLightboxImg.fileName,
          }
        : externalLightbox;
    const activeLightboxSlotIdx = activeLightboxGalleryItem
        ? selectedGallery.findIndex(g => g.id === activeLightboxGalleryItem.id)
        : -1;

    const cycleZoom = () => {
        setZoomLevel(prev => (prev === 1 ? 2 : prev === 2 ? 3 : 1));
    };

    const handleLightboxMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
        if (zoomLevel === 1) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
        const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
        setPanOrigin({ x, y });
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
            {/* Lightbox com Lupa Interativa (1x / 2x / 3x) e Navegação ← / → */}
            {isLightboxOpen && activeLightboxGalleryItem && (
                <div
                    onClick={closeLightbox}
                    className="fixed inset-0 z-[70] bg-black/95 backdrop-blur-sm flex flex-col justify-between p-4 sm:p-6"
                >
                    {/* Top Bar Lightbox */}
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center justify-between gap-4 max-w-6xl w-full mx-auto"
                    >
                        <div className="flex items-center gap-2.5 min-w-0">
                            {lightboxIndex !== null && (
                                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300 shrink-0">
                                    {lightboxIndex + 1} / {filteredImages.length}
                                </span>
                            )}
                            <span className="text-xs font-mono text-zinc-200 truncate">
                                {activeLightboxGalleryItem.name}
                            </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                            {([1, 2, 3] as const).map(level => (
                                <button
                                    key={level}
                                    type="button"
                                    onClick={() => setZoomLevel(level)}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer border ${
                                        zoomLevel === level
                                            ? 'bg-zinc-100 text-zinc-950 border-zinc-100'
                                            : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white'
                                    }`}
                                    title={`Zoom ${level}x`}
                                >
                                    {level}x
                                </button>
                            ))}
                            <button
                                type="button"
                                onClick={closeLightbox}
                                className="ml-2 p-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                                title="Fechar zoom (Esc)"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    {/* Área Central com Navegação ←/→ e Lupa */}
                    <div className="relative flex-1 flex items-center justify-center my-3 overflow-hidden">
                        {lightboxIndex !== null && filteredImages.length > 1 && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setZoomLevel(1);
                                    setLightboxIndex((lightboxIndex - 1 + filteredImages.length) % filteredImages.length);
                                }}
                                className="absolute left-2 sm:left-4 z-20 p-3 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 cursor-pointer shadow-xl"
                                title="Foto anterior (←)"
                            >
                                <ChevronLeft className="w-5 h-5" />
                            </button>
                        )}

                        <div
                            onClick={(e) => {
                                e.stopPropagation();
                                cycleZoom();
                            }}
                            onMouseMove={handleLightboxMouseMove}
                            className={`relative max-h-[75vh] max-w-[86vw] overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl ${
                                zoomLevel === 1 ? 'cursor-zoom-in' : 'cursor-zoom-out'
                            }`}
                            title={zoomLevel === 1 ? 'Clique para ativar a lupa (2x / 3x)' : 'Mova o mouse para inspecionar; clique para avançar/resetar zoom'}
                        >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={
                                    activeLightboxGalleryItem.source === 'external'
                                        ? activeLightboxGalleryItem.dataUrl
                                        : buildThumbUrl(activeLightboxGalleryItem.innerPath!, true)
                                }
                                alt={activeLightboxGalleryItem.name}
                                style={{
                                    transform: `scale(${zoomLevel})`,
                                    transformOrigin: `${panOrigin.x}% ${panOrigin.y}%`,
                                }}
                                className="max-h-[75vh] max-w-[86vw] object-contain transition-transform duration-150 ease-out select-none"
                                draggable={false}
                            />
                        </div>

                        {lightboxIndex !== null && filteredImages.length > 1 && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setZoomLevel(1);
                                    setLightboxIndex((lightboxIndex + 1) % filteredImages.length);
                                }}
                                className="absolute right-2 sm:right-4 z-20 p-3 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 cursor-pointer shadow-xl"
                                title="Próxima foto (→)"
                            >
                                <ChevronRight className="w-5 h-5" />
                            </button>
                        )}
                    </div>

                    {/* Barra Inferior do Lightbox: Ações diretas de Capa / Galeria */}
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center justify-center gap-3 flex-wrap max-w-4xl mx-auto"
                    >
                        <button
                            type="button"
                            onClick={() => promoteToCover(activeLightboxGalleryItem)}
                            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${
                                activeLightboxSlotIdx === 0
                                    ? 'bg-amber-400 text-black border-amber-400'
                                    : 'bg-zinc-900 hover:bg-amber-500/20 text-zinc-200 border-zinc-700 hover:border-amber-400/50'
                            }`}
                        >
                            <Star className={`w-3.5 h-3.5 ${activeLightboxSlotIdx === 0 ? 'fill-black' : ''}`} />
                            <span>{activeLightboxSlotIdx === 0 ? 'Capa Atual (#1)' : 'Definir como Capa (#1)'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => toggleGalleryItem(activeLightboxGalleryItem)}
                            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${
                                activeLightboxSlotIdx >= 0
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-rose-500/20 hover:text-rose-300 hover:border-rose-500/40'
                                    : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border-zinc-700'
                            }`}
                        >
                            {activeLightboxSlotIdx >= 0 ? (
                                <>
                                    <Check className="w-3.5 h-3.5" />
                                    <span>Na Galeria (#{activeLightboxSlotIdx + 1}) — Remover</span>
                                </>
                            ) : (
                                <>
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Adicionar à Galeria (#{selectedGallery.length + 1})</span>
                                </>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => handleReadDimensions({
                                key: activeLightboxGalleryItem.id,
                                innerPath: activeLightboxGalleryItem.innerPath,
                                dataUrl: activeLightboxGalleryItem.dataUrl,
                            })}
                            disabled={readingDimsKey !== null}
                            className="px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border bg-zinc-900 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/40 disabled:opacity-50"
                            title="Ler Altura, Largura e Profundidade com Gemini Vision"
                        >
                            {readingDimsKey === activeLightboxGalleryItem.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                                <Ruler className="w-3.5 h-3.5" />
                            )}
                            <span>Ler Medidas (IA)</span>
                        </button>

                        <span className="text-[11px] font-mono text-zinc-500 flex items-center gap-1">
                            {zoomLevel > 1 ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                            Clique na foto p/ lupa • Setas ←/→ navegam
                        </span>
                    </div>
                </div>
            )}

            <div className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-6xl h-[92vh] flex flex-col shadow-2xl overflow-hidden text-zinc-100">
                {/* Input de arquivo oculto */}
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        for (const file of files) {
                            readFileAsExternalItem(file);
                        }
                        e.target.value = '';
                    }}
                />

                {/* Header */}
                <div className="p-4 sm:p-5 border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-900/40">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-amber-400 shrink-0">
                            <Layers className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-sm sm:text-base font-bold flex items-center gap-2 flex-wrap">
                                <span className="truncate">{figureName}</span>
                                {categoryName && (
                                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300">
                                        {categoryName}
                                    </span>
                                )}
                                {queuePosition && queuePosition.total > 1 && (
                                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                                        Fila {queuePosition.current}/{queuePosition.total}
                                    </span>
                                )}
                            </h2>
                            <p className="text-[11px] text-zinc-400 font-mono truncate mt-0.5" title={archivePath}>
                                {images.length} fotos no pacote • Clique para marcar galeria (#1 Capa, #2 Hover, #3+ Extras) • Ctrl+V cola foto
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={saving}
                            className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-semibold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
                            title="Enviar imagens do computador ou colar print com Ctrl+V"
                        >
                            <Upload className="w-3.5 h-3.5 text-zinc-400" />
                            <span>Subir / Ctrl+V</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => handleSave(false)}
                            disabled={saving || !canSave}
                            className="px-3.5 py-2 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-bold text-xs flex items-center gap-1.5 transition-all shadow-sm disabled:opacity-40 cursor-pointer"
                        >
                            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                            <span>
                                {saving
                                    ? 'Salvando...'
                                    : `Salvar ${selectedGallery.length > 1 ? `Galeria (${selectedGallery.length})` : 'Capa'}`}
                            </span>
                        </button>

                        {hasNext && onSaveAndNext && (
                            <button
                                type="button"
                                onClick={() => handleSave(true)}
                                disabled={saving || !canSave}
                                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 transition-all shadow-sm disabled:opacity-40 cursor-pointer"
                                title="Salvar seleção e abrir a próxima figura sem capa (Shift+Enter)"
                            >
                                <span>Salvar e Próxima</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={onClose}
                            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900 transition-all cursor-pointer"
                            title="Fechar (Esc)"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                </div>

                {/* Filtros */}
                <div className="px-5 py-2.5 border-b border-zinc-800/70 bg-zinc-900/20 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-1.5 overflow-x-auto">
                        <span className="text-zinc-500 font-medium mr-1 text-[11px]">Filtrar:</span>
                        {[
                            { id: 'all', label: `Todas (${images.length})` },
                            { id: 'color', label: `Coloridas (${images.filter(i => i.type === 'render_color').length})` },
                            { id: 'dimension', label: `📏 Escala/Partes (${images.filter(i => i.type === 'dimension').length})` },
                            { id: 'grey', label: `Clay/Cinza (${images.filter(i => i.type === 'render_grey').length})` },
                            { id: 'print', label: `Testes (${images.filter(i => i.type === 'test_print').length})` },
                            { id: 'technical', label: `Técnicas (${images.filter(i => i.type === 'technical').length})` }
                        ].map(f => (
                            <button
                                key={f.id}
                                type="button"
                                onClick={() => setFilterType(f.id)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                                    filterType === f.id
                                        ? 'bg-zinc-100 text-zinc-950 shadow-sm'
                                        : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
                                }`}
                            >
                                {f.label}
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-3 text-[11px]">
                        <span className="flex items-center gap-1.5 text-amber-300 font-medium">
                            <span className="w-2 h-2 rounded-full bg-amber-400" />
                            #1 Capa
                        </span>
                        <span className="flex items-center gap-1.5 text-blue-300 font-medium">
                            <span className="w-2 h-2 rounded-full bg-blue-400" />
                            #2 Hover
                        </span>
                        <span className="flex items-center gap-1.5 text-emerald-300 font-medium">
                            <span className="w-2 h-2 rounded-full bg-emerald-400" />
                            #3+ Galeria Extra
                        </span>
                    </div>
                </div>

                {/* Banner de Medidas Lidas via IA */}
                {extractedDims && (
                    <div className="px-5 py-2.5 border-b border-emerald-500/30 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 flex-wrap text-xs">
                            <Ruler className="w-4 h-4 text-emerald-400 shrink-0" />
                            <span className="font-bold text-emerald-300">
                                Medidas salvas: {extractedDims.altura_cm} × {extractedDims.largura_cm} × {extractedDims.profundidade_cm} cm
                            </span>
                            {extractedDims.raw_dimensions && (
                                <span className="text-[11px] font-mono text-emerald-200/80">
                                    ({extractedDims.raw_dimensions})
                                </span>
                            )}
                            {extractedDims.scale_label && (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/30 text-emerald-200">
                                    Escala {extractedDims.scale_label}
                                </span>
                            )}
                            {extractedDims.studio_detectado && (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">
                                    Studio: {extractedDims.studio_detectado}
                                </span>
                            )}
                        </div>

                        {extractedDims.scales && extractedDims.scales.length > 1 && (
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-mono text-zinc-400">Outras escalas:</span>
                                {extractedDims.scales.map((sc, idx) => {
                                    const isActive =
                                        sc.altura_cm === extractedDims.altura_cm &&
                                        sc.largura_cm === extractedDims.largura_cm;
                                    return (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => handleSelectScaleOption(sc)}
                                            className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold transition-all cursor-pointer border ${
                                                isActive
                                                    ? 'bg-emerald-500 text-black border-emerald-400'
                                                    : 'bg-zinc-900 text-zinc-300 border-zinc-700 hover:border-emerald-500/50'
                                            }`}
                                        >
                                            {sc.label || `#${idx + 1}`}: {sc.altura_cm}×{sc.largura_cm}×{sc.profundidade_cm}cm
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* Faixa da Galeria Selecionada */}
                {selectedGallery.length > 0 && (
                    <div className="px-5 py-2.5 border-b border-zinc-800/70 bg-zinc-900/50 flex items-center gap-3 overflow-x-auto custom-scrollbar">
                        <span className="text-[10px] font-black uppercase tracking-wider text-zinc-400 shrink-0">
                            Selecionadas ({selectedGallery.length}):
                        </span>
                        <div className="flex items-center gap-2">
                            {selectedGallery.map((item, idx) => {
                                const thumbSrc =
                                    item.source === 'external'
                                        ? item.dataUrl!
                                        : buildThumbUrl(item.innerPath!);
                                const badgeLabel = idx === 0 ? '#1 CAPA' : idx === 1 ? '#2 HOVER' : `#${idx + 1}`;
                                const badgeClass =
                                    idx === 0
                                        ? 'bg-amber-400 text-black'
                                        : idx === 1
                                        ? 'bg-blue-500 text-white'
                                        : 'bg-emerald-500 text-black';

                                return (
                                    <div
                                        key={item.id}
                                        className="flex items-center gap-2 p-1 pr-2 rounded-xl bg-zinc-950 border border-zinc-800 shrink-0 group/chip"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (item.source === 'external') {
                                                    setExternalLightbox(item);
                                                    setLightboxIndex(null);
                                                    setZoomLevel(1);
                                                } else {
                                                    const fIdx = filteredImages.findIndex(fi => fi.innerPath === item.innerPath);
                                                    if (fIdx >= 0) {
                                                        setLightboxIndex(fIdx);
                                                        setExternalLightbox(null);
                                                        setZoomLevel(1);
                                                    } else {
                                                        setExternalLightbox(item);
                                                        setLightboxIndex(null);
                                                        setZoomLevel(1);
                                                    }
                                                }
                                            }}
                                            className="relative w-10 h-10 rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800 shrink-0 cursor-zoom-in"
                                            title="Abrir lupa nessa foto"
                                        >
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={thumbSrc} alt={item.name} className="w-full h-full object-contain" />
                                        </button>

                                        <div className="flex flex-col min-w-0">
                                            <span className={`text-[9px] font-black px-1.5 py-0.2 rounded w-fit ${badgeClass}`}>
                                                {badgeLabel}
                                            </span>
                                            <span className="text-[10px] font-mono text-zinc-400 truncate max-w-[100px] mt-0.5" title={item.name}>
                                                {item.name}
                                            </span>
                                        </div>

                                        <div className="flex items-center gap-0.5 ml-1">
                                            {idx > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => promoteToCover(item)}
                                                    title="Tornar Capa (#1)"
                                                    className="p-1 rounded text-zinc-500 hover:text-amber-400 hover:bg-zinc-900 cursor-pointer"
                                                >
                                                    <Star className="w-3 h-3" />
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => removeFromGallery(item.id)}
                                                title="Remover da seleção"
                                                className="p-1 rounded text-zinc-500 hover:text-rose-400 hover:bg-zinc-900 cursor-pointer"
                                            >
                                                <X className="w-3 h-3" />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* Conteúdo / Grade de Fotos */}
                <div className="flex-1 overflow-y-auto p-5 custom-scrollbar">
                    {loading ? (
                        <div className="h-full flex flex-col items-center justify-center text-zinc-400 gap-3 py-20">
                            <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
                            <p className="text-sm font-medium">Carregando índice interno do compactado...</p>
                        </div>
                    ) : filteredImages.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-zinc-400 gap-3 py-20">
                            <ImageIcon className="w-10 h-10 stroke-[1.5] text-zinc-600" />
                            <p className="text-sm font-medium">
                                {images.length === 0
                                    ? 'Nenhuma imagem encontrada dentro do pacote.'
                                    : 'Nenhuma imagem encontrada nesta categoria de filtro.'}
                            </p>
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                            >
                                <Upload className="w-3.5 h-3.5" />
                                Subir imagens ou cole com Ctrl+V
                            </button>
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                            {filteredImages.map((img, idx) => {
                                const galleryItem: GallerySelectionItem = {
                                    id: `archive:${img.innerPath}`,
                                    source: 'archive',
                                    innerPath: img.innerPath,
                                    name: img.fileName,
                                };
                                const slotIdx = selectedGallery.findIndex(g => g.id === galleryItem.id);
                                const isSelected = slotIdx >= 0;
                                const isCover = slotIdx === 0;
                                const isHover = slotIdx === 1;
                                const thumbnailUrl = buildThumbUrl(img.innerPath, false);

                                return (
                                    <div
                                        key={img.innerPath}
                                        onClick={() => toggleGalleryItem(galleryItem)}
                                        className={`group relative rounded-xl border overflow-hidden bg-zinc-900/50 flex flex-col transition-all cursor-pointer ${
                                            isCover
                                                ? 'border-amber-400 ring-2 ring-amber-400/30 shadow-lg shadow-amber-500/10'
                                                : isHover
                                                ? 'border-blue-400 ring-2 ring-blue-400/30 shadow-lg shadow-blue-500/10'
                                                : isSelected
                                                ? 'border-emerald-400 ring-2 ring-emerald-400/30 shadow-lg shadow-emerald-500/10'
                                                : 'border-zinc-800 hover:border-zinc-600'
                                        }`}
                                    >
                                        {/* Badge de Slot Selecionado */}
                                        <div className="absolute top-2 left-2 z-10 flex flex-col gap-1 pointer-events-none">
                                            {isCover && (
                                                <span className="px-2 py-0.5 rounded-md bg-amber-400 text-black font-extrabold text-[10px] shadow-md flex items-center gap-1">
                                                    <Star className="w-3 h-3 fill-black" />
                                                    #1 CAPA
                                                </span>
                                            )}
                                            {isHover && (
                                                <span className="px-2 py-0.5 rounded-md bg-blue-500 text-white font-extrabold text-[10px] shadow-md flex items-center gap-1">
                                                    <Eye className="w-3 h-3" />
                                                    #2 HOVER
                                                </span>
                                            )}
                                            {slotIdx >= 2 && (
                                                <span className="px-2 py-0.5 rounded-md bg-emerald-400 text-black font-extrabold text-[10px] shadow-md flex items-center gap-1">
                                                    <Check className="w-3 h-3" />
                                                    #{slotIdx + 1} EXTRA
                                                </span>
                                            )}
                                        </div>

                                        {/* Botões no canto superior direito: Medidas IA + Lupa */}
                                        <div className="absolute top-2 right-2 z-10 flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleReadDimensions({
                                                        key: galleryItem.id,
                                                        innerPath: img.innerPath,
                                                    });
                                                }}
                                                disabled={readingDimsKey !== null}
                                                title="Ler dimensões desta foto com IA (Altura × Largura × Profundidade)"
                                                className="p-1.5 rounded-lg bg-black/75 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 opacity-90 group-hover:opacity-100 transition-all cursor-pointer shadow-md disabled:opacity-50"
                                            >
                                                {readingDimsKey === galleryItem.id ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                ) : (
                                                    <Ruler className="w-3.5 h-3.5" />
                                                )}
                                            </button>

                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setExternalLightbox(null);
                                                    setZoomLevel(1);
                                                    setLightboxIndex(idx);
                                                }}
                                                title="Abrir Lupa com zoom 1x / 2x / 3x e setas ←/→"
                                                className="p-1.5 rounded-lg bg-black/75 hover:bg-black text-zinc-200 hover:text-white border border-zinc-700/80 opacity-90 group-hover:opacity-100 transition-all cursor-zoom-in shadow-md"
                                            >
                                                <ZoomIn className="w-3.5 h-3.5" />
                                            </button>
                                        </div>

                                        {/* Enquadramento vertical 4:5 sem cortes (object-contain) */}
                                        <div className="aspect-[4/5] w-full relative bg-zinc-950 flex items-center justify-center overflow-hidden p-1.5">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                                src={thumbnailUrl}
                                                alt={img.fileName}
                                                loading="lazy"
                                                className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-[1.03]"
                                            />
                                        </div>

                                        {/* Detalhes e Botões de Ação */}
                                        <div className="p-2.5 bg-zinc-900/90 border-t border-zinc-800/80 flex flex-col justify-between flex-1 gap-2">
                                            <div className="min-w-0">
                                                <p className="text-[11px] font-mono text-zinc-200 truncate" title={img.fileName}>
                                                    {img.fileName}
                                                </p>
                                                <span className="text-[9px] uppercase tracking-wider text-zinc-500">
                                                    {img.type.replace('_', ' ')}
                                                </span>
                                            </div>

                                            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-zinc-800/80">
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        promoteToCover(galleryItem);
                                                    }}
                                                    className={`py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                                                        isCover
                                                            ? 'bg-amber-400 text-black shadow-sm'
                                                            : 'bg-zinc-800 hover:bg-amber-500/20 text-zinc-300 hover:text-amber-300'
                                                    }`}
                                                    title="Definir como Capa (#1)"
                                                >
                                                    {isCover ? '⭐ Capa' : 'Virar Capa'}
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        toggleGalleryItem(galleryItem);
                                                    }}
                                                    className={`py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                                                        isSelected
                                                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 hover:bg-rose-500/20 hover:text-rose-300 hover:border-rose-500/30'
                                                            : 'bg-zinc-800 hover:bg-emerald-500/20 text-zinc-400 hover:text-emerald-300'
                                                    }`}
                                                    title={isSelected ? 'Remover da galeria selecionada' : 'Adicionar à galeria'}
                                                >
                                                    {isSelected ? `✓ #${slotIdx + 1}` : '+ Galeria'}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
