import { useMemo, useState } from 'react';
import { ExternalLink, Search, Send, ShieldAlert } from 'lucide-react';
import {
  AppDatabase,
  Pegawai,
  WaLogItem,
  WaProvider,
  WaSettings,
  WaTemplate,
  WaTemplateKode,
} from '../../types/epresensi';
import {
  buatLinkWaMe,
  buatRekapBulanan,
  formatTanggalID,
  getNowTimeHHMMSS,
  getTodayISO,
  renderWaTemplate,
} from '../../lib/attendanceLogic';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';

interface WhatsAppDashboardProps {
  db: AppDatabase;
  onUpdateWaSettings: (settings: WaSettings) => void;
  onUpdateWaTemplate: (tpl: WaTemplate) => void;
  onAppendWaLogs: (logs: WaLogItem[]) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type SegmentKey = 'belum_absen' | 'terlambat' | 'hadir' | 'absen' | 'semua';

export function WhatsAppDashboard({
  db,
  onUpdateWaSettings,
  onUpdateWaTemplate,
  onAppendWaLogs,
  onNotify,
}: WhatsAppDashboardProps) {
  const [subTab, setSubTab] = useState<'kirim' | 'template' | 'log'>('kirim');
  const [segment, setSegment] = useState<SegmentKey>('belum_absen');
  const [selectedTpl, setSelectedTpl] = useState<WaTemplateKode>('pengingat');
  const [customMsg, setCustomMsg] = useState('');
  const [checkedNips, setCheckedNips] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [logSearch, setLogSearch] = useState('');
  const [logFilter, setLogFilter] = useState<'semua' | 'terkirim' | 'antre' | 'gagal'>('semua');

  const [editingTplKode, setEditingTplKode] = useState<WaTemplateKode>('masuk');
  const activeTemplateObj = db.waTemplates.find((t) => t.kode === editingTplKode) || db.waTemplates[0];
  const [tplDraft, setTplDraft] = useState(activeTemplateObj?.isiPesan || '');
  const [settingsDraft, setSettingsDraft] = useState<WaSettings>(db.waSettings);

  const today = getTodayISO(0);
  const bulan = today.slice(0, 7);
  const jamNow = getNowTimeHHMMSS();

  const todayByNip = useMemo(() => {
    const map = new Map<string, { jamMasuk?: string; jamPulang?: string; status?: string }>();
    db.presensi
      .filter((r) => r.tanggal === today)
      .forEach((r) => {
        const cur = map.get(r.nip) || {};
        if (r.jenis === 'Masuk') {
          cur.jamMasuk = r.jam;
          cur.status = r.status;
        } else {
          cur.jamPulang = r.jam;
        }
        map.set(r.nip, cur);
      });
    return map;
  }, [db.presensi, today]);

  const monthlyStats = useMemo(
    () => buatRekapBulanan(bulan, db.pegawai, db.presensi, db.jadwal, db.libur).statsByNip,
    [bulan, db.pegawai, db.presensi, db.jadwal, db.libur],
  );

  const filteredRecipients = useMemo(() => {
    const aktif = db.pegawai.filter((p) => p.aktif);
    return aktif.filter((p) => {
      const rec = todayByNip.get(p.nip);
      if (segment === 'belum_absen') return !rec;
      if (segment === 'terlambat') return rec?.status === 'Terlambat';
      if (segment === 'hadir') return rec?.status === 'Tepat waktu' || rec?.status === 'Terlambat';
      if (segment === 'absen') return Boolean(rec?.status && ['Izin', 'Sakit', 'Alpa'].includes(rec.status));
      return true;
    });
  }, [db.pegawai, todayByNip, segment]);

  const effectiveChecked = useMemo(() => {
    const valid = new Set(filteredRecipients.filter((p) => p.noWa && p.waAktif).map((p) => p.nip));
    return checkedNips.filter((n) => valid.has(n));
  }, [checkedNips, filteredRecipients]);

  const activeMessageTemplate =
    customMsg.trim() || db.waTemplates.find((t) => t.kode === selectedTpl)?.isiPesan || '';

  const buildPersonalized = (p: Pegawai) => {
    const rec = todayByNip.get(p.nip);
    const ms = monthlyStats[p.nip] || { hadir: 0, terlambat: 0, izin: 0, sakit: 0, alpa: 0 };
    return renderWaTemplate(activeMessageTemplate, {
      nama: p.nama,
      nip: p.nip,
      tanggal: selectedTpl === 'rekap' ? formatTanggalID(bulan) : formatTanggalID(today),
      jam: rec?.jamMasuk || jamNow,
      jenis: rec?.jamMasuk ? 'Pulang' : 'Masuk',
      status: rec?.status || 'Belum presensi',
      sekolah: db.instansi.nama,
      hadir: ms.hadir,
      terlambat: ms.terlambat,
      izin: ms.izin,
      sakit: ms.sakit,
      alpa: ms.alpa,
    });
  };

  const toggleAll = () => {
    const eligible = filteredRecipients.filter((p) => p.noWa && p.waAktif).map((p) => p.nip);
    if (effectiveChecked.length === eligible.length) {
      setCheckedNips([]);
    } else {
      setCheckedNips(eligible);
    }
  };

  const handleBroadcast = async () => {
    const targets = filteredRecipients.filter((p) => effectiveChecked.includes(p.nip));
    if (!targets.length) {
      onNotify('Pilih minimal satu pegawai dengan nomor WhatsApp aktif.', 'error');
      return;
    }

    setSending(true);
    try {
      const payload = targets.map((p) => ({
        nip: p.nip,
        nama: p.nama,
        no_wa: p.noWa,
        kategori: selectedTpl,
        pesan: buildPersonalized(p),
      }));

      // Live Supabase Edge Function path
      if (isSupabaseConfigured && supabase && db.waSettings.provider !== 'manual_link') {
        const { data, error } = await supabase.functions.invoke('send-wa-notification', {
          body: { recipients: payload },
        });
        if (error) throw new Error(error.message);
        const nowIso = new Date().toISOString();
        const logs: WaLogItem[] = payload.map((item, idx) => ({
          id: crypto.randomUUID(),
          pegawaiNip: item.nip,
          namaPenerima: item.nama,
          noWa: item.no_wa,
          kategori: item.kategori,
          pesan: item.pesan,
          status: data?.results?.[idx]?.status === 'terkirim' ? 'terkirim' : 'gagal',
          provider: db.waSettings.provider,
          errorDetail: data?.results?.[idx]?.error,
          createdAt: nowIso,
        }));
        onAppendWaLogs(logs);
        onNotify(`Pengiriman selesai: ${logs.filter((l) => l.status === 'terkirim').length} terkirim.`, 'success');
        return;
      }

      // Preview / Manual Queue mode (catat ke log & sediakan tautan langsung wa.me)
      const nowIso = new Date().toISOString();
      const logs: WaLogItem[] = payload.map((item) => ({
        id: crypto.randomUUID(),
        pegawaiNip: item.nip,
        namaPenerima: item.nama,
        noWa: item.no_wa,
        kategori: item.kategori,
        pesan: item.pesan,
        status: 'antre',
        provider: db.waSettings.provider,
        errorDetail: 'Mode pratinjau lokal — gunakan tautan WhatsApp langsung di tabel atau hubungkan Edge Function send-wa-notification.',
        createdAt: nowIso,
      }));
      onAppendWaLogs(logs);
      onNotify(`${logs.length} notifikasi ditambahkan ke antrean. Gunakan tautan "Buka WA" atau deploy Edge Function untuk kirim otomatis.`, 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return db.waLogs.filter((l) => {
      const okStatus = logFilter === 'semua' || l.status === logFilter;
      const okQ =
        !q ||
        l.namaPenerima.toLowerCase().includes(q) ||
        l.noWa.includes(q) ||
        l.pesan.toLowerCase().includes(q);
      return okStatus && okQ;
    });
  }, [db.waLogs, logSearch, logFilter]);

  const previewSample = filteredRecipients[0] || db.pegawai[0];

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-[#d8e2e0] bg-white p-1">
          {([
            ['kirim', 'Kirim Notifikasi'],
            ['template', 'Template & Provider'],
            ['log', `Riwayat Pengiriman (${db.waLogs.length})`],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                subTab === id ? 'bg-[#0f5e56] text-white' : 'text-[#394f4c] hover:text-[#102624]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-xs text-[#506663]">
          Provider aktif: <span className="font-medium text-[#102624]">{db.waSettings.provider}</span> · {db.waSettings.senderLabel}
        </span>
      </div>

      {/* TAB 1: KIRIM NOTIFIKASI */}
      {subTab === 'kirim' && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Recipient Selector */}
          <section className="lg:col-span-7 rounded-2xl border border-[#d8e2e0] bg-white">
            <div className="border-b border-[#e8eeed] px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#102624]">Pilih Penerima Pegawai</h2>
                <button
                  type="button"
                  onClick={toggleAll}
                  className="text-xs font-medium text-[#0f5e56] hover:underline cursor-pointer"
                >
                  Pilih / Batal Semua
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {([
                  ['belum_absen', 'Belum Presensi'],
                  ['terlambat', 'Terlambat'],
                  ['hadir', 'Hadir'],
                  ['absen', 'Izin / Sakit / Alpa'],
                  ['semua', 'Semua Pegawai'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => { setSegment(key); setCheckedNips([]); }}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      segment === key
                        ? 'border-[#0f5e56] bg-[#edf5f4] text-[#0b423c]'
                        : 'border-[#d8e2e0] bg-white text-[#506663] hover:text-[#102624]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-[#e8eeed] max-h-[460px] overflow-y-auto">
              {filteredRecipients.map((p) => {
                const eligible = Boolean(p.noWa && p.waAktif);
                const rec = todayByNip.get(p.nip);
                const msg = buildPersonalized(p);
                return (
                  <div key={p.nip} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-[#f9fbfa]">
                    <label className="flex min-w-0 flex-1 items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!eligible}
                        checked={effectiveChecked.includes(p.nip)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setCheckedNips((prev) => [...prev, p.nip]);
                          } else {
                            setCheckedNips((prev) => prev.filter((n) => n !== p.nip));
                          }
                        }}
                        className="mt-1 accent-[#0f5e56]"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#102624]">{p.nama}</p>
                        <p className="truncate text-xs text-[#506663]">
                          {p.noWa ? <span className="font-mono tabular-nums">{p.noWa}</span> : <span className="text-[#b45309]">Belum ada nomor WA</span>}
                          {' · '}
                          {rec ? `${rec.status} (${rec.jamMasuk || '-'})` : 'Belum presensi'}
                          {!p.waAktif && ' · Opt-out WA'}
                        </p>
                      </div>
                    </label>
                    {eligible && (
                      <a
                        href={buatLinkWaMe(p.noWa, msg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#d8e2e0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0f5e56] hover:bg-[#edf5f4] whitespace-nowrap"
                      >
                        Buka WA
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                );
              })}
              {filteredRecipients.length === 0 && (
                <p className="px-5 py-10 text-center text-xs text-[#506663]">
                  Tidak ada pegawai pada kategori filter ini.
                </p>
              )}
            </div>
          </section>

          {/* Message Composer */}
          <section className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-[#102624]">Susun Pesan WhatsApp</h2>
                <p className="mt-0.5 text-xs text-[#506663]">
                  Variabel tersedia: {'{{nama}}'}, {'{{nip}}'}, {'{{tanggal}}'}, {'{{jam}}'}, {'{{status}}'}, {'{{sekolah}}'}.
                </p>
              </div>

              <div>
                <label htmlFor="wa-tpl" className="block text-xs font-medium text-[#102624]">
                  Pilih Template
                </label>
                <select
                  id="wa-tpl"
                  value={selectedTpl}
                  onChange={(e) => {
                    setSelectedTpl(e.target.value as WaTemplateKode);
                    setCustomMsg('');
                  }}
                  className="mt-1.5 w-full rounded-xl border border-[#d8e2e0] bg-white px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
                >
                  {db.waTemplates.map((t) => (
                    <option key={t.kode} value={t.kode}>{t.judul}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="wa-custom" className="block text-xs font-medium text-[#102624]">
                  Ubah Pesan (opsional)
                </label>
                <textarea
                  id="wa-custom"
                  rows={4}
                  value={customMsg}
                  onChange={(e) => setCustomMsg(e.target.value)}
                  placeholder={db.waTemplates.find((t) => t.kode === selectedTpl)?.isiPesan}
                  className="mt-1.5 w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2.5 text-xs leading-relaxed focus:border-[#0f5e56] focus:outline-none"
                />
              </div>

              {previewSample && (
                <div className="rounded-xl border border-[#e8eeed] bg-[#f4f7f6] p-3.5">
                  <p className="text-[11px] font-medium text-[#506663]">
                    Pratinjau untuk {previewSample.nama}
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-[#102624]">
                    {buildPersonalized(previewSample)}
                  </p>
                </div>
              )}
            </div>

            <div className="mt-6 border-t border-[#e8eeed] pt-4">
              <button
                type="button"
                disabled={sending || effectiveChecked.length === 0}
                onClick={handleBroadcast}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0f5e56] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0d4f48] disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                {sending
                  ? 'Mengirim...'
                  : `Kirim ke ${effectiveChecked.length} Pegawai`}
              </button>
              <p className="mt-2 text-center text-[11px] text-[#506663]">
                {isSupabaseConfigured
                  ? 'Mengirim lewat Supabase Edge Function send-wa-notification.'
                  : 'Mode pratinjau: pesan masuk antrean lokal; gunakan tombol "Buka WA" untuk mengirim langsung.'}
              </p>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: TEMPLATE & PROVIDER */}
      {subTab === 'template' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="lg:col-span-5 rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold text-[#102624]">Pengaturan Gateway WhatsApp</h2>
            <div className="rounded-xl border border-[#e8eeed] bg-[#f9fbfa] p-3.5 text-xs text-[#394f4c] flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#0f5e56]" />
              <p className="leading-relaxed">
                Demi keamanan, <strong>WA_API_TOKEN</strong> tidak disimpan di browser atau GitHub. Atur token lewat perintah CLI:{' '}
                <code className="font-mono text-[11px] text-[#102624]">supabase secrets set WA_API_TOKEN=...</code>
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#102624]">Provider Gateway</label>
              <select
                value={settingsDraft.provider}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, provider: e.target.value as WaProvider })}
                className="mt-1.5 w-full rounded-xl border border-[#d8e2e0] bg-white px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
              >
                <option value="fonnte">Fonnte API (Rekomendasi ID)</option>
                <option value="wablas">Wablas API</option>
                <option value="meta_cloud">Meta WhatsApp Cloud API</option>
                <option value="manual_link">Link wa.me Manual (Tanpa Token)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#102624]">Label Pengirim</label>
              <input
                type="text"
                value={settingsDraft.senderLabel}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, senderLabel: e.target.value })}
                className="mt-1.5 w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
              />
            </div>

            <div className="space-y-2 border-t border-[#e8eeed] pt-3 text-xs text-[#102624]">
              <p className="font-medium text-[#506663]">Pemicu Otomatis Saat Check-in / Check-out</p>
              {([
                ['autoMasuk', 'Kirim otomatis saat presensi masuk tepat waktu'],
                ['autoTerlambat', 'Kirim otomatis saat pegawai terlambat'],
                ['autoPulang', 'Kirim otomatis saat presensi pulang'],
                ['autoAbsen', 'Kirim otomatis saat admin mengubah Izin/Sakit/Alpa'],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsDraft[key]}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, [key]: e.target.checked })}
                    className="accent-[#0f5e56]"
                  />
                  {label}
                </label>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                onUpdateWaSettings(settingsDraft);
                onNotify('Pengaturan WhatsApp tersimpan.', 'success');
              }}
              className="w-full rounded-xl bg-[#0f5e56] py-2.5 text-sm font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
            >
              Simpan Pengaturan Gateway
            </button>
          </section>

          <section className="lg:col-span-7 rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold text-[#102624]">Edit Template Pesan Otomatis</h2>
            <div className="flex flex-wrap gap-1.5">
              {db.waTemplates.map((t) => (
                <button
                  key={t.kode}
                  type="button"
                  onClick={() => {
                    setEditingTplKode(t.kode);
                    setTplDraft(t.isiPesan);
                  }}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                    editingTplKode === t.kode
                      ? 'border-[#0f5e56] bg-[#edf5f4] text-[#0b423c]'
                      : 'border-[#d8e2e0] bg-white text-[#506663]'
                  }`}
                >
                  {t.kode}
                </button>
              ))}
            </div>

            <div>
              <p className="text-xs font-medium text-[#102624]">{activeTemplateObj.judul}</p>
              <textarea
                rows={6}
                value={tplDraft}
                onChange={(e) => setTplDraft(e.target.value)}
                className="mt-2 w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2.5 font-mono text-xs leading-relaxed focus:border-[#0f5e56] focus:outline-none"
              />
              <p className="mt-1.5 text-[11px] text-[#506663]">
                Placeholder: {'{{nama}}'}, {'{{nip}}'}, {'{{tanggal}}'}, {'{{jam}}'}, {'{{jenis}}'}, {'{{status}}'}, {'{{sekolah}}'}, {'{{hadir}}'}, {'{{terlambat}}'}, {'{{izin}}'}, {'{{sakit}}'}, {'{{alpa}}'}.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                onUpdateWaTemplate({ ...activeTemplateObj, isiPesan: tplDraft });
                onNotify(`Template "${activeTemplateObj.judul}" diperbarui.`, 'success');
              }}
              className="rounded-xl bg-[#0f5e56] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
            >
              Simpan Template
            </button>
          </section>
        </div>
      )}

      {/* TAB 3: RIWAYAT PENGIRIMAN */}
      {subTab === 'log' && (
        <section className="rounded-2xl border border-[#d8e2e0] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e8eeed] px-5 py-4">
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#506663]" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Cari penerima, nomor, atau isi..."
                className="w-full rounded-lg border border-[#d8e2e0] bg-[#f9fbfa] py-1.5 pl-9 pr-3 text-xs focus:border-[#0f5e56] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['semua', 'terkirim', 'antre', 'gagal'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setLogFilter(st)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium capitalize cursor-pointer ${
                    logFilter === st
                      ? 'border-[#0f5e56] bg-[#edf5f4] text-[#0b423c]'
                      : 'border-[#d8e2e0] bg-white text-[#506663]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e8eeed] bg-[#f9fbfa] text-xs text-[#506663]">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Penerima</th>
                  <th className="px-4 py-2.5 font-medium">Kategori</th>
                  <th className="px-4 py-2.5 font-medium">Isi Pesan</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-5 py-2.5 text-right font-medium">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8eeed]">
                {filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-[#f9fbfa]">
                    <td className="px-5 py-3">
                      <div className="font-medium text-[#102624]">{l.namaPenerima}</div>
                      <div className="font-mono text-xs text-[#506663] tabular-nums">{l.noWa}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#506663] whitespace-nowrap">{l.kategori}</td>
                    <td className="px-4 py-3 text-xs text-[#394f4c] max-w-md">
                      <p className="line-clamp-2">{l.pesan}</p>
                      {l.errorDetail && <p className="mt-0.5 text-[11px] text-[#b45309]">{l.errorDetail}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium whitespace-nowrap">
                      <span
                        className={
                          l.status === 'terkirim'
                            ? 'text-[#15803d]'
                            : l.status === 'gagal'
                              ? 'text-[#b91c1c]'
                              : 'text-[#b45309]'
                        }
                      >
                        {l.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <a
                        href={buatLinkWaMe(l.noWa, l.pesan)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#d8e2e0] px-2.5 py-1 text-xs font-medium text-[#0f5e56] hover:bg-[#edf5f4]"
                      >
                        Buka WA
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                  </tr>
                ))}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-xs text-[#506663]">
                      Belum ada riwayat notifikasi pada filter ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
