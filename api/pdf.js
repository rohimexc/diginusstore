// ==========================================
// FILE: /api/pdf.js
// Menyajikan file PDF asli (Content-Type: application/pdf) dari Apps Script
// agar dapat dikirim sebagai dokumen lewat MPWA WhatsApp (/send-media).
// ==========================================

function sanitizeFileName(name, fallback) {
  const clean = String(name || fallback || 'dokumen.pdf')
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  return clean.toLowerCase().endsWith('.pdf') ? clean : clean + '.pdf';
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ status: 'ERROR', message: 'Method tidak diizinkan.' });
  }

  const type = String(req.query.type || '').toLowerCase();
  const id = String(req.query.id || '').trim();
  const kv = String(req.query.kv || '').trim();
  const tok = String(req.query.tok || '').trim();

  if (!id || (type !== 'invoice' && type !== 'kuitansi')) {
    return res.status(400).json({ status: 'ERROR', message: 'Parameter type dan id wajib valid.' });
  }

  if (type === 'kuitansi' && !kv) {
    return res.status(400).json({ status: 'ERROR', message: 'Parameter kv wajib diisi untuk kuitansi.' });
  }

  const WEBAPP_URL = process.env.APPS_SCRIPT_URL;
  if (!WEBAPP_URL) {
    return res.status(500).json({ status: 'ERROR', message: 'APPS_SCRIPT_URL belum diset di Vercel.' });
  }

  try {
    const response = await fetch(WEBAPP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'getPdfBase64',
        payload: {
          type,
          idPesanan: id,
          kodeVerifikasi: kv,
          token: tok
        }
      })
    });

    const data = await response.json();
    if (!data || data.status !== 'SUCCESS' || !data.base64) {
      return res.status(404).json({
        status: 'ERROR',
        message: (data && data.message) ? data.message : 'PDF tidak ditemukan.'
      });
    }

    const pdfBuffer = Buffer.from(data.base64, 'base64');
    const fileName = sanitizeFileName(data.fileName || req.query.fn, type + '_' + id + '.pdf');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.setHeader('Cache-Control', 'private, max-age=60');
    return res.status(200).send(pdfBuffer);
  } catch (err) {
    return res.status(500).json({
      status: 'ERROR',
      message: err && err.message ? err.message : String(err)
    });
  }
};
