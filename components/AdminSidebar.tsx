'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { usePermission } from '@/hooks/usePermission';
import {
    LayoutDashboard,
    Package,
    ShoppingCart,
    Settings,
    LogOut,
    Store,
    Activity,
    Menu,
    X,
    KanbanSquare,
    PanelLeftClose,
    PanelLeftOpen,
    Flame,
    Cpu,
    Printer,
    Lock,
    Wallet,
} from 'lucide-react';
import ThemeToggle from '@/components/common/ThemeToggle';

interface AdminSidebarProps {
    isCollapsed: boolean;
    onToggleCollapse: () => void;
}

export default function AdminSidebar({ isCollapsed, onToggleCollapse }: AdminSidebarProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [healthAlert, setHealthAlert] = useState<{ overdue: number; dueSoon: number } | null>(null);
    const pathname = usePathname();
    const { hasRole, logout, user } = usePermission();

    // Checagem leve em segundo plano das chaves (.env) uma vez por sessão ao carregar a Sidebar
    useEffect(() => {
        if (!user || !hasRole('admin')) return;
        let active = true;
        fetch('/api/admin/automation/health-check?section=secrets')
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (!active || !data?.secretsRotation?.counts) return;
                const { overdue = 0, dueSoon = 0 } = data.secretsRotation.counts;
                if (overdue > 0 || dueSoon > 0) {
                    setHealthAlert({ overdue, dueSoon });
                } else {
                    setHealthAlert(null);
                }
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [user?.email]);

    const menuItems = [
        {
            name: 'Dashboard',
            href: '/admin',
            icon: LayoutDashboard,
            roles: ['admin', 'sales', 'pricing', 'finance', 'orcamento']
        },
        {
            name: 'Catálogo',
            href: '/admin/figures',
            icon: Package,
            roles: ['admin', 'pricing', 'orcamento']
        },
        {
            name: 'Vendas',
            href: '/admin/sales',
            icon: ShoppingCart,
            roles: ['admin', 'sales', 'finance']
        },
        {
            name: 'Financeiro',
            href: '/admin/financeiro',
            icon: Wallet,
            roles: ['admin', 'finance']
        },
        {
            name: 'Kanban',
            href: '/admin/kanban',
            icon: KanbanSquare,
            roles: ['admin', 'sales', 'production', 'painter']
        },
        {
            name: 'Etiquetas',
            href: '/admin/etiquetas',
            icon: Printer,
            roles: ['admin', 'sales', 'production', 'painter', 'finance', 'orcamento']
        },
        {
            name: 'Marketing & Clientes',
            href: '/admin/marketing',
            icon: Flame,
            roles: ['admin', 'sales', 'pricing', 'finance', 'orcamento']
        },
        {
            name: 'Estúdios',
            href: '/admin/studios',
            icon: Activity,
            roles: ['admin', 'pricing', 'franga_studio']
        },
        {
            name: 'Automações & IA',
            href: '/admin/automation',
            icon: Cpu,
            roles: ['admin', 'production', 'painter', 'pricing', 'orcamento']
        },
        {
            name: 'Acesso VIP',
            href: '/admin/convites',
            icon: Lock,
            roles: ['admin', 'sales']
        },
        {
            name: 'Configurações',
            href: '/admin/settings',
            icon: Settings,
            roles: ['admin']
        }
    ];

    const totalSecretAlerts = (healthAlert?.overdue || 0) + (healthAlert?.dueSoon || 0);
    const hasOverdueSecrets = (healthAlert?.overdue || 0) > 0;

    return (
        <>
            {/* Mobile Header Toggle */}
            <div className="md:hidden fixed top-0 left-0 w-full h-16 bg-[var(--card-bg)] border-b border-[var(--card-border)] flex items-center justify-between px-6 z-40 shadow-sm transition-colors duration-300">
                <h1 className="text-xl font-black text-orange-500 flex items-center gap-2 tracking-tighter">
                    <Store size={28} strokeWidth={2.5} />
                    FRANGA<span className="text-[var(--foreground)] opacity-90">ADMIN</span>
                </h1>
                <button onClick={() => setIsOpen(!isOpen)} className="p-2.5 bg-[var(--input-bg)] rounded-xl text-[var(--text-muted)] hover:text-orange-500 border border-[var(--card-border)] transition-all active:scale-90">
                    {isOpen ? <X size={24} strokeWidth={2.5} /> : <Menu size={24} strokeWidth={2.5} />}
                </button>
            </div>

            {/* Backdrop for mobile */}
            {isOpen && (
                <div
                    className="md:hidden fixed inset-0 bg-[var(--background)]/60 backdrop-blur-md z-40 transition-all duration-500"
                    onClick={() => setIsOpen(false)}
                />
            )}

            <aside className={`
                bg-[var(--card-bg)] border-r border-[var(--card-border)] h-screen fixed left-0 top-0 flex flex-col z-50
                transition-all duration-300 ease-in-out shadow-[var(--shadow-xl)]
                ${isOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0
                ${isCollapsed ? 'w-20' : 'w-64'}
            `}>
                {/* Header */}
                <div className={`p-5 border-b border-[var(--card-border)] bg-[var(--background)]/10 transition-all ${isCollapsed ? 'px-4 flex justify-center' : ''}`}>
                    <h1 className={`text-xl font-black text-orange-500 flex items-center tracking-tighter ${isCollapsed ? 'justify-center' : 'gap-3'}`}>
                        <Store size={isCollapsed ? 24 : 28} strokeWidth={2.5} className="shrink-0" />
                        {!isCollapsed && (
                            <div className="animate-in fade-in duration-300">
                                <p className="leading-tight text-lg">FRANGA</p>
                                <p className="text-[var(--foreground)] opacity-90 leading-tight text-lg">ADMIN</p>
                            </div>
                        )}
                    </h1>
                </div>

                {/* Header Actions (Collapse & Theme) */}
                <div className={`hidden md:flex p-2 border-b border-[var(--card-border)] bg-[var(--background)]/5 items-center ${isCollapsed ? 'flex-col gap-3' : 'justify-between px-5'}`}>
                    <button
                        onClick={onToggleCollapse}
                        className="p-1.5 flex items-center justify-center text-[var(--text-muted)] hover:text-orange-500 hover:bg-[var(--input-bg)] rounded-lg transition-all"
                        title={isCollapsed ? "Expandir Menu" : "Recolher Menu"}
                    >
                        {isCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
                    </button>
                    <ThemeToggle />
                </div>

                {/* Navigation */}
                <nav className="flex-1 p-5 space-y-1.5 overflow-y-auto custom-scrollbar">
                    {menuItems.map((item) => {
                        const canView = item.roles.some(r => hasRole(r));
                        if (!canView) return null;

                        const isAutomationItem = item.href === '/admin/automation';
                        const showAlertBadge = isAutomationItem && totalSecretAlerts > 0;
                        const targetHref = showAlertBadge ? '/admin/automation?tab=health' : item.href;

                        const isActive = pathname === item.href || 
                            (item.href === '/admin/studios' && (pathname.startsWith('/admin/patreon/repository') || pathname.startsWith('/admin/franga-studio'))) ||
                            (item.href === '/admin/sales' && pathname === '/admin/abandoned-carts') ||
                            (item.href === '/admin/financeiro' && (pathname === '/admin/dre' || pathname === '/admin/commissions')) ||
                            (item.href === '/admin/marketing' && (pathname === '/admin/coupons' || pathname === '/admin/customers'));

                        const alertTitle = showAlertBadge
                            ? `${item.name} • ${totalSecretAlerts} chave(s) .env ${hasOverdueSecrets ? 'vencida(s)' : 'vencendo em breve'}`
                            : item.name;

                        return (
                            <Link
                                key={item.href}
                                href={targetHref}
                                prefetch={false}
                                onClick={() => setIsOpen(false)}
                                title={isCollapsed ? alertTitle : (showAlertBadge ? alertTitle : undefined)}
                                className={`flex items-center ${isCollapsed ? 'justify-center px-0' : 'gap-3 px-4'} py-3.5 rounded-2xl transition-all relative group overflow-hidden ${isActive
                                    ? 'bg-orange-500 text-white font-black shadow-lg shadow-orange-500/20 active:scale-95'
                                    : 'text-[var(--text-muted)] hover:bg-[var(--input-bg)] hover:text-[var(--foreground)] font-bold'
                                    }`}
                            >
                                <div className="relative shrink-0">
                                    <item.icon size={20} strokeWidth={isActive ? 2.5 : 2} className={`${isActive ? 'scale-110' : 'group-hover:scale-110 group-hover:text-orange-500'} transition-all`} />
                                    {isCollapsed && showAlertBadge && (
                                        <span className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border border-black ${
                                            hasOverdueSecrets ? 'bg-red-500 animate-pulse' : 'bg-amber-400'
                                        }`} />
                                    )}
                                </div>
                                {!isCollapsed && (
                                    <span className="text-sm tracking-tight whitespace-nowrap animate-in fade-in duration-300 flex-1">{item.name}</span>
                                )}
                                {!isCollapsed && showAlertBadge && (
                                    <span className={`text-[10px] font-mono font-black px-1.5 py-0.5 rounded-md ${
                                        hasOverdueSecrets
                                            ? 'bg-red-500 text-white animate-pulse'
                                            : 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                                    }`}>
                                        {totalSecretAlerts}
                                    </span>
                                )}
                                {!isCollapsed && isActive && !showAlertBadge && (
                                    <div className="absolute right-3 w-1.5 h-1.5 rounded-full bg-white/40" />
                                )}
                            </Link>
                        );
                    })}
                </nav>

                {/* User & Logout */}
                <div className={`p-4 border-t border-[var(--card-border)] bg-[var(--background)]/20 backdrop-blur-sm flex flex-col gap-3 ${isCollapsed ? 'items-center px-2' : ''}`}>
                    <Link href="/admin/profile" className={`flex items-center ${isCollapsed ? 'justify-center p-1.5' : 'gap-2.5 p-2'} bg-[var(--input-bg)] hover:bg-[var(--card-bg)] rounded-xl border border-[var(--card-border)] transition-all group shadow-sm active:scale-95`} title={isCollapsed ? "Perfil" : undefined}>
                        <div className="w-8 h-8 shrink-0 rounded-lg bg-orange-500/10 border border-orange-500/20 flex items-center justify-center text-xs font-black text-orange-500 group-hover:scale-110 transition-all shadow-inner">
                            {user?.email?.[0].toUpperCase()}
                        </div>
                        {!isCollapsed && (
                            <div className="overflow-hidden animate-in fade-in duration-300">
                                <p className="text-[10px] font-black text-[var(--foreground)] truncate group-hover:text-orange-500 transition-colors uppercase tracking-tight leading-tight">{user?.email?.split('@')[0]}</p>
                                <p className="text-[7px] text-[var(--text-muted)] truncate font-black uppercase tracking-widest opacity-60 leading-tight">
                                    {user?.roles?.[0]}
                                </p>
                            </div>
                        )}
                    </Link>

                    <div className={`flex items-center ${isCollapsed ? 'flex-col gap-3' : 'gap-2.5'}`}>
                        <button
                            onClick={logout}
                            title={isCollapsed ? "Sair" : undefined}
                            className={`flex flex-1 items-center justify-center gap-2 ${isCollapsed ? 'w-8 h-8 p-0 rounded-lg' : 'px-3 py-2 rounded-lg'} bg-red-500/5 hover:bg-red-500 text-red-500 hover:text-white transition-all font-black uppercase tracking-widest border border-red-500/20 hover:border-red-500 shadow-sm active:scale-95`}
                        >
                            <LogOut size={isCollapsed ? 16 : 14} strokeWidth={2.5} />
                            {!isCollapsed && <span className="text-[8px]">SAIR</span>}
                        </button>
                    </div>
                </div>
            </aside>
        </>
    );
}
