/* Personal Research OS: service worker
   Strategi: ambil dari jaringan dulu, pakai simpanan bila offline atau jaringan terlalu lambat.
   Karena itu index.html baru langsung terpakai begitu di-push, tanpa mengganti nomor versi di sini.
   Isi jurnal, proyek, dan PDF tidak lewat file ini. Semuanya tetap di localStorage dan IndexedDB. */
const PREFIKS = 'research-os-';
const CACHE = PREFIKS + 'v1';
const BATAS_MS = 5000;                       // lewat dari ini, simpanan ditampilkan dulu
const INTI = ['./', './manifest.json'];
const PDFJS = ['pdf.min.js', 'pdf.worker.min.js'].map(f => 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/' + f);
const CDN = ['https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net'];
const AKAR = new URL('./', self.location).href;

const dariCdn = url => fetch(url, { mode: 'cors', credentials: 'omit' });
const cari = (c, kunci) => c.match(kunci, { ignoreVary: true });

/* Mengisi yang belum tersimpan. Dipanggil juga saat halaman dibuka, karena aplikasi lain
   di alamat github.io yang sama bisa menghapus cache ini. */
async function lengkapi(wajib) {
  const c = await caches.open(CACHE);
  const inti = INTI.map(async u => { if (wajib || !(await cari(c, u))) { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(u + ' ' + r.status); await c.put(u, r); } });
  const pdf = PDFJS.map(async u => { if (!(await cari(c, u))) { const r = await dariCdn(u); if (r.ok) await c.put(u, r); } });
  await (wajib ? Promise.all(inti) : Promise.allSettled(inti));
  await Promise.allSettled(pdf);             // CDN yang gagal tidak membatalkan pemasangan
}

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(lengkapi(true)); });

self.addEventListener('activate', e => e.waitUntil((async () => {
  // Hanya cache milik aplikasi ini yang dibersihkan
  for (const k of await caches.keys()) if (k.startsWith(PREFIKS) && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || r.headers.has('range')) return;
  const u = new URL(r.url);
  const luar = CDN.includes(u.origin);
  if (!luar && !r.url.startsWith(AKAR)) return;   // situs pencarian dan lainnya tidak dicegat
  const halaman = r.mode === 'navigate';
  const utama = halaman && (u.origin + u.pathname === AKAR || u.origin + u.pathname === AKAR + 'index.html');
  const kunci = utama ? './' : r.url;

  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const simpanan = await cari(c, kunci) || (halaman ? await cari(c, './') : undefined);
    const jaringan = (luar ? dariCdn(r.url) : fetch(r, halaman ? { cache: 'no-cache' } : undefined)).then(async res => {
      if (res.ok && !res.redirected && (utama || !halaman)) await c.put(kunci, res.clone()).catch(() => {});   // ruang penuh tidak boleh menggagalkan halaman
      return res;
    });
    e.waitUntil(jaringan.then(() => halaman ? lengkapi(false) : undefined).catch(() => {}));
    try {
      const res = await (simpanan ? Promise.race([jaringan, new Promise((_, gagal) => setTimeout(() => gagal(new Error('lambat')), BATAS_MS))]) : jaringan);
      if (res.status >= 500 && simpanan) return simpanan;
      return res;
    } catch (err) {
      if (simpanan) return simpanan;
      if (halaman) return new Response('<!DOCTYPE html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><body style="font:16px/1.6 system-ui;margin:15vh auto;max-width:28em;padding:0 20px;color:#0f172a"><h1 style="font-size:22px">Belum bisa dibuka offline</h1><p>Buka aplikasi ini sekali saat ada internet. Setelah itu aplikasi bisa dipakai tanpa koneksi.</p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      return Response.error();
    }
  })());
});
