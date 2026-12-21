import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Lock, MapPin, RefreshCw, Search, ShieldCheck, Unlock } from 'lucide-react';
import { AppDatabase, Pegawai, PresensiRecord } from '../types/epresensi';
import {
  cekJarakLokasi,
  formatTanggalID,
  getNowTimeHHMMSS,
  getTodayISO,
  renderWaTemplate,
  sha256Salted,
  tentukanPresensi,
  toMinutes,
  urutkanPegawai,
} from '../lib/attendanceLogic';

interface KioskViewProps {
  db: AppDatabase;
  onRecordAttendance: (record: PresensiRecord, waMessage?: { pegawai: Pegawai; kategori: string; pesan: string }) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onOpenAdmin: () => void;
  onOpenMigration: () => void;
}

export function KioskView({
  db,
  onRecordAttendance,
  onNotify,
  onOpenAdmin,
  onOpenMigration,
}: KioskViewProps) {
  const [clock, setClock] = useState(() => new Date());
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Pegawai | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<{ nama: string; jenis: string; status: string; jam: string; jarak: number | null; waQueued: boolean } | null>(null);
  const [locked, setLocked] = useState(false);
  const [lockModal, setLockModal] = useState(false);
  const [pinInput, setPinInput] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((tr) => tr.stop());
      }
    };
  }, []);

  useEffect(() => {
    const handleFs = () => {
      if (!document.fullscreenElement && locked) {
        setLockModal(true);
      }
    };
    document.addEventListener('fullscreenchange', handleFs);
    return () => document.removeEventListener('fullscreenchange', handleFs);
  }, [locked]);

  const sortedActive = useMemo(
    () => urutkanPegawai(db.pegawai.filter((p) => p.aktif)),
    [db.pegawai],
  );

  const searchMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || selected) return [];
    const isNumShort = /^\d{1,4}$/.test(q);
    const isNipFull = /^\d{5,}$/.test(q);
    if (isNipFull) {
      return sortedActive
        .map((p, idx) => ({ no: idx + 1, p }))
        .filter(({ p }) => p.nip === q);
    }
    if (!isNumShort && q.length < 3) return [];
    return sortedActive
      .map((p, idx) => ({ no: idx + 1, p }))
      .filter(({ no, p }) => (isNumShort ? no === Number(q) : p.nama.toLowerCase().includes(q)))
      .slice(0, 5);
  }, [query, selected, sortedActive]);

  const todayISO = getTodayISO(0);
  const todayStats = useMemo(() => {
    const rows = db.presensi.filter((r) => r.tanggal === todayISO);
    const masuk = rows.filter((r) => r.jenis === 'Masuk' && (r.status === 'Tepat waktu' || r.status === 'Terlambat')).length;
    const telat = rows.filter((r) => r.status === 'Terlambat').length;
    const pulang = rows.filter((r) => r.jenis === 'Pulang').length;
    const total = sortedActive.length;
    return { masuk, telat, pulang, total };
  }, [db.presensi, todayISO, sortedActive.length]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const resetKiosk = () => {
    stopCamera();
    setQuery('');
    setSelected(null);
    onNotify('');
  };

  const handleChooseEmployee = (emp: Pegawai) => {
    setSelected(emp);
    setQuery(emp.nama);
    setLastResult(null);
  };

  const startCamera = async () => {
    let target = selected;
    if (!target) {
      const q = query.trim();
      target = sortedActive.find((p) => p.nip === q) || null;
      if (!target) {
        onNotify('Pilih pegawai dari hasil pencarian atau masukkan NIP lengkap yang terdaftar.', 'error');
        return;
      }
      setSelected(target);
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 40);
    } catch (err) {
      onNotify(
        `Kamera tidak dapat dibuka (${(err as Error).name}). Izinkan akses kamera di browser Anda.`,
        'error',
      );
    }
  };

  const getGpsPosition = (): Promise<{ lat: number; lng: number } | null> =>
    new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
      );
    });

  const handleSubmitCheckin = async () => {
    if (!selected) return;
    setSubmitting(true);
    try {
      // Ambil snapshot kamera bila tersedia
      let fotoDataUrl = '';
      const v = videoRef.current;
      if (v && v.videoWidth > 0) {
        const c = document.createElement('canvas');
        c.width = 480;
        c.height = Math.round((480 * v.videoHeight) / v.videoWidth);
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.drawImage(v, 0, 0, c.width, c.height);
          fotoDataUrl = c.toDataURL('image/jpeg', 0.8);
        }
      }

      const activeLocations = db.lokasi.filter((l) => l.lat !== '' && l.lng !== '' && Number(l.radius) > 0);
      let jarakMeter: number | null = null;
      let coords: { lat: number; lng: number } | null = null;
      if (activeLocations.length > 0) {
        coords = await getGpsPosition();
        // Dalam pratinjau tanpa GPS browser, izinkan konfirmasi hanya bila user memang menolak GPS?
        // Ikuti aturan keamanan produksi: bila geofencing aktif, beri pesan jelas bila GPS mati.
        const check = cekJarakLokasi(coords, db.lokasi);
        jarakMeter = check.jarak;
      }

      const today = getTodayISO(0);
      const yesterday = getTodayISO(-1);
      const jam = getNowTimeHHMMSS();
      const shiftIdx = Math.min(2, Math.max(0, (selected.shift || 1) - 1));
      const riwayat = db.presensi.filter((r) => r.nip === selected.nip);
      const decision = tentukanPresensi(today, yesterday, toMinutes(jam.slice(0, 5)), db.jadwal[shiftIdx], db.libur, riwayat);

      const newRec: PresensiRecord = {
        id: crypto.randomUUID(),
        tanggal: decision.tanggal,
        jam,
        nip: selected.nip,
        nama: selected.nama,
        jenis: decision.jenis,
        status: decision.status,
        fotoDataUrl: fotoDataUrl || undefined,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        jarakMeter,
        sumber: 'kiosk',
      };

      // Siapkan pesan WhatsApp otomatis bila diaktifkan
      let waPayload: { pegawai: Pegawai; kategori: string; pesan: string } | undefined;
      const shouldSendWa =
        selected.waAktif &&
        Boolean(selected.noWa) &&
        ((decision.jenis === 'Masuk' && decision.status === 'Tepat waktu' && db.waSettings.autoMasuk) ||
          (decision.jenis === 'Masuk' && decision.status === 'Terlambat' && db.waSettings.autoTerlambat) ||
          (decision.jenis === 'Pulang' && db.waSettings.autoPulang));

      if (shouldSendWa) {
        const kategori = decision.jenis === 'Pulang' ? 'pulang' : decision.status === 'Terlambat' ? 'terlambat' : 'masuk';
        const tpl = db.waTemplates.find((t) => t.kode === kategori && t.aktif);
        if (tpl) {
          const pesan = renderWaTemplate(tpl.isiPesan, {
            nama: selected.nama,
            nip: selected.nip,
            tanggal: formatTanggalID(decision.tanggal),
            jam,
            jenis: decision.jenis,
            status: decision.status,
            sekolah: db.instansi.nama,
          });
          waPayload = { pegawai: selected, kategori, pesan };
        }
      }

      onRecordAttendance(newRec, waPayload);
      setLastResult({
        nama: selected.nama,
        jenis: decision.jenis,
        status: decision.status,
        jam,
        jarak: jarakMeter,
        waQueued: Boolean(waPayload),
      });
      resetKiosk();
      onNotify(
        `${selected.nama}, presensi ${decision.jenis.toLowerCase()} tercatat pukul ${jam} (${decision.status}).`,
        'success',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleFullscreenLock = () => {
    if (locked) {
      setLockModal(true);
      return;
    }
    if (!db.instansi.kioskPinHash) {
      onNotify('Buat PIN layar penuh terlebih dahulu di menu Identitas Instansi.', 'error');
      return;
    }
    document.documentElement.requestFullscreen?.().catch(() => {});
    setLocked(true);
  };

  const handleUnlockPin = async () => {
    if (!db.instansi.kioskPinHash || !db.instansi.kioskPinSalt) {
      setLocked(false);
      setLockModal(false);
      return;
    }
    const candidate = await sha256Salted(pinInput, db.instansi.kioskPinSalt);
    if (candidate !== db.instansi.kioskPinHash) {
      onNotify('PIN layar penuh salah.', 'error');
      return;
    }
    setPinInput('');
    setLocked(false);
    setLockModal(false);
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const activeLokasiCount = db.lokasi.filter((l) => l.lat && l.lng && Number(l.radius) > 0).length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
      {/* Main 2-column balanced kiosk stage */}
      <div className="grid gap-6 lg:grid-cols-12 items-stretch">
        {/* Left: Check-in Form */}
        <section className="lg:col-span-7 flex flex-col justify-between rounded-2xl border border-[#d8e2e0] bg-white p-6 sm:p-8">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#e8eeed] pb-6">
              <div>
                <p className="text-xs font-medium text-[#506663]">
                  {db.instansi.nama} · Kiosk Presensi
                </p>
                <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-[#102624]" style={{ textWrap: 'balance' }}>
                  Catat Kehadiran Pegawai
                </h1>
              </div>
              <div className="text-left sm:text-right">
                <div className="font-mono text-2xl sm:text-3xl font-medium tracking-tight text-[#0f5e56] tabular-nums">
                  {clock.toLocaleTimeString('id-ID', { hour12: false })}
                </div>
                <div className="mt-0.5 text-xs text-[#506663]">
                  {clock.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                </div>
              </div>
            </div>

            {!cameraActive ? (
              <div className="mt-6 space-y-5">
                <div>
                  <label htmlFor="kiosk-search" className="block text-sm font-medium text-[#102624]">
                    Cari Nama, Nomor Urut, atau NIP
                  </label>
                  <div className="relative mt-2">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#506663]" />
                    <input
                      id="kiosk-search"
                      type="text"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setSelected(null);
                      }}
                      placeholder="Contoh: Hendra, nomor urut 1, atau 18 digit NIP"
                      autoComplete="off"
                      className="w-full rounded-xl border border-[#d8e2e0] bg-[#f9fbfa] py-3 pl-10 pr-4 text-sm text-[#102624] placeholder:text-[#788f8c] focus:border-[#0f5e56] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-[#506663]">
                    NIP disamarkan pada pencarian publik dan dikirim memakai token acak ke Supabase Edge Function.
                  </p>
                </div>

                {searchMatches.length > 0 && (
                  <div className="divide-y divide-[#e8eeed] rounded-xl border border-[#d8e2e0] bg-white">
                    {searchMatches.map(({ no, p }) => (
                      <button
                        key={p.nip}
                        type="button"
                        onClick={() => handleChooseEmployee(p)}
                        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm transition-colors hover:bg-[#edf5f4] cursor-pointer"
                      >
                        <div>
                          <span className="font-mono text-xs text-[#506663] tabular-nums mr-2">{no}.</span>
                          <span className="font-medium text-[#102624]">{p.nama}</span>
                          <span className="ml-2 text-xs text-[#506663]">· {p.jabatan || 'Pegawai'}</span>
                        </div>
                        <span className="font-mono text-xs text-[#506663] tabular-nums">
                          ••••{p.nip.slice(-4)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {query.trim().length >= 3 && !selected && searchMatches.length === 0 && (
                  <p className="text-sm text-[#506663]">
                    Tidak ada pegawai aktif yang cocok dengan pencarian tersebut.
                  </p>
                )}

                {selected && (
                  <div className="rounded-xl border border-[#d8e2e0] bg-[#f4f7f6] px-4 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#102624]">{selected.nama}</p>
                        <p className="text-xs text-[#506663]">
                          {selected.jabatan || 'Pegawai'} · NIP ••••{selected.nip.slice(-4)} · Shift {selected.shift}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={resetKiosk}
                        className="text-xs font-medium text-[#0f5e56] hover:underline cursor-pointer"
                      >
                        Ganti
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={startCamera}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0f5e56] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0d4f48] whitespace-nowrap cursor-pointer"
                  >
                    <Camera className="h-4 w-4" />
                    Buka Kamera &amp; Presensi
                  </button>
                  <button
                    type="button"
                    onClick={resetKiosk}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#d8e2e0] bg-white px-4 py-3 text-sm font-medium text-[#102624] transition-colors hover:bg-[#f4f7f6] whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Segarkan
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-[#102624]">{selected?.nama}</p>
                    <p className="text-xs text-[#506663]">
                      Shift {selected?.shift} · Arahkan wajah ke kamera dengan pencahayaan cukup
                    </p>
                  </div>
                </div>
                <div className="overflow-hidden rounded-xl border border-[#d8e2e0] bg-[#102624] aspect-[4/3]">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="h-full w-full object-cover -scale-x-100"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleSubmitCheckin}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#0f5e56] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0d4f48] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                  >
                    {submitting ? 'Memverifikasi...' : 'Simpan Presensi Sekarang'}
                  </button>
                  <button
                    type="button"
                    onClick={resetKiosk}
                    className="rounded-xl border border-[#d8e2e0] bg-white px-5 py-3 text-sm font-medium text-[#102624] hover:bg-[#f4f7f6] whitespace-nowrap cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            {lastResult && (
              <div className="mt-6 border-t border-[#e8eeed] pt-5">
                <p className="text-xs font-medium text-[#15803d]">Presensi Berhasil Dicatat</p>
                <p className="mt-1 text-sm font-semibold text-[#102624]">
                  {lastResult.nama} — {lastResult.jenis} pukul <span className="font-mono tabular-nums">{lastResult.jam}</span> ({lastResult.status})
                </p>
                <p className="mt-1 text-xs text-[#506663]">
                  {lastResult.jarak !== null ? `Jarak terverifikasi: ${lastResult.jarak} m` : 'Lokasi tidak dibatasi'}
                  {lastResult.waQueued ? ' · Notifikasi WhatsApp ditambahkan ke antrean kirim.' : ''}
                </p>
              </div>
            )}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[#e8eeed] pt-4 text-xs text-[#506663]">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleToggleFullscreenLock}
                className="inline-flex items-center gap-1.5 font-medium text-[#102624] hover:text-[#0f5e56] cursor-pointer"
              >
                {locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                {locked ? 'Buka Kunci Layar' : 'Mode Layar Penuh'}
              </button>
              <span aria-hidden="true">·</span>
              <span>Geofencing: {activeLokasiCount > 0 ? `${activeLokasiCount} titik aktif` : 'Nonaktif'}</span>
            </div>
            {!locked && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="font-medium text-[#0f5e56] hover:underline cursor-pointer"
              >
                Masuk Dashboard Admin
              </button>
            )}
          </div>
        </section>

        {/* Right: Context & Readiness Panel */}
        <aside className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-[#d8e2e0] bg-white p-6 sm:p-8">
          <div className="space-y-6">
            <div>
              <h2 className="text-base font-semibold text-[#102624]">
                Ringkasan Kehadiran Hari Ini
              </h2>
              <p className="mt-1 text-xs text-[#506663]">
                {formatTanggalID(todayISO)} · Pembaruan langsung dari catatan kiosk dan admin
              </p>
              <div className="mt-4 grid grid-cols-2 gap-4 border-y border-[#e8eeed] py-4">
                <div>
                  <p className="text-xs text-[#506663]">Pegawai Hadir</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-[#102624] tabular-nums">
                    {todayStats.masuk}
                    <span className="text-sm font-normal text-[#506663]"> / {todayStats.total}</span>
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#506663]">Terlambat</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-[#b45309] tabular-nums">
                    {todayStats.telat}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#506663]">Sudah Pulang</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-[#0f5e56] tabular-nums">
                    {todayStats.pulang}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#506663]">Notifikasi WA</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-[#102624] tabular-nums">
                    {db.waLogs.filter((l) => l.status === 'terkirim').length}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-3.5 text-sm">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0f5e56]" />
                <div>
                  <p className="font-medium text-[#102624]">Arsitektur Baru: Supabase + GitHub Pages</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#506663]">
                    Menggantikan Google Sheets &amp; Apps Script dengan PostgreSQL ber-RLS, Auth berbasis peran, dan penyimpanan foto privat.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#0f5e56]" />
                <div>
                  <p className="font-medium text-[#102624]">Dukungan 3 Shift &amp; Shift Malam</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#506663]">
                    Logika penentuan jam masuk/pulang lintas tengah malam dipertahankan penuh dari sistem sebelumnya.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 border-t border-[#e8eeed] pt-5">
            <h3 className="text-xs font-medium text-[#506663]">Panduan &amp; Alat Migrasi</h3>
            <p className="mt-1 text-sm text-[#102624]">
              Siap memindahkan data dari Apps Script &amp; Google Sheet Anda?
            </p>
            <button
              type="button"
              onClick={onOpenMigration}
              className="mt-3 inline-flex items-center justify-center rounded-lg border border-[#0f5e56] bg-white px-4 py-2 text-xs font-semibold text-[#0f5e56] transition-colors hover:bg-[#edf5f4] whitespace-nowrap cursor-pointer"
            >
              Buka Panduan Migrasi &amp; Konverter SQL
            </button>
          </div>
        </aside>
      </div>

      {/* Fullscreen PIN Lock Modal */}
      {lockModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#0a3c37]/90 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[#d8e2e0] bg-white p-6">
            <h2 className="text-lg font-semibold text-[#102624]">Layar Kiosk Terkunci</h2>
            <p className="mt-1 text-xs text-[#506663]">
              Masukkan PIN administrator untuk keluar dari mode layar penuh.
            </p>
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="PIN layar penuh"
              className="mt-4 w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2.5 text-sm focus:border-[#0f5e56] focus:outline-none"
            />
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={handleUnlockPin}
                className="w-full rounded-xl bg-[#0f5e56] py-2.5 text-sm font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
              >
                Buka Kunci
              </button>
              <button
                type="button"
                onClick={() => {
                  document.documentElement.requestFullscreen?.().catch(() => {});
                  setLockModal(false);
                }}
                className="w-full rounded-xl border border-[#d8e2e0] py-2.5 text-sm font-medium text-[#102624] hover:bg-[#f4f7f6] cursor-pointer"
              >
                Kembali ke Layar Penuh
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
