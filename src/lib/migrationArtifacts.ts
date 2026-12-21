import schemaSql from '../../supabase/migrations/001_initial_schema.sql?raw';
import rpcSql from '../../supabase/migrations/002_safe_rpc_and_functions.sql?raw';
import checkinFn from '../../supabase/functions/presensi-checkin/index.ts?raw';
import waFn from '../../supabase/functions/send-wa-notification/index.ts?raw';
import userFn from '../../supabase/functions/admin-manage-user/index.ts?raw';
import deployWorkflow from '../../.github/workflows/deploy-pages.yml?raw';

export interface ArtifactItem {
  id: string;
  label: string;
  filename: string;
  language: string;
  summary: string;
  content: string;
}

export const MIGRATION_ARTIFACTS: ArtifactItem[] = [
  {
    id: 'schema-sql',
    label: '001_initial_schema.sql',
    filename: '001_initial_schema.sql',
    language: 'sql',
    summary: 'Skema PostgreSQL lengkap (13 tabel, enum peran, foreign key, trigger anti-eskalasi role, Row Level Security di semua tabel, dan bucket Storage privat).',
    content: schemaSql,
  },
  {
    id: 'rpc-sql',
    label: '002_safe_rpc_and_functions.sql',
    filename: '002_safe_rpc_and_functions.sql',
    language: 'sql',
    summary: 'Fungsi RPC aman untuk pencarian pegawai kiosk (NIP disamarkan + kiosk_token UUID acak), jarak Haversine, dan PIN layar penuh bcrypt.',
    content: rpcSql,
  },
  {
    id: 'fn-checkin',
    label: 'Edge: presensi-checkin',
    filename: 'presensi-checkin/index.ts',
    language: 'typescript',
    summary: 'Backend check-in/out pegawai (validasi GPS geofencing 3 titik, 3 shift + shift malam, hari libur, upload foto privat, dan pemicu WA otomatis).',
    content: checkinFn,
  },
  {
    id: 'fn-wa',
    label: 'Edge: send-wa-notification',
    filename: 'send-wa-notification/index.ts',
    language: 'typescript',
    summary: 'Pengirim notifikasi WhatsApp server-side (Fonnte / Wablas / Meta Cloud API) dengan verifikasi JWT & secret terisolasi di Deno.env.',
    content: waFn,
  },
  {
    id: 'fn-users',
    label: 'Edge: admin-manage-user',
    filename: 'admin-manage-user/index.ts',
    language: 'typescript',
    summary: 'Manajemen pengguna Auth berbasis peran (RBAC) memakai SUPABASE_SERVICE_ROLE_KEY hanya di sisi server dan mencatat audit_logs.',
    content: userFn,
  },
  {
    id: 'gh-actions',
    label: 'GitHub Pages Workflow',
    filename: 'deploy-pages.yml',
    language: 'yaml',
    summary: 'Workflow GitHub Actions untuk build Vite React otomatis dan deploy ke GitHub Pages menggunakan GitHub Repository Secrets.',
    content: deployWorkflow,
  },
];
