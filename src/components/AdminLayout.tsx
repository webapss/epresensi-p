import { ReactNode, useState } from 'react';
import {
  Building2,
  Calculator,
  CalendarClock,
  ClipboardList,
  DatabaseBackup,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  MonitorCheck,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { AdminTabId, UserProfile } from '../types/epresensi';
import { getSupabaseStatusLabel } from '../lib/supabase';

interface AdminLayoutProps {
  activeTab: AdminTabId;
  onSelectTab: (tab: AdminTabId) => void;
  instansiNama: string;
  currentUser: UserProfile;
  onOpenKiosk: () => void;
  onLogout: () => void;
  children: ReactNode;
}

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{ id: AdminTabId; label: string; icon: typeof LayoutDashboard }>;
}> = [
  {
    title: 'Operasional',
    items: [
      { id: 'overview', label: 'Ringkasan', icon: LayoutDashboard },
      { id: 'rekap', label: 'Rekap Kehadiran', icon: ClipboardList },
      { id: 'whatsapp', label: 'Notifikasi WA', icon: MessageSquare },
      { id: 'pegawai', label: 'Data Pegawai', icon: Users },
    ],
  },
  {
    title: 'Konfigurasi',
    items: [
      { id: 'jadwal', label: 'Jadwal & Libur', icon: CalendarClock },
      { id: 'lokasi', label: 'Lokasi GPS', icon: MapPin },
      { id: 'tukin', label: 'Tunjangan Kinerja', icon: Calculator },
    ],
  },
  {
    title: 'Sistem & Migrasi',
    items: [
      { id: 'users', label: 'Manajemen User', icon: Shield },
      { id: 'identitas', label: 'Identitas & Lisensi', icon: Building2 },
      { id: 'migrasi', label: 'Migrasi & SQL', icon: DatabaseBackup },
    ],
  },
];

const TAB_TITLES: Record<AdminTabId, string> = {
  overview: 'Ringkasan Dashboard',
  pegawai: 'Data Pegawai & WhatsApp',
  whatsapp: 'Dashboard Notifikasi WhatsApp',
  users: 'Manajemen Pengguna & Hak Akses',
  rekap: 'Rekap Harian & Bulanan',
  jadwal: 'Jadwal 3 Shift & Hari Libur',
  lokasi: 'Lokasi Geofencing Presensi',
  tukin: 'Perhitungan Tunjangan Kinerja',
  identitas: 'Identitas Instansi, Lisensi & Backup',
  migrasi: 'Panduan Migrasi Supabase & Konverter',
};

export function AdminLayout({
  activeTab,
  onSelectTab,
  instansiNama,
  currentUser,
  onOpenKiosk,
  onLogout,
  children,
}: AdminLayoutProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleSelect = (id: AdminTabId) => {
    onSelectTab(id);
    setDrawerOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white">
      <div>
        <div className="flex h-16 items-center justify-between border-b border-[#e8eeed] px-5">
          <div className="min-w-0">
            <div className="truncate text-base font-bold tracking-tight text-[#102624]">e-Presensi</div>
            <div className="truncate text-[11px] text-[#506663]">{instansiNama}</div>
          </div>
          <button
            type="button"
            aria-label="Tutup menu"
            onClick={() => setDrawerOpen(false)}
            className="rounded-lg p-1.5 text-[#506663] hover:bg-[#f4f7f6] lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="space-y-6 px-3 py-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <p className="px-3 text-[11px] font-medium text-[#647b78]">{group.title}</p>
              <div className="mt-1.5 space-y-0.5">
                {group.items.map(({ id, label, icon: Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelect(id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#edf5f4] text-[#0b423c]'
                          : 'text-[#394f4c] hover:bg-[#f4f7f6] hover:text-[#102624]'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="border-t border-[#e8eeed] p-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[#102624]">{currentUser.nama}</p>
          <p className="truncate text-xs text-[#506663]">
            {currentUser.role} · {getSupabaseStatusLabel()}
          </p>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenKiosk}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#d8e2e0] px-2.5 py-1.5 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] whitespace-nowrap cursor-pointer"
          >
            <MonitorCheck className="h-3.5 w-3.5" />
            Kiosk
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#d8e2e0] px-2.5 py-1.5 text-xs font-medium text-[#b91c1c] hover:bg-red-50 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f4f7f6]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-[#d8e2e0] lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-[#102624]/40" onClick={() => setDrawerOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[82vw] border-r border-[#d8e2e0] bg-white">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#d8e2e0] bg-white px-4 sm:px-6 lg:px-8 no-print">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Buka navigasi"
              onClick={() => setDrawerOpen(true)}
              className="rounded-lg p-1.5 text-[#102624] hover:bg-[#f4f7f6] lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0 truncate text-sm text-[#506663]">
              <span className="hidden sm:inline">Admin / </span>
              <span className="font-semibold text-[#102624]">{TAB_TITLES[activeTab]}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onOpenKiosk}
              className="rounded-lg bg-[#0f5e56] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0d4f48] whitespace-nowrap cursor-pointer"
            >
              Buka Kiosk Presensi
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
