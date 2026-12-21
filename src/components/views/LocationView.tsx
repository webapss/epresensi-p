import { useState } from 'react';
import { MapPin } from 'lucide-react';
import { AppDatabase, LokasiTitik } from '../../types/epresensi';

interface LocationViewProps {
  db: AppDatabase;
  onSaveLokasi: (lokasi: LokasiTitik[]) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function LocationView({ db, onSaveLokasi, onNotify }: LocationViewProps) {
  const [draft, setDraft] = useState<LokasiTitik[]>(() =>
    ([1, 2, 3] as const).map((slot) => {
      const existing = db.lokasi.find((l) => l.slot === slot);
      return existing ? { ...existing } : { slot, nama: '', lat: '', lng: '', radius: '' };
    }),
  );

  const update = (idx: number, field: keyof LokasiTitik, value: string) => {
    setDraft((prev) => prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item)));
  };

  const fillMyLocation = (idx: number) => {
    if (!navigator.geolocation) {
      onNotify('Browser tidak mendukung geolokasi.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDraft((prev) =>
          prev.map((item, i) =>
            i === idx
              ? { ...item, lat: pos.coords.latitude.toFixed(6), lng: pos.coords.longitude.toFixed(6) }
              : item,
          ),
        );
        onNotify('Koordinat GPS Anda berhasil diambil.', 'success');
      },
      () => onNotify('Lokasi tidak terbaca. Izinkan akses GPS pada browser.', 'error'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  const handleSave = () => {
    for (const l of draft) {
      if (!l.lat && !l.lng && !l.radius) continue;
      const lat = Number(l.lat);
      const lng = Number(l.lng);
      const radius = Number(l.radius);
      if (!l.lat || !l.lng || !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && radius > 0)) {
        onNotify(`Lengkapi lintang, bujur, dan radius dengan benar pada Lokasi ${l.slot} (gunakan titik desimal).`, 'error');
        return;
      }
    }
    onSaveLokasi(draft);
    onNotify('Titik lokasi geofencing berhasil disimpan.', 'success');
  };

  const clearSlot = (idx: number) => {
    setDraft((prev) =>
      prev.map((item, i) =>
        i === idx ? { ...item, nama: '', lat: '', lng: '', radius: '' } : item,
      ),
    );
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
        <h2 className="text-sm font-semibold text-[#102624]">Titik Lokasi Presensi (Maksimal 3 Titik)</h2>
        <p className="mt-1 text-xs text-[#506663]">
          Pegawai dapat presensi apabila berada di dalam radius salah satu titik aktif. Kosongkan semua kolom untuk menonaktifkan pembatasan lokasi.
        </p>

        <div className="mt-5 grid gap-5 lg:grid-cols-3">
          {draft.map((l, idx) => (
            <div key={l.slot} className="space-y-3 border-t border-[#e8eeed] pt-4 lg:border-t-0 lg:border-r lg:pr-5 lg:last:border-r-0 lg:last:pr-0">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#102624]">Lokasi {l.slot}</h3>
                <button
                  type="button"
                  onClick={() => clearSlot(idx)}
                  className="text-xs text-[#506663] hover:text-[#b91c1c] cursor-pointer"
                >
                  Kosongkan
                </button>
              </div>
              <input
                type="text"
                placeholder="Nama lokasi (contoh: Gedung Utama)"
                value={l.nama}
                onChange={(e) => update(idx, 'nama', e.target.value)}
                className="w-full rounded-xl border border-[#d8e2e0] px-3 py-2 text-xs"
              />
              <input
                type="text"
                placeholder="Lintang (-5.1901)"
                value={l.lat}
                onChange={(e) => update(idx, 'lat', e.target.value)}
                className="w-full rounded-xl border border-[#d8e2e0] px-3 py-2 font-mono text-xs tabular-nums"
              />
              <input
                type="text"
                placeholder="Bujur (103.9304)"
                value={l.lng}
                onChange={(e) => update(idx, 'lng', e.target.value)}
                className="w-full rounded-xl border border-[#d8e2e0] px-3 py-2 font-mono text-xs tabular-nums"
              />
              <input
                type="number"
                placeholder="Radius (meter)"
                value={l.radius}
                onChange={(e) => update(idx, 'radius', e.target.value)}
                className="w-full rounded-xl border border-[#d8e2e0] px-3 py-2 font-mono text-xs tabular-nums"
              />
              <button
                type="button"
                onClick={() => fillMyLocation(idx)}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#d8e2e0] bg-[#f9fbfa] py-2 text-xs font-medium text-[#102624] hover:bg-[#edf5f4] cursor-pointer"
              >
                <MapPin className="h-3.5 w-3.5 text-[#0f5e56]" />
                Pakai Lokasi Saya
              </button>
            </div>
          ))}
        </div>

        <div className="mt-6 border-t border-[#e8eeed] pt-4">
          <button
            type="button"
            onClick={handleSave}
            className="rounded-xl bg-[#0f5e56] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
          >
            Simpan Pengaturan Lokasi
          </button>
        </div>
      </div>
    </div>
  );
}
