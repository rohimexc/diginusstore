// ==========================================
// FILE: /api/invoice.js
// Taruh di folder "api" di root project Vercel kamu
// (bukan di public/static folder — harus di /api supaya Vercel jalankan sebagai serverless function)
//
// WAJIB: di Vercel Dashboard > Project Settings > Environment Variables,
// tambahkan variable:
//   Name  : APPS_SCRIPT_URL
//   Value : https://script.google.com/macros/s/AKfycbwquRuvUVaQx6BEGkmKRo-gDmB55pWV7HWc4xVl83by5kn_h9JeYj1jvan0aQssjDmR/exec
// Lalu redeploy. Dengan cara ini URL Apps Script TIDAK PERNAH ada di kode
// yang dikirim ke browser — cuma ada di server Vercel.
// ==========================================

export default async function handler(req, res) {
  const id = req.query.id;

  if (!id) {
    return res.status(400).json({ status: 'ERROR', message: 'Parameter id wajib diisi.' });
  }

  const WEBAPP_URL = process.env.APPS_SCRIPT_URL;

  if (!WEBAPP_URL) {
    return res.status(500).json({ status: 'ERROR', message: 'APPS_SCRIPT_URL belum diset di Environment Variables Vercel.' });
  }

  try {
    const response = await fetch(WEBAPP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'getDetailPesananPublik', payload: { idPesanan: id } })
    });

    const data = await response.json();

    // Cache singkat di edge, opsional — invoice jarang berubah setelah dibuat
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate');
    return res.status(200).json(data);
  } catch (err) {
    return res.status(500).json({ status: 'ERROR', message: err.toString() });
  }
}