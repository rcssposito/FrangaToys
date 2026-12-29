'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
    ArrowLeft,
    CheckCircle2,
    Layers,
    Loader2,
    Paintbrush,
    Sparkles,
} from 'lucide-react';
import Header from '@/components/common/Header';
import { GatekeeperLanding } from '@/components/GatekeeperLanding';
import { BackToTop } from '@/components/ui/BackToTop';
import { getOptimizedImageUrl } from '@/lib/image-utils';
import imageKitLoader from '@/lib/image-loader';

type ShowcaseStage = 'pintura' | 'producao' | 'finalizada';

interface AtelierShowcaseItem {
    id: number;
    nome: string;
    serie: string;
    studio: string;
    imagem_url: string;
    tem_pintura_real: boolean;
    stage: ShowcaseStage;
    stageLabel: string;
}

const STAGE_STYLES: Record<
    ShowcaseStage,
    { bg: string; icon: typeof Paintbrush }
> = {
    pintura: {
        bg: 'bg-fuchsia-600/90 text-white border-fuchsia-400/30',
        icon: Paintbrush,
    },
    producao: {
        bg: 'bg-orange-500/90 text-white border-orange-300/30',
        icon: Layers,
    },
    finalizada: {
        bg: 'bg-emerald-600/90 text-white border-emerald-400/30',
        icon: CheckCircle2,
    },
};

function AtelierCard({ item }: { item: AtelierShowcaseItem }) {
    const style = STAGE_STYLES[item.stage];
    const Icon = style.icon;
    const imageUrl = getOptimizedImageUrl(item.imagem_url);

    return (
        <Link
            href={`/figura/${item.id}`}
            className="group relative flex flex-col rounded-2xl overflow-hidden bg-[var(--card-bg)] border border-[var(--card-border)] hover:border-orange-500/50 transition-all duration-300 shadow-[var(--shadow-md)]"
        >
            <div className="relative w-full aspect-[4/5] bg-black/20 overflow-hidden">
                <Image
                    loader={imageKitLoader}
                    src={imageUrl}
                    alt={item.nome}
                    fill
                    className="object-contain transition-transform duration-500 group-hover:scale-105"
                    sizes="(max-width: 768px) 50vw, 25vw"
                />

                <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none" />

                <span
                    className={`absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wide backdrop-blur-md shadow-sm ${style.bg}`}
                >
                    <Icon className="w-3 h-3 shrink-0" />
                    <span>{item.stageLabel}</span>
                </span>

                {item.stage === 'finalizada' && item.tem_pintura_real && (
                    <span className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-amber-400/40 bg-amber-500/90 text-black text-[10px] font-black uppercase tracking-wide backdrop-blur-md shadow-sm">
                        <Sparkles className="w-3 h-3 shrink-0" />
                        <span>Pintura Real</span>
                    </span>
                )}

                <div className="absolute inset-x-0 bottom-0 p-3.5">
                    <h3 className="text-xs sm:text-sm font-bold text-white line-clamp-2 leading-snug group-hover:text-orange-400 transition-colors">
                        {item.nome}
                    </h3>
                    {(item.serie || item.studio) && (
                        <p className="text-[11px] text-zinc-300 truncate mt-1">
                            {[item.serie, item.studio].filter(Boolean).join(' • ')}
                        </p>
                    )}
                </div>
            </div>
        </Link>
    );
}

export default function BancadaPage() {
    const [hasAccess, setHasAccess] = useState<boolean | null>(null);
    const [loading, setLoading] = useState(true);
    const [inProduction, setInProduction] = useState<AtelierShowcaseItem[]>([]);
    const [recentlyFinished, setRecentlyFinished] = useState<AtelierShowcaseItem[]>([]);

    useEffect(() => {
        let isMounted = true;

        async function checkAccess() {
            try {
                const res = await fetch('/api/public/access/verify');
                const data = await res.json();
                if (isMounted) {
                    setHasAccess(Boolean(data.ok));
                }
            } catch {
                if (isMounted) {
                    setHasAccess(false);
                }
            }
        }

        checkAccess();
        return () => {
            isMounted = false;
        };
    }, []);

    useEffect(() => {
        if (!hasAccess) return;
        let isMounted = true;

        async function loadShowcase() {
            setLoading(true);
            try {
                const res = await fetch('/api/public/atelier-showcase');
                if (!res.ok) return;
                const data = await res.json();
                if (isMounted) {
                    setInProduction(Array.isArray(data.inProduction) ? data.inProduction : []);
                    setRecentlyFinished(Array.isArray(data.recentlyFinished) ? data.recentlyFinished : []);
                }
            } catch {
                // Mantém listas vazias em caso de erro
            } finally {
                if (isMounted) setLoading(false);
            }
        }

        loadShowcase();
        return () => {
            isMounted = false;
        };
    }, [hasAccess]);

    if (hasAccess === null) {
        return (
            <div className="min-h-screen bg-black flex items-center justify-center">
                <Loader2 className="animate-spin text-orange-500" size={36} />
            </div>
        );
    }

    if (!hasAccess) {
        return <GatekeeperLanding onAccessGranted={() => setHasAccess(true)} />;
    }

    const isEmpty = !loading && inProduction.length === 0 && recentlyFinished.length === 0;

    return (
        <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)] px-0 sm:px-4 pt-4 pb-24 sm:py-8 transition-colors duration-500">
            <Header />

            <div className="w-full sm:max-w-[95%] mx-auto px-3 sm:px-0 space-y-10">
                {/* Hero Header */}
                <section className="space-y-4">
                    <Link
                        href="/"
                        className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-orange-500 transition-colors"
                    >
                        <ArrowLeft size={14} />
                        <span>Voltar ao catálogo</span>
                    </Link>

                    <div className="space-y-2.5 max-w-2xl">
                        <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-fuchsia-500/10 border border-fuchsia-500/30 text-fuchsia-400 text-[10px] font-black uppercase tracking-[0.2em]">
                            <span className="relative flex h-2 w-2">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-fuchsia-400 opacity-75" />
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-fuchsia-500" />
                            </span>
                            Ateliê em Produção
                        </span>

                        <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-[var(--foreground)]">
                            Na Bancada do Ateliê
                        </h1>

                        <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                            Veja quais peças estão passando pela impressão 3D e pintura artesanal no estúdio agora e confira as últimas finalizadas.
                        </p>
                    </div>
                </section>

                {/* Loading Skeleton */}
                {loading && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                        {Array.from({ length: 4 }).map((_, idx) => (
                            <div
                                key={idx}
                                className="aspect-[4/5] rounded-2xl bg-[var(--card-bg)] border border-[var(--card-border)] animate-pulse"
                            />
                        ))}
                    </div>
                )}

                {/* Em Produção Agora */}
                {!loading && inProduction.length > 0 && (
                    <section className="space-y-4">
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                            <div className="flex items-center gap-2.5">
                                <Paintbrush size={18} className="text-fuchsia-400" />
                                <h2 className="text-lg sm:text-xl font-black tracking-tight text-[var(--foreground)]">
                                    Em Produção Agora
                                </h2>
                            </div>
                            <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-orange-500/10 border border-orange-500/30 text-orange-400">
                                {inProduction.length} em andamento
                            </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                            {inProduction.map((item) => (
                                <AtelierCard key={item.id} item={item} />
                            ))}
                        </div>
                    </section>
                )}

                {/* Recém-Finalizadas no Ateliê */}
                {!loading && recentlyFinished.length > 0 && (
                    <section className="space-y-4">
                        <div className="space-y-1">
                            <div className="flex items-center gap-2.5">
                                <CheckCircle2 size={18} className="text-emerald-400" />
                                <h2 className="text-lg sm:text-xl font-black tracking-tight text-[var(--foreground)]">
                                    Recém-Finalizadas no Ateliê
                                </h2>
                            </div>
                            <p className="text-xs text-[var(--text-muted)]">
                                Peças concluídas recentemente na bancada
                            </p>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                            {recentlyFinished.map((item) => (
                                <AtelierCard key={item.id} item={item} />
                            ))}
                        </div>
                    </section>
                )}

                {/* Empty Fallback */}
                {isEmpty && (
                    <div className="rounded-2xl border border-[var(--card-border)] bg-[var(--card-bg)] p-10 text-center space-y-3">
                        <p className="text-sm font-semibold text-[var(--foreground)]">
                            A bancada está sendo preparada para as próximas peças.
                        </p>
                        <Link
                            href="/"
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-black text-xs font-black uppercase tracking-wider transition-colors"
                        >
                            Explorar Catálogo
                        </Link>
                    </div>
                )}
            </div>

            <BackToTop />
        </main>
    );
}
