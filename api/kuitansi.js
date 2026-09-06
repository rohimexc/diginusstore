// ==========================================
// FILE: /api/kuitansi.js
// ==========================================
module.exports = async function handler(req, res) {
  const id = req.query.id;
  const kv = req.query.kv;

  if (!id || !kv) {
    return res.status(400).json({ status: 'ERROR', message: 'Parameter id dan kv wajib diisi.' });
  }

  const WEBAPP_URL = process.env.APPS_SCRIPT_URL;
  if (!WEBAPP_URL) {
    return res.status(500).json({ status: 'ERROR', message: 'APPS_SCRIPT_URL belum diset di Environment Variables Vercel.' });
  }

  try {
    const response = await fetch(WEBAPP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'getDetailKuitansiPublik', payload: { idPesanan: id, kodeVerifikasi: kv } })
    });

    const data = await response.json();
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate');
    return res.status(200).json(data);
  } catch (err) {
    return res.status(500).json({ status: 'ERROR', message: err.toString() });
  }
};